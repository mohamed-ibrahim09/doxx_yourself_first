import { useEffect, useRef, useState } from 'react';
import type { FixItem } from '../types';
import { fixProgress, loadChecked, saveChecked } from '../lib/fixit';
import { sevVar } from '../util';
import { useLang } from '../lib/i18n';
import type { CaseStatus } from '../lib/casefile';
import '../styles/fixterm.css';

const CELLS = 16;

/** Decorative reply for the fun prompt. Pure function: no state, storage or network is touched. */
function funReply(raw: string): string[] | 'clear' {
  const c = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!c) return [];
  if (c === 'help') return ['commands: help, sudo, whoami, ls, rm -rf, hack, exit, clear. Mostly decorative. Tick the boxes.'];
  if (c === 'sudo' || c.startsWith('sudo ')) return ['Nice try. You are already root of your own photos. Tick the boxes.'];
  if (c === 'whoami') return ['someone who checks before posting. Good habit.'];
  if (c === 'ls') return ['fixes/  quips/  nothing-scary/'];
  if (c === 'rm -rf' || c.startsWith('rm -rf ')) return ['Please do not. Delete only the original photo, from your own device.'];
  if (c === 'hack' || c === 'hackerman') return ["Wrong tab. This is the defender's terminal."];
  if (c === 'exit') return ['There is no exit. There is only posting responsibly.'];
  if (c === 'clear') return 'clear';
  return ['command not found. Try: help'];
}

