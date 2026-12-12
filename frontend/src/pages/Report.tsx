import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { Scan } from '../types';
import { RiskGauge } from '../components/RiskGauge';
import { ErrorPanel } from './ErrorPanel';
import { loadChecked, fixProgress } from '../lib/fixit';
import '../styles/report.css';
import { buildExhibits, classify, exhibitRefs, loadNotes, loadStatus, refsText } from '../lib/casefile';
import { CATEGORY_NAMES, caseRef, fmtCoordPair, fmtDate, sevRank, SEVERITIES } from '../util';
import type { ReactNode } from 'react';

/** Printable exposure report: light "paper" on screen and in print. Save as PDF = window.print(). */
export default function Report({ scanId }: { scanId: string }) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [withGps, setWithGps] = useState(false);
  const [withNotes, setWithNotes] = useState(false); // case notes stay out of the report unless the user opts in

  useEffect(() => { api.getScan(scanId).then(setScan).catch((e) => setErr(e as ApiError)); }, [scanId]);
  useEffect(() => {
    const prev = document.title;
    document.title = `DYF-${caseRef(scanId)} exposure report · Doxx Yourself First`;
    return () => { document.title = prev; };
  }, [scanId]);

  if (err) return <ErrorPanel err={err} title="Report unavailable" />;
  if (!scan) return <div className="loading">Compiling report…</div>;

  const av = scan.attackerView;
  const findings = [...scan.findings].sort((a, b) => sevRank(b.severity) - sevRank(a.severity));
  const checked = loadChecked(scan.scanId);
  const prog = scan.fixIt ? fixProgress(scan.fixIt, checked) : null;
  const img = scan.urls.safe;
  const m = scan.metadata;
  const exhibits = buildExhibits(findings);
  const notes = loadNotes(scan.scanId);
  const status = loadStatus(scan.scanId);
  const ref = `DYF-${caseRef(scan.scanId)}`;
  const cls = av ? classify(av.riskLevel) : 'UNRATED';
  const tone = av ? av.riskLevel.toLowerCase() : 'none';
  const generated = fmtDate(new Date().toISOString());
  const counts = SEVERITIES.map((sv) => [sv, scan.findings.filter((f) => f.severity === sv).length] as const).reverse();
  const lastExh = findings.length ? exhibits[findings[findings.length - 1].id] : '';

  // One list drives both the contents block on the cover and the numbered headings, so they can never disagree.
  const secs = [
    { key: 'ev', title: 'Evidence (safe copy)', show: true },
    { key: 'meta', title: 'File metadata found in the original', show: true },
    { key: 'reg', title: 'Exhibit register', show: true },
    { key: 'inf', title: 'What an attacker would conclude', show: !!av && av.inferences.length > 0 },
    { key: 'geo', title: 'Geo clues', show: !!av?.geoClues?.length },
    { key: 'fix', title: 'Fix-it checklist', show: !!scan.fixIt?.length && !!prog },
    { key: 'adv', title: 'Before you post', show: !!av?.advice.length },
    { key: 'notes', title: 'Case notes', show: withNotes && !!notes },
  ].filter((x) => x.show).map((x, i) => ({ ...x, no: i + 1 }));
  const no = (k: string) => secs.find((x) => x.key === k)?.no;
  const h = (k: string, children: ReactNode) => <h2 id={`rpt-${k}`}><span className="rpt__no">{no(k)}</span>{children}</h2>;

  return (
    <div className="rpt-wrap">
      <div className="rpt-bar">
        <a href={`#/dossier/${scan.scanId}`} className="btn btn--ghost btn--sm">← Back to case file</a>
        <label className="rpt-toggle">
          <input type="checkbox" checked={withGps} onChange={(e) => setWithGps(e.target.checked)} disabled={!m.gps} />
          <span>Include exact GPS coordinates{!m.gps ? ' (none in this photo)' : ''}</span>
        </label>
        <label className="rpt-toggle">
          <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} disabled={!notes} />
          <span>Include case notes{!notes ? ' (none written)' : ''}</span>
        </label>
        <button type="button" className="btn btn--signal" onClick={() => window.print()}>Save as PDF</button>
      </div>

      <article className={`rpt rpt--${tone}`} aria-label={`Exposure report ${ref}`}>
        <section className="rpt__cover" aria-label="Cover page">
          <div className="rpt__band">
            <p className="rpt__brand">Doxx Yourself First</p>
            <p className="rpt__cls"><span className="sr-only">Classification: </span>{cls}</p>
          </div>
          <div className="rpt__titleblock">
            <p className="rpt__kick">Exposure assessment</p>
            <h1 className="rpt__title">Photo exposure report</h1>
            <p className="rpt__case mono">Case {ref}</p>
          </div>
          <dl className="rpt__ctl">
            <div><dt>Case no.</dt><dd>{ref}</dd></div>
            <div><dt>Report date</dt><dd>{generated}</dd></div>
            <div><dt>Scan opened</dt><dd>{fmtDate(scan.createdAt)}</dd></div>
            <div><dt>Subject</dt><dd>Photo owner, unnamed</dd></div>
            <div><dt>Classification</dt><dd>{cls}</dd></div>
            <div><dt>Case status</dt><dd>{status}</dd></div>
            <div><dt>Exhibits</dt><dd>{findings.length ? `${findings.length} (A${findings.length > 1 ? `–${lastExh}` : ''})` : 'none'}</dd></div>
            <div><dt>Analysed by</dt><dd>{av?.model ?? 'automated pipeline'}</dd></div>
          </dl>
          <section className="rpt__sum" aria-label="Executive summary">
            {av ? (
              <>
                <RiskGauge score={av.riskScore} level={av.riskLevel} size={190} animate={false} />
                <div className="rpt__sumtxt">
                  <p className="rpt__lvl">Risk level: <b>{av.riskLevel}</b></p>
                  <p className="rpt__headline">{av.headline}</p>
                  <p className="rpt__small">{scan.findings.length} findings · {scan.safe.blurredCount} regions blurred in the safe copy{av.timeOfDay ? ` · time of day: ${av.timeOfDay}` : ''}</p>
                  <ul className="rpt__counts" aria-label="Findings by severity">
                    {counts.map(([sv, n]) => <li key={sv}><span className={`rpt__sev rpt__sev--${sv.toLowerCase()}`}>{sv}</span> <b>{n}</b></li>)}
                  </ul>
                </div>
              </>
            ) : <p>No attacker profile was produced for this scan.</p>}
          </section>
          <nav className="rpt__toc" aria-label="Contents">
            <h2 className="rpt__tochead">Contents</h2>
            <ol>{secs.map((x) => <li key={x.key}><a href={`#rpt-${x.key}`} onClick={(e) => { e.preventDefault(); document.getElementById(`rpt-${x.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><span className="rpt__no">{x.no}</span>{x.title}</a></li>)}</ol>
          </nav>
          <p className="rpt__disc">Automated analysis can miss things; treat this report as a checklist, not a guarantee. It was produced from one photo and contains personal exposure information: share it only with people you trust.</p>
        </section>

        <table className="rpt__flow" role="presentation">
          <thead><tr><td><div className="rpt__run rpt__run--h"><span>Doxx Yourself First · Photo exposure report</span><span className="mono">{ref} · {cls}</span></div></td></tr></thead>
          <tfoot><tr><td><div className="rpt__run rpt__run--f"><span>Confidential: contains personal exposure analysis</span><span className="mono">{ref} · {generated}</span></div></td></tr></tfoot>
          <tbody><tr><td>
            <section className="rpt__sec rpt__sec--keep" aria-labelledby="rpt-ev">
              {h('ev', 'Evidence (safe copy)')}
              {img ? <img className="rpt__img" src={img} alt={`Safe copy of the analysed photo with ${scan.safe.blurredCount} sensitive regions blurred and metadata removed`} /> : <p>The safe copy is not available.</p>}
              <p className="rpt__small">The original is not reproduced here. Sensitive regions are blurred and all metadata is removed.{findings.length ? ` Findings are lettered Exhibit A to ${lastExh} (see section ${no('reg')}).` : ''}</p>
            </section>

            <section className="rpt__sec rpt__sec--keep" aria-labelledby="rpt-meta">
              {h('meta', 'File metadata found in the original')}
              <table className="rpt__tbl">
                <tbody>
                  <tr><th scope="row">GPS</th><td>{m.gps ? (withGps ? fmtCoordPair(m.gps.lat, m.gps.lon) : 'Present — coordinates withheld from this report') : 'None'}</td></tr>
                  <tr><th scope="row">Device</th><td>{m.device ?? 'Not recorded'}</td></tr>
                  <tr><th scope="row">Taken</th><td>{m.takenAt ? fmtDate(m.takenAt) : 'Not recorded'}</td></tr>
                  <tr><th scope="row">EXIF block</th><td>{m.hadExif ? 'Present in original, stripped from safe copy' : 'Absent'}</td></tr>
                </tbody>
              </table>
            </section>

            <section className="rpt__sec" aria-labelledby="rpt-reg">
              {h('reg', 'Exhibit register')}
              <table className="rpt__tbl rpt__tbl--f">
                <thead><tr><th scope="col"><abbr title="Exhibit">Exh.</abbr></th><th scope="col">Finding</th><th scope="col">Category</th><th scope="col">Severity</th><th scope="col">Conf.</th><th scope="col">Source</th></tr></thead>
                <tbody>
                  {findings.map((f) => (
                    <tr key={f.id} className={`rpt__row rpt__row--${f.severity.toLowerCase()}`}>
                      <td><span className="rpt__exh">{exhibits[f.id]}</span></td>
                      <td><b>{f.label}</b><br /><span className="rpt__small">{f.detail}{f.blurred ? ' (blurred in safe copy)' : ''}</span></td>
                      <td>{CATEGORY_NAMES[f.category]}</td>
                      <td><span className={`rpt__sev rpt__sev--${f.severity.toLowerCase()}`}>{f.severity}</span></td>
                      <td>{Math.round(f.confidence)}%</td>
                      <td>{f.source.toLowerCase()}</td>
                    </tr>
                  ))}
                  {!findings.length && <tr><td colSpan={6}>No findings were recorded.</td></tr>}
                </tbody>
              </table>
            </section>

            {av && av.inferences.length > 0 && (
              <section className="rpt__sec" aria-labelledby="rpt-inf">
                {h('inf', 'What an attacker would conclude')}
                <ol className="rpt__list">
                  {av.inferences.map((inf, i) => (
                    <li key={i}><span className={`rpt__sev rpt__sev--${inf.severity.toLowerCase()}`}>{inf.severity}</span> <b>{inf.title}</b><br /><span className="rpt__small">Evidence: {inf.evidence}{refsText(exhibitRefs(inf.findingIds, exhibits)) ? ` (see ${refsText(exhibitRefs(inf.findingIds, exhibits))})` : ''}</span></li>
                  ))}
                </ol>
              </section>
            )}

            {av?.geoClues && av.geoClues.length > 0 && (
              <section className="rpt__sec" aria-labelledby="rpt-geo">
                {h('geo', 'Geo clues')}
                <ul className="rpt__list">
                  {av.geoClues.map((c, i) => <li key={i}><b>{c.clue}</b> <span className="rpt__small">({c.confidence.toLowerCase()} confidence)</span><br /><span className="rpt__small">{c.evidence}</span></li>)}
                </ul>
              </section>
            )}

            {scan.fixIt && scan.fixIt.length > 0 && prog && (
              <section className="rpt__sec" aria-labelledby="rpt-fix">
                {h('fix', 'Fix-it checklist')}
                <p className="rpt__small rpt__lead">{prog.fixed} of {prog.total} fixed · {prog.all ? 'safe to post' : 'not yet safe to post'}</p>
                <ul className="rpt__check">
                  {scan.fixIt.map((it) => {
                    const on = it.done || checked.has(it.id);
                    return <li key={it.id}><span className="rpt__box" aria-hidden="true">{on ? '☑' : '☐'}</span><span className="sr-only">{on ? 'Done: ' : 'To do: '}</span><b>{it.action}</b> <span className="rpt__small">— {it.reason}{it.done ? ' (done by the app)' : ''}</span></li>;
                  })}
                </ul>
              </section>
            )}

            {av?.advice.length ? (
              <section className="rpt__sec" aria-labelledby="rpt-adv">
                {h('adv', 'Before you post')}
                <ul className="rpt__list">{av.advice.map((a, i) => <li key={i}>{a}</li>)}</ul>
              </section>
            ) : null}

            {withNotes && notes && (
              <section className="rpt__sec" aria-labelledby="rpt-notes">
                {h('notes', 'Case notes')}
                <p className="rpt__notes">{notes}</p>
              </section>
            )}

            <footer className="rpt__foot">
              <p>Network &amp; Cloud Security course project · 2026</p>
              <p className="rpt__small">Doxx Yourself First — see what a stalker sees before you post. Automated analysis can miss things; treat this as a checklist, not a guarantee.</p>
            </footer>
          </td></tr></tbody>
        </table>
      </article>
    </div>
  );
}
