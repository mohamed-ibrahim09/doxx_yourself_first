import { lazy, Suspense } from 'react';

const LocalScan = lazy(() => import('./LocalScan').then((m) => ({ default: m.LocalScan })));

export function LocalScanLazy(props: { initialFile?: File | null; onExit?: () => void }) {
  return <Suspense fallback={<p className="loading" role="status">Loading local checker…</p>}><LocalScan {...props} /></Suspense>;
}
