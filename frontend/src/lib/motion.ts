import { useEffect, useRef, useState, type DragEvent } from 'react';
import { prefersReducedMotion } from '../util';

/** Easing helpers (0..1 in, 0..1 out). */
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * requestAnimationFrame clock. `cb(elapsedMs)` returns false to stop. Frame gaps are clamped to 64 ms,
 * so time spent in a hidden tab (rAF is suspended) never "fast-forwards" an animation: it pauses.
 */
export function runClock(cb: (elapsed: number) => boolean | void): () => void {
  let raf = 0, last = 0, t = 0, dead = false;
  const step = (now: number) => {
    if (dead) return;
    if (last) t += Math.min(64, now - last);
    last = now;
    if (cb(t) === false) return;
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => { dead = true; cancelAnimationFrame(raf); };
}

/** One-time global setup: pause every CSS animation while the tab is hidden, flag View Transitions support. */
export function initMotion() {
  const root = document.documentElement;
  const sync = () => root.classList.toggle('is-hidden', document.hidden);
  document.addEventListener('visibilitychange', sync);
  sync();
  if (typeof (document as Document & { startViewTransition?: unknown }).startViewTransition === 'function') root.classList.add('has-vt');
}

/** True once the element has been at least `threshold` visible. Fires once. Resolves immediately without IntersectionObserver. */
export function useInView<T extends Element>(threshold = 0.3, external?: React.RefObject<T>): [React.RefObject<T>, boolean] {
  const own = useRef<T>(null);
  const ref = external ?? own;
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, threshold]);
  return [ref, seen];
}

/* ---- "just analysed" hand-off: the scan page marks a scan, the dossier plays the reveal once ---- */
let revealFor: string | null = null;
export const markReveal = (scanId: string) => { revealFor = scanId; };
export const peekReveal = (scanId: string) => revealFor === scanId;
export const clearReveal = () => { revealFor = null; };

/* ---- landing drop-zone -> local checker hand-off (file stays in memory, never stored) ---- */
let handoff: File | null = null;
export const setHandoff = (f: File) => { handoff = f; };
export const peekHandoff = () => handoff;
export const clearHandoff = () => { handoff = null; };

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

/**
 * Drag & drop with a depth counter (no flicker over children) plus `armed`: a file is being dragged anywhere
 * over the window, so the zone can start pulsing before the pointer reaches it.
 */
export function useDropZone(onFile: (f: File) => void, disabled = false) {
  const [over, setOver] = useState(false);
  const [armed, setArmed] = useState(false);
  const depth = useRef(0);
  const wdepth = useRef(0);
  useEffect(() => {
    if (disabled) return;
    const en = (e: globalThis.DragEvent) => { if (hasFiles(e)) { wdepth.current++; setArmed(true); } };
    const lv = () => { wdepth.current = Math.max(0, wdepth.current - 1); if (!wdepth.current) setArmed(false); };
    const end = () => { wdepth.current = 0; depth.current = 0; setArmed(false); setOver(false); };
    window.addEventListener('dragenter', en); window.addEventListener('dragleave', lv);
    window.addEventListener('drop', end); window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', en); window.removeEventListener('dragleave', lv);
      window.removeEventListener('drop', end); window.removeEventListener('dragend', end);
    };
  }, [disabled]);
  const props = {
    onDragEnter: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); depth.current++; setOver(true); } },
    onDragOver: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
    onDrop: (e: DragEvent) => {
      e.preventDefault(); depth.current = 0; setOver(false); setArmed(false);
      const f = e.dataTransfer.files?.[0];
      if (f && !disabled) onFile(f);
    },
  };
  return { props, over, armed: armed && !over };
}

export { prefersReducedMotion };
