import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Finding } from '../types';
import { CATEGORY_NAMES, sevVar } from '../util';
import { clamp01, runClock } from '../lib/motion';
import '../styles/sequence.css';

/** Pipeline steps shown by the live ticker. */
export const STEPS = [
  ['EXIF', 'metadata'],
  ['OCR', 'Textract'],
  ['PII', 'Comprehend'],
  ['BLUR', 'Rekognition'],
  ['AI', 'Bedrock'],
] as const;

// ---- dossier reveal ------------------------------------------------------------------------------------

const SWEEP = 1800; // ms the scanner line takes top -> bottom

interface Plan { boxed: Finding[]; pops: number[]; tBlur: number; tAI: number; tEnd: number; hasMeta: boolean; hasAI: boolean }
function plan(findings: Finding[]): Plan {
  const boxed = findings.filter((f) => f.box).sort((a, b) => a.box!.top - b.box!.top);
  const pops: number[] = [];
  boxed.forEach((f, i) => { pops.push(Math.max(i ? pops[i - 1] + 140 : 0, 350 + f.box!.top * SWEEP)); });
  const last = pops.length ? pops[pops.length - 1] : 600;
  const tBlur = Math.max(SWEEP + 150, last + 650);
  return {
    boxed, pops, tBlur, tAI: tBlur + 800, tEnd: tBlur + 800 + 1100,
    hasMeta: findings.some((f) => f.source === 'METADATA'), hasAI: findings.some((f) => f.source === 'BEDROCK'),
  };
}

interface RevealProps {
  findings: Finding[];
  /** Safe-copy URL; when `crossfade` the original dissolves into it, otherwise region blur is faked with backdrop-filter. */
  safeUrl?: string;
  crossfade: boolean;
  onLit: (sources: Set<string>) => void;
  onDone: () => void;
  /** Element below the photo that hosts the steps strip, so the whole image stays visible during the scan. */
  hudHost?: HTMLElement | null;
}

/**
 * Cinematic first reveal drawn over the evidence image. Everything is driven by one rAF clock (pauses with the tab):
 * scanner line sweeps down, boxes pop in as the line passes them (neutral cyan -> severity colour), source chips light,
 * flagged regions blur live, then the overlay fades out. aria-hidden: the dossier's own status text covers assistive tech.
 */
export function RevealOverlay({ findings, safeUrl, crossfade, onLit, onDone, hudHost }: RevealProps) {
  const [p] = useState(() => plan(findings)); // fixed at mount: a parent re-render must not restart the clock
  const line = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const [step, setStep] = useState(0);
  const [blur, setBlur] = useState(false);
  const [fade, setFade] = useState(false);
  const cb = useRef({ onLit, onDone });
  cb.current = { onLit, onDone };

  useEffect(() => {
    let nn = 0, ss = 0, bb = false, ff = false, finished = false;
    const lit = new Set<string>();
    const light = (s: string) => { if (!lit.has(s)) { lit.add(s); cb.current.onLit(new Set(lit)); } };
    cb.current.onLit(new Set());
    return runClock((t) => {
      if (line.current) line.current.style.transform = `translateY(${(clamp01(t / SWEEP) * 100 - 100).toFixed(2)}%)`;
      if (p.hasMeta && t > 300) light('METADATA');
      let k = 0; while (k < p.pops.length && t >= p.pops[k]) k++;
      for (let i = nn; i < k; i++) light(p.boxed[i].source);
      if (k !== nn) { nn = k; setN(k); }
      const s = t >= p.tAI ? 4 : t >= p.tBlur ? 3 : t >= SWEEP * 0.5 ? 2 : t >= SWEEP * 0.18 ? 1 : 0;
      if (s !== ss) { ss = s; setStep(s); }
      if (!bb && t >= p.tBlur) { bb = true; setBlur(true); }
      if (t >= p.tAI) light('BEDROCK');
      if (!ff && t >= p.tEnd) { ff = true; setFade(true); }
      if (!finished && t >= p.tEnd + 650) { finished = true; light('BEDROCK'); cb.current.onDone(); return false; }
      return true;
    });
  }, [p]);

  return (
    <div className={`seq${fade ? ' is-fade' : ''}${blur ? ' is-blur' : ''}`} aria-hidden="true">
      {crossfade && safeUrl && <img className="seq__safe" src={safeUrl} alt="" draggable={false} />}
      <div className="seq__dim" />
      {p.boxed.map((f, i) => {
        const b = f.box!;
        return (
          <div
            key={f.id}
            className={`seq__box${i < n ? ' is-in' : ''}${f.blurred && !crossfade ? ' will-blur' : ''}`}
            style={{ left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%`, ['--c' as string]: sevVar(f.severity) }}
          >
            <span className="seq__tag">{CATEGORY_NAMES[f.category]} · {f.severity}</span>
          </div>
        );
      })}
      <div ref={line} className="seq__line" />
      {hudHost && createPortal(
        <div className={`seq__hud${fade ? ' is-fade' : ''}`} aria-hidden="true">
          <span className="seq__count mono">{n} of {p.boxed.length} regions · {['Reading metadata', 'Reading text', 'Checking people', 'Blurring regions', 'Writing the analyst note'][step]}</span>
        </div>, hudHost)}
    </div>
  );
}
