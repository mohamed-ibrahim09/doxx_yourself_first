// Lazy chunk: case timeline, subject profile card and case notes.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Scan, ProfileTrait, SubjectProfile } from '../types';
import { loadChecked } from '../lib/fixit';
import { cleanNotes, loadNotes, NOTES_MAX, saveNotes } from '../lib/casefile';
import { CATEGORY_NAMES, caseRef, fmtDate } from '../util';
import '../styles/casefile.css';

/* ------------------------------ timeline ------------------------------ */
type IconName = 'camera' | 'upload' | 'exif' | 'ocr' | 'pii' | 'eye' | 'blur' | 'ai' | 'fix';
interface TItem { key: string; icon: IconName; time?: string; iso?: string; title: string; text: string }

const SOURCE_STEP: Record<string, { icon: IconName; title: string }> = {
  METADATA: { icon: 'exif', title: 'EXIF metadata scan' },
  TEXTRACT: { icon: 'ocr', title: 'OCR read the text in the image' },
  COMPREHEND: { icon: 'pii', title: 'PII detection on the text' },
  REKOGNITION: { icon: 'eye', title: 'Faces, objects and signs detected' },
  BEDROCK: { icon: 'ai', title: 'AI review of the image' },
};
const SOURCE_ORDER = ['METADATA', 'TEXTRACT', 'COMPREHEND', 'REKOGNITION', 'BEDROCK'];

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function deriveTimeline(scan: Scan): TItem[] {
  const out: TItem[] = [];
  const m = scan.metadata;
  if (m.takenAt) out.push({ key: 'taken', icon: 'camera', time: fmtDate(m.takenAt), iso: m.takenAt, title: 'Photo captured', text: 'Capture time as recorded by the camera in the EXIF block.' });
  out.push({ key: 'up', icon: 'upload', time: fmtDate(scan.createdAt), iso: scan.createdAt, title: 'Photo received, case opened', text: `Case DYF-${caseRef(scan.scanId)} opened. The original is held privately and expires on its own.` });
  if (m.hadExif) {
    const bits = [m.gps ? 'GPS position' : null, m.device ? 'device model' : null, m.takenAt ? 'capture time' : null].filter(Boolean);
    out.push({ key: 'exif', icon: 'exif', title: 'EXIF block read', text: bits.length ? `Found: ${bits.join(', ')}.` : 'An EXIF block was present but carried no sensitive fields.' });
  } else {
    out.push({ key: 'exif', icon: 'exif', title: 'EXIF block checked', text: 'The file carries no EXIF block.' });
  }
  const bySource = new Map<string, Scan['findings']>();
  scan.findings.forEach((f) => bySource.set(f.source, [...(bySource.get(f.source) ?? []), f]));
  SOURCE_ORDER.forEach((s) => {
    const fs = bySource.get(s);
    if (!fs?.length || (s === 'METADATA' && m.hadExif)) {
      // metadata findings are folded into the EXIF entry above
      if (s === 'METADATA' && fs?.length) out[out.length - 1].text += ` ${plural(fs.length, 'finding')} raised.`;
      return;
    }
    const cats = [...new Set(fs.map((f) => f.category))].map((c) => CATEGORY_NAMES[c as Category]).join(', ');
    out.push({ key: s, icon: SOURCE_STEP[s].icon, title: SOURCE_STEP[s].title, text: `${plural(fs.length, 'finding')} (${cats}).` });
  });
  if (scan.safe.available) {
    out.push({ key: 'blur', icon: 'blur', title: 'Safe copy produced', text: `${plural(scan.safe.blurredCount, 'region')} blurred${m.hadExif || m.gps ? '; metadata stripped' : ''}.` });
  }
  const av = scan.attackerView;
  if (av) {
    out.push({ key: 'ai', icon: 'ai', title: 'AI assessment', text: `Risk ${av.riskScore} of 100, ${av.riskLevel}. ${plural(av.inferences.length, 'inference')} drawn${av.model ? ` by ${av.model}` : ''}.` });
  }
  if (scan.fixIt?.length) {
    const done = scan.fixIt.filter((i) => i.done).length;
    const mine = scan.fixIt.filter((i) => !i.done && loadChecked(scan.scanId).has(i.id)).length;
    out.push({ key: 'fix', icon: 'fix', title: 'Fix-it checklist', text: `${done} of ${scan.fixIt.length} handled by the app${mine ? `, ${mine} more ticked by you` : ''}.` });
  }
  return out;
}

