import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError } from '../api';
import type { Finding, Scan, ShareLink } from '../types';
import { EvidenceImage } from '../components/EvidenceImage';
import { RiskGauge } from '../components/RiskGauge';
import { CompareSlider } from '../components/CompareSlider';
import { ErrorPanel } from './ErrorPanel';
import { GpsMap } from '../components/GpsMap';
import { GeoClues } from '../components/GeoClues';
import { AskAnalyst } from '../components/AskAnalyst';
import { AnalystBrief } from '../components/Intake';
import { FixItPanel } from '../components/FixItPanel';
import { KeepCard, RecheckBox, RecheckLine } from '../components/RecheckKeep';
import { CoveragePanel } from '../components/CoveragePanel';
import { useLang } from '../lib/i18n';
import { SourceChips } from '../components/SourceChips';
import { Redact, RedactBlock, SENSITIVE_CATEGORIES } from '../components/CaseBits';
import { buildExhibits, exhibitRefs, refsText, useCaseStatus } from '../lib/casefile';
import { MOCK } from '../env';
import { RETENTION } from '../lib/retention';
import { clearReveal, peekReveal } from '../lib/motion';
import '../styles/dossier.css';

const RevealOverlay = lazy(() => import('../components/ScanSequence').then((m) => ({ default: m.RevealOverlay })));
const AttackerTerminal = lazy(() => import('../components/AttackerTerminal').then((m) => ({ default: m.AttackerTerminal })));
const BurnFx = lazy(() => import('../components/BurnFx'));
const CaseTimeline = lazy(() => import('../components/CaseExtras').then((m) => ({ default: m.CaseTimeline })));
const ProfileCard = lazy(() => import('../components/CaseExtras').then((m) => ({ default: m.ProfileCard })));
const CaseNotes = lazy(() => import('../components/CaseExtras').then((m) => ({ default: m.CaseNotes })));
import { CATEGORY_NAMES, caseRef, fmtCoord, fmtDate, sevRank, sevVar, SEVERITIES, useReducedMotion } from '../util';

type TabId = 'findings' | 'fix' | 'where' | 'ask';
const TAB_ORDER: TabId[] = ['findings', 'fix', 'where', 'ask'];

