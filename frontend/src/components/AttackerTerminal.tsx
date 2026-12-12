import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import type { Inference, Severity } from '../types';
import { SevTag } from './SevTag';
import { sevVar, useReducedMotion } from '../util';
import { runClock, useInView } from '../lib/motion';
import '../styles/terminal.css';

interface Line { prefix: string; text: string; sev?: Severity; kind: 'cmd' | 'head' | 'title' | 'ev' | 'end' }

const LINE_COST = 16; // virtual "characters" of pause between lines

/**
 * Attacker's View as a typed terminal: the headline, then each inference (title + evidence) line by line, with a
 * caret. Click, any key (while focused) or Esc skips to the end; the Skip button does the same. Instant under
 * prefers-reduced-motion. The visible typed text is aria-hidden; a full semantic list is always available to AT.
 */
export function AttackerTerminal({ caseRef, headline, level, inferences, hold = false, refs }: {
  caseRef: string; headline: string; level: Severity; inferences: Inference[]; hold?: boolean;
  /** v3: per-inference exhibit text, e.g. "Exhibits A, C" ('' when the inference has no findingIds). */
  refs?: string[];
}) {
  const reduce = useReducedMotion();
  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [
      { prefix: '$', text: `dyf profile --case DYF-${caseRef} --as attacker`, kind: 'cmd' },
      { prefix: '>', text: headline, sev: level, kind: 'head' },
    ];
    inferences.forEach((inf, i) => {
      out.push({ prefix: `[${String(i + 1).padStart(2, '0')}]`, text: `${inf.severity}  ${inf.title}`, sev: inf.severity, kind: 'title' });
      out.push({ prefix: '', text: `evidence: ${inf.evidence}${refs?.[i] ? `  [see ${refs[i]}]` : ''}`, kind: 'ev' });
    });
    out.push({ prefix: '#', text: `${inferences.length} inference${inferences.length === 1 ? '' : 's'} drawn from one photo. Verdict: ${level}.`, kind: 'end' });
    return out;
  }, [caseRef, headline, level, inferences, refs]);

  const total = useMemo(() => lines.reduce((a, l) => a + l.text.length + LINE_COST, 0), [lines]);
  const [box, inView] = useInView<HTMLElement>(0.2);
  const [pos, setPos] = useState(0); // virtual characters typed
  const [skipped, setSkipped] = useState(false);
  const done = reduce || skipped || pos >= total;
  const go = !hold && inView && !reduce && !skipped;

  useEffect(() => {
    if (!go) return;
    const rate = Math.max(0.16, total / 6500); // chars per ms: whole transcript in <= ~6.5 s
    let last = -1;
    return runClock((t) => {
      const v = Math.min(total, Math.floor(t * rate));
      if (v !== last) { last = v; setPos(v); }
      return v < total;
    });
  }, [go, total]);

  const skip = useCallback(() => { setSkipped(true); }, []);
  useEffect(() => {
    if (done) return;
    const on = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') skip(); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [done, skip]);

  // map virtual position -> (full lines, chars of the current line)
  let rest = done ? Infinity : pos;
  let cur = -1;
  const shown = lines.map((l, i) => {
    if (rest >= l.text.length + LINE_COST) { rest -= l.text.length + LINE_COST; return l.text; }
    if (cur < 0) { cur = i; const t = l.text.slice(0, Math.max(0, Math.min(l.text.length, rest))); rest = -1; return t; }
    return null;
  });
  if (done) cur = lines.length - 1;
  const started = done || pos > 0;

  const onKey = (e: KeyboardEvent) => { if (!done && e.key !== 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); skip(); } };

  return (
    <section ref={box} className="atk" aria-label="Attacker's view">
      {!done && (
        <div className="atk__bar">
          <button type="button" className="atk__skip" onClick={skip}>Skip typing<span className="sr-only"> animation</span></button>
        </div>
      )}
      <div
        className={`atk__body${done ? '' : ' is-typing'}`}
        onClick={() => { if (!done) skip(); }}
        onKeyDown={onKey}
        tabIndex={done ? -1 : 0}
        role="group"
        aria-label={done ? 'Attacker view transcript' : 'Attacker view transcript, typing. Press any key or click to show it all.'}
      >
        <div aria-hidden="true" className="atk__lines">
          {lines.map((l, i) => {
            const t = shown[i];
            if (t === null) return null;
            const sevN = l.kind === 'title' && l.sev ? l.sev.length : 0;
            return (
              <div key={i} className={`atk__l atk__l--${l.kind}`} style={l.sev ? { ['--c' as string]: sevVar(l.sev) } : undefined}>
                {l.prefix && <span className="atk__p">{l.prefix}</span>}
                <span className="atk__t">
                  {sevN > 0 ? <><span className="atk__sev">{t.slice(0, sevN)}</span>{t.slice(sevN)}</> : t}
                  {i === cur && started && <span className="atk__caret" />}
                </span>
              </div>
            );
          })}
          {!started && <div className="atk__l"><span className="atk__t"><span className="atk__caret" /></span></div>}
        </div>
        <ol className="intel sr-only">
          <li>{headline}</li>
          {inferences.map((inf, i) => (
            <li key={i} className="intel__entry" style={{ ['--c' as string]: sevVar(inf.severity) }}>
              <div className="intel__top"><span className="mono intel__no">ENTRY {String(i + 1).padStart(2, '0')}</span><SevTag s={inf.severity} small /></div>
              <p className="intel__title">{inf.title}</p>
              <p className="intel__ev"><span>EVIDENCE:</span> {inf.evidence}{refs?.[i] ? ` (see ${refs[i]})` : ''}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
