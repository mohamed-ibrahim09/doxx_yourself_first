// MOCK MODE ONLY. An offline, vector-free dark "city" style so the map component can be
// demonstrated/screenshotted without calling Amazon Location. Never ships in production.
type Pt = [number, number];

function rng(seed: number) {
  let s = seed;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}

export function mockMapStyle(lat: number, lon: number) {
  const r = rng(Math.round(lat * 1000 + lon * 1000));
  const minor: Pt[][] = [];
  const major: Pt[][] = [];
  const span = 0.16, step = 0.0042;
  for (let i = -span; i <= span; i += step) {
    const j = (r() - 0.5) * 0.0012;
    const line: Pt[] = []; const line2: Pt[] = [];
    for (let k = -span; k <= span; k += span / 4) {
      line.push([lon + k, lat + i + j + Math.sin(k * 90) * 0.0006]);
      line2.push([lon + i + j + Math.cos(k * 80) * 0.0006, lat + k]);
    }
    const big = Math.abs(Math.round(i / step)) % 5 === 0;
    (big ? major : minor).push(line, line2);
  }
  major.push([[lon - span, lat - span * 0.6], [lon, lat + 0.002], [lon + span, lat + span * 0.7]]);
  const river: Pt[] = [];
  for (let k = -span; k <= span; k += 0.01) river.push([lon + k, lat - 0.035 + Math.sin(k * 40) * 0.008]);
  const riverPoly = [...river, ...river.slice().reverse().map(([x, y]) => [x, y - 0.006] as Pt), river[0]];
  const park = (cx: number, cy: number, w: number): Pt[] => [[cx - w, cy - w * 0.7], [cx + w, cy - w * 0.7], [cx + w, cy + w * 0.7], [cx - w, cy + w * 0.7], [cx - w, cy - w * 0.7]];
  const fc = (type: 'LineString' | 'Polygon', items: Pt[][]) => ({
    type: 'FeatureCollection' as const,
    features: items.map((c) => ({ type: 'Feature' as const, properties: {}, geometry: { type, coordinates: type === 'Polygon' ? [c] : c } as never })),
  });
  return {
    version: 8 as const,
    sources: {
      minor: { type: 'geojson' as const, data: fc('LineString', minor) },
      major: { type: 'geojson' as const, data: fc('LineString', major) },
      water: { type: 'geojson' as const, data: fc('Polygon', [riverPoly]) },
      parks: { type: 'geojson' as const, data: fc('Polygon', [park(lon + 0.012, lat + 0.01, 0.006), park(lon - 0.03, lat - 0.012, 0.009), park(lon + 0.05, lat + 0.03, 0.007)]) },
    },
    layers: [
      { id: 'bg', type: 'background' as const, paint: { 'background-color': '#0b1218' } },
      { id: 'water', type: 'fill' as const, source: 'water', paint: { 'fill-color': '#0d2233' } },
      { id: 'parks', type: 'fill' as const, source: 'parks', paint: { 'fill-color': '#0f2a1d' } },
      { id: 'minor', type: 'line' as const, source: 'minor', paint: { 'line-color': '#1b2733', 'line-width': 1.2 } },
      { id: 'major', type: 'line' as const, source: 'major', paint: { 'line-color': '#2c3d4d', 'line-width': 2.6 } },
    ],
  };
}
