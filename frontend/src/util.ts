import { useEffect, useState } from 'react';
import type { Category, Severity } from './types';

export const SEVERITIES: Severity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
export const sevVar = (s: Severity | null | undefined) => (s ? `var(--sev-${s.toLowerCase()})` : 'var(--line-2)');
export const sevRank = (s: Severity) => SEVERITIES.indexOf(s);

export const CATEGORY_NAMES: Record<Category, string> = {
  LOCATION: 'Location', IDENTITY: 'Identity', TRAVEL: 'Travel', VEHICLE: 'Vehicle', FACE: 'Face',
  SCREEN: 'Screen', DOCUMENT: 'Document', CONTACT: 'Contact', TEXT: 'Text', PLACE: 'Place', OTHER: 'Other',
};

export function levelFromScore(n: number): Severity {
  if (n >= 85) return 'CRITICAL';
  if (n >= 60) return 'HIGH';
  if (n >= 30) return 'MEDIUM';
  return 'LOW';
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function relTime(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export const caseRef = (scanId: string) => scanId.slice(0, 8).toUpperCase();

export function fmtCoord(n: number, pos: string, neg: string) {
  return `${Math.abs(n).toFixed(5)}° ${n >= 0 ? pos : neg}`;
}

export function useReducedMotion(): boolean {
  const [r, setR] = useState(prefersReducedMotion);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setR(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return r;
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function fmtSpan(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return 'unknown';
  if (hours < 1) return 'under an hour';
  if (hours < 48) return `${Math.round(hours)} hours`;
  const d = Math.floor(hours / 24), h = Math.round(hours - d * 24);
  return h ? `${d} days ${h} h` : `${d} days`;
}

export function fmtCoordPair(lat: number, lon: number): string {
  return `${fmtCoord(lat, 'N', 'S')}, ${fmtCoord(lon, 'E', 'W')}`;
}
