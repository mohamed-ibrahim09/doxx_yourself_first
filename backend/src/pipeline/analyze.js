// Pure-ish analysis pipeline over image bytes. No S3/DynamoDB here (reused by scripts/selftest.mjs).
import { detectImageType } from './magic.js';
import { extractMetadata, metadataFindings } from './exif.js';
import { prepareWorkImage } from './image.js';
import { runRekognition } from './rekognition.js';
import { classifyRekognition, dedupeFindings, sortFindings, shouldBlur, publicFinding, pruneShadowed } from './classify.js';
import { runBedrock } from './bedrock.js';
import { blurBoxes } from './blur.js';
import { buildOcrIndex, detectPii, piiFindings } from './comprehend.js';
import { looksLikeDocument, runTextract, extractFormFields, textractFindings, looksLikeId, runAnalyzeId, idFindings } from './textract.js';
import { buildFixIt } from './fixit.js';

export class UnsupportedImageError extends Error {
  constructor() {
    super('Unsupported or corrupt image: only JPEG, PNG and WebP are accepted');
    this.code = 'UNSUPPORTED_IMAGE';
  }
}

export async function analyzeImage(originalBuffer, { rekognition, bedrock, comprehend, textract, modelId, maxFindings = 40, logger = () => {}, context = null }) {
  const type = detectImageType(originalBuffer);
  if (!type) throw new UnsupportedImageError();

  const metadata = await extractMetadata(originalBuffer);

  let work;
  try {
    work = await prepareWorkImage(originalBuffer);
  } catch {
    throw new UnsupportedImageError();
  }

  const rk = await runRekognition(rekognition, work.buffer);
  if (rk.errors.length) logger('warn', 'rekognition_partial', { failed: rk.errors });

  let findings = sortFindings([...metadataFindings(metadata), ...classifyRekognition(rk)]);

  // Second-opinion services run in parallel and are best-effort: a failure never fails the scan.
  const index = buildOcrIndex(rk.textDetections);
  const [pii, doc, idr] = await Promise.allSettled([
    comprehend ? detectPii(comprehend, index) : Promise.resolve([]),
    textract && looksLikeDocument(rk.labels) ? runTextract(textract, work.buffer) : Promise.resolve(null),
    textract && looksLikeId(rk.labels) ? runAnalyzeId(textract, work.buffer) : Promise.resolve(null),
  ]);
  if (idr.status === 'rejected') logger('warn', 'textract_id_failed', { reason: idr.reason?.name || 'Error' });
  if (pii.status === 'rejected') logger('warn', 'comprehend_failed', { reason: pii.reason?.name || 'Error' });
  if (doc.status === 'rejected') logger('warn', 'textract_failed', { reason: doc.reason?.name || 'Error' });
  const piiF = pii.status === 'fulfilled' ? piiFindings(pii.value, index) : [];
  const docF = doc.status === 'fulfilled' && doc.value ? textractFindings(extractFormFields(doc.value)) : [];
  const idF = idr.status === 'fulfilled' && idr.value ? idFindings(idr.value, rk.textDetections) : [];
  findings = sortFindings(dedupeFindings([...findings, ...piiF, ...docF, ...idF]));

  // Blur FIRST, then let the model look at the sanitized copy: raw sensitive pixels never reach the LLM.
  const toBlur = findings.filter(shouldBlur);
  const { buffer: safeBuffer, blurredCount } = await blurBoxes(work.buffer, work.width, work.height, toBlur.map((f) => f.box));
  for (const f of toBlur) f.blurred = true;

  const ai = await runBedrock(bedrock, modelId, safeBuffer, findings.map(publicFinding), metadata, logger, context);
  findings = sortFindings(dedupeFindings([...findings, ...ai.extraFindings]));
  const publicFindings = pruneShadowed(findings).slice(0, maxFindings).map(publicFinding);

  return {
    image: { width: work.width, height: work.height },
    metadata,
    findings: publicFindings,
    attackerView: ai.attackerView,
    attackerSource: ai.source,
    fixIt: buildFixIt({ findings: publicFindings, metadata, blurredCount, attackerView: ai.attackerView }),
    services: { comprehendFindings: piiF.length, textractFindings: docF.length + idF.length },
    safeBuffer,
    blurredCount,
  };
}