export function Dossier({ scanId }: { scanId: string }) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const { t } = useLang();
  const [hudEl, setHudEl] = useState<HTMLDivElement | null>(null);
  // Cinematic reveal: plays on the first open right after an analysis (hand-off from the scan page) and on demand.
  const [reveal, setReveal] = useState(() => !reduce && peekReveal(scanId));
  const [lit, setLit] = useState<Set<string> | null>(null);
  const [burning, setBurning] = useState(false);
  const [masked, setMasked] = useState(false); // it is the owner's own photo, so values show by default; they can hide them (screen sharing, shoulder surfing)
  const revealed = !masked;
  const [status, setStatus] = useCaseStatus(scanId);
  const [tab, setTab] = useState<TabId>('findings');
  const [seen, setSeen] = useState<Set<TabId>>(() => new Set<TabId>(['findings']));
  const tabsRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const endReveal = useCallback(() => { clearReveal(); setReveal(false); setLit(null); }, []);
  const playBurn = useCallback(() => {
    if (reduce) return Promise.resolve();
    setBurning(true);
    return new Promise<void>((r) => window.setTimeout(r, 2000));
  }, [reduce]);

  const load = useCallback(() => {
    setErr(null);
    api.getScan(scanId).then((s) => setScan({ ...s })).catch((e) => setErr(e as ApiError));
  }, [scanId]);
  useEffect(load, [load]);
  const sorted = useMemo(() => (scan ? [...scan.findings].sort((a, b) => sevRank(b.severity) - sevRank(a.severity)) : []), [scan]);
  const exhibits = useMemo(() => buildExhibits(sorted), [sorted]);
  const refs = useMemo(() => scan?.attackerView?.inferences.map((inf) => refsText(exhibitRefs(inf.findingIds, exhibits))), [scan, exhibits]);
  useEffect(() => { if (scan && !scan.originalAvailable) setBurning(false); }, [scan]);
  useEffect(() => { if (scan && reveal && !(scan.urls.original && scan.findings.some((f) => f.box))) endReveal(); }, [scan, reveal, endReveal]);

  // Sticky tab row sits under the (sticky) site header: publish its height as a CSS variable.
  useEffect(() => {
    const set = () => { const h = document.querySelector<HTMLElement>('.hdr')?.offsetHeight ?? 0; root.current?.style.setProperty('--hdr-h', `${h}px`); };
    set();
    window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  }, [scan]);

  const pick = useCallback((id: TabId, focus = false) => {
    setTab(id);
    setSeen((s) => (s.has(id) ? s : new Set(s).add(id)));
    if (focus) window.requestAnimationFrame(() => document.getElementById(`tab-${id}`)?.focus());
  }, []);
  const goFix = useCallback(() => {
    pick('fix');
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      tabsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      document.getElementById('tab-fix')?.focus({ preventScroll: true });
    }));
  }, [pick, reduce]);
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const rtl = document.documentElement.dir === 'rtl';
    const i = TAB_ORDER.indexOf(tab);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + (rtl ? -1 : 1) + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') n = (i + (rtl ? 1 : -1) + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TAB_ORDER.length - 1;
    if (n >= 0) { e.preventDefault(); pick(TAB_ORDER[n], true); }
  };

  if (err) return <ErrorPanel err={err} title="Case file unavailable" />;
  if (!scan) return <DossierSkeleton />;

  const av = scan.attackerView;
  const aspect = scan.image ? scan.image.width / scan.image.height : undefined;
  const findings = sorted;
  const level = av?.riskLevel ?? null;
  const ref8 = caseRef(scan.scanId);
  const canReveal = !!scan.urls.original && scan.findings.some((f) => f.box);
  const fxSafe = MOCK && /fx=safe/.test(window.location.hash);
  const boxedCount = findings.filter((f) => f.box).length;
  const nFind = scan.findings.length;
  const sevWord: Record<string, string> = { CRITICAL: t('sev.critical', 'critical'), HIGH: t('sev.high', 'high'), MEDIUM: t('sev.medium', 'medium'), LOW: t('sev.low', 'low') };
  const counts = [...SEVERITIES].reverse().map((sv) => [sv, scan.findings.filter((f) => f.severity === sv).length] as const).filter(([, n]) => n > 0);
  const hasWhere = !!(scan.metadata.gps || av?.geoClues?.length || av?.timeOfDay);
  const tabLabel: Record<TabId, string> = {
    findings: t('tab.findings', 'Findings'), fix: t('tab.fix', 'Fix it'), where: t('tab.where', 'Location and details'), ask: t('tab.ask', 'Ask the analyst'),
  };
  const fixed = status === 'MITIGATED';

  return (
    <article className="dossier" ref={root}>
      <header className="dhead">
        <div className="dhead__id">
          <h1 className="dhead__t">{t('dossier.title', 'Case file')} <span className="mono">DYF-{ref8}</span></h1>
          <p className="dhead__sub"><time dateTime={scan.createdAt}>{fmtDate(scan.createdAt)}</time> · {nFind} {nFind === 1 ? t('dossier.nFinding', 'finding') : t('dossier.nFindings', 'findings')}</p>
        </div>
        <p className="dstatus">
          <span>{t('dossier.status', 'Status')}: <b>{fixed ? t('dossier.fixed', 'Fixed') : t('dossier.open', 'Open')}</b></span>
          <button type="button" className="linkbtn" title={t('dossier.statusNote', 'Case status is kept in this browser only')} onClick={() => setStatus(fixed ? 'OPEN' : 'MITIGATED')}>
            {fixed ? t('dossier.reopen', 'Reopen') : t('dossier.markDone', 'Mark as fixed')}
          </button>
          <span className="sr-only" role="status">Status: {fixed ? 'Fixed' : 'Open'}</span>
        </p>
      </header>
      {av && <p className="sr-only" role="status">Analysis loaded. Risk {av.riskScore} out of 100, {av.riskLevel}. {scan.findings.length} findings.</p>}

      {scan.status === 'FAILED' && (
        <div className="alert" role="alert"><b>Analysis failed</b><span>The pipeline could not finish this scan. Try uploading the photo again.</span></div>
      )}

      <section className="hero2" aria-label="Summary">
        <div className="hero2__img" style={aspect ? { ['--ar' as string]: aspect } : undefined}>
          <EvidenceImage src={scan.urls.original ?? scan.urls.safe} alt={`Your uploaded photo with ${boxedCount} detected exposures outlined`}
            findings={scan.urls.original ? findings : []} activeId={active} onActive={setActive} aspect={aspect} exhibits={exhibits} fx={burning ? 'burn' : reveal && canReveal ? 'reveal' : null}>
            {reveal && canReveal && (
              <Suspense fallback={null}>
                <RevealOverlay findings={findings} safeUrl={scan.urls.safe} crossfade={!MOCK || fxSafe} onLit={setLit} onDone={endReveal} hudHost={hudEl} />
              </Suspense>
            )}
            {burning && scan.urls.original && <Suspense fallback={null}><BurnFx src={scan.urls.original} /></Suspense>}
          </EvidenceImage>
          {reveal && canReveal && <div ref={setHudEl} className="seq-hud" />}
          <div className="hero2__tools">
            <SourceChips findings={scan.findings} lit={reveal && canReveal ? lit : null} />
            {canReveal && !reduce && (
              reveal
                ? <button type="button" className="linkbtn" onClick={endReveal}>{t('dossier.skip', 'Skip animation')}</button>
                : <button type="button" className="linkbtn" disabled={burning} onClick={() => setReveal(true)}>{t('dossier.replay', 'Replay scan')}</button>
            )}
          </div>
          {!scan.originalAvailable && <p className="dmeta">Original burned. Showing the safe copy.</p>}
        </div>

        <div className="vcard" style={{ ['--c' as string]: level ? sevVar(level) : 'var(--fg-4)' }}>
          {av && (
            <div className="vcard__top">
              <RiskGauge score={av.riskScore} level={av.riskLevel} size={132} hold={reveal && canReveal} quiet />
              <div className="vcard__txt">
                <AnalystBrief as="div" quiet headline={av.headline} model={av.model} context={scan.context} note={av.contextNote} />
              </div>
            </div>
          )}
          <p className="vcard__counts" aria-label="Findings by severity">
            {counts.length ? counts.map(([sv, n]) => `${n} ${sevWord[sv]}`).join(' · ') : t('dossier.none', 'No findings')}
            {av?.model && <span className="vcard__model"> · {t('dossier.by', 'analysed by')} {av.model}</span>}
          </p>
          <RecheckLine scan={scan} />
          <div className="vcard__acts">
            <button type="button" className="btn btn--signal" onClick={goFix}>{t('dossier.safeCopy', 'Get the safe copy')}</button>
            <a href={`#/dossier/${scan.scanId}/report`} className="btn btn--ghost">{t('dossier.report', 'Printable report')}</a>
          </div>
          <p className="vcard__links">
            <button type="button" className="linkbtn" aria-pressed={masked} onClick={() => setMasked((v) => !v)}>
              {masked && <span aria-hidden="true">✓ </span>}{t('dossier.hide', 'Hide sensitive values')}
            </button>
            <a href="#/scan" className="linkbtn">{t('dossier.another', 'Scan another photo')}</a>
          </p>
        </div>
      </section>

      <div className="dtabs" ref={tabsRef} role="tablist" aria-label="Case file sections">
        {TAB_ORDER.map((id) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} className="dtab" aria-selected={tab === id} aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1} onClick={() => pick(id)} onKeyDown={onTabKey}>
            {tabLabel[id]}
          </button>
        ))}
      </div>

      <div id="panel-findings" role="tabpanel" aria-labelledby="tab-findings" className="dpanel" hidden={tab !== 'findings'}>
        {seen.has('findings') && (
          <>
            <section className="dsec" aria-labelledby="find-h">
              <h2 id="find-h" className="dh2">{t('dossier.findings', 'Findings')}</h2>
              <FindingList findings={findings} exhibits={exhibits} active={active} setActive={setActive} revealed={revealed} />
            </section>
            {av?.inferences.length ? (
              <details className="ddet dsec" open>
                <summary><h2 className="dh2">{t('dossier.attacker', 'What an attacker would conclude')}</h2></summary>
                <div className="ddet__body">
                  <Suspense fallback={<div className="skel skel--term" role="status"><span className="sr-only">Opening attacker view…</span></div>}>
                    <AttackerTerminal caseRef={ref8} headline={av.headline} level={av.riskLevel} inferences={av.inferences} hold={reveal && canReveal} refs={refs} />
                  </Suspense>
                  <details className="ddet ddet--sub">
                    <summary><h3 className="dh3">{t('dossier.stranger', 'What a stranger could infer about you')}</h3></summary>
                    <div className="ddet__body">
                      <Suspense fallback={<div className="skel skel--card" role="status"><span className="sr-only">Loading subject profile…</span></div>}>
                        <ProfileCard scan={scan} />
                      </Suspense>
                    </div>
                  </details>
                </div>
              </details>
            ) : null}
          </>
        )}
      </div>

      <div id="panel-fix" role="tabpanel" aria-labelledby="tab-fix" className="dpanel" hidden={tab !== 'fix'}>
        {seen.has('fix') && (
          <>
            {scan.fixIt && scan.fixIt.length > 0 && (
              <div className="dsec"><FixItPanel scanId={scan.scanId} items={scan.fixIt} status={status} caseRef={ref8} onAllDone={(all) => setStatus(all ? 'MITIGATED' : 'OPEN')} /></div>
            )}
            <section className="dsec" aria-labelledby="cmp-h">
              <h2 id="cmp-h" className="dh2">{t('dossier.compare', 'Before and after')}</h2>
              <div className="cmp"><CompareSlider before={scan.urls.original} after={scan.urls.safe} aspect={aspect} /></div>
              <p className="dmeta">Drag to compare. {scan.safe.blurredCount} regions blurred, metadata stripped.</p>
            </section>
            <section className="dsec" aria-labelledby="act-h">
              <h2 id="act-h" className="dh2">{t('dossier.use', 'Use the safe copy')}</h2>
              <div className="acts">
                <ShareBox scanId={scan.scanId} available={scan.safe.available} />
                <BurnBox scanId={scan.scanId} available={scan.originalAvailable} onBurned={load} playFx={playBurn} cancelFx={() => setBurning(false)} />
              </div>
              <p className="dmeta">The safe link shows the blurred, metadata-free image and stops working after {RETENTION.shareLinkMinutes} minutes. Burning deletes the unedited upload now; the safe copy and this report stay.</p>
            </section>
            <div className="dsec"><RecheckBox scan={scan} /></div>
            <KeepCard scan={scan} />
          </>
        )}
      </div>

      <div id="panel-where" role="tabpanel" aria-labelledby="tab-where" className="dpanel" hidden={tab !== 'where'}>
        {seen.has('where') && (
          <>
            {hasWhere && (
              <section className="dsec" aria-labelledby="where-h">
                <h2 id="where-h" className="dh2">{t('dossier.where', 'Where this photo places you')}</h2>
                {scan.metadata.gps && <GpsMap height={240} pins={[{ lat: scan.metadata.gps.lat, lon: scan.metadata.gps.lon }]} caption="GPS from the photo’s EXIF, visible only to you" />}
                {(av?.geoClues?.length || av?.timeOfDay) ? <GeoClues clues={av?.geoClues ?? []} timeOfDay={av?.timeOfDay} /> : null}
              </section>
            )}
            {scan.status === 'ANALYZED' && (
              <details className="ddet dsec">
                <summary><h2 className="dh2">{t('dossier.how', 'How we scanned')}</h2></summary>
                <div className="ddet__body">
                  <CoveragePanel scan={scan} />
                  <Suspense fallback={<div className="skel skel--card" role="status"><span className="sr-only">Loading case timeline…</span></div>}>
                    <CaseTimeline scan={scan} />
                  </Suspense>
                </div>
              </details>
            )}
            <section className="dsec" aria-labelledby="meta-h">
              <MetadataPanel scan={scan} revealed={revealed} />
            </section>
            <details className="ddet dsec">
              <summary><h2 className="dh2">{t('dossier.notes', 'Private notes')}</h2></summary>
              <div className="ddet__body">
                <Suspense fallback={<div className="skel skel--card" />}>
                  <CaseNotes scanId={scan.scanId} />
                </Suspense>
              </div>
            </details>
          </>
        )}
      </div>

      <div id="panel-ask" role="tabpanel" aria-labelledby="tab-ask" className="dpanel" hidden={tab !== 'ask'}>
        {seen.has('ask') && <section className="dsec"><AskAnalyst scan={scan} caseRef={ref8} /></section>}
      </div>
    </article>
  );
}

