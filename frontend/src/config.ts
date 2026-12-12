import type { RuntimeConfig } from './types';

// Runtime config as fetched from /config.json (kept out of the build).
let cfg: Partial<RuntimeConfig> = {};

export function setRuntimeConfig(c: Partial<RuntimeConfig>) { cfg = { ...c }; }

/** Amazon Location settings. `key` is undefined when the deployment has no map key. */
export function getMapConfig(): { key: string | undefined; region: string } {
  return { key: cfg.mapApiKey || undefined, region: cfg.mapRegion || cfg.region || 'us-east-1' };
}

/** Mock mode registers an offline map style factory here (never set in production builds). */
type StyleFactory = (lat: number, lon: number) => object;
let mockStyle: StyleFactory | null = null;
export function setMockMapStyle(f: StyleFactory) { mockStyle = f; }
export function getMockMapStyle(): StyleFactory | null { return mockStyle; }
