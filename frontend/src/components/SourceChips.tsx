import type { Finding } from '../types';

const NAMES: Record<Finding['source'], string> = {
  METADATA: 'EXIF metadata', TEXTRACT: 'Textract OCR', COMPREHEND: 'Comprehend PII', REKOGNITION: 'Rekognition', BEDROCK: 'Bedrock AI',
};
const ORDER: Finding['source'][] = ['METADATA', 'TEXTRACT', 'COMPREHEND', 'REKOGNITION', 'BEDROCK'];

/** Per-source detection chips. `lit === null` shows all as found; otherwise only sources in the set are lit (reveal in progress). */
export function SourceChips({ findings, lit }: { findings: Finding[]; lit: Set<string> | null }) {
  const counts = new Map<string, number>();
  findings.forEach((f) => counts.set(f.source, (counts.get(f.source) ?? 0) + 1));
  const present = ORDER.filter((s) => counts.has(s));
  if (!present.length) return null;
  return (
    <ul className="srcchips" aria-label="Detections by source">
      {present.map((s) => (
        <li key={s} className={`srcchip${!lit || lit.has(s) ? ' is-lit' : ''}`}>
          <i aria-hidden="true" />{NAMES[s]}<b>{counts.get(s)}</b>
        </li>
      ))}
    </ul>
  );
}
