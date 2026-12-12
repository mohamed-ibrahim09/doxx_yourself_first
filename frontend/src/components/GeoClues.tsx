import type { GeoClue } from '../types';

const LEVEL: Record<GeoClue['confidence'], string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };

/** What the AI analyst worked out about where and when, from the blurred safe copy. Plain rows; no panel of its own. */
export function GeoClues({ clues, timeOfDay }: { clues: GeoClue[]; timeOfDay?: string | null }) {
  if (!clues.length && !timeOfDay) return null;
  return (
    <div className="geo">
      <p className="dmeta">What the AI analyst could work out about where and when, looking only at the blurred safe copy.</p>
      {timeOfDay && <p className="geo__tod"><span>Time of day</span> {timeOfDay}</p>}
      {clues.length > 0 && (
        <ul className="geo__list">
          {clues.map((c, i) => (
            <li key={i} className="geo__clue">
              <p className="geo__top"><b>{c.clue}</b><span className="geo__conf">{LEVEL[c.confidence]} confidence</span></p>
              <p className="geo__ev">{c.evidence}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ModelBadge({ model }: { model?: string | null }) {
  if (!model) return null;
  return <span className="modelbadge mono"><i aria-hidden="true" />Analyzed by {model}</span>;
}
