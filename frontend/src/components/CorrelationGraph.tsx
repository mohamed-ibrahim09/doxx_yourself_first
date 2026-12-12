import { useEffect, useId, useMemo, useState } from 'react';
import { api } from '../api';
import type { Correlation, Scan, ScanSummary, Severity } from '../types';
import { CATEGORY_NAMES, caseRef, fmtSpan, sevVar } from '../util';
import '../styles/graph.css';

type Kind = 'device' | 'place' | 'time' | 'theme';
interface Hub { key: string; kind: Kind; label: string; sub: string; members: number[]; x: number; y: number }
interface Node { id: string; ref: string; n: number; x: number; y: number; level: Severity | null; thumb?: string }

const W = 640, H = 420, CX = W / 2, CY = H / 2;

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Selected photos as thumbnail nodes (safe copies only) around a ring, tied together by labelled link hubs taken from the
 * correlation `links` object. Which photos belong to a link is verified against each photo's own metadata when it is
 * available (GPS within ~2 km of the cluster, earliest/latest capture time); when it cannot be, a link is drawn to
 * every photo only if the response says it covers all of them. A text list of the same relations follows the graphic.
 * Layout is computed here (ring + inner ring), no force library.
 */
export default function CorrelationGraph({ data, scanIds, items }: { data: Correlation; scanIds: string[]; items: ScanSummary[] }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [scans, setScans] = useState<Record<string, Scan | null>>({});
  const [bad, setBad] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    // Existing authenticated endpoint; supplies the safe-copy thumbnail and metadata used to place links. Failures fall back to icons.
    void Promise.all(scanIds.map((id) => api.getScan(id).then((s) => [id, s] as const).catch(() => [id, null] as const)))
      .then((r) => { if (live) setScans(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [scanIds]);

  const { nodes, hubs } = useMemo(() => {
    const n = scanIds.length;
    const start = n === 2 ? 180 : -90;
    const nodes: Node[] = scanIds.map((id, i) => {
      const a = ((start + (360 / n) * i) * Math.PI) / 180;
      const sc = scans[id];
      return {
        id, ref: caseRef(id), n: i + 1, x: CX + Math.cos(a) * 238, y: CY + Math.sin(a) * 138,
        level: items.find((s) => s.scanId === id)?.riskLevel ?? null,
        thumb: sc?.urls.safe,
      };
    });
    const all = nodes.map((_, i) => i);
    const L = data.links;
    const raw: Omit<Hub, 'x' | 'y'>[] = [];
    if (L.sameDevice) {
      const dev = scanIds.map((id) => scans[id]?.metadata.device ?? null);
      const top = dev.filter(Boolean).sort((a, b) => dev.filter((d) => d === b).length - dev.filter((d) => d === a).length)[0];
      const m = top ? all.filter((i) => dev[i] === top) : [];
      raw.push({ key: 'dev', kind: 'device', label: 'Same device', sub: 'Every photo traces to one phone or camera.', members: m.length > 1 ? m : all });
    }
    L.locationClusters.forEach((c, i) => {
      const m = all.filter((k) => { const g = scans[scanIds[k]]?.metadata.gps; return g && km(g, c.approx) <= 2; });
      raw.push({
        key: `loc${i}`, kind: 'place', label: `~1 km place · ${c.count} ${c.count === 1 ? 'photo' : 'photos'}`,
        sub: `${c.count} ${c.count === 1 ? 'photo falls' : 'photos fall'} in one ~1 km cluster.`,
        members: m.length ? m : c.count >= n ? all : [],
      });
    });
    if (L.timeSpanHours !== null && L.timeSpanHours !== undefined) {
      const t = scanIds.map((id, i) => [i, scans[id]?.metadata.takenAt ? Date.parse(scans[id]!.metadata.takenAt!) : NaN] as const).filter(([, v]) => !Number.isNaN(v)).sort((a, b) => a[1] - b[1]);
      raw.push({ key: 'time', kind: 'time', label: `${fmtSpan(L.timeSpanHours)} apart`, sub: `${fmtSpan(L.timeSpanHours)} between the first and last photo.`, members: t.length >= 2 ? [t[0][0], t[t.length - 1][0]] : all });
    }
    if (L.sharedCategories.length) {
      const names = L.sharedCategories.map((c) => CATEGORY_NAMES[c]);
      raw.push({ key: 'theme', kind: 'theme', label: `Shared: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`, sub: `All photos share: ${names.join(', ')}.`, members: all });
    }
    const m = raw.length;
    const hubs: Hub[] = raw.map((h, i) => {
      if (n <= 2) return { ...h, x: CX, y: CY + (i - (m - 1) / 2) * 64 };
      if (m === 1) return { ...h, x: CX, y: CY };
      const a = ((360 / m) * i + (m === 2 ? 0 : 45)) * Math.PI / 180;
      return { ...h, x: CX + Math.cos(a) * 112, y: CY + Math.sin(a) * 66 };
    });
    return { nodes, hubs };
  }, [scanIds, scans, items, data.links]);

  const names = (idx: number[]) => idx.map((i) => `Photo ${nodes[i].n} (DYF-${nodes[i].ref})`).join(', ');
  const linked = hubs.filter((h) => h.members.length);

  return (
    <div className="cg">
      <svg viewBox={`0 0 ${W} ${H}`} className="cg__svg" role="img" aria-label={`Link graph: ${nodes.length} photos connected by ${linked.length} shared ${linked.length === 1 ? 'link' : 'links'}. The same relations are listed as text below.`}>
        <defs>
          {nodes.map((nd) => <clipPath key={nd.id} id={`${uid}c${nd.n}`}><circle r="33" /></clipPath>)}
        </defs>
        <g className="cg__lines">
          {linked.flatMap((h, hi) => h.members.map((m, k) => {
            const nd = nodes[m];
            const d = `M${h.x.toFixed(1)} ${h.y.toFixed(1)} L${nd.x.toFixed(1)} ${nd.y.toFixed(1)}`;
            const delay = 0.5 + hi * 0.25 + k * 0.08;
            return (
              <g key={`${h.key}-${m}`} className={`cg__link cg__link--${h.kind}`} style={{ animationDelay: `${delay}s` }}>
                <path d={d} pathLength={1} className="cg__line" style={{ animationDelay: `${delay}s` }} />
                <path d={d} pathLength={1} className="cg__flow" style={{ animationDelay: `${delay + 0.9}s` }} />
              </g>
            );
          }))}
        </g>
        {nodes.map((nd, i) => (
          <g key={nd.id} transform={`translate(${nd.x.toFixed(1)} ${nd.y.toFixed(1)})`}>
            <g className="cg__pop" style={{ animationDelay: `${i * 0.09}s`, ['--c' as string]: nd.level ? sevVar(nd.level) : 'var(--ctl)' }}>
            <g className="cg__node" style={{ ['--fd' as string]: `${-(i * 1.1)}s` }}>
              <circle r="40" className="cg__halo" />
              <circle r="34" className="cg__disc" />
              {nd.thumb && !bad.has(nd.id) ? (
                <image href={nd.thumb} x="-33" y="-33" width="66" height="66" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${uid}c${nd.n})`}
                  onError={() => setBad((s) => new Set(s).add(nd.id))} />
              ) : (
                <g className="cg__ph">
                  <path d="M-14 -6h6l3-5h10l3 5h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-28a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z" />
                  <circle cy="3" r="6" />
                </g>
              )}
              <circle r="34" className="cg__ring" />
              <text y={nd.y < CY - 20 ? -50 : 58} className="cg__ref">P{nd.n} · {nd.ref}</text>
            </g>
            </g>
          </g>
        ))}
        {linked.map((h, i) => {
          const w = h.label.length * 6.6 + 26;
          return (
            <g key={h.key} transform={`translate(${h.x.toFixed(1)} ${h.y.toFixed(1)})`}>
              <g className={`cg__hub cg__hub--${h.kind}`} style={{ animationDelay: `${0.3 + i * 0.25}s` }}>
                <rect x={-w / 2} y="-13" width={w} height="26" rx="13" />
                <text y="4.5">{h.label}</text>
              </g>
            </g>
          );
        })}
      </svg>
      <ul className="cg__list" aria-label="Relations between the selected photos">
        {hubs.map((h) => (
          <li key={h.key} className={`cg__li cg__li--${h.kind}`}>
            <b>{h.label}</b>
            <span>{h.sub} {h.members.length ? `Links ${names(h.members)}.` : 'Which photos is not available from the data returned.'}</span>
          </li>
        ))}
        {!hubs.length && <li className="cg__li"><b>No shared links</b><span>These photos share no device, place, time or theme the analysis could find.</span></li>}
      </ul>
    </div>
  );
}
