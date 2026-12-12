import { HeroCycle } from '../components/HeroCycle';
import { navigate } from '../router';
import { setHandoff, useDropZone } from '../lib/motion';
import { useRef, useState } from 'react';
import { Ticker } from '../components/Ticker';
import { useSession } from '../session';
import '../styles/landing.css';

const TRUST: [string, string][] = [
  ['Zero-upload local mode', 'Metadata is read and removed on your device. The photo never leaves it.'],
  ['Private by default', 'Case files are visible only to you. Storage is private, with no public access.'],
  ['Least-privilege AWS', 'The backend role is scoped per prefix. Uploads use 60-second presigned links.'],
  ['Auto-deleted originals', 'Originals expire after 24 h, or immediately when you burn them. Safe copies expire after 7 days.'],
];

const LOOKS_FOR = [
  ['Hidden metadata', 'GPS coordinates, camera model and capture time buried in EXIF.'],
  ['Readable text', 'Boarding passes, street signs, labels, badges, screens.'],
  ['Vehicles', 'License plates and distinctive cars that repeat across posts.'],
  ['Faces', 'People in the frame who never agreed to be posted.'],
  ['Places', 'Landmarks and storefronts that pin down a neighbourhood.'],
  ['Inferences', 'What all of it adds up to: routine, home, travel, contacts.'],
];

/** Landing drop-zone: pulses when a file is dragged anywhere over the page and reacts when it is over the zone. Drops go to the zero-upload local check. */
function TryDrop() {
  const input = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState('');
  const take = (f: File) => {
    if (!f.type.startsWith('image/')) { setErr(`“${f.name}” is not an image.`); return; }
    setErr(''); setHandoff(f); navigate('/local');
  };
  const dz = useDropZone(take);
  return (
    <section className="landdrop" aria-labelledby="try">
      <div className={`dropzone${dz.over ? ' is-drag' : ''}${dz.armed ? ' is-armed' : ''}`} {...dz.props}>
        <svg className="drop__icon" viewBox="0 0 64 64" aria-hidden="true">
          <path d="M8 20V8h12M44 8h12v12M56 44v12H44M20 56H8V44" fill="none" stroke="currentColor" strokeWidth="2.5" />
          <path d="M32 42V22M23 30l9-9 9 9" fill="none" stroke="currentColor" strokeWidth="2.5" />
        </svg>
        <div className="dropzone__txt">
          <h2 id="try" className="h2">{dz.over ? 'Release to check it' : 'Try it on one of your photos'}</h2>
          <p className="muted">Drop a photo here. It opens the local check: metadata is read and removed on your device, nothing is uploaded.</p>
        </div>
        <button type="button" className="btn btn--signal" onClick={() => input.current?.click()}>Choose a photo</button>
        <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a photo for the local check"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) take(f); e.target.value = ''; }} />
        {err && <div className="alert" role="alert"><b>Rejected</b><span>{err}</span></div>}
      </div>
    </section>
  );
}

export function Landing() {
  const s = useSession();
  const start = s.status === 'authenticated' ? '#/scan' : '#/signin';
  return (
    <div className="landing stag">
      <Ticker />
      <section className="hero">
        <div className="hero__copy">
          <p className="hero__kicker">Network &amp; Cloud Security · OSINT self-audit</p>
          <h1 className="hero__h">
            <span>See what a stalker sees</span>
            <span className="hero__h2">before you post.</span>
          </h1>
          <p className="hero__lede">
            Check a photo the way an attacker would: hidden metadata, readable text, plates, faces and places.
            You get a severity-rated exposure report and a clean copy that is safe to share.
          </p>
          <div className="hero__cta">
            <a className="btn btn--signal btn--lg" href={start}>Scan a photo</a>
            <a className="btn btn--line btn--lg" href="#/local">Check locally, no upload</a>
            {s.status === 'authenticated' && <a className="btn btn--ghost btn--lg" href="#/history">Open case files</a>}
          </div>
        </div>
        <HeroCycle />
      </section>

      <section className="trust" aria-labelledby="trust-h">
        <h2 id="trust-h" className="sr-only">Security and privacy commitments</h2>
        <ul className="trust__list">
          {TRUST.map(([t, d]) => (
            <li key={t}>
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="M10 2l6.5 2.5v5c0 4-2.7 6.9-6.5 8.5-3.8-1.6-6.5-4.5-6.5-8.5v-5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M7 10l2.2 2.2L13.2 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <b>{t}</b><span>{d}</span>
            </li>
          ))}
        </ul>
      </section>

      <TryDrop />

      <section className="steps" aria-labelledby="how">
        <h2 id="how" className="h2">How a scan runs</h2>
        <ol className="steps__list stag">
          <li><b>Drop evidence</b><span>Your photo goes straight from this browser to private, encrypted storage through a 60-second upload link.</span></li>
          <li><b>Profile exposure</b><span>Metadata is stripped and logged, text and objects are detected, and an AI analyst writes up what can be inferred.</span></li>
          <li><b>Read the dossier</b><span>Every leak is boxed on the image with a severity. Share the safe, blurred copy — or burn the original.</span></li>
        </ol>
      </section>

      <section className="looks" aria-labelledby="looks">
        <h2 id="looks" className="h2">What gets flagged</h2>
        <dl className="looks__grid stag">
          {LOOKS_FOR.map(([t, d]) => (<div key={t}><dt>{t}</dt><dd>{d}</dd></div>))}
        </dl>
      </section>
    </div>
  );
}
