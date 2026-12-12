#!/usr/bin/env node
// Runs the analysis pipeline directly on a local image (no HTTP, no auth, no S3/DynamoDB).
// Uses real Rekognition + Bedrock via the default credential chain (run it on the EC2 instance).
// Usage: AWS_REGION=us-east-1 BEDROCK_MODEL_ID=us.amazon.nova-2-lite-v1:0 node scripts/selftest.mjs ./photo.jpg [out.jpg]
import { readFile, writeFile } from 'node:fs/promises';
import { createClients } from '../src/aws.js';
import { analyzeImage } from '../src/pipeline/analyze.js';

const [, , input, output = '/tmp/safe.jpg'] = process.argv;
if (!input) {
  console.error('Usage: node scripts/selftest.mjs <image-path> [output-path]');
  process.exit(2);
}
const region = process.env.AWS_REGION || 'us-east-1';
const modelId = process.env.BEDROCK_MODEL_ID || 'us.amazon.nova-2-lite-v1:0';
const { rekognition, bedrock } = createClients(region);

const t0 = Date.now();
const buf = await readFile(input);
const logger = (level, msg, fields) => console.error(JSON.stringify({ level, msg, ...fields }));
const r = await analyzeImage(buf, { rekognition, bedrock, modelId, logger });
await writeFile(output, r.safeBuffer);
console.log(JSON.stringify({
  image: r.image,
  metadata: { ...r.metadata, gps: r.metadata.gps ? '(present - redacted in selftest output)' : null },
  findings: r.findings,
  attackerView: r.attackerView,
  attackerSource: r.attackerSource,
  blurredCount: r.blurredCount,
  safeImage: output,
  ms: Date.now() - t0,
}, null, 2));
