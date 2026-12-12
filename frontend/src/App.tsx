import { Authenticator } from '@aws-amplify/ui-react';
import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { MOCK } from './env';
import { navigate, useRoute, type Route } from './router';
import { SessionProvider, useSession } from './session';
import { LogoMark } from './components/Logo';
import { useLang } from './lib/i18n';
import { AuthPanel } from './components/AuthPanel';
import { Landing } from './pages/Landing';
import { ScanPage } from './pages/ScanPage';
import { Admin } from './pages/Admin';
import { LocalPage } from './pages/LocalPage';

const Report = lazy(() => import('./pages/Report'));
const Dossier = lazy(() => import('./pages/Dossier').then((m) => ({ default: m.Dossier })));
const History = lazy(() => import('./pages/History').then((m) => ({ default: m.History })));

const TITLES: Record<string, string> = { scan: 'New scan', history: 'Case files', dossier: 'Case file', admin: 'Command center', local: 'Local check', signin: 'Sign in' };

export default function App() {
  return (
    <Authenticator.Provider>
      <SessionProvider>
        <Shell />
      </SessionProvider>
    </Authenticator.Provider>
  );
}

function Shell() {
  const route = useRoute();
  const s = useSession();
  const first = useRef(true);
  // SPA route changes: update the title and move focus to <main> so screen-reader users hear the new page.
  useEffect(() => {
    const a = route.parts[0];
    const name = a ? (a === 'dossier' && route.parts[2] === 'report' ? 'Exposure report' : TITLES[a]) : null;
    document.title = name ? `${name} · Doxx Yourself First` : 'Doxx Yourself First';
    if (first.current) { first.current = false; return; }
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [route.path]);
  return (
    <div className="app">
      <a href="#main" className="skip" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <Header route={route} />
      <main id="main" tabIndex={-1} className="main">
        <div className="page" key={route.parts[0] ?? ''}>
          <Routes route={route} status={s.status} />
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Header({ route }: { route: Route }) {
  const live = useSession();
  const { t, toggle, lang } = useLang();
  // Mock-only preview route renders the header as a signed-out visitor would see it.
  const s = MOCK && route.parts[0] === 'signin-preview' ? { ...live, status: 'unauthenticated' as const, me: null } : live;
  const first = route.parts[0] ?? '';
  const link = (to: string, label: string, key: string) => (
    <a href={`#${to}`} className={`nav__a${first === key ? ' is-on' : ''}`} aria-current={first === key ? 'page' : undefined}>{label}</a>
  );
  return (
    <header className="hdr">
      <a href="#/" className="brand" aria-label="Doxx Yourself First — home">
        <LogoMark />
        <span className="brand__txt">
          <span className="brand__name">Doxx Yourself First</span>
        </span>
      </a>
      <nav className="nav" aria-label="Primary">
        {link('/local', t('nav.local', 'Local check'), 'local')}
        {s.status === 'authenticated' && (
          <>
            {link('/scan', t('nav.scan', 'New scan'), 'scan')}
            {link('/history', t('nav.history', 'Case files'), 'history')}
            {s.me?.isAdmin && link('/admin', t('nav.admin', 'Command center'), 'admin')}
          </>
        )}
      </nav>
      <div className="who">
        {s.status === 'authenticated' ? (
          <>
            <span className="who__id" title={s.email ?? ''}>
              <i className={s.me?.isAdmin ? 'who__dot is-admin' : 'who__dot'} />
              {s.email}
              {s.me?.isAdmin && <b className="who__role">admin</b>}
            </span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { s.signOut(); navigate('/'); }}>{t('nav.signout', 'Sign out')}</button>
          </>
        ) : s.status === 'unauthenticated' ? (
          <a href="#/signin" className="btn btn--line btn--sm">{t('nav.signin', 'Sign in')}</a>
        ) : null}
        <button type="button" className="btn btn--ghost btn--sm" onClick={toggle} lang={lang === 'ar' ? 'en' : 'ar'} aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}>{lang === 'ar' ? 'English' : 'العربية'}</button>
      </div>
    </header>
  );
}

function Protected({ status, children }: { status: string; children: ReactNode }) {
  if (status === 'configuring') return <div className="loading">Checking clearance…</div>;
  if (status !== 'authenticated') {
    return (
      <div className="gate">
        <p className="gate__msg">Sign in to open case files. Scans are tied to your account and never shared.</p>
        <AuthPanel />
      </div>
    );
  }
  return <>{children}</>;
}

function SignIn({ status }: { status: string }) {
  useEffect(() => { if (status === 'authenticated') navigate('/scan'); }, [status]);
  return <div className="gate"><AuthPanel /></div>;
}

function Routes({ route, status }: { route: Route; status: string }) {
  const { t } = useLang();
  const [a, b] = route.parts;
  if (MOCK && a === 'signin-preview') {
    return <div className="gate"><AuthPanel /></div>;
  }
  switch (a) {
    case undefined: return <Landing />;
    case 'signin': return <SignIn status={status} />;
    case 'scan': return <Protected status={status}><ScanPage route={route} /></Protected>;
    case 'history': return <Protected status={status}><Suspense fallback={<div className="loading">Pulling case files…</div>}><History /></Suspense></Protected>;
    case 'local': return <LocalPage />;
    case 'dossier':
      return (
        <Protected status={status}>
          {route.parts[2] === 'report'
            ? <Suspense fallback={<div className="loading">Compiling report…</div>}><Report scanId={b ?? ''} /></Suspense>
            : <Suspense fallback={<div className="loading">Opening case file…</div>}><Dossier scanId={b ?? ''} /></Suspense>}
        </Protected>
      );
    case 'admin': return <Protected status={status}><Admin /></Protected>;
    default:
      return (
        <div className="empty">
          <h1 className="h2">No such page</h1>
          <p className="muted small">{t('nf.title', '404: this page is not in the dossier.')}</p>
          <p className="muted">The address <code>#{route.path}</code> doesn’t match anything here.</p>
          <a href="#/" className="btn btn--line">Back to start</a>
        </div>
      );
  }
}

const CONTROLS = [
  ['TLS via CloudFront', 'HTTPS end-to-end at the edge'],
  ['Presigned uploads', 'browser → S3, 60 s, 10 MB cap'],
  ['Private S3', 'Block Public Access, no ACLs'],
  ['Least-privilege IAM', 'instance role scoped per prefix'],
  ['IMDSv2', 'session tokens required'],
  ['No SSH', 'SSM Session Manager only'],
];

function Footer() {
  return (
    <footer className="ftr">
      <div className="posture" aria-label="Security posture">
        <span className="posture__h">Security posture</span>
        <ul>
          {CONTROLS.map(([k, v]) => (
            <li key={k}><i aria-hidden="true">✓</i><b>{k}</b><span>{v}</span></li>
          ))}
        </ul>
      </div>
      <div className="ftr__credit">
        <LogoMark size={22} />
        <p>Network &amp; Cloud Security course project · 2026</p>
      </div>
    </footer>
  );
}