const PATHS: Record<IconName, string> = {
  camera: 'M2 5h3l1-2h4l1 2h3v8H2z M8 6.5a2.5 2.5 0 1 0 .01 0',
  upload: 'M8 11V3 M4.5 6.5 8 3l3.5 3.5 M3 13h10',
  exif: 'M3 2h7l3 3v9H3z M10 2v3h3 M5.5 8h5 M5.5 10.5h5',
  ocr: 'M3 4V2h2 M11 2h2v2 M13 12v2h-2 M5 14H3v-2 M5.5 11 8 5l2.5 6 M6.3 9.3h3.4',
  pii: 'M8 8a2.6 2.6 0 1 0 .01 0 M3 14c.6-3 2.6-4.2 5-4.2s4.4 1.2 5 4.2',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z M8 6.2a1.8 1.8 0 1 0 .01 0',
  blur: 'M2 4h12 M2 8h12 M2 12h12 M5 2v12 M11 2v12',
  ai: 'M8 2l1.4 3.6L13 7l-3.6 1.4L8 12 6.6 8.4 3 7l3.6-1.4z M12.5 11l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z',
  fix: 'M3 8.5l3.2 3.2L13 4.5',
};
function Icon({ n }: { n: IconName }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={PATHS[n]} /></svg>;
}