/** Compact finding rows: dot, label and one safe line; the row opens to the detail. Hover or focus outlines the box on the photo. */
function FindingList({ findings, exhibits, active, setActive, revealed }: {
  findings: Finding[]; exhibits: Record<string, string>; active: string | null; setActive: (id: string | null) => void; revealed: boolean;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <ul className="flist">
      {findings.map((f) => {
        const on = open.has(f.id);
        const sensitive = SENSITIVE_CATEGORIES.has(f.category) || (f.source === 'METADATA' && f.category === 'LOCATION');
        return (
          <li key={f.id} className={`fitem${active === f.id ? ' is-on' : ''}`} style={{ ['--c' as string]: sevVar(f.severity) }}
            onMouseEnter={() => f.box && setActive(f.id)} onMouseLeave={() => setActive(null)}>
            <button type="button" className="frow" aria-expanded={on} aria-controls={`fd-${f.id}`}
              onClick={() => toggle(f.id)} onFocus={() => f.box && setActive(f.id)} onBlur={() => setActive(null)}>
              <i className="sdot" aria-hidden="true" />
              <span className="frow__txt">
                <b>{f.label}</b>
                <span className="frow__sub">{CATEGORY_NAMES[f.category]} · <span className="frow__sev">{sevName(f.severity)}</span></span>
              </span>
              <span className="frow__ex" title={`Exhibit ${exhibits[f.id]}`} aria-hidden="true">{exhibits[f.id]}</span>
              <i className="chev" aria-hidden="true" />
            </button>
            {on && (
              <div className="fbody" id={`fd-${f.id}`}>
                <p className="fbody__detail">
                  {sensitive ? <RedactBlock text={f.detail} show={revealed} what={`${f.label} details`} /> : f.detail}
                </p>
                <p className="fbody__meta">
                  {Math.round(f.confidence)}% {t('dossier.confidence', 'confidence')} · {f.source.toLowerCase()} · {f.box ? 'on the image' : 'in the file metadata'}
                  {f.blurred && ' · blurred in the safe copy'}
                </p>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
const sevName = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function MetadataPanel({ scan, revealed }: { scan: Scan; revealed: boolean }) {
  const { t } = useLang();
  const m = scan.metadata;
  const gpsRow = m.gps ? `${fmtCoord(m.gps.lat, 'N', 'S')}, ${fmtCoord(m.gps.lon, 'E', 'W')}` : 'none found';
  return (
    <div className="meta">
      <h2 id="meta-h" className="dh2">{t('dossier.meta', 'File metadata')}</h2>
      <dl className="meta__dl">
        <div><dt>GPS</dt><dd className="mono">{m.gps ? <Redact text={gpsRow} show={revealed} what="GPS coordinates" /> : gpsRow}</dd></div>
        <div><dt>Device</dt><dd>{m.device ? <Redact text={m.device} show={revealed} what="device model" /> : 'not recorded'}</dd></div>
        <div><dt>Taken</dt><dd>{m.takenAt ? fmtDate(m.takenAt) : 'not recorded'}</dd></div>
        <div><dt>EXIF block</dt><dd>{m.hadExif ? 'present in the original' : 'absent'}</dd></div>
      </dl>
      {scan.safe.available && (m.hadExif || m.gps) && (
        <p className="meta__ok"><span aria-hidden="true">✓ </span>{m.gps ? 'GPS stripped' : 'Metadata stripped'}. The safe copy carries no EXIF.</p>
      )}
    </div>
  );
}

function ShareBox({ scanId, available }: { scanId: string; available: boolean }) {
  const { t } = useLang();
  const [link, setLink] = useState<ShareLink | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!link) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [link]);

  const left = link ? Math.max(0, Math.floor((new Date(link.expiresAt).getTime() - now) / 1000)) : 0;
  const expired = !!link && left === 0;

  async function get() {
    setBusy(true); setErr(null); setCopied(false);
    try { const l = await api.share(scanId); setLink(l); setNow(Date.now()); } catch (e) { setErr(e as ApiError); }
    setBusy(false);
  }
  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <div className="share">
      {link && !expired ? (
        <>
          <div className="share__link">
            <input readOnly value={link.url} aria-label="Safe share link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="share__timer" aria-live="off" style={{ ['--p' as string]: `${(left / 600) * 100}%` }}>
            <span className="mono">expires in {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</span>
            <i />
          </p>
        </>
      ) : (
        <button type="button" className="btn btn--signal" disabled={!available || busy} onClick={get}>
          {busy ? 'Signing link…' : expired ? 'Link expired, get a new one' : t('dossier.share', 'Get safe link')}
        </button>
      )}
      {err && <p className="alert small" role="alert"><b>HTTP {err.status}</b><span>{err.message}</span></p>}
    </div>
  );
}

function BurnBox({ scanId, available, onBurned, playFx, cancelFx }: { scanId: string; available: boolean; onBurned: () => void; playFx: () => Promise<void>; cancelFx: () => void }) {
  const { t } = useLang();
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (available) void import('../components/BurnFx'); }, [available]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);

  async function burn() {
    setBusy(true); setErr(null);
    dlg.current?.close();       // existing confirmation has been given: play the shred effect first,
    await playFx();             // then (and only then) run the unchanged delete-original call.
    try { await api.burnOriginal(scanId); onBurned(); } catch (e) { setErr(e as ApiError); cancelFx(); dlg.current?.showModal(); }
    setBusy(false);
  }

  return (
    <div className="burn">
      {available ? (
        <button type="button" className="burnbtn" onClick={() => dlg.current?.showModal()}>{t('dossier.burn', 'Burn original')}</button>
      ) : (
        <p className="burned">Original destroyed. Only the safe copy exists.</p>
      )}
      <dialog ref={dlg} className="dlg" aria-labelledby="burn-h">
        <h2 id="burn-h" className="h3">Burn the original photo?</h2>
        <p>This permanently deletes the unedited image from S3. It can’t be recovered — you’ll only have the safe copy.</p>
        {err && <p className="alert small" role="alert"><b>HTTP {err.status}</b><span>{err.message}</span></p>}
        <div className="dlg__btns">
          <button type="button" className="btn btn--ghost" onClick={() => dlg.current?.close()} autoFocus>Keep it</button>
          <button type="button" className="btn btn--danger" onClick={burn} disabled={busy}>{busy ? 'Burning…' : 'Burn original'}</button>
        </div>
      </dialog>
    </div>
  );
}

function DossierSkeleton() {
  return (
    <div className="dossier" role="status" aria-busy="true">
      <span className="sr-only">Opening case file…</span>
      <div className="skel skel--line" style={{ width: '38%', height: 34 }} />
      <div className="hero2">
        <div className="skel skel--img" />
        <div className="skel skel--card" />
      </div>
    </div>
  );
}
