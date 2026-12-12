import { useEffect, useRef, useState } from 'react';
import { api, ApiError, validateFile, ALLOWED_TYPES } from '../api';
import { navigate, type Route } from '../router';
import { caseRef } from '../util';
import type { AllowedType, Context } from '../types';
import { useReducedMotion } from '../util';
import { LocalScanLazy as LocalScan } from '../components/LocalScanLazy';
import { takeSharedFile } from '../lib/share';
import { markReveal, useDropZone } from '../lib/motion';
import { useLang } from '../lib/i18n';
import { ContextChips, LocalTeaser, useContextLabel } from '../components/Intake';
import '../styles/scan.css';

const loadSequence = () => import('../components/ScanSequence');

type Phase = 'idle' | 'ticket' | 'upload' | 'analyze' | 'error';
const SLOW_MS = 25_000;
const QUIPS = [
  'Squinting at pixels...', 'Reading the photo\u2019s fine print (EXIF)...', 'Asking the background what it knows...',
  'Checking the reflection in the window. Windows talk.', 'Counting landmarks. Not literally.', 'Pretending to be a nosy stranger. Politely.',
  'Looking for the one detail you forgot to crop...', 'Making the dossier. Hope it is boring.', 'Almost done. Good dossiers take a moment.',
];
const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(0)}s`;
const fmtMB = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

/** Plain-language message for an API/network failure. Raw status text stays out of the UI. */
function explain(e: unknown): { msg: string; retry: boolean } {
  const a = e as ApiError;
  if (a?.status === 413) return { msg: a.message || 'That photo is over the size limit.', retry: false };
  if (a?.status === 429 || a?.status === 503) return { msg: 'The analysis service is busy. Try again in a moment.', retry: true };
  if (a?.status === 401 || a?.status === 403) return { msg: 'Your session or upload link expired. Try again.', retry: true };
  if (!a?.status) return { msg: 'Connection lost. Your photo was not analysed.', retry: true };
  return { msg: 'The scan could not finish. Your photo was not analysed.', retry: true };
}

export function ScanPage({ route }: { route: Route }) {
  const { t } = useLang();
  const startedAt = useRef(Date.now());
  const runId = useRef(0);
  const fileRef = useRef<File | null>(null);
  const recheckId = route.query.get('recheck');
  const recheckNew = useRef<string | null>(null); // id of the re-check scan once created, so Try again does not create another
  const [phase, setPhase] = useState<Phase>(recheckId ? 'ticket' : 'idle');
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [err, setErr] = useState<{ msg: string; retry: boolean } | null>(null);
  const [inlineErr, setInlineErr] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [quipI, setQuipI] = useState(0);
  const alive = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const reduce = useReducedMotion();
  const [local, setLocal] = useState(false); // LocalScan is showing
  const [keepLocal, setKeepLocal] = useState(false); // the "keep on this device" switch
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [slot, setSlot] = useState<File | null>(null);
  const [ctx, setCtx] = useState<Context | null>(null);
  const [caseNo] = useState(() => `CASE-${Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`);
  const [today] = useState(() => new Date());
  const ctxLabel = useContextLabel();
  const [shared, setShared] = useState<File | null>(null);
  const [sharedUrl, setSharedUrl] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const busy = phase === 'ticket' || phase === 'upload' || phase === 'analyze';
  const showFrame = (busy || phase === 'error') && (!!preview || !!recheckId);
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  useEffect(() => { alive.current = true; void loadSequence(); return () => { alive.current = false; runId.current++; }; }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => { if (sharedUrl) URL.revokeObjectURL(sharedUrl); }, [sharedUrl]);

  // Photo sent from the phone's share sheet (PWA share target) waits in Cache Storage.
  useEffect(() => {
    let live = true;
    void takeSharedFile().then((f) => {
      if (!live || !f) return;
      setShared(f); setSharedUrl(URL.createObjectURL(f));
    });
    return () => { live = false; };
  }, [route.query.get('shared')]);

  // One live region, announced on phase change only.
  useEffect(() => {
    setAnnounce(
      phase === 'ticket' || phase === 'upload' ? 'Uploading photo.'
      : phase === 'analyze' ? 'Analysing photo. This usually takes 5 to 20 seconds.'
      : phase === 'error' ? `Scan failed. ${err?.msg ?? ''}` : '',
    );
    if (phase === 'error') head.current?.focus();
  }, [phase, err]);

  // Elapsed timer, only while analysing (drives the "taking longer" note).
  useEffect(() => {
    if (phase !== 'analyze') { setElapsed(0); return; }
    const id = window.setInterval(() => setElapsed(Date.now() - startedAt.current), 500);
    return () => window.clearInterval(id);
  }, [phase]);

  // Decorative quip rotation while analysing: text swap only, stops on the last line, never announced.
  useEffect(() => {
    if (phase !== 'analyze') { setQuipI(0); return; }
    const id = window.setInterval(() => setQuipI((i) => Math.min(i + 1, QUIPS.length - 1)), 2500);
    return () => window.clearInterval(id);
  }, [phase]);

  /** Puts a chosen or dropped photo into the intake slot. Nothing is uploaded until Start scan. */
  function place(file: File) {
    const v = validateFile(file);
    if (v) { setInlineErr(v); return; }
    setInlineErr(null); setErr(null); setPhase('idle');
    fileRef.current = file;
    setFileName(file.name); setFileSize(file.size);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(file); });
    setSlot(file);
  }
  function clearSlot() {
    setSlot(null); fileRef.current = null; setInlineErr(null);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return null; });
  }
  function submit(e?: { preventDefault: () => void }) {
    e?.preventDefault();
    if (!slot) return;
    if (keepLocal) { setLocalFile(slot); setLocal(true); return; }
    void run(slot, ctx);
  }

  async function run(file: File, context: Context | null) {
    const v = validateFile(file);
    if (v) { setInlineErr(v); setPhase('idle'); return; }
    const me = ++runId.current;
    const stale = () => !alive.current || runId.current !== me;
    setErr(null); setInlineErr(null); setReady(false); setProgress(0);
    fileRef.current = file;
    startedAt.current = Date.now();
    setFileName(file.name); setFileSize(file.size);
    setPreview((old) => old ?? URL.createObjectURL(file));
    try {
      setPhase('ticket');
      const ticket = await api.createUpload(file.type as AllowedType, context ?? undefined);
      if (stale()) return;
      if (file.size > ticket.maxBytes) throw new ApiError(413, `Over the ${Math.round(ticket.maxBytes / 1048576)} MB limit.`);
      setPhase('upload');
      await api.uploadToS3(ticket, file, (p) => { if (!stale()) setProgress(p); });
      if (stale()) return;
      startedAt.current = Date.now();
      setPhase('analyze');
      const scan = await api.analyze(ticket.scanId);
      if (stale()) return;
      markReveal(scan.scanId);
      setReady(true);
      if (!reduce) await new Promise((r) => window.setTimeout(r, 700));
      if (!stale()) navigate(`/dossier/${scan.scanId}`);
    } catch (e) {
      if (stale()) return;
      setErr(explain(e));
      setPhase('error');
    }
  }

  /** Re-check: copy the safe copy into a new scan, analyse it, open its dossier. Reuses the calm run view. */
  async function recheck(fromId: string) {
    const me = ++runId.current;
    const stale = () => !alive.current || runId.current !== me;
    setErr(null); setInlineErr(null); setReady(false); setProgress(0);
    startedAt.current = Date.now();
    setFileName(`Safe copy of DYF-${caseRef(fromId)}`); setFileSize(0);
    try {
      setPhase('ticket');
      if (!recheckNew.current) {
        const src = await api.getScan(fromId);
        if (stale()) return;
        if (src.urls.safe) setPreview((old) => old ?? src.urls.safe!);
        const r = await api.rescan(fromId);
        if (stale()) return;
        recheckNew.current = r.scanId;
      }
      startedAt.current = Date.now();
      setPhase('analyze');
      const scan = await api.analyze(recheckNew.current);
      if (stale()) return;
      setReady(true);
      if (!reduce) await new Promise((r) => window.setTimeout(r, 700));
      if (!stale()) navigate(`/dossier/${scan.scanId}`);
    } catch (e) {
      if (stale()) return;
      const a = e as ApiError;
      setErr(a?.status === 409 ? { msg: 'There is no safe copy to re-check for this case.', retry: false } : explain(e));
      setPhase('error');
    }
  }
  useEffect(() => { if (recheckId) void recheck(recheckId); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [recheckId]);

  /** Stops waiting for the current run (the request itself may finish on the server; originals auto-expire). */
  function cancel() { runId.current++; setPhase('idle'); setErr(null); setReady(false); }
  function again() { if (recheckId) void recheck(recheckId); else if (fileRef.current) void run(fileRef.current, ctx); }

  const dz = useDropZone((f) => { if (!busy) place(f); }, busy || local);
  const pct = phase === 'upload' ? progress : phase === 'ticket' ? 0 : 100;
  const label = recheckId && (phase === 'ticket' || phase === 'upload') ? t('recheck.running', 'Preparing the safe copy')
    : phase === 'ticket' || phase === 'upload' ? t('scan.uploading', 'Uploading')
    : ready ? t('scan.opening', 'Opening your report') : t('scan.analysing', 'Analysing your photo');

  return (
    <div className="scan">
      <header className="pagehead">
        <h1 className="h1" ref={head} tabIndex={-1}>{t('scan.title', 'New scan')}</h1>
        <p className="muted">{recheckId ? 'Re-checking the blurred copy with the same analysis.' : 'See what a photo gives away. Nothing is posted anywhere.'}</p>
      </header>

      <p className="sr-only" role="status" aria-live="polite">{announce}</p>

      {!busy && !local && shared && sharedUrl && (
        <div className="panel sharedcard" role="region" aria-label="Photo received from the share sheet">
          <img src={sharedUrl} alt={`Shared photo ${shared.name}`} className="sharedcard__img" />
          <div>
            <h2 className="h3">Photo received from your share sheet</h2>
            <p className="muted small">Choose what happens next. It has not been uploaded. A full scan puts it in the intake form first.</p>
            <div className="local__btns">
              <button type="button" className="btn btn--signal" onClick={() => { const f = shared; setShared(null); place(f); }}>Full scan (uploads a copy)</button>
              <button type="button" className="btn btn--line" onClick={() => { setLocalFile(shared); setLocal(true); }}>Check locally (no upload)</button>
              <button type="button" className="btn btn--ghost" onClick={() => setShared(null)}>Discard</button>
            </div>
          </div>
        </div>
      )}

      {!busy && local && <LocalScan initialFile={localFile} onExit={() => { setLocal(false); setLocalFile(null); }} />}

      {!busy && !local && phase !== 'error' && !recheckId && (
        <form className="intake" onSubmit={submit} aria-label={t('intake.new', 'New case')} noValidate>
          <span className="intake__tab mono" aria-hidden="true">{t('intake.new', 'NEW CASE')}</span>
          <div className="intake__card">
            <div className="intake__strip mono">
              <span className="intake__no"><span className="sr-only">{t('intake.new', 'New case')} </span>{caseNo}</span>
              <span className="grow" />
              <time dateTime={today.toISOString().slice(0, 10)}>{today.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}</time>
            </div>
            {inlineErr && <div className="alert intake__alert" role="alert"><b>Rejected</b><span>{inlineErr}</span></div>}
            <div className="intake__cols">
              <div className="intake__photo">
                <input
                  ref={input} type="file" accept={ALLOWED_TYPES.join(',')} className="sr-only" aria-label="Choose a photo to scan" tabIndex={-1}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) place(f); e.target.value = ''; }}
                />
                {!slot || !preview ? (
                  <div className={`drop drop--calm intake__drop${dz.over ? ' is-drag' : ''}${dz.armed ? ' is-armed' : ''}`} {...dz.props}>
                    <svg className="drop__icon" viewBox="0 0 64 64" aria-hidden="true">
                      <path d="M32 44V20M22 30l10-10 10 10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M12 44v8h40v-8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <p className="drop__h">{dz.over ? 'Release to add it' : touch ? t('scan.tap', 'Tap to choose a photo') : t('scan.drop', 'Drop a photo here')}</p>
                    <button type="button" className="btn btn--line drop__btn" onClick={() => input.current?.click()}>{t('scan.choose', 'Choose a photo')}</button>
                    <p className="drop__hint">JPEG, PNG or WebP, up to 10 MB</p>
                  </div>
                ) : (
                  <div className="slot" {...dz.props}>
                    <div className={`slot__frame${dz.over ? ' is-drag' : ''}`}>
                      <img src={preview} alt={`Chosen photo ${slot.name}`} />
                      <span className="corner corner--tl" /><span className="corner corner--tr" /><span className="corner corner--bl" /><span className="corner corner--br" />
                    </div>
                    <p className="slot__file mono"><bdi title={slot.name}>{slot.name}</bdi><span>{fmtMB(slot.size)}</span></p>
                    <div className="slot__btns">
                      <button type="button" className="btn btn--line btn--sm" onClick={() => input.current?.click()}>{t('intake.replace', 'Replace')}</button>
                      <button type="button" className="btn btn--ghost btn--sm" onClick={clearSlot}>{t('intake.remove', 'Remove')}</button>
                    </div>
                    <LocalTeaser file={slot} />
                  </div>
                )}
              </div>

              <div className="intake__fields">
                <h2 className="intake__h mono">{t('intake.fields', 'Intake')}</h2>
                <fieldset className="intake__ctx" disabled={keepLocal}>
                  <legend id="ctx-l">{t('intake.where', 'Where will this photo go?')} <span className="intake__opt">({t('intake.optional', 'optional')})</span></legend>
                  <div className="cchips" role="radiogroup" aria-labelledby="ctx-l" aria-describedby="ctx-h">
                    <ContextChips value={ctx} onChange={setCtx} disabled={keepLocal} />
                  </div>
                  <p id="ctx-h" className="intake__help">{keepLocal ? t('intake.helperLocal', 'No AI runs in this mode.') : t('intake.helper', 'The AI judges risk for that audience.')}</p>
                </fieldset>

                <div className="keeprow">
                  <button type="button" role="switch" aria-checked={keepLocal} className="switch" id="local-sw" onClick={() => setKeepLocal((v) => !v)}>
                    <span className="switch__knob" aria-hidden="true" />
                    <span className="sr-only">Local-only mode</span>
                  </button>
                  <label htmlFor="local-sw" className="keeprow__txt">
                    <b>{t('scan.keep', 'Keep it on this device')}</b>
                    <span>{t('intake.keepNote', 'Reads and removes metadata in your browser. No upload, no AI analysis.')}</span>
                  </label>
                </div>

                <div className="intake__go">
                  <button type="submit" className="btn btn--signal btn--lg intake__start" disabled={!slot}>
                    {keepLocal ? t('intake.check', 'Check on this device') : t('intake.start', 'Start scan')}
                  </button>
                  {!keepLocal && <p className="intake__priv">{t('intake.privacy', 'Encrypted upload, link valid 60 s. Originals auto-delete after 24 h.')}</p>}
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {showFrame && (
        <div className={`scanrun${phase === 'error' ? ' is-error' : ''}`}>
          <p className="scanrun__file mono" title={fileName}><bdi>{fileName}</bdi>{fileSize > 0 && <> · {fmtMB(fileSize)}</>}</p>
          {ctx && <p className="scanrun__for mono"><span className="aud">{t('scan.for', 'Scanning for')}: {ctxLabel(ctx)}</span></p>}
          <div className={`scanrun__frame${phase === 'analyze' && !ready ? ' is-analysing' : ''}${busy && phase !== 'analyze' ? ' is-uploading' : ''}`}>
            {preview ? <img src={preview} alt={`Photo ${fileName}`} /> : <div className="scanrun__ph" aria-hidden="true" />}
            {phase === 'analyze' && !ready && <div className="sweep" aria-hidden="true" />}
            <span className="corner corner--tl" /><span className="corner corner--tr" /><span className="corner corner--bl" /><span className="corner corner--br" />
          </div>

          {busy && (
            <div className="scanrun__status">
              <div className="scanrun__row">
                <b>{label}</b>
                <span className="mono scanrun__meta" aria-hidden="true">
                  {phase === 'upload' ? `${progress}%` : phase === 'analyze' && !ready ? fmtSecs(elapsed) : ''}
                </span>
              </div>
              <div className={`bar${phase === 'analyze' && !ready ? ' bar--indet' : ''}`} aria-hidden="true">
                <i style={phase === 'analyze' && !ready ? undefined : { transform: `scaleX(${pct / 100})` }} />
              </div>
              {phase === 'analyze' && !ready && elapsed <= SLOW_MS && (
                <p className="scanrun__quip mono" aria-hidden="true">{quipI === 0 ? t('fix.loadq1', QUIPS[0]) : QUIPS[quipI]}</p>
              )}
              <p className="scanrun__note">
                {phase === 'analyze' && !ready
                  ? (elapsed > SLOW_MS ? t('scan.slow', 'Taking longer than usual. Still working.') : 'Usually 5 to 20 seconds. You get one result when it is finished.')
                  : phase === 'upload' && progress >= 100 ? 'Finishing upload…' : recheckId ? 'Copying the blurred version.' : 'Encrypted upload.'}
              </p>
              <button type="button" className="btn btn--ghost scanrun__cancel" onClick={cancel}>{t('scan.cancel', 'Cancel')}</button>
            </div>
          )}

          {phase === 'error' && err && (
            <div className="scanrun__status scanrun__status--err" role="alert">
              <b>{t('scan.failed', 'Could not finish the scan')}</b>
              <p className="scanrun__note">{err.msg}</p>
              <div className="local__btns">
                {err.retry && <button type="button" className="btn btn--signal" onClick={again}>{t('scan.retry', 'Try again')}</button>}
                {recheckId
                  ? <a className="btn btn--line" href={`#/dossier/${recheckId}`}>Back to the case</a>
                  : <button type="button" className="btn btn--line" onClick={() => { clearSlot(); setPhase('idle'); setErr(null); }}>{t('scan.another', 'Choose another photo')}</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
