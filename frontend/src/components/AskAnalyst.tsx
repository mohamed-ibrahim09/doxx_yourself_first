import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError } from '../api';
import type { QaItem, Scan } from '../types';
import { useLang } from '../lib/i18n';
import { ModelBadge } from './GeoClues';
import '../styles/askterm.css';

const MAX_Q = 300;
/** Per-case question allowance. The API answers 429 when it is used up and returns the real remaining count with every answer. */
const QUESTION_LIMIT = 8;

function explain(e: unknown): string {
  const a = e as ApiError;
  if (a?.status === 429) return a.message || 'Question limit reached for this case';
  if (a?.status === 409) return 'This case has not been analyzed yet.';
  if (a?.status === 400) return 'That question could not be sent. Try rewording it.';
  if (a?.status === 502) return 'The analyst is unavailable right now.';
  if (!a?.status) return 'Connection lost. Your question was not sent.';
  return 'The analyst could not answer. Try again.';
}

/** Short Q&A with the analyst about one case. Answers are plain text. */
export function AskAnalyst({ scan, caseRef }: { scan: Scan; caseRef?: string }) {
  const { t } = useLang();
  const [thread, setThread] = useState<QaItem[]>(() => scan.qa ?? []);
  const [remaining, setRemaining] = useState(() => Math.max(0, QUESTION_LIMIT - (scan.qa?.length ?? 0)));
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [fail, setFail] = useState<{ q: string; msg: string; retry: boolean } | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const log = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setThread(scan.qa ?? []); setRemaining(Math.max(0, QUESTION_LIMIT - (scan.qa?.length ?? 0))); setFail(null); setPending(null); }, [scan.scanId]); // eslint-disable-line react-hooks/exhaustive-deps

  const analyzed = scan.status === 'ANALYZED';
  const out = remaining <= 0;
  const off = !analyzed || out;
  const busy = pending !== null;

  async function send(raw: string) {
    const q = raw.trim().slice(0, MAX_Q);
    if (!q || off || busy) return;
    setPending(q); setFail(null); setText('');
    try {
      const r = await api.ask(scan.scanId, q);
      if (!alive.current) return;
      setThread((th) => [...th, { q, a: r.answer, at: new Date().toISOString() }]);
      setRemaining(Math.max(0, r.remaining));
      if (r.model) setModel(r.model);
      setPending(null);
      window.requestAnimationFrame(() => field.current?.focus());
    } catch (e) {
      if (!alive.current) return;
      const a = e as ApiError;
      if (a?.status === 429) setRemaining(0);
      setFail({ q, msg: explain(e), retry: a?.status !== 429 && a?.status !== 409 });
      setPending(null);
    }
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); }
  }
  useEffect(() => { const el = log.current; if (el && thread.length) el.lastElementChild?.scrollIntoView?.({ block: 'nearest' }); }, [thread.length, pending]);

  const sugg = [t('ask.s1', 'Where could this be located?'), t('ask.s2', 'What should I fix first?'), t('ask.s3', 'Is it safe to post?')];
  const ref = (caseRef ?? scan.scanId.slice(0, 8)).toUpperCase();

  return (
    <section className="askterm" aria-labelledby="ask-h">
      <h2 id="ask-h" className="sr-only">{t('ask.title', 'Ask the analyst')}</h2>
      <div className="askterm__bar" dir="ltr">
        <span className="askterm__cmd">$ dyf ask --case DYF-{ref}</span>
        <span className="askterm__meta">{model && <ModelBadge model={model} />}<span className="ask__left" aria-live="polite"><b>{remaining}</b> {remaining === 1 ? t('ask.left1', 'question left') : t('ask.left', 'questions left')}</span></span>
      </div>

      <div className="askterm__sugg" role="group" aria-label="Suggested questions">
        {sugg.map((q) => (
          <button key={q} type="button" className="askterm__s" disabled={off || busy} onClick={() => void send(q)}>
            <span aria-hidden="true" dir="ltr">&gt;</span><span dir="auto">{q}</span>
          </button>
        ))}
      </div>

      {thread.length === 0 && !pending && <p className="askterm__empty"># {t('ask.empty', 'No questions yet. Try one of the suggestions.')}</p>}
      <ul className="askterm__log" role="log" aria-live="polite" aria-relevant="additions" aria-labelledby="ask-h" ref={log}>
        {thread.map((m, i) => (
          <li key={`${m.at}-${i}`} className="askterm__pair">
            <p className="askterm__q"><span className="askterm__p" aria-hidden="true" dir="ltr">you@safe-copy:~$</span><span className="sr-only">{t('ask.you', 'You')}: </span><span dir="auto">{m.q}</span></p>
            <p className="askterm__a"><span className="askterm__p" aria-hidden="true" dir="ltr">analyst&gt;</span><span className="sr-only">{t('ask.analyst', 'Analyst')}: </span><span dir="auto">{m.a}</span></p>
          </li>
        ))}
        {pending && (
          <li className="askterm__pair">
            <p className="askterm__q"><span className="askterm__p" aria-hidden="true" dir="ltr">you@safe-copy:~$</span><span className="sr-only">{t('ask.you', 'You')}: </span><span dir="auto">{pending}</span></p>
            <p className="askterm__a askterm__typing" role="status"><span className="askterm__p" aria-hidden="true" dir="ltr">analyst&gt;</span>{t('ask.typing', 'Analyst is typing')}<span className="askterm__dots" aria-hidden="true">...</span></p>
          </li>
        )}
      </ul>

      {fail && (
        <div className="askterm__err" role="alert">
          <span><span aria-hidden="true" dir="ltr">! </span>{fail.msg}</span>
          {fail.retry && <button type="button" className="askterm__retry" onClick={() => void send(fail.q)}>[ {t('ask.retry', 'Retry')} ]</button>}
        </div>
      )}

      {!analyzed && <p className="askterm__note"># {t('ask.notReady', 'Ask once this case has been analyzed.')}</p>}
      {analyzed && out && <p className="askterm__note"># {t('ask.none', 'No questions left for this case.')}</p>}

      <form className="askterm__form" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <span className="askterm__p" aria-hidden="true" dir="ltr">you@safe-copy:~$</span>
        <textarea
          ref={field} className="askterm__in" rows={1} maxLength={MAX_Q} value={text} disabled={off || busy} dir="auto"
          aria-label={t('ask.ph', 'Ask about this case')} placeholder={t('ask.ph', 'Ask about this case')}
          onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
        />
        <button type="submit" className="askterm__go" disabled={off || busy || !text.trim()}>[ {t('ask.send', 'Ask')} ]</button>
      </form>
      <p className="askterm__foot" dir="ltr"># Enter to send, Shift+Enter for a new line · {text.length}/{MAX_Q}</p>
    </section>
  );
}
