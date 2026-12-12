import { useEffect, useState } from 'react';
import { useReducedMotion } from '../util';

const LINES = [
  '$ dyf ingest beach_day.jpg',
  '  exif.gps ........ 30.04442 N, 31.23571 E',
  '  ocr ............. "GATE B22 · SEAT 14A · CAI→IST"',
  '  plate ........... visible, 92% legible',
  '  reflection ...... laptop screen, 1 email address',
  '> profile: home district, travel date, vehicle, inbox',
  '> verdict: CRITICAL — do not post as-is',
];

/** Typed terminal intro. Shows everything at once under reduced motion. */
export function Terminal() {
  const reduce = useReducedMotion();
  const total = LINES.join('\n').length;
  const [n, setN] = useState(reduce ? total : 0);
  useEffect(() => { if (reduce) setN(total); }, [reduce, total]);
  useEffect(() => {
    if (reduce) return;
    let i = 0;
    const t = window.setInterval(() => {
      i += 2;
      setN(Math.min(i, total));
      if (i >= total) window.clearInterval(t);
    }, 22);
    return () => window.clearInterval(t);
  }, [reduce, total]);
  const shown = LINES.join('\n').slice(0, n);
  return (
    <figure className="term" aria-label="Example analysis output">
      <div className="term__bar"><span /><span /><span /><em>analyst@dyf: ~/evidence</em></div>
      <pre className="term__body" aria-hidden="true">
        {shown.split('\n').map((l, i) => (
          <div key={i} className={l.startsWith('> verdict') ? 'term__crit' : l.startsWith('>') ? 'term__hit' : l.startsWith('$') ? 'term__cmd' : ''}>
            {l || ' '}
          </div>
        ))}
        <span className="term__caret" />
      </pre>
      <figcaption className="sr-only">{LINES.join('. ')}</figcaption>
    </figure>
  );
}
