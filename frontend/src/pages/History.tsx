import { useLang } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import type { Correlation, ScanSummary, Severity } from '../types';
import { SevTag } from '../components/SevTag';
import { CorrelationView } from '../components/CorrelationView';
import { Stamp } from '../components/CaseBits';
import { AnalystBrief, AudienceTag } from '../components/Intake';
import { ErrorPanel } from './ErrorPanel';
import { CATEGORY_NAMES, caseRef, fmtDate, relTime, sevVar, SEVERITIES } from '../util';
import { listStamp, loadStatus } from '../lib/casefile';
import { getMeta, requestMeta, useMetaVersion } from '../lib/caseMeta';
import '../styles/list.css';

const MIN = 2, MAX = 5;
type Level = 'ALL' | Severity;
type Col = 'date' | 'risk' | 'findings' | 'case' | 'status' | 'device';
interface SortState { key: Col; dir: 'asc' | 'desc' }
type View = 'folders' | 'table';
const VIEW_KEY = 'dyf:cases-view';
const loadView = (): View => { try { return window.localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'folders'; } catch { return 'folders'; } };
const saveView = (v: View) => { try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ } };
const SORT_PRESETS: Record<string, SortState> = { new: { key: 'date', dir: 'desc' }, old: { key: 'date', dir: 'asc' }, risk: { key: 'risk', dir: 'desc' } };

/** List-level info: the summary fields when the API sends them, else whatever the lazy per-case fetch has produced. */
function infoOf(s: ScanSummary) {
  const m = getMeta(s.scanId);
  const meta = m && m !== 'err' ? m : null;
  return { meta, categories: s.categories ?? meta?.categories ?? [], device: s.device !== undefined ? s.device : meta?.device ?? null, hasSummary: s.categories !== undefined };
}
const LEVELS: Level[] = ['ALL', ...SEVERITIES];
const MAX_CHIP_CATS = 2;