export function CaseTimeline({ scan }: { scan: Scan }) {
  const items = useMemo(() => deriveTimeline(scan), [scan]);
  return (
    <div className="ctl">
      <p className="dmeta ctl__lead">How this case was built, in {items.length} steps, from what the scan already holds.</p>
      <ol className="ctl__list">
        {items.map((it) => (
          <li key={it.key} className="ctl__item">
            <span className="ctl__ico"><Icon n={it.icon} /></span>
            <div className="ctl__body">
              <div className="ctl__top">
                <b>{it.title}</b>
                {it.time && <time className="ctl__time" dateTime={it.iso}>{it.time}</time>}
              </div>
              <p className="ctl__txt">{it.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* --------------------------- subject profile --------------------------- */
const CONF_WORD = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' } as const;
const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const sevConf = (s: string): ProfileTrait['confidence'] => (s === 'CRITICAL' || s === 'HIGH' ? 'HIGH' : s === 'MEDIUM' ? 'MEDIUM' : 'LOW');

/**
 * Basic profile derived on the client when the API sent none. It never copies inference text, names, coordinates
 * or addresses: only coarse, generic statements keyed off what kinds of signals exist.
 */
export function deriveProfile(scan: Scan): SubjectProfile | null {
  const av = scan.attackerView;
  const traits: ProfileTrait[] = [];
  const m = scan.metadata;
  if (m.device) traits.push({ label: 'Device', value: clip(m.device.split('·')[0].trim(), 48), confidence: 'HIGH', evidence: 'Recorded in the photo’s EXIF block' });
  if (m.gps) traits.push({ label: 'Likely area', value: 'Location in EXIF (coordinates not shown here)', confidence: 'HIGH', evidence: 'GPS position embedded in the original file' });
  else if (av?.geoClues?.length) {
    const c = av.geoClues[0];
    traits.push({ label: 'Likely area', value: clip(c.clue), confidence: c.confidence, evidence: 'Worked out from the blurred safe copy' });
  }
  if (av?.timeOfDay) traits.push({ label: 'Routine', value: `Photo taken ${clip(av.timeOfDay, 60)}`, confidence: 'MEDIUM', evidence: 'Light and shadows in the image' });
  const rules: [RegExp, string, string][] = [
    [/\b(fly|flight|travel|trip|away|abroad|boarding|airport|empty)\b/i, 'Travel', 'Travel plans can be worked out'],
    [/\b(live|lives|home|address|resid|street|neighbou?rhood|block)\b/i, 'Home', 'Where you live can be narrowed down'],
    [/\b(work|office|employer|school|campus|uni(versity)?)\b/i, 'Workplace/School', 'A workplace or school may be identifiable'],
    [/\b(name|identity|identif)\b/i, 'Identity', 'Your real name may be recoverable'],
    [/\b(phish|email|contact|phone|message)\b/i, 'Reachability', 'You could be contacted or phished'],
    [/\b(car|vehicle|plate|sedan)\b/i, 'Vehicle', 'Your vehicle can be recognised'],
  ];
  const used = new Set<string>();
  av?.inferences.forEach((inf) => {
    for (const [re, label, value] of rules) {
      if (used.has(label) || !re.test(inf.title)) continue;
      used.add(label);
      traits.push({ label, value, confidence: sevConf(inf.severity), evidence: 'Supported by the attacker’s-view inferences' });
      break;
    }
  });
  const top = traits.slice(0, 8);
  if (!top.length) return null;
  const labels = top.map((t) => t.label.toLowerCase());
  const summary = `From this one photo a stranger could probably work out: ${labels.slice(0, 5).join(', ')}${labels.length > 5 ? ' and more' : ''}.`;
  return { summary, traits: top };
}

export function ProfileCard({ scan }: { scan: Scan }) {
  const given = scan.attackerView?.profile;
  const derived = !(given && given.traits?.length);
  const profile = derived ? deriveProfile(scan) : given!;
  return (
    <div className="prof">
      {profile ? (
        <>
          <p className="prof__sum">{profile.summary}</p>
          <ul className="prof__traits">
            {profile.traits.slice(0, 8).map((t, i) => (
              <li key={`${t.label}-${i}`} className="trait">
                <div className="trait__k">{t.label}</div>
                <div className="trait__v">
                  <span>{t.value}</span>
                  {t.evidence && <span className="trait__ev">{t.evidence}</span>}
                </div>
                <div className="trait__conf">{CONF_WORD[t.confidence]}<span className="sr-only"> confidence</span></div>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="dmeta">Nothing in this scan lets a stranger build a profile of you.</p>}
      <p className="dmeta">Profiles are generalised and carry no names or exact values. {derived ? 'This one was assembled in your browser from the metadata and findings above.' : 'It comes from the AI analyst.'}</p>
    </div>
  );
}

/* ------------------------------- notes ------------------------------- */
export function CaseNotes({ scanId }: { scanId: string }) {
  const [text, setText] = useState(() => loadNotes(scanId));
  const [state, setState] = useState<'saved' | 'dirty' | 'error'>('saved');
  const first = useRef(true);
  useEffect(() => { setText(loadNotes(scanId)); setState('saved'); first.current = true; }, [scanId]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setState('dirty');
    const t = window.setTimeout(() => setState(saveNotes(scanId, text) ? 'saved' : 'error'), 400);
    return () => window.clearTimeout(t);
  }, [text, scanId]);
  const left = NOTES_MAX - text.length;
  return (
    <div className="notes">
      <label htmlFor="case-notes" className="notes__lbl">Your private notes on this case (plain text, up to {NOTES_MAX} characters, saved in this browser only)</label>
      <textarea
        id="case-notes" className="notes__ta" rows={6} maxLength={NOTES_MAX} value={text}
        onChange={(e) => setText(cleanNotes(e.target.value))} spellCheck autoComplete="off" aria-describedby="notes-hint notes-count"
        placeholder="e.g. what to fix first, what to ask the friend who posted it"
      />
      <div className="notes__row">
        <p id="notes-hint" className={`notes__hint${state === 'error' ? ' is-err' : ''}`} role={state === 'error' ? 'alert' : undefined}>
          {state === 'error' ? 'Could not save: browser storage is unavailable. Notes stay on this page only.' : 'Saved locally in this browser, never uploaded.'}
        </p>
        <p id="notes-count" className={`notes__count${left < 80 ? ' is-low' : ''}`}>{text.length}/{NOTES_MAX}</p>
        {text && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setText('')}>Clear notes</button>}
      </div>
      <p className="dmeta">Keep notes free of passwords and personal identifiers. They appear in the printable report only if you tick “Include case notes” there.</p>
    </div>
  );
}

