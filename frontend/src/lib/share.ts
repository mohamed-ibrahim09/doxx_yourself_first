// Web Share Target hand-off. The service worker (public/sw.js) stores the shared
// image in Cache Storage under this key and redirects to #/scan?shared=1.
export const SHARE_CACHE = 'dyf-share-v1';
export const SHARE_KEY = '/__shared__/photo';
const MAX_AGE_MS = 10 * 60 * 1000;

/** Returns the shared photo (and removes it from Cache Storage), or null. */
export async function takeSharedFile(): Promise<File | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(SHARE_CACHE);
    const res = await cache.match(SHARE_KEY);
    if (!res) return null;
    await cache.delete(SHARE_KEY);
    const stored = Number(res.headers.get('X-Stored-At') || 0);
    if (stored && Date.now() - stored > MAX_AGE_MS) return null;
    const blob = await res.blob();
    if (!blob.size) return null;
    let name = 'shared-photo';
    try { name = decodeURIComponent(res.headers.get('X-Filename') || name); } catch { /* keep default */ }
    return new File([blob], name, { type: blob.type || res.headers.get('Content-Type') || 'image/jpeg' });
  } catch {
    return null;
  }
}
