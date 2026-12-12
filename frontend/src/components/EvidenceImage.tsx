import type { ReactNode } from 'react';
import type { Finding } from '../types';
import { CATEGORY_NAMES, sevVar } from '../util';

interface Props {
  src: string | undefined;
  alt: string;
  findings: Finding[];
  activeId: string | null;
  onActive: (id: string | null) => void;
  aspect?: number; // width / height
  /** Overlay layers (scan reveal, burn effect) drawn above the image. */
  children?: ReactNode;
  /** 'reveal' hides the interactive boxes while the cinematic overlay draws its own; 'burn' hides the photo. */
  fx?: 'reveal' | 'burn' | null;
  /** v3: finding id -> exhibit letter (A, B, C ...). Falls back to the running number. */
  exhibits?: Record<string, string>;
}

export function EvidenceImage({ src, alt, findings, activeId, onActive, aspect, children, fx, exhibits }: Props) {
  const boxed = findings.filter((f) => f.box);
  return (
    <div className={`evidence${fx ? ` evidence--${fx}` : ''}`} style={aspect ? { aspectRatio: String(aspect) } : undefined}>
      {src ? <img src={src} alt={alt} className="evidence__img" /> : <div className="evidence__gone">Original burned. Only the safe copy remains.</div>}
      {children}
      {src && boxed.map((f, i) => {
        const b = f.box!;
        const on = activeId === f.id;
        return (
          <button
            key={f.id}
            type="button"
            className={`bbox${on ? ' is-on' : ''}${activeId && !on ? ' is-dim' : ''}`}
            style={{
              left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%`,
              ['--c' as string]: sevVar(f.severity),
            }}
            onMouseEnter={() => onActive(f.id)}
            onMouseLeave={() => onActive(null)}
            onFocus={() => onActive(f.id)}
            onBlur={() => onActive(null)}
            aria-label={`${exhibits?.[f.id] ? `Exhibit ${exhibits[f.id]}: ` : ''}${f.label} — ${f.severity}`}
          >
            <span className="bbox__idx">{exhibits?.[f.id] ?? String(i + 1).padStart(2, '0')}</span>
            <span className={`bbox__label${b.top < 0.12 ? ' is-below' : ''}${b.left > 0.6 ? ' is-right' : ''}`}>
              <b>{f.label}</b>
              <i>{exhibits?.[f.id] ? `Exhibit ${exhibits[f.id]} · ` : ''}{CATEGORY_NAMES[f.category]} · {f.severity} · {Math.round(f.confidence)}%</i>
            </span>
          </button>
        );
      })}
    </div>
  );
}
