import type { Severity } from '../types';
import { sevVar } from '../util';

export function SevTag({ s, small }: { s: Severity | null; small?: boolean }) {
  if (!s) return <span className="sev sev--none">n/a</span>;
  return (
    <span className={`sev sev--${s.toLowerCase()}${small ? ' sev--small' : ''}`} style={{ ['--c' as string]: sevVar(s) }}>
      {s}
    </span>
  );
}