export function History() {
  const { t } = useLang();
  const [items, setItems] = useState<ScanSummary[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [cErr, setCErr] = useState<ApiError | null>(null);
  const [result, setResult] = useState<Correlation | null>(null);
  const [resultIds, setResultIds] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [lvl, setLvl] = useState<Level>('ALL');
  const [sort, setSort] = useState<SortState>(SORT_PRESETS.new);
  const [view, setViewState] = useState<View>(loadView);
  const setView = (v: View) => { setViewState(v); saveView(v); };
  const resRef = useRef<HTMLElement>(null);
  useMetaVersion(); // re-render as thumbnails / categories / devices arrive
  useEffect(() => { api.listScans().then((r) => setItems(r.items)).catch((e) => setErr(e as ApiError)); }, []);
  useEffect(() => { if (result) resRef.current?.focus({ preventScroll: false }); }, [result]);
  const searching = q.trim().length > 0;
  // While a search is typed, case info is needed for every analyzed case (not only the ones on screen).
  useEffect(() => { if (searching && items) requestMeta(items.filter((s) => s.status === 'ANALYZED' && s.categories === undefined).map((s) => s.scanId)); }, [searching, items]);
  const statuses = useMemo(() => Object.fromEntries((items ?? []).map((s) => [s.scanId, loadStatus(s.scanId)])), [items]);

  if (err) return <ErrorPanel err={err} title="Case files unavailable" />;
  if (!items) return <FolderSkeleton />;

  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < MAX ? [...s, id] : s));
  const ok = sel.length >= MIN && sel.length <= MAX;

  const needle = q.trim().toLowerCase().replace(/^dyf-?/, '');
  const shown = items
    .filter((s) => (lvl === 'ALL' || s.riskLevel === lvl) && (!needle || haystack(s, statuses[s.scanId]).some((h) => h.includes(needle))))
    .sort((a, b) => {
      const byDate = +new Date(b.createdAt) - +new Date(a.createdAt); // newest first
      let d = 0;
      switch (sort.key) {
        case 'risk': d = (a.riskScore ?? -1) - (b.riskScore ?? -1); break;
        case 'findings': d = a.findingsCount - b.findingsCount; break;
        case 'case': d = caseRef(a.scanId).localeCompare(caseRef(b.scanId)); break;
        case 'status': d = (a.status === 'ANALYZED' ? (statuses[a.scanId] === 'MITIGATED' ? 2 : 1) : 0) - (b.status === 'ANALYZED' ? (statuses[b.scanId] === 'MITIGATED' ? 2 : 1) : 0); break;
        case 'device': d = (infoOf(a).device ?? '').localeCompare(infoOf(b).device ?? ''); break;
        case 'date': d = -byDate; break;
      }
      if (d === 0) return byDate;
      return sort.dir === 'asc' ? d : -d;
    });
  const preset = Object.keys(SORT_PRESETS).find((k) => SORT_PRESETS[k].key === sort.key && SORT_PRESETS[k].dir === sort.dir) ?? 'custom';
  const onHead = (key: Col) => setSort((p) => (p.key === key ? { key, dir: p.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'case' || key === 'device' ? 'asc' : 'desc' }));
  const kpi = computeKpi(items, statuses);
  const filtered = searching || lvl !== 'ALL';
  const clearFilters = () => { setQ(''); setLvl('ALL'); };

  async function correlate() {
    setBusy(true); setCErr(null); setResult(null);
    try { const ids = sel; const r = await api.correlate(ids); setResultIds(ids); setResult(r); } catch (e) { setCErr(e as ApiError); }
    setBusy(false);
  }

  return (
    <div className="history">
      <header className="pagehead pagehead--row">
        <div>
          <h1 className="h1">{t('history.title', 'Case files')}</h1>
          <p className="muted">Every scan you’ve run, filed as a case. Only you can open these. Select 2–5 analyzed scans to see what they reveal together.</p>
        </div>
        <a href="#/scan" className="btn btn--signal">New scan</a>
      </header>
      {items.length > 0 && <Kpis k={kpi} />}
      {items.length === 0 ? (
        <div className="fempty">
          <span className="fempty__ico" aria-hidden="true" />
          <p>No case files yet. Scan a photo to see what it gives away.</p>
          <p className="muted small">Nothing here yet. No scans in this browser. Your first photo is one click away.</p>
          <a href="#/scan" className="btn btn--signal">Scan a photo</a>
        </div>
      ) : (
        <>
          <form className="ftool" role="search" aria-label="Search, filter and sort case files" onSubmit={(e) => e.preventDefault()}>
            <div className="ftool__f ftool__f--grow">
              <label className="ftool__l" htmlFor="f-q">Search</label>
              <input id="f-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Case ref, category or device" autoComplete="off" spellCheck={false} />
            </div>
            <div className="ftool__f">
              <span className="ftool__l" id="f-lvl">Risk level</span>
              <div className="fchips" role="group" aria-labelledby="f-lvl">
                {LEVELS.map((l) => (
                  <button key={l} type="button" className="fchip" aria-pressed={lvl === l} style={{ ['--c' as string]: l === 'ALL' ? 'var(--signal)' : sevVar(l) }} onClick={() => setLvl(l)}>
                    {l === 'ALL' ? 'All' : l.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="ftool__f">
              <label className="ftool__l" htmlFor="f-sort">Sort</label>
              <select id="f-sort" value={preset} onChange={(e) => { const p = SORT_PRESETS[e.target.value]; if (p) setSort(p); }}>
                <option value="new">Newest first</option>
                <option value="old">Oldest first</option>
                <option value="risk">Highest risk first</option>
                {preset === 'custom' && <option value="custom" disabled>Column sort</option>}
              </select>
            </div>
            <div className="ftool__f">
              <span className="ftool__l" id="f-view">View</span>
              <div className="vtoggle" role="group" aria-labelledby="f-view">
                <button type="button" className="vtoggle__b" aria-pressed={view === 'folders'} onClick={() => setView('folders')}>Folders</button>
                <button type="button" className="vtoggle__b" aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
              </div>
            </div>
            <p className="ftool__count muted small" role="status" aria-live="polite">
              Showing {shown.length} of {items.length} case {items.length === 1 ? 'file' : 'files'}
              {filtered && <> · <button type="button" className="btn btn--ghost btn--sm" onClick={clearFilters}>Clear filters</button></>}
            </p>
          </form>

          {shown.length === 0 ? (
            <div className="fempty">
              <span className="fempty__ico" aria-hidden="true" />
              <p>No case files match your search and filters.</p>
              <button type="button" className="btn btn--line" onClick={clearFilters}>Clear filters</button>
            </div>
          ) : view === 'table' ? (
            <CaseTable rows={shown} sel={sel} sort={sort} onHead={onHead} onToggle={toggle} statuses={statuses} />
          ) : (
            <ul className="folders" aria-label="Case files">
              {shown.map((s) => (
                <FolderCard key={s.scanId} s={s} on={sel.includes(s.scanId)} full={!sel.includes(s.scanId) && sel.length >= MAX} onToggle={toggle} status={statuses[s.scanId]} />
              ))}
            </ul>
          )}

          <div className="corrbar" role="region" aria-label="Correlate selected case files">
            <p className="corrbar__txt" role="status" aria-live="polite">
              <b>{sel.length}</b> of {MIN}–{MAX} selected
              <span className="muted small"> {sel.length < MIN ? `· pick ${MIN - sel.length} more to correlate` : sel.length === MAX ? '· maximum reached' : '· ready'}</span>
            </p>
            <div className="corrbar__btns">
              {sel.length > 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSel([]); setResult(null); setCErr(null); }}>Clear</button>}
              <button type="button" className="btn btn--signal" disabled={!ok || busy} aria-busy={busy} onClick={correlate}>{busy ? 'Correlating…' : 'Correlate'}</button>
            </div>
          </div>

          {busy && <p className="loading" role="status">Cross-referencing {sel.length} photos like an attacker would…</p>}
          {cErr && <ErrorPanel err={cErr} title="Correlation failed" hint onDismiss={() => setCErr(null)} />}
          {result && <CorrelationView ref={resRef} data={result} scanIds={resultIds} items={items} />}
        </>
      )}
    </div>
  );
}

function haystack(s: ScanSummary, status: string): string[] {
  const { categories, device } = infoOf(s);
  return [
    caseRef(s.scanId).toLowerCase(), `dyf-${caseRef(s.scanId).toLowerCase()}`, (s.headline ?? '').toLowerCase(), (s.riskLevel ?? '').toLowerCase(), status.toLowerCase(),
    ...categories.flatMap((c) => [c.toLowerCase(), CATEGORY_NAMES[c].toLowerCase()]),
    (device ?? '').toLowerCase(),
  ].filter(Boolean);
}

function FolderCard({ s, on, full, onToggle, status }: { s: ScanSummary; on: boolean; full: boolean; onToggle: (id: string) => void; status: 'OPEN' | 'MITIGATED' }) {
  const can = s.status === 'ANALYZED';
  const ref = useRef<HTMLLIElement>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!can) return; // thumbnails always need the per-case fetch, so this stays even when the summary carries categories
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { requestMeta([s.scanId]); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { requestMeta([s.scanId]); io.disconnect(); } }, { rootMargin: '240px' });
    io.observe(el);
    return () => io.disconnect();
  }, [can, s.scanId]);

  const m = getMeta(s.scanId);
  const { meta, categories } = infoOf(s);
  const id = `pick-${s.scanId}`;
  const ref8 = caseRef(s.scanId);
  const stampText = listStamp(s.riskLevel, !can);
  const tone = s.riskLevel ? s.riskLevel.toLowerCase() : 'none';
  const cats = categories.slice(0, MAX_CHIP_CATS);
  const loading = can && !m;
  return (
    <li ref={ref} className={`caserow folder${on ? ' is-sel' : ''}`} style={{ ['--c' as string]: s.riskLevel ? sevVar(s.riskLevel) : 'var(--muted)' }}>
      <span className="folder__tab" aria-hidden="true">CASE DYF-{ref8}</span>
      <span className="pick folder__pick">
        <input id={id} type="checkbox" className="fixbox" checked={on} disabled={!can || full} onChange={() => onToggle(s.scanId)} />
        <label htmlFor={id} className="sr-only">
          <span>Select case DYF-{ref8} for correlation{!can ? ' (not analyzed, unavailable)' : full ? ' (maximum of 5 reached)' : ''}</span>
        </label>
      </span>
      <a href={`#/dossier/${s.scanId}`} className="case folder__link">
        <span className="folder__head">
          <span className="sr-only">Case DYF-{ref8}. </span>
          <span className="folder__score">{s.riskScore ?? '–'}</span>
          {s.riskScore !== null && <span className="folder__of">/100</span>}
          <span className="grow" />
          <SevTag s={s.riskLevel} small />
        </span>
        <span className="folder__main">
          <span className="folder__print">
            {meta?.thumb && !bad
              ? <img className="folder__img" src={meta.thumb} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} />
              : <span className={`folder__ph${loading ? ' is-load' : ''}`} aria-hidden="true">{loading ? 'DEVELOPING' : 'NO PRINT'}</span>}
            <Stamp text={stampText} tone={tone} />
          </span>
          <span className="folder__info">
            <span className="sr-only">Stamp: {stampText}. </span>
            {s.headline
              ? <AnalystBrief clamp headline={s.headline} model={s.model} context={s.context} />
              : <span className="folder__hl">{can ? 'No headline' : `Status: ${s.status.toLowerCase()}`}</span>}
            <span className="folder__chips">
              {cats.map((c) => <span key={c} className="folder__chip">{CATEGORY_NAMES[c]}</span>)}
            </span>
          </span>
        </span>
        <span className="folder__foot">
          <span className="mono small">{s.findingsCount} {s.findingsCount === 1 ? 'finding' : 'findings'}</span>
          <time className="muted small" dateTime={s.createdAt} title={fmtDate(s.createdAt)}>{relTime(s.createdAt)}</time>
          <span className="grow" />
          <span className={`cstatus cstatus--${can ? status.toLowerCase() : 'none'}`}>{can ? status : s.status}</span>
        </span>
      </a>
    </li>
  );
}

