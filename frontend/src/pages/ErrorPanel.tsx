import type { ApiError } from '../api';

const HINTS: Record<number, string> = {
  400: 'The request was not valid. Pick between 2 and 5 distinct analyzed scans.',
  401: 'Your session has expired. Sign in again.',
  404: 'One of the selected scans could not be found or is not analyzed yet.',
  429: 'Too many requests. This analysis is rate limited — wait a minute and try again.',
};

export function ErrorPanel({ err, title, onDismiss, hint }: { err: ApiError; title: string; onDismiss?: () => void; hint?: boolean }) {
  const H = onDismiss ? 'h2' : 'h1';
  return (
    <div className="errpanel" role="alert">
      <p className="errpanel__code mono">HTTP {err.status || '—'}</p>
      <H className="h2">{title}</H>
      <p className="errpanel__msg mono">{err.message}</p>
      {hint && HINTS[err.status] && <p className="muted small">{HINTS[err.status]}</p>}
      {onDismiss ? <button type="button" className="btn btn--line" onClick={onDismiss}>Dismiss</button> : <a href="#/history" className="btn btn--line">Back to case files</a>}
    </div>
  );
}
