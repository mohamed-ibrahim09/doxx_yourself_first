import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { easeInOutCubic, runClock, useInView } from '../lib/motion';
import { useReducedMotion } from '../util';

/** Before/after reveal. A real ARIA slider: arrow keys, Home/End, PageUp/PageDown, pointer drag. */
export function CompareSlider({ before, after, aspect }: { before?: string; after?: string; aspect?: number }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const stopIntro = useRef<(() => number) | null>(null);
  const reduce = useReducedMotion();
  const [, seen] = useInView<HTMLDivElement>(0.45, box);
  const [intro, setIntro] = useState(false);
  const ready = !!after && !!before;

  // First-view intro: the divider sweeps to the original side and glides back to the middle. Any input cancels it
  // and adopts the divider's current position as the slider value.
  useEffect(() => {
    if (!seen || !ready || reduce) return;
    const el = box.current;
    if (!el) return;
    setIntro(true);
    const T1 = 1150, T2 = 2100;
    const stop = runClock((t) => {
      const v = t < T1 ? 100 * easeInOutCubic(t / T1) : 100 - 50 * easeInOutCubic(Math.min(1, (t - T1) / (T2 - T1)));
      el.style.setProperty('--pos', `${v.toFixed(2)}%`);
      if (t >= T2) { el.style.setProperty('--pos', '50%'); stopIntro.current = null; setIntro(false); return false; }
      return true;
    });
    stopIntro.current = () => {
      stop(); stopIntro.current = null; setIntro(false);
      const cur = Math.round(parseFloat(el.style.getPropertyValue('--pos')) || 50);
      setPos(cur);
      return cur;
    };
    return () => { stop(); };
  }, [seen, ready, reduce]);

  if (!after) return <p className="muted">The safe copy is not available for this scan.</p>;
  const enabled = !!before;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  function key(e: KeyboardEvent) {
    if (!enabled) return;
    const base = stopIntro.current ? stopIntro.current() : pos;
    const big = e.shiftKey ? 10 : 2;
    let n: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = base - big;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = base + big;
    else if (e.key === 'PageDown') n = base - 10;
    else if (e.key === 'PageUp') n = base + 10;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = 100;
    if (n !== null) { e.preventDefault(); setPos(clamp(n)); }
  }
  function at(e: PointerEvent) {
    stopIntro.current?.();
    const r = box.current?.getBoundingClientRect();
    if (r && r.width) setPos(clamp(((e.clientX - r.left) / r.width) * 100));
  }

  return (
    <div
      ref={box}
      className={`compare${intro ? ' is-intro' : ''}`}
      style={{ aspectRatio: aspect ? String(aspect) : undefined, ['--pos' as string]: `${pos}%` }}
      role="slider"
      tabIndex={enabled ? 0 : -1}
      aria-label="Reveal original versus safe copy"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pos}
      aria-valuetext={`${pos}% of the original shown, ${100 - pos}% safe copy`}
      aria-disabled={!enabled}
      onKeyDown={key}
      onPointerDown={(e) => { if (!enabled) return; dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if (dragging.current) at(e); }}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}
    >
      <img src={after} alt="Safe copy: sensitive regions blurred and metadata stripped" className="compare__img" draggable={false} />
      {before ? (
        <div className="compare__before" aria-hidden="true">
          <img src={before} alt="" className="compare__img" draggable={false} />
        </div>
      ) : null}
      <span className="compare__tag compare__tag--l" aria-hidden="true">{before ? 'Original' : 'Original burned'}</span>
      <span className="compare__tag compare__tag--r" aria-hidden="true">Safe copy</span>
      <div className="compare__handle" aria-hidden="true"><span /></div>
    </div>
  );
}
