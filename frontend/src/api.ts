import { fetchAuthSession } from 'aws-amplify/auth';
import type {
  AdminStats, AllowedType, AskReply, Context, Correlation, Health, Me, Scan, ScanSummary, ShareLink, UploadTicket,
} from './types';

export const ALLOWED_TYPES: AllowedType[] = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_BYTES = 10 * 1024 * 1024;

/** Error carrying the HTTP status and the API's `{ error }` message. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public path?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiImpl {
  health(): Promise<Health>;
  me(): Promise<Me>;
  createUpload(contentType: AllowedType, context?: Context): Promise<UploadTicket>;
  uploadToS3(ticket: UploadTicket, file: File, onProgress?: (pct: number) => void): Promise<void>;
  analyze(scanId: string): Promise<Scan>;
  listScans(): Promise<{ items: ScanSummary[] }>;
  getScan(scanId: string): Promise<Scan>;
  share(scanId: string): Promise<ShareLink>;
  burnOriginal(scanId: string): Promise<{ burned: true }>;
  adminStats(): Promise<AdminStats>;
  correlate(scanIds: string[]): Promise<Correlation>;
  ask(scanId: string, question: string): Promise<AskReply>;
  /** Copies the safe copy into a new scan; call analyze on the returned id. */
  rescan(scanId: string): Promise<{ scanId: string }>;
}

let apiBase = '/api';
export function setApiBase(base: string) {
  apiBase = base.replace(/\/$/, '') || '/api';
}

async function idToken(): Promise<string | null> {
  try {
    const s = await fetchAuthSession();
    return s.tokens?.idToken?.toString() ?? null;
  } catch {
    return null;
  }
}

async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const t = await idToken();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  let res: Response;
  try {
    res = await fetch(apiBase + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
    });
  } catch {
    throw new ApiError(0, 'Network error — the API could not be reached.', path);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try { json = JSON.parse(text); } catch { /* non-JSON body */ }
  }
  if (!res.ok) {
    const msg = (json && typeof json === 'object' && 'error' in json && typeof (json as { error: unknown }).error === 'string')
      ? (json as { error: string }).error
      : res.statusText || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg, path);
  }
  return json as T;
}

/** Browser → S3 presigned POST. All returned fields first, `file` LAST. Expects 204. */
function postToS3(ticket: UploadTicket, file: File, onProgress?: (pct: number) => void): Promise<void> {
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.upload.fields)) form.append(k, v);
  form.append('file', file);
  // XHR (instead of fetch) only so we can report upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', ticket.upload.url);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status === 204 || xhr.status === 200 || xhr.status === 201) resolve();
      else {
        const m = /<Message>([^<]+)<\/Message>/.exec(xhr.responseText || '');
        reject(new ApiError(xhr.status, `S3 rejected the upload${m ? `: ${m[1]}` : ''}`, 's3'));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'Upload to storage failed (network/CORS).', 's3'));
    xhr.send(form);
  });
}

const id = (scanId: string) => encodeURIComponent(scanId);

const realApi: ApiImpl = {
  health: () => request<Health>('GET', '/health', undefined, false),
  me: () => request<Me>('GET', '/me'),
  createUpload: (contentType, context) => request<UploadTicket>('POST', '/uploads', context ? { contentType, context } : { contentType }),
  uploadToS3: postToS3,
  analyze: (scanId) => request<Scan>('POST', `/scans/${id(scanId)}/analyze`),
  listScans: () => request<{ items: ScanSummary[] }>('GET', '/scans'),
  getScan: (scanId) => request<Scan>('GET', `/scans/${id(scanId)}`),
  share: (scanId) => request<ShareLink>('POST', `/scans/${id(scanId)}/share`),
  burnOriginal: (scanId) => request<{ burned: true }>('DELETE', `/scans/${id(scanId)}/original`),
  adminStats: () => request<AdminStats>('GET', '/admin/stats'),
  correlate: (scanIds) => request<Correlation>('POST', '/correlate', { scanIds }),
  ask: (scanId, question) => request<AskReply>('POST', `/scans/${id(scanId)}/ask`, { question }),
  rescan: (scanId) => request<{ scanId: string }>('POST', `/scans/${id(scanId)}/rescan`),
};

let impl: ApiImpl = realApi;
/** Used only by mock mode (dead code in production builds). */
export function installApi(next: ApiImpl) { impl = next; }

export const api: ApiImpl = {
  health: () => impl.health(),
  me: () => impl.me(),
  createUpload: (t, c) => impl.createUpload(t, c),
  uploadToS3: (t, f, p) => impl.uploadToS3(t, f, p),
  analyze: (s) => impl.analyze(s),
  listScans: () => impl.listScans(),
  getScan: (s) => impl.getScan(s),
  share: (s) => impl.share(s),
  burnOriginal: (s) => impl.burnOriginal(s),
  adminStats: () => impl.adminStats(),
  correlate: (ids) => impl.correlate(ids),
  ask: (s, q) => impl.ask(s, q),
  rescan: (s) => impl.rescan(s),
};

/** Client-side validation before asking for an upload ticket. */
export function validateFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type as AllowedType)) {
    return `Unsupported type "${file.type || 'unknown'}". Use JPEG, PNG or WebP.`;
  }
  if (file.size > MAX_BYTES) {
    return `File is ${(file.size / 1048576).toFixed(1)} MB. The limit is 10 MB.`;
  }
  if (file.size === 0) return 'File is empty.';
  return null;
}
