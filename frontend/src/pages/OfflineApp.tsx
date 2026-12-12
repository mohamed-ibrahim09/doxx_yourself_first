import { LocalScanLazy as LocalScan } from '../components/LocalScanLazy';
import { LogoMark } from '../components/Logo';

/** Shown only when the app shell loaded offline and /config.json could not be fetched. */
export function OfflineApp() {
  return (
    <div className="app">
      <header className="hdr">
        <span className="brand">
          <LogoMark />
          <span className="brand__txt"><span className="brand__name">Doxx Yourself First</span></span>
        </span>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <div className="alert" role="status"><b>You are offline</b><span>Sign-in and full scans need a connection. The local check below still works.</span></div>
        <div className="scan" style={{ marginTop: 24 }}>
          <h1 className="h1">Local check</h1>
          <LocalScan />
        </div>
      </main>
      <footer className="ftr"><div className="ftr__credit"><LogoMark size={22} /><p>Network &amp; Cloud Security course project · 2026</p></div></footer>
    </div>
  );
}
