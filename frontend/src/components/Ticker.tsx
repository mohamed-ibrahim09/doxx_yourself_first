import { useState } from 'react';
const ITEMS = [
  ['CRITICAL', 'Boarding pass barcode decoded from a vacation selfie — full name + PNR'],
  ['HIGH', 'House number legible behind a birthday photo'],
  ['CRITICAL', 'EXIF GPS in a “new apartment!” post resolves to a single building'],
  ['HIGH', 'School crest on a uniform narrows a child’s location to one campus'],
  ['MEDIUM', 'Gym check-in screen reveals a weekly 06:30 routine'],
  ['HIGH', 'Car plate + street sign triangulate a daily parking spot'],
  ['CRITICAL', 'Reflection in sunglasses shows an unlocked phone screen'],
  ['MEDIUM', 'Delivery label on a box gives a surname and a flat number'],
] as const;

/** Illustrative threat feed (sample patterns, not live data). */
export function Ticker() {
  const [paused, setPaused] = useState(false);
  const row = ITEMS.map(([s, t], i) => (
    <li key={i}><span className={`tick-sev tick-sev--${s.toLowerCase()}`}>{s}</span>{t}</li>
  ));
  return (
    <div className={`ticker${paused ? ' is-paused' : ''}`} role="region" aria-label="Sample exposure patterns">
      <span className="ticker__label"><i />Exposure feed</span>
      <button type="button" className="ticker__pause" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? 'Play' : 'Pause'}<span className="sr-only"> scrolling exposure feed</span></button>
      <div className="ticker__viewport">
        <ul className="ticker__track">{row}{row.map((r, i) => <li key={`d${i}`} aria-hidden="true">{r.props.children}</li>)}</ul>
      </div>
    </div>
  );
}
