import '../styles/casefile.css';

/** Decorative rubber stamp. Always aria-hidden: callers must provide the same words as real text. */
export function Stamp({ text, tone, className = '' }: { text: string; tone: string; className?: string }) {
  return <span className={`cstamp cstamp--${tone} ${className}`} aria-hidden="true">{text}</span>;
}

/** A value shown as a black redaction bar (no text in the DOM) unless `show`. Never reveals more than the app already holds. */
export function Redact({ text, show, what }: { text: string; show: boolean; what: string }) {
  if (show) return <>{text}</>;
  const n = Math.min(26, Math.max(6, Math.round(text.length * 0.8)));
  return <span className="redact" role="img" aria-label={`Redacted: ${what}`} style={{ width: `${n}ch` }} />;
}

/** Multi-line redaction for free text (finding details). */
export function RedactBlock({ text, show, what }: { text: string; show: boolean; what: string }) {
  if (show) return <>{text}</>;
  const lines = Math.min(3, Math.max(1, Math.ceil(text.length / 56)));
  return (
    <span className="redact-block" role="img" aria-label={`Redacted: ${what}`}>
      {Array.from({ length: lines }, (_, i) => <span key={i} className="redact" style={{ width: i === lines - 1 && lines > 1 ? '58%' : '100%' }} />)}
    </span>
  );
}

/** Categories whose detail text can carry personal values: hidden behind bars until the owner reveals them. */
export const SENSITIVE_CATEGORIES = new Set(['CONTACT', 'IDENTITY', 'DOCUMENT', 'TRAVEL', 'VEHICLE', 'SCREEN']);
