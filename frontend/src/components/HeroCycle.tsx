import { useEffect, useState } from 'react';
import type { Severity } from '../types';
import { runClock } from '../lib/motion';
import { sevVar, useReducedMotion } from '../util';

interface Example { sev: Severity; box: [number, number, number, number] | null; what: string; text: string }

/** Entirely fictional scene and findings: no real person, address, plate or coordinates. */
const EXAMPLES: Example[] = [
  { sev: 'HIGH', box: [27, 49, 8, 7], what: 'House number', text: 'The number 24 is readable on the front door. That is the house.' },
  { sev: 'MEDIUM', box: [64, 25, 28, 12], what: 'Street sign', text: 'The sign says MAPLE ROW. Number plus street: a full address.' },
  { sev: 'HIGH', box: [70, 77, 14, 7], what: 'Number plate', text: 'The plate KLM 482 is legible. Plates can be traced to an owner.' },
  { sev: 'CRITICAL', box: [14, 41, 14, 13], what: 'Window reflection', text: 'A phone screen is reflected in the glass, with a delivery address on it.' },
  { sev: 'MEDIUM', box: [0, 90, 100, 10], what: 'Shadows', text: 'Long shadows point east: late afternoon. You are home at this hour.' },
  { sev: 'CRITICAL', box: null, what: 'Hidden file data', text: 'Invisible GPS in the file says 12.3456 N, 65.4321 E, to within metres.' },
];

const CHAR_MS = 24, HOLD_MS = 2600;

function Scene() {
  return (
    <svg viewBox="0 0 400 260" className="hero3__svg" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="hc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1b2a3a" /><stop offset="1" stopColor="#6b4a3a" /></linearGradient>
        <linearGradient id="hc-win" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2d4a63" /><stop offset="1" stopColor="#17283a" /></linearGradient>
      </defs>
      <rect width="400" height="260" fill="url(#hc-sky)" />
      <rect y="218" width="400" height="42" fill="#1d2228" />
      <rect y="214" width="400" height="6" fill="#39414a" />
      <polygon points="30,95 125,40 220,95" fill="#3a2a2a" />
      <rect x="40" y="95" width="170" height="125" fill="#8a7466" />
      <rect x="110" y="150" width="36" height="70" fill="#3c2a22" />
      <rect x="118" y="132" width="20" height="14" fill="#d8c9a8" /><text x="128" y="143" textAnchor="middle" fontSize="11" fontFamily="monospace" fill="#222">24</text>
      <circle cx="140" cy="188" r="2.5" fill="#d8b76a" />
      <rect x="58" y="108" width="52" height="34" fill="url(#hc-win)" stroke="#d9cdbd" strokeWidth="3" />
      <rect x="66" y="116" width="14" height="20" rx="2" fill="#bcd7e8" opacity=".75" />
      <rect x="160" y="112" width="34" height="30" fill="#2a3a4a" stroke="#d9cdbd" strokeWidth="3" />
      <rect x="258" y="100" width="4" height="118" fill="#555d66" />
      <rect x="255" y="64" width="112" height="46" rx="3" fill="#1d6b45" stroke="#e9f2ec" strokeWidth="2" />
      <text x="311" y="92" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="monospace" fill="#fff">MAPLE ROW</text>
      <path d="M282 218 v-26 q0 -10 10 -14 l18 -8 q8 -10 28 -10 h30 q14 0 20 10 l6 22 q8 2 8 10 v16 z" fill="#566a7c" transform="translate(-4 0) scale(1.04 1)" />
      <rect x="296" y="196" width="68" height="16" fill="#46586a" opacity=".6" />
      <circle cx="316" cy="219" r="11" fill="#14181c" /><circle cx="372" cy="219" r="11" fill="#14181c" />
      <rect x="300" y="203" width="56" height="16" rx="2" fill="#efe9d6" stroke="#222" /><text x="328" y="215" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="monospace" fill="#222">KLM 482</text>
      <path d="M0 232 L120 232 L170 252 L0 252z" fill="#000" opacity=".28" />
    </svg>
  );
}

/**
 * Landing hook: a fictional photo with a detection box that cycles through "what a stranger can learn from one photo".
 * The finding types out with a caret. Pause/Next controls (WCAG 2.2.2); under reduced motion it starts paused, still and readable.
 */
export function HeroCycle() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(!reduce);
  const [chars, setChars] = useState(reduce ? 999 : 0);
  const ex = EXAMPLES[i];
  const text = ex.text;

  useEffect(() => { if (reduce) setPlaying(false); }, [reduce]);
  useEffect(() => {
    if (!playing) { setChars(text.length); return; }
    setChars(0);
    return runClock((t) => {
      setChars(Math.min(text.length, Math.floor(t / CHAR_MS)));
      if (t > text.length * CHAR_MS + HOLD_MS) { setI((n) => (n + 1) % EXAMPLES.length); return false; }
      return true;
    });
  }, [i, playing, text]);

  const c = sevVar(ex.sev);
  return (
    <figure className="hero3" aria-label="Fictional example of what one photo gives away">
      <div className="hero3__bar"><span /><span /><span /><em>stranger-view · example {i + 1}/{EXAMPLES.length}</em></div>
      <div className="hero3__photo">
        <Scene />
        <div className="hero3__scan" aria-hidden="true" />
        {ex.box
          ? <div key={i} className="hero3__box" aria-hidden="true" style={{ left: `${ex.box[0]}%`, top: `${ex.box[1]}%`, width: `${ex.box[2]}%`, height: `${ex.box[3]}%`, ['--c' as string]: c }}><b>{ex.what}</b></div>
          : <div key={i} className="hero3__box hero3__box--file" aria-hidden="true" style={{ ['--c' as string]: c }}><b>{ex.what}</b></div>}
        <span className="hero3__fict mono">fictional example</span>
      </div>
      <div className="hero3__out" style={{ ['--c' as string]: c }}>
        <p className="hero3__line mono" aria-hidden="true">
          <span className="hero3__sev">{ex.sev}</span>
          <span>{text.slice(0, chars)}<i className="term__caret" /></span>
        </p>
        <div className="hero3__ctl">
          <button type="button" className="hero3__btn" aria-pressed={!playing} onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}<span className="sr-only"> example cycle</span></button>
          <button type="button" className="hero3__btn" onClick={() => { setI((n) => (n + 1) % EXAMPLES.length); setPlaying(false); }}>Next example</button>
        </div>
      </div>
      <figcaption className="sr-only">
        {EXAMPLES.map((e) => `${e.sev}: ${e.what}. ${e.text}`).join(' ')}
      </figcaption>
    </figure>
  );
}
