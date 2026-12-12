// Lazy chunk: MapLibre + its CSS + the CSP-friendly worker. Only ever loaded through
// `import('./mapLoader')`, so none of this is in the main bundle.
import { setWorkerUrl } from 'maplibre-gl';
// Serve the worker as a same-origin static asset: works with `script-src 'self'` and no blob: workers.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(new URL(workerUrl, window.location.href).href);

export { Map, Marker, LngLatBounds, NavigationControl } from 'maplibre-gl';
