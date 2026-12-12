import { MOCK } from './env';

/** Registers the service worker in production builds only (never in dev or mock). */
export function registerServiceWorker() {
  if (MOCK || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const go = () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); };
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
}
