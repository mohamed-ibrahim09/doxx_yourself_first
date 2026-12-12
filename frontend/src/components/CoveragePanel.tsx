import type { Finding, Scan } from '../types';

type Row = { key: string; name: string; tool: string; sources: Finding['source'][] };
const ROWS: Row[] = [
  { key: 'exif', name: 'EXIF', tool: 'photo metadata', sources: ['METADATA'] },
  { key: 'ocr', name: 'OCR', tool: 'Textract', sources: ['TEXTRACT'] },
  { key: 'vis', name: 'Labels and faces', tool: 'Rekognition', sources: ['REKOGNITION'] },
  { key: 'pii', name: 'Personal data', tool: 'Comprehend', sources: ['COMPREHEND'] },
  { key: 'ai', name: 'AI review', tool: 'Bedrock', sources: ['BEDROCK'] },
];

/** What each detector looked at and what it turned up. Derived only from the scan's findings (and the metadata flags for EXIF). */
export function CoveragePanel({ scan }: { scan: Scan }) {
  const rows = ROWS.map((r) => {
    const n = scan.findings.filter((f) => r.sources.includes(f.source)).length;
    const exifAbsent = r.key === 'exif' && n === 0 && !scan.metadata.hadExif;
    return { ...r, n, note: n ? `${n} found` : exifAbsent ? 'no EXIF block in the photo' : 'nothing found' };
  });
  const hits = rows.filter((r) => r.n > 0).length;
  return (
    <div className="cover">
      <p className="dmeta">{hits} of {rows.length} detectors found something.</p>
      <ul className="cover__list">
        {rows.map((r) => (
          <li key={r.key} className={`cover__row${r.n ? ' is-hit' : ''}`}>
            <span className="cover__name">{r.name} <em>{r.tool}</em></span>
            <span className="cover__note">{r.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
