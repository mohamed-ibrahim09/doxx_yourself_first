import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CONTEXTS, CONTEXT_LABEL, type Context } from '../types';
import { readLocalMeta, type LocalMeta } from '../lib/localScan';
import { useLang } from '../lib/i18n';
import { fmtDate } from '../util';
import '../styles/intake.css';

/** Localised audience label (English fallback lives in CONTEXT_LABEL). */
export function useContextLabel() {
  const { t } = useLang();
  return (c: Context) => {
    switch (c) {
      case 'public': return t('intake.public', CONTEXT_LABEL.public);
      case 'work': return t('intake.work', CONTEXT_LABEL.work);
      case 'friends': return t('intake.friends', CONTEXT_LABEL.friends);
      case 'market': return t('intake.market', CONTEXT_LABEL.market);
    }
  };
}

/** Single-select audience chips. radiogroup semantics, roving tabindex, arrows move+select, activating the selected chip clears it. */
export function ContextChips({ value, onChange, disabled }: { value: Context | null; onChange: (c: Context | null) => void; disabled?: boolean }) {
  const label = useContextLabel();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabIdx = value ? CONTEXTS.indexOf(value) : 0;
  function onKey(e: KeyboardEvent, i: number) {
    const rtl = document.documentElement.dir === 'rtl';
    let n = i;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + (e.key === 'ArrowRight' && rtl ? -1 : 1) + CONTEXTS.length) % CONTEXTS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i + (e.key === 'ArrowLeft' && rtl ? 1 : -1) + CONTEXTS.length) % CONTEXTS.length;
    else return;
    e.preventDefault();
    onChange(CONTEXTS[n]);
    refs.current[n]?.focus();
  }
  return (
    <>
      {CONTEXTS.map((c, i) => (
        <button
          key={c} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" className="cchip"
          aria-checked={value === c} tabIndex={i === tabIdx ? 0 : -1} disabled={disabled}
          onClick={() => onChange(value === c ? null : c)} onKeyDown={(e) => onKey(e, i)}
        >{label(c)}</button>
      ))}
    </>
  );
}

type TeaserState = { state: 'loading' } | { state: 'done'; meta: LocalMeta | null };

/** Reads the photo's metadata in the browser (nothing is uploaded) and says what a scan would strip. */
export function LocalTeaser({ file }: { file: File }) {
  const { t } = useLang();
  const [st, setSt] = useState<TeaserState>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setSt({ state: 'loading' });
    readLocalMeta(file).then((meta) => { if (live) setSt({ state: 'done', meta }); }).catch(() => { if (live) setSt({ state: 'done', meta: null }); });
    return () => { live = false; };
  }, [file]);

  const m = st.state === 'done' ? st.meta : null;
  const empty = st.state === 'done' && (!m || (m.tagCount === 0 && !m.gps));
  const line = st.state === 'loading' ? t('intake.reading', 'Reading the file on this device…')
    : empty ? t('intake.lineNone', 'No readable metadata. The scan still checks what is visible in the picture.')
    : m?.gps ? t('intake.lineGps', 'This file carries a GPS position. A scan will strip it from the safe copy.')
    : t('intake.lineTags', 'No location in the file, but it still carries hidden tags. A scan strips them from the safe copy.');
  return (
    <section className="teaser" aria-label={t('intake.before', 'Before you scan')}>
      <p className="teaser__k mono">{t('intake.before', 'Before you scan')}</p>
      <div className="teaser__chips" role="status" aria-live="polite">
        {st.state === 'loading' && <span className="tchip tchip--quiet">…</span>}
        {empty && <span className="tchip tchip--quiet">{t('intake.nometa', 'No readable metadata')}</span>}
        {m && !empty && (
          <>
            {m.gps ? <span className="tchip tchip--bad"><i aria-hidden="true" />{t('intake.gps', 'GPS embedded')}</span> : <span className="tchip tchip--ok"><i aria-hidden="true" />{t('intake.nogps', 'No GPS')}</span>}
            {m.device && <span className="tchip">{m.device}</span>}
            {m.takenAt && <span className="tchip"><time dateTime={m.takenAt.toISOString()}>{fmtDate(m.takenAt.toISOString())}</time></span>}
            {m.tagCount > 0 && <span className="tchip tchip--warn">{m.tagCount} {t('intake.tags', 'hidden tags')}</span>}
          </>
        )}
      </div>
      <p className="teaser__line">{line}</p>
      <p className="teaser__fine mono">{t('intake.onDevice', 'Read in your browser. Nothing was uploaded.')}</p>
    </section>
  );
}

/** Audience tag shown on cards and in the dossier. Renders nothing without a context. */
export function AudienceTag({ context, className = '' }: { context?: Context | null; className?: string }) {
  const { t } = useLang();
  const label = useContextLabel();
  if (!context) return null;
  return <span className={`aud mono ${className}`}>{t('brief.for', 'For')}: {label(context)}</span>;
}

/** "ANALYST BRIEF" block (`quiet`: headline, note and audience only, no label; the dossier shows the model name elsewhere): the model's headline, optional model name, audience tag and context note. Nothing is invented when absent. */
export function AnalystBrief({ headline, model, context, note, clamp = false, quiet = false, as: Tag = 'span' }: {
  headline?: string | null; model?: string | null; context?: Context | null; note?: string | null; clamp?: boolean; quiet?: boolean; as?: 'span' | 'div';
}) {
  const { t } = useLang();
  if (!headline) return null;
  const P = Tag === 'div' ? 'p' : 'span';
  return (
    <Tag className={`brief${clamp ? ' brief--clamp' : ''}${quiet ? ' brief--quiet' : ''}`}>
      {!quiet && <span className="brief__k">{t('brief.title', 'ANALYST BRIEF')}{model && <span className="brief__m">· {model}</span>}</span>}
      <P className="brief__h" title={clamp ? headline : undefined}>{headline}</P>
      {note && <P className="brief__note">{note}</P>}
      <AudienceTag context={context} />
    </Tag>
  );
}