export function FixItPanel({ scanId, items, status, onAllDone, caseRef }: { scanId: string; items: FixItem[]; status?: CaseStatus; onAllDone?: (all: boolean) => void; caseRef?: string }) {
  const { t, lang } = useLang();
  const d = (en: string, ar?: string) => (lang === 'ar' && ar ? ar : en);
  const [checked, setChecked] = useState<Set<string>>(() => loadChecked(scanId));
  useEffect(() => { setChecked(loadChecked(scanId)); }, [scanId]);
  const { fixed, total, all } = fixProgress(items, checked);
  const pct = total ? Math.round((fixed / total) * 100) : 0;
  const filled = total ? Math.round((CELLS * fixed) / total) : 0;

  // "case reopened" line: only after a true -> false change made in this view.
  const prevAll = useRef(all);
  const [reopened, setReopened] = useState(false);
  useEffect(() => {
    if (prevAll.current && !all) setReopened(true);
    if (!prevAll.current && all) setReopened(false);
    prevAll.current = all;
  }, [all]);

  const [cmd, setCmd] = useState('');
  const [out, setOut] = useState<string[]>([]);
  function run() {
    const r = funReply(cmd);
    const echo = cmd.trim();
    setCmd('');
    if (r === 'clear') { setOut([]); return; }
    if (!echo) return;
    setOut((o) => [...o, `$ ${echo}`, ...r].slice(-6));
  }

  /** Persist the ticks; when the last item is ticked the case becomes MITIGATED, unticking one reopens it. */
  function commit(next: Set<string>) {
    const was = fixProgress(items, checked).all;
    saveChecked(scanId, next);
    setChecked(next);
    const now = fixProgress(items, next).all;
    if (now !== was) onAllDone?.(now);
  }
  function toggle(id: string) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id); else next.add(id);
    commit(next);
  }
  const tickAll = () => commit(new Set(items.map((i) => i.id)));

  const quip = fixed === 0 ? d('# fresh scan. The to-do list is long but each item is small.')
    : total - fixed === 1 ? d('# one item left. So close.')
    : pct <= 33 ? d('# nice, first patches landed.')
    : pct <= 66 ? t('fix.quip2', '# halfway. The attacker’s checklist is getting shorter.')
    : d('# nearly there. One more and the dossier gets boring.');

  return (
    <section className={`fixterm${all ? ' fixterm--done' : ''}`} aria-labelledby="fixit-h">
      <h2 id="fixit-h" className="sr-only">{t('fix.title', 'Fix it')}</h2>
      <div className="fixterm__bar" dir="ltr">
        <span className="fixterm__cmd" aria-hidden="true">$ dyf fix --case DYF-{caseRef ?? scanId.slice(0, 8).toUpperCase()}{all ? '  ok' : ''}</span>
        {!all && (
          <button type="button" className="fixterm__all" onClick={tickAll} title={t('fix.tickTip', 'Only tick what you really did. Honesty mode on.')}>
            <span aria-hidden="true">[ </span>{t('fix.all', 'Tick everything off')}<span aria-hidden="true"> ]</span>
          </button>
        )}
      </div>
      <ul className="fixlist">
        {items.map((it) => {
          const on = it.done || checked.has(it.id);
          const id = `fix-${it.id}`;
          const sev = it.severity.toLowerCase();
          return (
            <li key={it.id} className={`fixrow${on ? ' is-done' : ''}${it.done ? ' is-auto' : ''}`} style={{ ['--c' as string]: sevVar(it.severity) }}>
              <input id={id} type="checkbox" className="fixbox" checked={on} disabled={it.done} onChange={() => toggle(it.id)} />
              <label htmlFor={id} className="fixrow__body">
                <span className="fixrow__mk" dir="ltr" aria-hidden="true" />
                <span className="fixrow__main">
                  <span className="fixrow__top">
                    <b className="fixrow__t" dir="auto">{it.action}</b>
                    <span className="fixrow__sev">{t(`sev.${sev}` as 'sev.high', it.severity)}</span>
                    {it.done && <em className="fixrow__auto" dir="auto">({t('fix.auto', 'done by the app')})</em>}
                  </span>
                  <span className="fixrow__why" dir="auto">{it.reason}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="fixterm__out">
        <p className="fixterm__prog" role="progressbar" aria-label="Fixes completed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={fixed} aria-valuetext={`${fixed} of ${total} fixed`} dir="ltr">
          <span aria-hidden="true">[<span className="fixterm__fill">{'#'.repeat(filled)}</span><span className="fixterm__rest">{'-'.repeat(CELLS - filled)}</span>] <span className="fixterm__pct">{pct}%</span> {fixed}/{total} {t('fix.fixed', 'fixed')}</span>
        </p>
        <p className="fixterm__quip" aria-hidden="true" dir="auto">{all ? '' : quip}</p>
        <p className={`fixterm__safe${all ? ' is-safe' : ''}`} role="status" aria-live="polite" dir="auto">
          <span>&gt; {t('fix.q2', 'Safe to post?')}</span>{' '}
          {all
            ? <><b className="fixterm__yn">{t('fix.yes2', 'YES, every item you ticked is handled. This is your checklist, not a new scan.')}</b>{status === 'MITIGATED' && <> <em>{t('fix.saved', 'Case marked as fixed')}</em></>}</>
            : <b className="fixterm__yn">{t('fix.no', 'NO')} ({total - fixed} {t('fix.left', 'left')})</b>}
        </p>
        {all && (
          <div className="fixterm__ach" dir="ltr" title="Based on this scan only. Different photo, different scan.">
            <p>{t('fix.ach', 'ACHIEVEMENT UNLOCKED: Unstalkable (for this photo)')}</p>
            <p>  dossier.exe ........ bored</p>
            <p>  metadata ........... handled</p>
            <p>  go post responsibly.</p>
          </div>
        )}
        {reopened && !all && <p className="fixterm__quip" aria-hidden="true" dir="auto">{t('fix.reopen', '# case reopened. It happens.')}</p>}
      </div>
      <div className="fixterm__fun" dir="ltr">
        <label className="fixterm__prompt">
          <span aria-hidden="true">you@safe-copy:~$</span>
          <input
            type="text" value={cmd} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off"
            aria-label="Fun terminal, decorative commands" placeholder="try: help"
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } }}
          />
        </label>
        {out.length > 0 && <div className="fixterm__reply" lang="en">{out.map((l, i) => <p key={i}>{l}</p>)}</div>}
      </div>
      <p className="fixterm__note" dir="auto"># done by the app = already on the safe copy; progress saved in this browser only.</p>
    </section>
  );
}