function FolderSkeleton() {
  return (
    <div className="history" role="status" aria-busy="true">
      <span className="sr-only">Pulling case files…</span>
      <header className="pagehead">
        <div className="skel skel--line" style={{ width: 220, height: 36 }} />
      </header>
      <div className="folders folders--skel" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skel skel--folder" />)}
      </div>
    </div>
  );
}


interface Kpi { total: number; analyzed: number; avg: number | null; open: number; mitigated: number; high: number }
function computeKpi(items: ScanSummary[], statuses: Record<string, 'OPEN' | 'MITIGATED'>): Kpi {
  const an = items.filter((s) => s.status === 'ANALYZED');
  const scored = an.filter((s) => s.riskScore !== null);
  const mitigated = an.filter((s) => statuses[s.scanId] === 'MITIGATED').length;
  return {
    total: items.length, analyzed: an.length,
    avg: scored.length ? Math.round(scored.reduce((n, s) => n + (s.riskScore ?? 0), 0) / scored.length) : null,
    open: an.length - mitigated, mitigated,
    high: an.filter((s) => s.riskLevel === 'HIGH' || s.riskLevel === 'CRITICAL').length,
  };
}

function Kpis({ k }: { k: Kpi }) {
  const pct = k.analyzed ? Math.round((k.mitigated / k.analyzed) * 100) : 0;
  const tone = k.avg === null ? 'none' : k.avg >= 75 ? 'critical' : k.avg >= 50 ? 'high' : k.avg >= 25 ? 'medium' : 'low';
  return (
    <section className="kpis" aria-label="Case summary">
      <div className="kpi"><span className="kpi__l">Cases</span><b className="kpi__n">{k.total}</b><span className="kpi__s">{k.analyzed} analyzed</span></div>
      <div className="kpi"><span className="kpi__l">Average risk</span><b className={`kpi__n kpi__n--${tone}`}>{k.avg ?? '–'}{k.avg !== null && <small>/100</small>}</b><span className="kpi__s">{k.high} high or critical</span></div>
      <div className="kpi"><span className="kpi__l">Open</span><b className="kpi__n kpi__n--open">{k.open}</b><span className="kpi__s">need action</span></div>
      <div className="kpi">
        <span className="kpi__l">Mitigated</span><b className="kpi__n kpi__n--done">{k.mitigated}</b>
        <span className="kpi__bar" role="img" aria-label={`${pct} percent of analyzed cases mitigated`}><i style={{ width: `${pct}%` }} /></span>
      </div>
    </section>
  );
}

