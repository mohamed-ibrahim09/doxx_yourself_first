import { useEffect, useRef, useState } from 'react';
import { getMapConfig, getMockMapStyle } from '../config';
import { useOptionalSession } from '../session';
import { fmtCoordPair } from '../util';

export interface MapPin { lat: number; lon: number; count?: number }

interface Props {
  pins: MapPin[];
  /** 'exposure' = one pulsing "stalker can find you here" pin; 'clusters' = count badges. */
  variant?: 'exposure' | 'clusters';
  caption?: string;
  height?: number;
  /** Local-only mode: ask before loading any tiles, because tile requests reveal the area to the map service. */
  optIn?: boolean;
  onLoadChange?: (loaded: boolean) => void;
}

type Phase = 'card' | 'loading' | 'ready' | 'failed';

/**
 * MapLibre + Amazon Location map. Lazy-loaded; degrades to a styled coordinates card when
 * there is no map key, the viewer is not signed in, WebGL/style loading fails, or (optIn) the
 * user has not agreed to load tiles.
 */
export function GpsMap({ pins, variant = 'exposure', caption, height = 340, optIn = false, onLoadChange }: Props) {
  const session = useOptionalSession();
  const signedIn = session?.status === 'authenticated';
  const { key, region } = getMapConfig();
  const configured = !!key || !!getMockMapStyle();
  const [phase, setPhase] = useState<Phase>(optIn || !signedIn || !configured ? 'card' : 'loading');
  const host = useRef<HTMLDivElement>(null);
  const active = phase === 'loading' || phase === 'ready';
  const sig = pins.map((p) => `${p.lat},${p.lon},${p.count ?? ''}`).join('|');

  // Re-evaluate when sign-in/config changes.
  useEffect(() => {
    if (!signedIn || !configured) setPhase('card');
    else if (!optIn) setPhase((p) => (p === 'card' ? 'loading' : p));
  }, [signedIn, configured, optIn]);

  useEffect(() => { onLoadChange?.(phase === 'ready' || phase === 'loading'); }, [phase, onLoadChange]);

  useEffect(() => {
    if (!active || !host.current || pins.length === 0) return;
    let cancelled = false;
    let map: import('maplibre-gl').Map | null = null;
    let timer = 0;
    const markers: import('maplibre-gl').Marker[] = [];
    const fail = () => { if (!cancelled) setPhase('failed'); };

    (async () => {
      try {
        const ml = await import('./mapLoader');
        if (cancelled || !host.current) return;
        const c = pins[0];
        let style: string | object;
        const mockFactory = getMockMapStyle();
        if (mockFactory) {
          style = mockFactory(c.lat, c.lon);
        } else {
          style = `https://maps.geo.${region}.amazonaws.com/v2/styles/Standard/descriptor?key=${encodeURIComponent(key!)}&color-scheme=Dark`;
        }
        if (cancelled || !host.current) return;
        map = new ml.Map({
          container: host.current,
          style: style as never,
          center: [c.lon, c.lat],
          zoom: variant === 'exposure' ? 15.2 : 11,
          attributionControl: { compact: true },
          cooperativeGestures: true,
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        timer = window.setTimeout(fail, 12000);
        map.on('error', (e) => {
          // Only a failure to get the style at all is fatal; a missing tile is not.
          const msg = String((e as unknown as { error?: { message?: string } }).error?.message ?? '');
          if (!map?.isStyleLoaded() && /style|403|401|404|Failed to fetch|NetworkError/i.test(msg)) fail();
        });
        map.on('load', () => {
          window.clearTimeout(timer);
          if (cancelled || !map) return;
          for (const p of pins) {
            const el = document.createElement('div');
            el.className = variant === 'exposure' ? 'pin' : 'pin pin--cluster';
            el.setAttribute('role', 'img');
            el.setAttribute('aria-label', variant === 'exposure'
              ? `Photo location ${fmtCoordPair(p.lat, p.lon)}`
              : `${p.count ?? 1} photo${(p.count ?? 1) === 1 ? '' : 's'} near ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`);
            const ring = document.createElement('span'); ring.className = 'pin__ring';
            const dot = document.createElement('span'); dot.className = 'pin__dot';
            el.append(ring, dot);
            if (variant === 'clusters') {
              const badge = document.createElement('span'); badge.className = 'pin__count'; badge.textContent = String(p.count ?? 1);
              el.append(badge);
            } else {
              const tag = document.createElement('span'); tag.className = 'pin__tag'; tag.textContent = 'A stalker can find you here';
              el.append(tag);
            }
            markers.push(new ml.Marker({ element: el, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(map));
          }
          if (pins.length > 1) {
            const b = new ml.LngLatBounds([pins[0].lon, pins[0].lat], [pins[0].lon, pins[0].lat]);
            pins.forEach((p) => b.extend([p.lon, p.lat]));
            map.fitBounds(b, { padding: 90, maxZoom: 13.5, duration: 0 });
          }
          setPhase('ready');
        });
      } catch {
        fail();
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      markers.forEach((m) => m.remove());
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, sig, variant]);

  const coordLine = pins.length === 1 ? fmtCoordPair(pins[0].lat, pins[0].lon) : `${pins.length} location clusters`;

  if (pins.length === 0) return null;

  if (phase === 'card' || phase === 'failed') {
    const reason =
      phase === 'failed' ? 'The map could not be loaded here, so only the coordinates are shown.'
        : !signedIn ? 'Sign in to view this location on a map. Coordinates are only shown to you.'
        : !configured ? 'Map tiles are not configured for this deployment.'
        : null;
    return (
      <figure className="geocard" aria-label={caption ?? 'Location'}>
        <div className="geocard__radar" aria-hidden="true"><span /><span /><span /><i /></div>
        <figcaption className="geocard__body">
          <p className="geocard__k">{variant === 'exposure' ? 'A stalker can find you here' : 'Where the photos cluster'}</p>
          {pins.map((p, i) => (
            <p key={i} className="geocard__coords mono">
              {fmtCoordPair(p.lat, p.lon)}{p.count ? <b className="geocard__n">{p.count} photo{p.count === 1 ? '' : 's'}</b> : null}
            </p>
          ))}
          {reason && <p className="muted small geocard__why">{reason}</p>}
          {optIn && phase === 'card' && signedIn && configured && (
            <div className="geocard__optin">
              <p className="small">Loading the map asks Amazon Location for tiles around this spot, so the map service learns the approximate area. Your photo is never sent.</p>
              <button type="button" className="btn btn--line btn--sm" onClick={() => setPhase('loading')}>Show on map</button>
            </div>
          )}
          {signedIn && (
            <a className="geocard__link mono small" href={`https://www.openstreetmap.org/?mlat=${pins[0].lat}&mlon=${pins[0].lon}#map=16/${pins[0].lat}/${pins[0].lon}`} target="_blank" rel="noreferrer noopener">
              Open in OpenStreetMap ↗ <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </figcaption>
      </figure>
    );
  }

  return (
    <figure className="geomap" aria-label={caption ?? 'Map'}>
      <div className="geomap__frame" style={{ height }}>
        <div ref={host} className="geomap__map" role="region" aria-label={caption ?? 'Map of the photo location'} />
        {phase === 'loading' && <div className="geomap__loading mono" role="status">Locating…</div>}
        <span className="geomap__badge mono" aria-hidden="true">{variant === 'exposure' ? '◉ EXPOSED' : '◉ CLUSTERS'}</span>
      </div>
      <figcaption className="geomap__cap mono small">{coordLine}{caption ? ` · ${caption}` : ''}</figcaption>
    </figure>
  );
}
