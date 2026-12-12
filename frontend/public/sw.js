/* Doxx Yourself First service worker. Scope: '/'. Build id: __BUILD_ID__
 *
 * Caches ONLY the static app shell (hashed /assets/*, icons, manifest, offline page).
 * NEVER cached: /api/*, /config.json, anything with X-Amz-* query params (presigned S3),
 * any cross-origin request (S3, Cognito, Amazon Location, fonts). Those go straight to the network.
 */
const BUILD = '__BUILD_ID__';
const SHELL_CACHE = 'dyf-shell-' + BUILD;
const SHARE_CACHE = 'dyf-share-v1';
const SHARE_KEY = '/__shared__/photo';
const SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (c) => {
      await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => undefined)));
      // Precache the built JS/CSS (except the heavy map chunks) so the app shell and local checker work offline.
      try {
        const res = await fetch('/asset-manifest.json', { cache: 'reload' });
        const m = await res.json();
        const files = new Set();
        for (const e of Object.values(m)) {
          if (/mapLoader|maplibre/i.test(e.file) || /mapLoader|maplibre/i.test(e.src || '')) continue;
          files.add('/' + e.file);
          (e.css || []).forEach((f) => { if (!/mapLoader|maplibre/i.test(f)) files.add('/' + f); });
        }
        await Promise.all([...files].map((u) => c.add(new Request(u)).catch(() => undefined)));
      } catch (e) { /* offline install or no manifest: assets are cached lazily instead */ }
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dyf-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => caches.delete(SHARE_CACHE)) // drop any stale shared photo
      .then(() => self.clients.claim()),
  );
});

function neverCache(url) {
  return url.origin !== self.location.origin
    || url.pathname.startsWith('/api/')
    || url.pathname === '/config.json'
    || url.pathname === '/share-target'
    || /[?&]X-Amz-/i.test(url.search);
}

async function handleShare(request) {
  const dest = new URL('/#/scan?shared=', self.location.origin).href;
  try {
    const form = await request.formData();
    const file = form.get('photo');
    if (file && typeof file === 'object' && file.size > 0 && String(file.type).startsWith('image/')) {
      const cache = await caches.open(SHARE_CACHE);
      await cache.put(SHARE_KEY, new Response(file, {
        headers: {
          'Content-Type': file.type,
          'X-Filename': encodeURIComponent(file.name || 'shared-photo'),
          'X-Stored-At': String(Date.now()),
        },
      }));
      return Response.redirect(dest + '1', 303);
    }
  } catch (e) { /* fall through */ }
  return Response.redirect(dest + '0', 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share-target') {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET' || neverCache(url)) return; // default network behaviour, untouched

  // HTML navigations: network-first so a deploy is picked up immediately; cached shell / offline page as fallback.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic' && url.pathname === '/') {
          const c = await caches.open(SHELL_CACHE); c.put('/', res.clone());
        }
        return res;
      } catch (e) {
        const c = await caches.open(SHELL_CACHE);
        return (await c.match('/')) || (await c.match('/offline.html')) || Response.error();
      }
    })());
    return;
  }

  // Static shell assets: cache-first.
  const isShell = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || SHELL.includes(url.pathname);
  if (!isShell) return;
  event.respondWith((async () => {
    const c = await caches.open(SHELL_CACHE);
    const hit = await c.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') c.put(req, res.clone());
    return res;
  })());
});
