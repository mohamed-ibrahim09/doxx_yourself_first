import { navigate } from '../router';
import type { Scan } from '../types';
import { useLang } from '../lib/i18n';
import { RETENTION } from '../lib/retention';
import { caseRef } from '../util';

/** "$ dyf recheck": a second real scan of the blurred copy. Hands off to the scan page run view. */
export function RecheckBox({ scan }: { scan: Scan }) {
  const { t } = useLang();
  const ok = scan.status === 'ANALYZED' && scan.safe.available;
  const why = scan.status !== 'ANALYZED' ? 'Available once the analysis has finished.' : 'No safe copy exists for this case.';
  return (
    <section className="rck" aria-labelledby="rck-h">
      <div className="rck__bar" dir="ltr"><span aria-hidden="true">$ dyf recheck --case DYF-{caseRef(scan.scanId)}</span></div>
      <div className="rck__body">
        <h2 id="rck-h" className="dh2">{t('recheck.title', 'Re-check the safe copy')}</h2>
        <p className="rck__p" id="rck-d">Scans the blurred copy again with the same analysis, so you can see how much a stranger can still learn. It does not guarantee the photo is safe.</p>
        <div className="rck__go">
          <button type="button" className="btn btn--signal" disabled={!ok} aria-describedby={ok ? 'rck-d' : 'rck-why'} onClick={() => navigate(`/scan?recheck=${encodeURIComponent(scan.scanId)}`)}>
            {t('recheck.btn', 'Re-check now')}
          </button>
          {!ok && <span id="rck-why" className="rck__why">{why}</span>}
        </div>
      </div>
    </section>
  );
}

/** Collapsed retention card. Statuses come from the scan; numbers from lib/retention.ts. Never exact times (lifecycle can lag). */
export function KeepCard({ scan }: { scan: Scan }) {
  const { t } = useLang();
  const day = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const rows: { k: string; v: string; d: string; gone?: boolean }[] = [
    scan.originalAvailable
      ? { k: 'Original photo', v: `Deleted about ${day(RETENTION.originalDays)} after upload`, d: 'Or right now if you burn it.' }
      : { k: 'Original photo', v: 'Deleted', d: 'Only the blurred copy remains.', gone: true },
    scan.safe.available
      ? { k: 'Safe copy', v: `Deleted about ${day(RETENTION.safeDays)} after the scan`, d: 'Blurred, with metadata removed.' }
      : { k: 'Safe copy', v: 'Not created', d: 'It appears once the analysis finishes.', gone: true },
    { k: 'Safe link', v: `Works ${RETENTION.shareLinkMinutes} minutes`, d: 'Then it stops. You can sign a new one.' },
    { k: 'AI analyst', v: 'Sees only the blurred copy', d: 'It never receives the original photo.' },
    { k: 'Case record', v: 'Stays in your history', d: 'Findings, score and analyst answers, so you can reopen the case. There is no delete button yet. Notes, ticks and status stay in this browser only.' },
  ];
  return (
    <details className="ddet dsec keep">
      <summary><h2 className="dh2">{t('keep.title', 'What we keep and delete')}</h2></summary>
      <div className="ddet__body">
        <div className="keep__term">
          <div className="rck__bar" dir="ltr"><span aria-hidden="true">$ dyf retention --case DYF-{caseRef(scan.scanId)}</span></div>
          <dl className="keep__dl">
            {rows.map((r) => (
              <div key={r.k} className={`keep__row${r.gone ? ' is-gone' : ''}`}>
                <dt>{r.k}</dt>
                <dd><b>{r.v}</b><span>{r.d}</span></dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </details>
  );
}

/** One quiet line in the verdict card of a re-check: previous score to this one. Words carry the meaning; colour is a bonus. */
export function RecheckLine({ scan }: { scan: Scan }) {
  const p = scan.previous;
  const now = scan.attackerView?.riskScore;
  if (!p || p.riskScore == null || now == null) return null;
  const diff = now - p.riskScore;
  const word = diff < 0 ? `down ${-diff}` : diff > 0 ? `up ${diff}` : 'no change';
  return (
    <p className="rline">
      Re-check of <a href={`#/dossier/${p.scanId}`} className="rline__a">DYF-{caseRef(p.scanId)}</a>:{' '}
      <span className="rline__n">{p.riskScore}</span> to <span className="rline__n">{now}</span>{' '}
      (<span className={`rline__d rline__d--${diff < 0 ? 'down' : diff > 0 ? 'up' : 'same'}`}>{word}</span>)
    </p>
  );
}
