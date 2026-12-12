import type { FixItem } from '../types';

const key = (scanId: string) => `dyf:fixit:${scanId}`;

export function loadChecked(scanId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key(scanId));
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch { return new Set(); }
}

export function saveChecked(scanId: string, ids: Set<string>) {
  try { window.localStorage.setItem(key(scanId), JSON.stringify([...ids])); } catch { /* storage unavailable: state stays in memory */ }
}

export function fixProgress(items: FixItem[], checked: Set<string>) {
  const fixed = items.filter((i) => i.done || checked.has(i.id)).length;
  return { fixed, total: items.length, all: items.length > 0 && fixed === items.length };
}
