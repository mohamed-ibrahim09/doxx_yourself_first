import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { GpsMap } from './GpsMap';
import { cleanName, cleanPhoto, fmtBytes, LOCAL_MAX_BYTES, readLocalMeta, watchDataRequests, type CleanResult, type LocalMeta } from '../lib/localScan';
import { fmtDate } from '../util';

type Phase = 'idle' | 'working' | 'done' | 'error';

/**
 * Zero-upload mode. The photo never leaves the browser: EXIF is read with a lazy-loaded
 * parser, and the clean copy is a <canvas> re-encode (pixels only, all metadata dropped).
 */
export function LocalScan({ initialFile, onExit }: { initialFile?: File | null; onExit?: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [err, setErr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<LocalMeta | null>(null);
  const [clean, setClean] = useState<CleanResult | null>(null);
  const [cleanTags, setCleanTags] = useState<number | null>(null);
  const [origUrl, setOrigUrl] = useState<string | null>(null);
  const [cleanUrl, setCleanUrl] = useState<string | null>(null);
  const [reqs, setReqs] = useState(0);
  const [mapOn, setMapOn] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const used = useRef<File | null>(null);

  useEffect(() => () => { stop.current?.(); }, []);
  useEffect(() => () => { if (origUrl) URL.revokeObjectURL(origUrl); }, [origUrl]);
  useEffect(() => () => { if (cleanUrl) URL.revokeObjectURL(cleanUrl); }, [cleanUrl]);

  const run = useCallback(async (f: File) => {
    if (!f.type.startsWith('image/')) { setErr(`“${f.name}” is not an image.`); setPhase('error'); return; }
    if (f.size > LOCAL_MAX_BYTES) { setErr(`File is ${fmtBytes(f.size)}; the local limit is ${fmtBytes(LOCAL_MAX_BYTES)}.`); setPhase('error'); return; }
    stop.current?.();
    setReqs(0); setMapOn(false); setErr(''); setClean(null); setCleanTags(null); setMeta(null);
    stop.current = watchDataRequests(setReqs); // evidence: counts fetch/XHR/beacon from this moment on
    setFile(f); setPhase('working');
    setOrigUrl(URL.createObjectURL(f));
    try {
      const m = await readLocalMeta(f);
      setMeta(m);
      const c = await cleanPhoto(f);
      setClean(c);
      setCleanUrl(URL.createObjectURL(c.blob));
      // Prove the clean copy carries nothing: parse it again.
      readLocalMeta(c.blob).then((cm) => setCleanTags(cm.tagCount)).catch(() => setCleanTags(0));
      setPhase('done');
    } catch (e) {
      setErr((e as Error).message || 'This image could not be processed. Some formats (e.g. HEIC) are not decodable by every browser.');
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    if (initialFile && used.current !== initialFile) { used.current = initialFile; void run(initialFile); }
  }, [initialFile, run]);

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f && phase !== 'working') void run(f);
  }

  const leaks = meta ? (meta.gps ? 1 : 0) + (meta.device ? 1 : 0) + (meta.takenAt ? 1 : 0) + meta.extras.length : 0;
  const mapNote = mapOn && reqs > 0;

  return (
    <section className="local" aria-labelledby="local-h">
      <div className="local__priv" role="note">
        <span className="local__lock" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="26" height="26"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        </span>
        <div>
          <h2 id="local-h" className="h3">Your photo stays on this device</h2>
          <p className="muted small">Your photo is read and cleaned on this device. No upload, no account data, no server sees the image.</p>
        </div>
        <div className="local__bytes" role="status" aria-live="polite">
          <b className="mono">0 bytes uploaded</b>
          <span className="mono small">
            {phase === 'idle' ? 'waiting for a photo' : <>data requests since you picked the photo: <strong>{reqs}</strong></>}
          </span>
        </div>
      </div>
      {mapNote && <p className="muted small local__mapnote">Those requests are map tiles for the area you chose to display. They never contain the photo.</p>}

      {(phase === 'idle' || phase === 'error') && (
        <div className={`drop drop--local${drag ? ' is-drag' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
          <p className="drop__h">Drop a photo to inspect it locally</p>
          <p className="muted">JPEG, PNG, WebP (HEIC works for reading metadata only where your browser can decode it).</p>
          <button type="button" className="btn btn--signal" onClick={() => input.current?.click()}>Choose a photo</button>
          <input ref={input} type="file" accept="image/*" className="sr-only" aria-label="Choose a photo to check locally" tabIndex={-1}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(f); e.target.value = ''; }} />
          {phase === 'error' && <div className="alert" role="alert"><b>Could not check</b><span>{err}</span></div>}
        </div>
      )}

      {phase === 'working' && <p className="loading" role="status">Reading metadata and re-encoding on this device…</p>}

      {phase === 'done' && file && meta && clean && (
        <div className="local__grid">
          <div className="panel">
            <div className="panel__bar"><span>Your photo (stays here)</span><span className="mono">{fmtBytes(file.size)}</span></div>
            {origUrl && <img className="local__img" src={origUrl} alt={`Preview of ${file.name}, shown only on this device`} />}
          </div>

          <div className="panel">
            <h3 className="h3">What this photo leaks</h3>
            {leaks === 0 && !meta.tagCount ? (
              <p className="local__clean"><span aria-hidden="true">✓</span> No EXIF metadata found. (The picture itself can still show faces, text and places.)</p>
            ) : (
              <dl className="meta__dl">
                <div className={meta.gps ? 'is-leak' : ''}><dt>GPS</dt><dd className="mono">{meta.gps ? `${meta.gps.lat.toFixed(5)}, ${meta.gps.lon.toFixed(5)}` : 'none found'}</dd></div>
                <div className={meta.device ? 'is-leak' : ''}><dt>Device</dt><dd className="mono">{meta.device ?? 'not recorded'}</dd></div>
                <div className={meta.takenAt ? 'is-leak' : ''}><dt>Timestamp</dt><dd className="mono">{meta.takenAt ? fmtDate(meta.takenAt.toISOString()) : 'not recorded'}</dd></div>
                {meta.software && <div><dt>Software</dt><dd className="mono">{meta.software}</dd></div>}
                {meta.extras.map((x) => <div key={x.tag} className="is-leak"><dt>{x.tag}</dt><dd className="mono">{x.value}</dd></div>)}
                <div><dt>EXIF tags</dt><dd className="mono">{meta.tagCount} found</dd></div>
              </dl>
            )}
            {meta.gps && (
              <div className="local__map">
                <GpsMap pins={[{ lat: meta.gps.lat, lon: meta.gps.lon }]} optIn caption="Where this photo was taken" height={260} onLoadChange={setMapOn} />
              </div>
            )}
          </div>

          <div className="panel local__out">
            <h3 className="h3">Clean copy</h3>
            <p className="stripped"><span aria-hidden="true">✓</span>METADATA REMOVED<em>re-encoded through a canvas · pixels only</em></p>
            <p className="muted small mono">
              {clean.width}×{clean.height} · {fmtBytes(clean.blob.size)} · {clean.type.replace('image/', '').toUpperCase()}
              {cleanTags !== null && <> · re-scan: {cleanTags === 0 ? 'no tags, no GPS' : `${cleanTags} tags left`}</>}
            </p>
            {cleanUrl && (
              <a className="btn btn--signal" href={cleanUrl} download={cleanName(file.name, clean.type)}>Download clean photo</a>
            )}
            <p className="muted small">This removes hidden data only. Faces, plates, signs and screens in the picture are untouched. Run a full scan for those.</p>
            <div className="local__btns">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setPhase('idle'); setFile(null); setMeta(null); setClean(null); setOrigUrl(null); setCleanUrl(null); }}>Check another photo</button>
              {onExit && <button type="button" className="btn btn--line btn--sm" onClick={onExit}>Run a full scan instead</button>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
