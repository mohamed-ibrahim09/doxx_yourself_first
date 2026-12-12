import { useEffect, useState } from 'react';
import { LocalScanLazy as LocalScan } from '../components/LocalScanLazy';
import { clearHandoff, peekHandoff } from '../lib/motion';

/** Public route #/local — works signed-out (and offline). No network calls for the image. */
export function LocalPage() {
  // A photo dropped on the landing page is handed over in memory (never stored) and cleared once read.
  const [initial] = useState<File | null>(peekHandoff);
  useEffect(() => { clearHandoff(); }, []);
  return (
    <div className="scan">
      <header className="pagehead">
        <h1 className="h1">Local check</h1>
        <p className="muted">Inspect a photo’s hidden metadata and get a cleaned copy without signing in and without uploading anything.</p>
      </header>
      <LocalScan initialFile={initial} />
    </div>
  );
}
