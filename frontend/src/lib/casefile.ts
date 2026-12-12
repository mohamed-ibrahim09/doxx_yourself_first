// Case-file helpers: exhibit lettering, classification, local status and notes. UI-only; nothing here touches the network.
import { useCallback, useEffect, useState } from 'react';
import type { Finding, Severity } from '../types';

/** 0 -> A, 25 -> Z, 26 -> AA ... */
export function exhibitLetter(i: number): string {
  let n = i, out = '';
  do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return out;
}

/** Exhibit letters follow the order of the (already severity-sorted) findings, so every view agrees. */
export function buildExhibits(sorted: Finding[]): Record<string, string> {
  const m: Record<string, string> = {};
  sorted.forEach((f, i) => { m[f.id] = exhibitLetter(i); });
  return m;
}

/** "Exhibit A", "Exhibits A, C" for an inference; null when it has no resolvable findingIds. */
export function exhibitRefs(ids: string[] | undefined, ex: Record<string, string>): string[] {
  if (!ids?.length) return [];
  const set = new Set(ids.map((id) => ex[id]).filter((x): x is string => !!x));
  return [...set].sort((a, b) => a.length - b.length || a.localeCompare(b));
}
export const refsText = (refs: string[]) => (refs.length ? `${refs.length === 1 ? 'Exhibit' : 'Exhibits'} ${refs.join(', ')}` : '');

export type Classification = 'CLASSIFIED' | 'RESTRICTED' | 'ROUTINE';
export function classify(level: Severity | null | undefined): Classification {
  if (level === 'HIGH' || level === 'CRITICAL') return 'CLASSIFIED';
  if (level === 'MEDIUM') return 'RESTRICTED';
  return 'ROUTINE';
}
/** Short stamp used on the case-files list. */
export function listStamp(level: Severity | null | undefined, failed = false): string {
  if (failed) return 'NO FILE';
  if (level === 'HIGH' || level === 'CRITICAL') return 'CONFIDENTIAL';
  if (level === 'MEDIUM') return 'RESTRICTED';
  return 'ROUTINE';
}

export type CaseStatus = 'OPEN' | 'MITIGATED';
const statusKey = (id: string) => `dyf:case-status:${id}`;
const notesKey = (id: string) => `dyf:case-notes:${id}`;
export const NOTES_MAX = 1000;

export function loadStatus(id: string): CaseStatus {
  try { return window.localStorage.getItem(statusKey(id)) === 'MITIGATED' ? 'MITIGATED' : 'OPEN'; } catch { return 'OPEN'; }
}
export function saveStatus(id: string, s: CaseStatus) {
  try { if (s === 'MITIGATED') window.localStorage.setItem(statusKey(id), s); else window.localStorage.removeItem(statusKey(id)); } catch { /* storage unavailable */ }
}

/** Plain text only: strips control characters (keeps newline and tab) and caps the length. Rendered as text, never HTML. */
export function cleanNotes(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, NOTES_MAX);
}
export function loadNotes(id: string): string {
  try { return cleanNotes(window.localStorage.getItem(notesKey(id)) ?? ''); } catch { return ''; }
}
export function saveNotes(id: string, v: string): boolean {
  try {
    const c = cleanNotes(v);
    if (c) window.localStorage.setItem(notesKey(id), c); else window.localStorage.removeItem(notesKey(id));
    return true;
  } catch { return false; }
}

/** Case status in React state, persisted per scanId and kept in sync across tabs. */
export function useCaseStatus(id: string): [CaseStatus, (s: CaseStatus) => void] {
  const [s, setS] = useState<CaseStatus>(() => loadStatus(id));
  useEffect(() => {
    setS(loadStatus(id));
    const on = (e: StorageEvent) => { if (e.key === statusKey(id)) setS(loadStatus(id)); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [id]);
  const set = useCallback((n: CaseStatus) => { saveStatus(id, n); setS(n); }, [id]);
  return [s, set];
}
