import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Stamps a build id into sw.js so the file's bytes change on every build (browsers then update the worker).
function swBuildId(): Plugin {
  let outDir = 'dist';
  return {
    name: 'dyf-sw-build-id',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const f = join(outDir, 'sw.js');
      if (!existsSync(f)) return;
      const id = Date.now().toString(36);
      writeFileSync(f, readFileSync(f, 'utf8').replace(/__BUILD_ID__/g, id));
    },
  };
}

export default defineConfig({
  plugins: [react(), swBuildId()],
  build: {
    sourcemap: false,
    manifest: 'asset-manifest.json', // read by sw.js to precache the lazy chunks the offline local checker needs
    chunkSizeWarningLimit: 900,
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