const COLS: { key: Col | null; label: string; cls?: string }[] = [
  { key: 'case', label: 'Case' }, { key: 'risk', label: 'Risk' }, { key: 'findings', label: 'Findings', cls: 'ctable__num' },
  { key: null, label: 'Categories' }, { key: 'device', label: 'Device' }, { key: 'status', label: 'Status' }, { key: 'date', label: 'Created' },
];

function CaseTable({ rows, sel, sort, onHead, onToggle, statuses }: {
  rows: ScanSummary[]; sel: string[]; sort: SortState; onHead: (c: Col) => void; onToggle: (id: string) => void; statuses: Record<string, 'OPEN' | 'MITIGATED'>;
}) {
  const { t } = useLang();
  // Rows without summary categories/device fall back to the lazy per-case fetch (analyzed cases only, a few at a time).
  useEffect(() => { requestMeta(rows.filter((s) => s.status === 'ANALYZED' && s.categories === undefined).map((s) => s.scanId)); }, [rows]);
  return (
    <div className="ctable__wrap" role="region" aria-label="Case files table" tabIndex={0}>
      <table className="ctable">
        <caption className="sr-only">Case files. Column headers are buttons that sort the table.</caption>
        <thead>
          <tr>
            <th scope="col" className="ctable__pick"><span className="sr-only">Select for correlation</span></th>
            {COLS.map((c) => (
              <th key={c.label} scope="col" className={c.cls} aria-sort={c.key && sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {c.key ? (
                  <button type="button" className="ctable__sort" onClick={() => onHead(c.key as Col)}>
                    {c.label}<i aria-hidden="true">{sort.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</i>
                  </button>
                ) : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const can = s.status === 'ANALYZED';
            const on = sel.includes(s.scanId);
            const full = !on && sel.length >= MAX;
            const { categories, device } = infoOf(s);
            const ref8 = caseRef(s.scanId);
            const st = statuses[s.scanId];
            const id = `tpick-${s.scanId}`;
            return (
              <tr key={s.scanId} className={on ? 'is-sel' : undefined} style={{ ['--c' as string]: s.riskLevel ? sevVar(s.riskLevel) : 'var(--muted)' }}>
                <td className="ctable__pick">
                  <input id={id} type="checkbox" className="fixbox" checked={on} disabled={!can || full} onChange={() => onToggle(s.scanId)} />
                  <label htmlFor={id} className="sr-only">Select case DYF-{ref8} for correlation{!can ? ' (not analyzed, unavailable)' : full ? ' (maximum of 5 reached)' : ''}</label>
                </td>
                <th scope="row" className="ctable__case"><a href={`#/dossier/${s.scanId}`} title={s.headline ?? undefined}>DYF-{ref8}</a><span className="ctable__hl brief__tbl">{s.headline && <span className="brief__k">{t('brief.title', 'ANALYST BRIEF')}</span>}<span className="ctable__hlt">{s.headline ?? (can ? 'No headline' : `Status: ${s.status.toLowerCase()}`)}</span><AudienceTag context={s.context} /></span></th>
                <td className="ctable__risk"><span className="mono">{s.riskScore ?? '–'}</span><SevTag s={s.riskLevel} small /></td>
                <td className="ctable__num mono">{s.findingsCount}</td>
                <td className="ctable__cats">{categories.length ? categories.slice(0, 3).map((c) => <span key={c} className="folder__chip">{CATEGORY_NAMES[c]}</span>) : <span className="muted">–</span>}{categories.length > 3 && <span className="muted small"> +{categories.length - 3}</span>}</td>
                <td className="ctable__dev">{device ?? <span className="muted">–</span>}</td>
                <td><span className={`cstatus cstatus--${can ? st.toLowerCase() : 'none'}`}>{can ? st : s.status}</span></td>
                <td className="ctable__date"><time dateTime={s.createdAt} title={fmtDate(s.createdAt)}>{relTime(s.createdAt)}</time></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
