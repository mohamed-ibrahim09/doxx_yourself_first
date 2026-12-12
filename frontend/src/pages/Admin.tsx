import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { AdminStats, Category, Severity } from '../types';
import { SevTag } from '../components/SevTag';
import { CATEGORY_NAMES, fmtDate, SEVERITIES, sevVar } from '../util';

export function Admin() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  // Always call the API, even for non-admins: the server is the authority (security test 3).
  useEffect(() => { api.adminStats().then(setStats).catch((e) => setErr(e as ApiError)); }, []);

  if (err) return <AccessDenied err={err} />;
  if (!stats) return <div className="loading">Requesting aggregate telemetry…</div>;

  const cats = (Object.entries(stats.byCategory) as [Category, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const catMax = Math.max(1, ...cats.map(([, n]) => n));
  const sevMax = Math.max(1, ...SEVERITIES.map((s) => stats.bySeverity[s] ?? 0));

  return (
    <div className="admin">
      <header className="pagehead">
        <h1 className="h1">Command center</h1>
        <p className="privacy-note"><span aria-hidden="true">◎</span> Admins see aggregates only — never photos.</p>
      </header>

      <section className="tiles" aria-label="Key figures">
        <Tile n={stats.totalScans} label="Total scans" />
        <Tile n={stats.analyzedScans} label="Analyzed" />
        <Tile n={stats.avgRisk} label="Average risk" sub="/ 100" />
        <Tile n={stats.highRiskCount} label="High-risk scans" sub="score ≥ 70" tone="high" />
        <Tile n={stats.gpsLeaksStripped} label="GPS leaks stripped" tone="signal" />
        <Tile n={stats.last24h} label="Scans, last 24 h" />
      </section>

      <section className="charts">
        <div className="panel">
          <h2 className="h3">Findings by category</h2>
          <ul className="hbars">
            {cats.map(([c, n]) => (
              <li key={c}>
                <span className="hbars__k">{CATEGORY_NAMES[c]}</span>
                <span className="hbars__track"><span className="hbars__bar" style={{ width: `${(n / catMax) * 100}%` }} /></span>
                <span className="hbars__v mono">{n}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h2 className="h3">Findings by severity</h2>
          <SevColumns data={stats.bySeverity} max={sevMax} />
        </div>
      </section>

      <section className="panel">
        <h2 className="h3">Recent scans <span className="muted small">(anonymised references)</span></h2>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>Ref</th><th>Risk</th><th>Level</th><th>Categories</th><th>When</th></tr></thead>
            <tbody>
              {stats.recent.map((r) => (
                <tr key={r.scanRef + r.createdAt}>
                  <td className="mono">{r.scanRef}</td>
                  <td className="mono">{r.riskScore ?? '–'}</td>
                  <td><SevTag s={r.riskLevel} small /></td>
                  <td className="tbl__cats">{r.categories.map((c) => <span key={c} className="chip">{CATEGORY_NAMES[c]}</span>)}</td>
                  <td className="muted small">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Tile({ n, label, sub, tone }: { n: number; label: string; sub?: string; tone?: 'high' | 'signal' }) {
  return (
    <div className={`tile${tone ? ` tile--${tone}` : ''}`}>
      <span className="tile__n mono">{Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1)}{sub && <small>{sub}</small>}</span>
      <span className="tile__l">{label}</span>
    </div>
  );
}

function SevColumns({ data, max }: { data: Record<Severity, number>; max: number }) {
  const W = 320, H = 180, pad = 26, bw = 46;
  const gap = (W - SEVERITIES.length * bw) / (SEVERITIES.length + 1);
  return (
    <svg className="vbars" viewBox={`0 0 ${W} ${H + pad}`} role="img"
      aria-label={SEVERITIES.map((s) => `${s} ${data[s] ?? 0}`).join(', ')}>
      <line x1="0" x2={W} y1={H} y2={H} className="vbars__axis" />
      {SEVERITIES.map((s, i) => {
        const v = data[s] ?? 0;
        const h = Math.max(2, (v / max) * (H - 24));
        const x = gap + i * (bw + gap);
        return (
          <g key={s}>
            <rect x={x} y={H - h} width={bw} height={h} fill={sevVar(s)} rx="1" />
            <text x={x + bw / 2} y={H - h - 7} textAnchor="middle" className="vbars__v">{v}</text>
            <text x={x + bw / 2} y={H + 18} textAnchor="middle" className="vbars__k">{s.toLowerCase()}</text>
          </g>
        );
      })}
    </svg>
  );
}

function AccessDenied({ err }: { err: ApiError }) {
  const denied = err.status === 403 || err.status === 401;
  return (
    <div className={`denied${denied ? '' : ' denied--other'}`} role="alert">
      <div className="denied__stripes" aria-hidden="true" />
      <svg className="denied__icon" viewBox="0 0 64 64" aria-hidden="true">
        <rect x="14" y="28" width="36" height="26" rx="2" fill="none" stroke="currentColor" strokeWidth="3" />
        <path d="M22 28v-8a10 10 0 0 1 20 0v8" fill="none" stroke="currentColor" strokeWidth="3" />
        <circle cx="32" cy="40" r="3.5" fill="currentColor" /><path d="M32 43v5" stroke="currentColor" strokeWidth="3" />
      </svg>
      <p className="denied__code mono">HTTP {err.status || '—'}</p>
      <h1 className="denied__h">{denied ? 'ACCESS DENIED' : 'COMMAND CENTER OFFLINE'}</h1>
      <p className="denied__sub">{denied ? 'insufficient clearance' : 'the stats endpoint returned an error'}</p>
      <dl className="denied__dl mono">
        <div><dt>request</dt><dd>GET /api/admin/stats</dd></div>
        <div><dt>status</dt><dd>{err.status || 'network error'}</dd></div>
        <div><dt>api error</dt><dd>“{err.message}”</dd></div>
      </dl>
      <p className="muted small">The server checks your Cognito group on every request. Only members of the ADMIN group can read aggregate telemetry.</p>
      <a href="#/scan" className="btn btn--line">Return to your scans</a>
    </div>
  );
}
