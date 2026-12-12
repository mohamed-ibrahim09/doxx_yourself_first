import { useEffect, useRef } from 'react';
import { useLang } from '../lib/i18n';
import type { Severity } from '../types';
import { levelFromScore, useReducedMotion } from '../util';
import { easeOutCubic, runClock } from '../lib/motion';

/** Gauge colour ramp: green -> amber -> orange -> red, by level. */
const GAUGE_COLOR: Record<Severity, string> = {
  LOW: 'var(--signal)', MEDIUM: 'var(--sev-medium)', HIGH: 'var(--sev-high)', CRITICAL: 'var(--sev-critical)',
};

/**
 * `quiet` (dossier): thin single-colour arc, the score and a sentence-case risk word below it; no ticks, "/ 100" or glow.
 * 270° arc gauge, 0–100. Counts up with easing (arc, number, colour and level label follow one rAF clock;
 * no React renders per frame). CRITICAL gets a short shake and glow when it lands.
 * `hold` keeps it at 0 (used while the scan reveal plays); `animate={false}` renders the final state (report/print).
 */
export function RiskGauge({ score, level, size = 220, hold = false, animate = true, quiet = false }: { score: number; level: Severity; size?: number; hold?: boolean; animate?: boolean; quiet?: boolean }) {
  const { t } = useLang();
  const riskWord = (lv: Severity) => ({ LOW: t('risk.low', 'Low risk'), MEDIUM: t('risk.medium', 'Medium risk'), HIGH: t('risk.high', 'High risk'), CRITICAL: t('risk.critical', 'Critical risk') })[lv];
  const r = 80;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75;
  const val = Math.max(0, Math.min(100, score));
  const reduce = useReducedMotion();
  const still = reduce || !animate;
  const fig = useRef<HTMLElement>(null);
  const arcEl = useRef<SVGCircleElement>(null);
  const num = useRef<SVGTextElement>(null);
  const lvlSvg = useRef<SVGTextElement>(null);
  const lvlCap = useRef<HTMLElement>(null);
  const ticks = quiet ? [] : Array.from({ length: 28 }, (_, i) => i);

  useEffect(() => {
    const f = fig.current, a = arcEl.current, n = num.current, l = quiet ? lvlCap.current : lvlSvg.current;
    if (!f || !a || !n || !l) return;
    const paint = (v: number, lv: Severity) => {
      a.style.strokeDasharray = `${(arc * v) / 100} ${c}`;
      n.textContent = String(Math.round(v));
      l.textContent = quiet ? riskWord(lv) : lv;
      f.style.setProperty('--c', GAUGE_COLOR[lv]);
    };
    f.classList.remove('is-crit');
    if (still) { paint(val, level); if (level === 'CRITICAL' && !quiet) f.classList.add('is-glow'); return; }
    if (hold) { paint(0, 'LOW'); return; }
    const DUR = 1700;
    return runClock((t) => {
      const p = Math.min(1, t / DUR);
      const v = val * easeOutCubic(p);
      if (p < 1) { paint(v, levelFromScore(v)); return true; }
      paint(val, level);
      if (level === 'CRITICAL' && !quiet) f.classList.add('is-crit');
      return false;
    });
  }, [val, level, hold, still, arc, c, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  if (quiet) {
    return (
      <figure ref={fig} className="gauge gauge--quiet" style={{ width: size, ['--c' as string]: GAUGE_COLOR[level] }}>
        <svg viewBox="0 0 200 200" role="img" aria-label={`Risk score ${val} out of 100, ${level}`}>
          <g transform="rotate(135 100 100)" aria-hidden="true">
            <circle cx="100" cy="100" r={r} className="gauge__track" strokeDasharray={`${arc} ${c}`} />
            <circle ref={arcEl} cx="100" cy="100" r={r} className="gauge__value" strokeDasharray={`${(arc * (still ? val : 0)) / 100} ${c}`} />
          </g>
          <text ref={num} x="100" y="116" textAnchor="middle" className="gauge__num" aria-hidden="true">{still ? val : 0}</text>
        </svg>
        <figcaption ref={lvlCap} className="gauge__word" aria-hidden="true">{still ? riskWord(level) : riskWord('LOW')}</figcaption>
      </figure>
    );
  }
  return (
    <figure ref={fig} className="gauge" style={{ width: size, ['--c' as string]: GAUGE_COLOR[level] }}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`Risk score ${val} out of 100, ${level}`}>
        <g transform="rotate(135 100 100)" aria-hidden="true">
          <circle cx="100" cy="100" r={r} className="gauge__track" strokeDasharray={`${arc} ${c}`} />
          <circle ref={arcEl} cx="100" cy="100" r={r} className="gauge__value" strokeDasharray={`${(arc * (still ? val : 0)) / 100} ${c}`} />
          {ticks.map((i) => {
            const a = (i / 27) * 270 * (Math.PI / 180);
            const x1 = 100 + Math.cos(a) * 94, y1 = 100 + Math.sin(a) * 94;
            const x2 = 100 + Math.cos(a) * (i % 9 === 0 ? 86 : 90), y2 = 100 + Math.sin(a) * (i % 9 === 0 ? 86 : 90);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="gauge__tick" />;
          })}
        </g>
        <text ref={num} x="100" y="104" textAnchor="middle" className="gauge__num" aria-hidden="true">{still ? val : 0}</text>
        <text x="100" y="128" textAnchor="middle" className="gauge__of" aria-hidden="true">/ 100 risk</text>
        <text ref={lvlSvg} x="100" y="168" textAnchor="middle" className="gauge__lvl" aria-hidden="true">{still ? level : 'LOW'}</text>
      </svg>
    </figure>
  );
}
