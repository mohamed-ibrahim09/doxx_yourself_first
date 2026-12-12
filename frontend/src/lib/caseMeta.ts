// Extra per-case info for the case-files list (safe-copy thumbnail, categories, device).
// The list endpoint only returns summaries, so this reuses the existing GET /scans/:id, lazily, a few at a time,
// and only for analyzed cases that scroll into view (or all of them while a search/category filter is typed).
// Only the SAFE copy URL is kept; nothing is persisted.
import { useSyncExternalStore } from 'react';
import { api } from '../api';
import type { Category, Scan } from '../types';
import { SEVERITIES } from '../util';

export interface CaseMeta { thumb: string | null; categories: Category[]; device: string | null; blurred: number }

const cache = new Map<string, CaseMeta | 'err'>();
const stamp = new Map<string, number>();
const queued = new Set<string>();
const TTL = 240_000; // signed image URLs are short-lived; refresh after 4 min
const waiting: string[] = [];
let running = 0, version = 0;
const subs = new Set<() => void>();
const MAX_PARALLEL = 3;

const bump = () => { version++; subs.forEach((f) => f()); };

function derive(s: Scan): CaseMeta {
  const sevRank = (x: Scan['findings'][number]) => SEVERITIES.indexOf(x.severity);
  const cats: Category[] = [];
  [...s.findings].sort((a, b) => sevRank(b) - sevRank(a)).forEach((f) => { if (!cats.includes(f.category)) cats.push(f.category); });
  return { thumb: s.urls.safe ?? null, categories: cats, device: s.metadata.device, blurred: s.safe.blurredCount };
}

function pump() {
  while (running < MAX_PARALLEL && waiting.length) {
    const id = waiting.shift()!;
    running++;
    api.getScan(id)
      .then((s) => { cache.set(id, derive(s)); })
      .catch(() => { cache.set(id, 'err'); })
      .finally(() => { stamp.set(id, Date.now()); queued.delete(id); running--; bump(); pump(); });
  }
}

export function requestMeta(ids: string[]) {
  let any = false;
  for (const id of ids) {
    if (queued.has(id) || (cache.has(id) && Date.now() - (stamp.get(id) ?? 0) < TTL)) continue;
    queued.add(id); waiting.push(id); any = true;
  }
  if (any) pump();
}

export function getMeta(id: string): CaseMeta | null | 'err' { return cache.get(id) ?? null; }

/** Re-renders the caller whenever more case info has arrived. */
export function useMetaVersion(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version, () => 0);
}
