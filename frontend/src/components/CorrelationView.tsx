import { forwardRef, lazy, Suspense } from 'react';
import type { Correlation, ScanSummary } from '../types';
import { SevTag } from './SevTag';
import { GpsMap } from './GpsMap';
import { CATEGORY_NAMES, fmtSpan, sevVar } from '../util';

const CorrelationGraph = lazy(() => import('./CorrelationGraph'));

export const CorrelationView = forwardRef<HTMLElement, { data: Correlation; scanIds?: string[]; items?: ScanSummary[] }>(function CorrelationView({ data, scanIds, items }, ref) {
  const pins = data.links.locationClusters.map((c) => ({ lat: c.approx.lat, lon: c.approx.lon, count: c.count }));
  return (
    <section className="corr" ref={ref} tabIndex={-1} aria-labelledby="corr-h" style={{ ['--c' as string]: sevVar(data.riskLevel) }}>
      <div className="corr__stripes" aria-hidden="true" />
      <p className="stamp">Profile compiled</p>
      <h2 id="corr-h" className="corr__title">Profile an attacker could build</h2>
      <p className="corr__headline">{data.headline}</p>
      <div className="corr__meta">
        <span className="corr__lvl"><span className="muted small">Combined risk</span> <SevTag s={data.riskLevel} /></span>
        <span className="modelbadge mono"><i aria-hidden="true" />Analyzed by {data.model}</span>
        <span className="mono small muted">{data.scansUsed} photos correlated</span>
      </div>

      <div className="corr__links">
        <div className={`corrlink${data.links.sameDevice ? ' is-hit' : ''}`}>
          <span className="corrlink__k">Device</span>
          <b>{data.links.sameDevice ? 'SAME DEVICE' : 'Different devices'}</b>
          <span className="muted small">{data.links.sameDevice ? 'Every photo traces to one phone or camera.' : 'No single device links these photos.'}</span>
        </div>
        <div className="corrlink">
          <span className="corrlink__k">Time span</span>
          <b>{fmtSpan(data.links.timeSpanHours)}</b>
          <span className="muted small">between the first and last photo</span>
        </div>
        <div className="corrlink">
          <span className="corrlink__k">Shared themes</span>
          {data.links.sharedCategories.length ? (
            <span className="corrlink__chips">{data.links.sharedCategories.map((c) => <span key={c} className="chip">{CATEGORY_NAMES[c]}</span>)}</span>
          ) : <b>None</b>}
        </div>
      </div>

      {scanIds && scanIds.length > 1 && (
        <div className="corr__graph">
          <h3 className="h3">How the photos connect</h3>
          <Suspense fallback={<div className="skel skel--graph" role="status"><span className="sr-only">Drawing link graph…</span></div>}>
            <CorrelationGraph data={data} scanIds={scanIds} items={items ?? []} />
          </Suspense>
        </div>
      )}

      {pins.length > 0 && (
        <div className="corr__map">
          <h3 className="h3">Location clusters <span className="muted small">(~1 km, from GPS metadata)</span></h3>
          <GpsMap pins={pins} variant="clusters" caption="Badges show how many photos fall in each cluster" height={320} />
        </div>
      )}

      {data.patterns.length > 0 && (
        <div>
          <h3 className="h3">Patterns they can see</h3>
          <ol className="intel">
            {data.patterns.map((p, i) => (
              <li key={i} className="intel__entry" style={{ ['--c' as string]: sevVar(p.severity) }}>
                <div className="intel__top"><span className="mono intel__no">PATTERN {String(i + 1).padStart(2, '0')}</span><SevTag s={p.severity} small /></div>
                <p className="intel__title">{p.title}</p>
                <p className="intel__ev"><span>EVIDENCE:</span> {p.evidence}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {data.advice.length > 0 && (
        <div>
          <h3 className="h3">How to break the pattern</h3>
          <ul className="advice">{data.advice.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}
    </section>
  );
});
