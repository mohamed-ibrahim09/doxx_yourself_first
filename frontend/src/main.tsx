import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Amplify } from 'aws-amplify';
import '@aws-amplify/ui-react/styles.css';
import './styles.css';
import { MOCK } from './env';
import { setApiBase } from './api';
import { setRuntimeConfig } from './config';
import { registerServiceWorker } from './pwa';
import type { RuntimeConfig } from './types';
import App from './App';
import { initMotion } from './lib/motion';

initMotion();
const root = createRoot(document.getElementById('root')!);

function configure(cfg: Pick<RuntimeConfig, 'userPoolId' | 'userPoolClientId'>) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: cfg.userPoolId,
        userPoolClientId: cfg.userPoolClientId,
        loginWith: { email: true },
      },
    },
  });
}

function fatal(message: string) {
  root.render(
    <div className="boot boot--error" role="alert">
      <strong>Console offline.</strong>
      <span>{message}</span>
    </div>,
  );
}

async function boot() {
  if (MOCK) {
    // Documentation/screenshot mode. Stripped from production builds.
    const mock = await import('./mock/install');
    mock.install();
    setRuntimeConfig({ region: 'us-east-1', mapApiKey: 'mock-map-key' });
    configure({ userPoolId: 'us-east-1_Mock00000', userPoolClientId: 'mockclientid00000000000000' });
  } else {
    let cfg: RuntimeConfig;
    try {
      const res = await fetch('/config.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`GET /config.json → HTTP ${res.status}`);
      cfg = (await res.json()) as RuntimeConfig;
      if (!cfg.userPoolId || !cfg.userPoolClientId) throw new Error('config.json is missing userPoolId / userPoolClientId');
    } catch (e) {
      // Offline (e.g. installed PWA): the local-only checker needs no config, no sign-in, no network.
      if (!navigator.onLine) {
        const { OfflineApp } = await import('./pages/OfflineApp');
        root.render(<StrictMode><OfflineApp /></StrictMode>);
        return;
      }
      fatal(`Runtime configuration could not be loaded. ${(e as Error).message}`);
      return;
    }
    setRuntimeConfig(cfg);
    configure(cfg);
    setApiBase(cfg.apiBase || '/api');
  }
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
registerServiceWorker();
