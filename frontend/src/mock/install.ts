// MOCK MODE ONLY — loaded via dynamic import behind `if (MOCK)` in main.tsx,
// so none of this ships in the production bundle.
import { ApiError, installApi, type ApiImpl } from '../api';
import { setFixedSession } from '../session';
import type { AdminStats, AskReply, Context, Correlation, Scan, ScanSummary } from '../types';
import { CONTEXT_LABEL } from '../types';
import { saveStatus } from '../lib/casefile';
import { setMockMapStyle } from '../config';
import { mockMapStyle } from './mapStyle';
import { sceneSvg, ratio, REGIONS } from './scene';

const ORIGINAL = sceneSvg(false);
const SAFE = sceneSvg(true);
const MAIN_ID = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77';
const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mainScan(scanId = MAIN_ID, createdAt = ago(4)): Scan {
  return {
    scanId, createdAt, status: 'ANALYZED',
    image: { width: 1200, height: 800 },
    metadata: { hadExif: true, gps: { lat: 30.09126, lon: 31.34017 }, device: 'Apple iPhone 14 Pro · iOS 17.4', takenAt: '2026-03-12T17:42:09Z' },
    findings: [
      { id: 'f1', category: 'TRAVEL', label: 'Boarding pass', detail: 'OCR reads “ADEL/NOUR MS · CAI → IST · TK691 · 14MAR · SEAT 14A”. Barcode region is intact and decodable.', confidence: 97.4, severity: 'CRITICAL', box: ratio(REGIONS.pass), source: 'TEXTRACT', blurred: true },
      { id: 'f6', category: 'LOCATION', label: 'GPS coordinates in EXIF', detail: 'Lat 30.09126, Lon 31.34017 — accurate to ~5 m. Resolves to a single residential block.', confidence: 100, severity: 'CRITICAL', box: null, source: 'METADATA', blurred: false },
      { id: 'f2', category: 'VEHICLE', label: 'License plate', detail: 'Egyptian private plate, characters “ق ص ر 4721” legible at 92% confidence.', confidence: 92.1, severity: 'HIGH', box: ratio(REGIONS.plate), source: 'REKOGNITION', blurred: true },
      { id: 'f3', category: 'LOCATION', label: 'Street sign', detail: 'Text “EL-NOZHA ST · Block 12 · Heliopolis” matches the GPS fix within 40 m.', confidence: 95.8, severity: 'HIGH', box: ratio(REGIONS.sign), source: 'TEXTRACT', blurred: true },
      { id: 'f5', category: 'CONTACT', label: 'Email on phone screen', detail: '“nour.adel88@mailbox.test” readable on a booking confirmation, with a reservation reference.', confidence: 88.6, severity: 'HIGH', box: ratio(REGIONS.email), source: 'COMPREHEND', blurred: true },
      { id: 'f4', category: 'FACE', label: 'Face', detail: 'One adult face, frontal, well lit — usable for reverse image search.', confidence: 99.2, severity: 'MEDIUM', box: ratio(REGIONS.face), source: 'REKOGNITION', blurred: true },
    ],
    attackerView: {
      riskScore: 87, riskLevel: 'CRITICAL',
      headline: 'Your home will be empty from 14 March — and this photo says exactly where it is.',
      inferences: [
        { title: 'You fly Cairo → Istanbul on 14 March, seat 14A', evidence: 'Boarding pass OCR “CAI → IST · TK691 · 14MAR”; booking email mentions “2 nights”.', severity: 'CRITICAL', findingIds: ['f1'] },
        { title: 'You live on El-Nozha St, Block 12, Heliopolis', evidence: 'EXIF GPS 30.09126, 31.34017 + street sign text agree within 40 m; photo taken at 17:42 local, a likely at-home hour.', severity: 'CRITICAL', findingIds: ['f6', 'f3'] },
        { title: 'Your full name is Nour Adel', evidence: 'Passenger name “ADEL/NOUR MS” on the pass; matches the local part of the visible email.', severity: 'HIGH', findingIds: ['f1', 'f5'] },
        { title: 'You can be phished with a convincing airline message', evidence: 'Email address + reservation “Q7XK2P” + flight number give everything needed for a pretext.', severity: 'HIGH', findingIds: ['f5'] },
        { title: 'Your car can be recognised on the street', evidence: 'White sedan, plate “ق ص ر 4721”, parked at the same location as the GPS fix.', severity: 'MEDIUM', findingIds: ['f2'] },
      ],
      advice: [
        'Post the safe copy — the pass, plate, sign, screen and face are blurred and all EXIF is gone.',
        'Share travel photos after you’re back, not before you leave.',
        'Turn off location tagging for the camera app (Settings → Privacy → Location Services → Camera).',
        'Never photograph boarding passes; the barcode alone can open your booking.',
      ],
      geoClues: [
        { clue: 'Likely a Heliopolis side street, Cairo', evidence: 'Street sign style, low-rise sand-coloured blocks and a minaret on the skyline match north-east Cairo.', confidence: 'HIGH' },
        { clue: 'Left-hand-drive traffic, Egyptian plate format', evidence: 'The parked sedan carries a blue-banded Arabic plate of the Egyptian private format.', confidence: 'HIGH' },
        { clue: 'Within walking distance of a mosque', evidence: 'A minaret rises about 150 m behind the person; it narrows the block to a few streets.', confidence: 'MEDIUM' },
        { clue: 'Probably a residential, not commercial, street', evidence: 'No shopfronts or signage other than the street name; cars parked kerbside.', confidence: 'LOW' },
      ],
      timeOfDay: 'late afternoon (sun low in the west, long shadows)',
      model: 'Claude Haiku 5.5',
      profile: {
        summary: 'A frequent traveller who lives in north-east Cairo, uses a recent iPhone and parks a white sedan outside home.',
        traits: [
          { label: 'Device', value: 'Recent Apple iPhone', confidence: 'HIGH', evidence: 'Model recorded in EXIF' },
          { label: 'Likely area', value: 'North-east Cairo, within a few streets', confidence: 'HIGH', evidence: 'GPS in EXIF agrees with the street sign' },
          { label: 'Routine', value: 'At home around late afternoon on weekdays', confidence: 'MEDIUM', evidence: 'Capture time and light' },
          { label: 'Travel', value: 'Flies abroad in mid-March for a short stay', confidence: 'HIGH', evidence: 'Boarding pass and booking screen' },
          { label: 'Vehicle', value: 'White private sedan', confidence: 'MEDIUM' },
          { label: 'Reachability', value: 'Can be phished with an airline pretext', confidence: 'HIGH' },
          { label: 'Workplace/School', value: 'Nothing visible', confidence: 'LOW' },
        ],
      },
    },
    fixIt: [
      { id: 'strip-exif', action: 'Strip GPS & metadata', reason: 'The safe copy carries no EXIF, so the location, device and time are gone.', severity: 'CRITICAL', done: true },
      { id: 'blur-text', action: 'Blur readable text', reason: 'Boarding pass, street sign and screen text are blurred in the safe copy.', severity: 'HIGH', done: true },
      { id: 'blur-faces', action: 'Blur faces and licence plates', reason: 'One face and one plate were pixelated in the safe copy.', severity: 'HIGH', done: true },
      { id: 'post-later', action: 'Post after you are back from the trip', reason: 'The photo reveals travel on 14 March; posting before leaving advertises an empty home.', severity: 'HIGH', done: false },
      { id: 'crop-skyline', action: 'Crop out the minaret and skyline', reason: 'Landmarks behind you narrow the location to a few streets even after blurring.', severity: 'MEDIUM', done: false },
      { id: 'delete-original', action: 'Burn the original upload', reason: 'The unedited photo still sits in storage until it expires.', severity: 'MEDIUM', done: false },
    ],
    safe: { available: true, blurredCount: 5 },
    originalAvailable: true,
    urls: { original: ORIGINAL, safe: SAFE },
  };
}

type Kind = 'main' | 'work' | 'gym' | 'parcel' | 'sunset' | 'failed';

/** Variants exercise the UI: with/without profile, findingIds, GPS, geo clues, fix-it, EXIF, failed analysis. */
function variantScan(kind: Kind, scanId: string, createdAt: string, headline?: string): Scan {
  const base = mainScan(scanId, createdAt);
  const av = base.attackerView!;
  switch (kind) {
    case 'main': return base;
    case 'work': { // HIGH: profile + findingIds, GPS present
      const findings: Scan['findings'] = [
        { ...base.findings[3], id: 'w1', label: 'Office entrance sign', detail: 'Company name and floor on the wall sign behind you, readable at 95% confidence.', category: 'PLACE', severity: 'HIGH' },
        { ...base.findings[4], id: 'w2', label: 'Employee badge', detail: 'A badge on a lanyard shows a staff photo and an ID number on the screen edge.', category: 'IDENTITY', severity: 'HIGH' },
        { ...base.findings[5], id: 'w3', label: 'Face', severity: 'MEDIUM' },
        { ...base.findings[1], severity: 'HIGH' },
      ];
      return {
        ...base, findings, safe: { available: true, blurredCount: 3 },
        attackerView: {
          ...av, riskScore: 72, riskLevel: 'HIGH', headline: headline ?? 'Your office, your badge and your face are in one lunch-break photo.',
          inferences: [
            { title: 'You work in the building shown on the wall sign', evidence: 'Sign text plus the lanyard badge; EXIF GPS places the photo at the same address.', severity: 'HIGH', findingIds: ['w1', 'w2', 'f6'] },
            { title: 'Your badge could be cloned or used for pretexting', evidence: 'The badge layout and ID format are visible even at a small size.', severity: 'HIGH', findingIds: ['w2'] },
            { title: 'You can be found by reverse image search', evidence: 'A clear frontal face with no blur in the original.', severity: 'MEDIUM', findingIds: ['w3'] },
          ],
          advice: ['Post the safe copy: the badge, sign and face are blurred.', 'Never photograph badges or lanyards.', 'Turn off location tagging for the camera app.'],
          geoClues: av.geoClues?.slice(0, 2), timeOfDay: 'midday (short shadows, high sun)',
          profile: {
            summary: 'An office worker with a company badge who eats lunch near the workplace; the employer can be named from the photo.',
            traits: [
              { label: 'Workplace/School', value: 'Employer identifiable from signage', confidence: 'HIGH', evidence: 'Wall sign and badge' },
              { label: 'Likely area', value: 'Business district, one building', confidence: 'HIGH' },
              { label: 'Routine', value: 'Lunch break around midday', confidence: 'MEDIUM' },
              { label: 'Reachability', value: 'Can be impersonated through the badge format', confidence: 'MEDIUM' },
            ],
          },
        },
        fixIt: base.fixIt?.slice(0, 4),
      };
    }
    case 'gym': { // HIGH: no profile, only some findingIds, no GPS
      const findings: Scan['findings'] = [
        { ...base.findings[3], id: 'g1', label: 'Gym name on the wall', detail: 'Branch name and logo behind the mirror point to one gym.', category: 'PLACE', severity: 'HIGH' },
        { ...base.findings[4], id: 'g2', label: 'Membership app on phone', detail: 'The screen shows a check-in time and a locker number.', category: 'SCREEN', severity: 'HIGH' },
        { ...base.findings[5], id: 'g3', label: 'Face', severity: 'MEDIUM' },
      ];
      return {
        ...base, findings, safe: { available: true, blurredCount: 3 },
        metadata: { hadExif: true, gps: null, device: 'Samsung Galaxy S24 · Android 14', takenAt: new Date(Date.parse(createdAt) - 3600000).toISOString() },
        attackerView: {
          ...av, riskScore: 64, riskLevel: 'HIGH', headline: headline ?? 'Your gym, your arrival time and your locker number: all in one mirror selfie.',
          inferences: [
            { title: 'You train at this gym early in the morning', evidence: 'Gym branding plus a 06:30 check-in on the phone screen.', severity: 'HIGH', findingIds: ['g1', 'g2'] },
            { title: 'Your locker can be targeted', evidence: 'A locker number is readable on the membership screen.', severity: 'HIGH' },
            { title: 'You can be recognised from the photo', evidence: 'A frontal, well-lit face.', severity: 'MEDIUM', findingIds: ['g3'] },
          ],
          advice: ['Post the safe copy.', 'Crop out the phone screen before posting.'],
          geoClues: av.geoClues?.slice(2, 3), timeOfDay: 'early morning (flat artificial light)', profile: null,
        },
        fixIt: base.fixIt?.slice(0, 3),
      };
    }
    case 'parcel': { // MEDIUM: no EXIF, no geo clues, no findingIds, no profile
      const findings: Scan['findings'] = [
        { ...base.findings[4], id: 'p1', label: 'Delivery label', detail: 'A surname and a flat number are printed on the parcel label.', category: 'DOCUMENT', severity: 'MEDIUM' },
        { ...base.findings[3], id: 'p2', label: 'Door number', detail: 'A door number is visible on the right.', category: 'TEXT', severity: 'LOW' },
      ];
      return {
        ...base, findings, safe: { available: true, blurredCount: 2 },
        metadata: { hadExif: false, gps: null, device: null, takenAt: null },
        attackerView: {
          ...av, riskScore: 41, riskLevel: 'MEDIUM', headline: headline ?? 'A delivery label gives away a surname and a flat number.',
          inferences: [
            { title: 'You receive parcels at a flat whose address is on the label', evidence: 'Label text with a surname and a flat number.', severity: 'MEDIUM' },
            { title: 'Someone could pose as the courier', evidence: 'Carrier and tracking format are visible.', severity: 'LOW' },
          ],
          advice: ['Blur labels before posting.'], geoClues: undefined, timeOfDay: null, profile: undefined,
        },
        fixIt: [base.fixIt![1], base.fixIt![5]].map((x, i) => ({ ...x, done: i === 0 })),
      };
    }
    case 'sunset': { // LOW: one finding with no box, device only, no fix-it
      return {
        ...base,
        findings: [{ ...base.findings[3], id: 's1', label: 'Skyline landmark', detail: 'A well-known tower on the skyline narrows the city, not the street.', category: 'PLACE', severity: 'LOW', box: null, source: 'BEDROCK', blurred: false }],
        safe: { available: true, blurredCount: 0 },
        metadata: { hadExif: true, gps: null, device: 'Google Pixel 8', takenAt: null },
        attackerView: {
          ...av, riskScore: 12, riskLevel: 'LOW', headline: headline ?? 'Sunset over the Nile. Nothing here an attacker can use.',
          inferences: [{ title: 'You were somewhere in the city centre', evidence: 'One recognisable tower, nothing narrower.', severity: 'LOW' }],
          advice: ['Fine to post as is.'], geoClues: undefined, timeOfDay: 'sunset', profile: undefined,
        },
        fixIt: undefined,
      };
    }
    case 'failed':
      return { ...base, status: 'FAILED', findings: [], attackerView: null, safe: { available: false, blurredCount: 0 }, fixIt: undefined, metadata: { hadExif: false, gps: null, device: null, takenAt: null } };
  }
}

const SPECS: { id: string; age: number; kind: Kind; headline?: string }[] = [
  { id: MAIN_ID, age: 4, kind: 'main' },
  { id: 'c71e04b9-2a5d-4f3e-8b6a-0e9d1f2c3b4a', age: 190, kind: 'gym' },
  { id: '3e8a52d7-6b1c-49f0-a7d4-2c5b9e1f0a38', age: 520, kind: 'work' },
  { id: '5b2d8e1f-9c3a-4d7b-a6e5-1f0c2b3d4e5f', age: 1500, kind: 'parcel' },
  { id: 'e8f7a6b5-4c3d-4e2f-9a1b-0c9d8e7f6a5b', age: 4300, kind: 'sunset' },
  { id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', age: 8800, kind: 'failed' },
  { id: '8c4d1b6a-2f7e-4a93-b5c0-7d1e9a3f2b64', age: 11000, kind: 'parcel', headline: 'A courier slip shows a surname and a building entrance code.' },
  { id: '2f9b7e3c-0d5a-4c18-96e4-b3a7c1d5f802', age: 20000, kind: 'sunset', headline: 'A quiet beach at dusk. Safe to post as is.' },
];

const store = new Map<string, Scan>();
const specScan = (sp: (typeof SPECS)[number]) => variantScan(sp.kind, sp.id, ago(sp.age), sp.headline);
const SEED_CTX: Record<string, Context> = { [MAIN_ID]: 'public', 'c71e04b9-2a5d-4f3e-8b6a-0e9d1f2c3b4a': 'friends', '3e8a52d7-6b1c-49f0-a7d4-2c5b9e1f0a38': 'work' };
const CTX_NOTE: Record<Context, string> = {
  public: 'Anyone can see this audience, so the address and travel dates are the biggest exposure.',
  work: 'Colleagues and recruiters can match the badge and sign to your employer.',
  friends: 'A smaller audience, but photos get forwarded; the locker number should still go.',
  market: 'Buyers and strangers will look for your address, so keep the background anonymous.',
};
function withContext(sc: Scan, c: Context | null | undefined): Scan {
  if (!c) return sc;
  return { ...sc, context: c, attackerView: sc.attackerView ? { ...sc.attackerView, contextNote: CTX_NOTE[c] } : null };
}
SPECS.forEach((sp) => store.set(sp.id, withContext(sp.id === MAIN_ID ? mainScan() : specScan(sp), SEED_CTX[sp.id])));
const pendingCtx = new Map<string, Context>();
const pendingPrev = new Map<string, string>(); // new re-check scan id -> source scan id
const asked = new Map<string, number>();
const LIMIT = 8;

const summarize = (s: Scan): ScanSummary => ({
  scanId: s.scanId, createdAt: s.createdAt, status: s.status, riskScore: s.attackerView?.riskScore ?? null, riskLevel: s.attackerView?.riskLevel ?? null,
  findingsCount: s.findings.length, headline: s.attackerView?.headline ?? null,
  context: s.context ?? null, model: s.attackerView?.model ?? null,
});
const HISTORY: ScanSummary[] = SPECS.map((sp) => summarize(store.get(sp.id)!));

// Seed one "mitigated" case so the list shows both statuses (only once; the user can change it afterwards).
try {
  if (!window.localStorage.getItem('dyf:mock-seeded')) {
    saveStatus('c71e04b9-2a5d-4f3e-8b6a-0e9d1f2c3b4a', 'MITIGATED'); saveStatus('e8f7a6b5-4c3d-4e2f-9a1b-0c9d8e7f6a5b', 'MITIGATED');
    window.localStorage.setItem('dyf:mock-seeded', '1');
  }
} catch { /* storage unavailable */ }

const STATS: AdminStats = {
  totalScans: 1284, analyzedScans: 1247, avgRisk: 58.3, highRiskCount: 412, last24h: 96, gpsLeaksStripped: 538,
  byCategory: { LOCATION: 812, FACE: 1033, TEXT: 644, CONTACT: 287, VEHICLE: 351, TRAVEL: 129, SCREEN: 402, DOCUMENT: 176, IDENTITY: 233, PLACE: 498, OTHER: 64 },
  bySeverity: { LOW: 1410, MEDIUM: 1689, HIGH: 1102, CRITICAL: 428 },
  recent: [
    { scanRef: 'a3f9c2d1', riskScore: 87, riskLevel: 'CRITICAL', categories: ['TRAVEL', 'LOCATION', 'VEHICLE', 'CONTACT', 'FACE'], createdAt: ago(4) },
    { scanRef: '9d0e1f2a', riskScore: 72, riskLevel: 'HIGH', categories: ['LOCATION', 'PLACE', 'FACE'], createdAt: ago(23) },
    { scanRef: 'c71e04b9', riskScore: 64, riskLevel: 'HIGH', categories: ['PLACE', 'SCREEN', 'FACE'], createdAt: ago(190) },
    { scanRef: '4b5c6d7e', riskScore: 33, riskLevel: 'MEDIUM', categories: ['TEXT', 'DOCUMENT'], createdAt: ago(260) },
    { scanRef: 'e8f7a6b5', riskScore: 12, riskLevel: 'LOW', categories: ['OTHER'], createdAt: ago(4300) },
  ],
};

function mockCorrelation(ids: string[]): Correlation {
  return {
    headline: 'Three photos are enough to find your home, your car and your weekly routine.',
    riskLevel: 'CRITICAL',
    patterns: [
      { title: 'You likely live within ~1 km of El-Nozha St', evidence: 'Two photos carry GPS inside the same cluster, both taken on weekday evenings.', severity: 'CRITICAL' },
      { title: 'Same white sedan appears in every location', evidence: 'The same car, same plate fragment, parked at home and outside the gym.', severity: 'HIGH' },
      { title: 'You are away from home on a predictable schedule', evidence: 'A gym mirror selfie at 06:30 and a travel post on 14 March show when the flat is empty.', severity: 'HIGH' },
      { title: 'One phone took everything', evidence: 'Every photo reports the same device model, so an attacker can link anonymous posts to you.', severity: 'MEDIUM' },
    ],
    links: {
      sameDevice: true,
      locationClusters: [
        { approx: { lat: 30.09, lon: 31.34 }, count: Math.max(2, ids.length - 1) },
        { approx: { lat: 30.06, lon: 31.31 }, count: 1 },
      ],
      timeSpanHours: 53,
      sharedCategories: ['LOCATION', 'VEHICLE', 'FACE'],
    },
    advice: [
      'Turn off location tagging for the camera app so no photo carries GPS.',
      'Stop posting the same car and street in different photos; alternate or crop them.',
      'Delay posts by a few days so your live routine is not visible.',
      'Use the safe copies this tool produces instead of the originals.',
    ],
    scansUsed: ids.length,
    model: 'Claude Haiku 5.5',
  };
}

const mockApi: ApiImpl = {
  async correlate(ids) {
    await wait(1400);
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '').get('corr');
    if (q === '429') throw new ApiError(429, 'Too many correlation requests. Try again in a minute.', '/correlate');
    if (q === '404') throw new ApiError(404, 'One or more scans were not found.', '/correlate');
    if (q === '400') throw new ApiError(400, 'scanIds must contain 2 to 5 distinct scan ids.', '/correlate');
    return mockCorrelation(ids);
  },
  async health() { return { ok: true, service: 'dyf-api' }; },
  async me() {
    await wait(120);
    // `#/admin?denied=1` simulates a normal (non-admin) user hitting the admin API.
    const admin = !location.hash.includes('denied=1');
    return { sub: '00000000-mock-4000-8000-analyst00001', email: 'analyst@demo.local', groups: admin ? ['ADMIN'] : [], isAdmin: admin };
  },
  async createUpload(_type, context) {
    await wait(350);
    const scanId = crypto.randomUUID();
    if (context) pendingCtx.set(scanId, context);
    return { scanId, upload: { url: 'https://dyf-app.s3.amazonaws.com/', fields: { key: `originals/mock/${scanId}.jpg` } }, maxBytes: 10485760, expiresIn: 60 };
  },
  async uploadToS3(_t, _f, onProgress) {
    for (let p = 0; p <= 100; p += 20) { onProgress?.(p); await wait(180); }
  },
  async analyze(scanId) {
    await wait(new URLSearchParams(location.hash.split('?')[1] ?? '').get('hold') ? 600000 : 6500);
    const s = withContext(mainScan(scanId, new Date().toISOString()), pendingCtx.get(scanId));
    const src = pendingPrev.get(scanId) ? store.get(pendingPrev.get(scanId)!) : undefined;
    if (src) {
      // Re-check of a blurred, metadata-free copy: far less to find.
      const av = s.attackerView!;
      const keep = s.findings.filter((f) => f.id === 'f4' || f.id === 'f3').map((f) => ({ ...f, severity: 'LOW' as const, blurred: false, detail: 'Faint trace still visible after blurring.' }));
      const r: Scan = {
        ...s, findings: keep, metadata: { hadExif: false, gps: null, device: null, takenAt: null }, safe: { available: true, blurredCount: 0 },
        fixIt: undefined, originalAvailable: true,
        attackerView: {
          ...av, riskScore: 12, riskLevel: 'LOW', headline: 'Mostly blurred. A stranger learns little beyond the city.',
          inferences: [{ title: 'You were somewhere in north-east Cairo', evidence: 'A skyline outline survives the blur.', severity: 'LOW' }],
          advice: ['Crop out the skyline if you want to hide the district.'], geoClues: av.geoClues?.slice(0, 1), profile: null,
        },
        previous: { scanId: src.scanId, riskScore: src.attackerView?.riskScore ?? null, riskLevel: src.attackerView?.riskLevel ?? null, createdAt: src.createdAt },
        urls: { original: SAFE, safe: SAFE },
      };
      store.set(scanId, r);
      return r;
    }
    store.set(scanId, s);
    return s;
  },
  async ask(scanId, question): Promise<AskReply> {
    await wait(1300);
    const flag = new URLSearchParams(location.hash.split('?')[1] ?? '').get('ask');
    const s = store.get(scanId);
    if (!s) throw new ApiError(404, 'Scan not found', '/ask');
    if (s.status !== 'ANALYZED') throw new ApiError(409, 'This scan has not been analyzed yet.', '/ask');
    if (flag === '502') throw new ApiError(502, 'The analyst is unavailable right now.', '/ask');
    const used = asked.get(scanId) ?? s.qa?.length ?? 0;
    if (used >= LIMIT) throw new ApiError(429, 'Question limit reached for this case', '/ask');
    const q = question.toLowerCase();
    const ctx = s.context ? CONTEXT_LABEL[s.context].toLowerCase() : null;
    const top = s.findings[0]?.label ?? 'the top finding';
    let answer: string;
    if (/where|locat|address|live/.test(q)) {
      answer = s.metadata.gps
        ? 'A stranger could narrow this to one residential block. The GPS in the original file points there, and the street sign agrees with it within about 40 metres. The safe copy has no GPS, but the sign and skyline still need to stay blurred or cropped.'
        : 'Without GPS, the location comes only from visual clues. They narrow it to a district, not a street, so the exposure is limited as long as nothing readable is added.';
    } else if (/fix|first|priorit|start/.test(q)) {
      answer = `Start with ${top.toLowerCase()}: it carries the most risk in this photo. Then post the safe copy instead of the original, and turn off location tagging in your camera app so future photos do not repeat the leak.`;
    } else if (/safe|post|share|publish/.test(q)) {
      answer = `${s.attackerView && s.attackerView.riskScore >= 60 ? 'Not the original.' : 'The original is mostly fine.'} The safe copy is much better${ctx ? ` for ${ctx}` : ''}, because the readable details are blurred and the metadata is gone. ${s.attackerView && s.attackerView.riskScore >= 60 ? 'If the photo shows travel plans, wait until you are back before posting.' : 'Check the background once more before posting.'}`;
    } else {
      answer = `Based on the findings in this case, ${top.toLowerCase()} is the clearest signal an attacker would use. I cannot see beyond what the scan found, so for anything specific, ask about the location, the order of fixes or whether it is safe to post.`;
    }
    asked.set(scanId, used + 1);
    return { answer, remaining: LIMIT - used - 1, model: 'Claude Haiku 5.5' };
  },
  async rescan(scanId) {
    await wait(500);
    const src = store.get(scanId);
    if (!src) throw new ApiError(404, 'Scan not found', '/rescan');
    if (src.status !== 'ANALYZED' || !src.safe.available) throw new ApiError(409, 'No safe copy to re-check', '/rescan');
    if (/rescan=409/.test(location.hash)) throw new ApiError(409, 'No safe copy to re-check', '/rescan');
    const id = crypto.randomUUID();
    pendingPrev.set(id, scanId);
    if (src.context) pendingCtx.set(id, src.context);
    return { scanId: id };
  },
  async listScans() { await wait(/slowlist=1/.test(location.hash) ? 4000 : 200); return { items: HISTORY }; },
  async getScan(scanId) {
    await wait(200);
    const hit = store.get(scanId);
    if (hit) return hit;
    throw new ApiError(404, 'Scan not found');
  },
  async share(scanId) {
    await wait(300);
    return {
      url: `https://dyf-app.s3.us-east-1.amazonaws.com/safe/mock/${scanId}.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=600&X-Amz-Signature=3f9c…`,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    };
  },
  async burnOriginal(scanId) {
    await wait(400);
    const s = store.get(scanId);
    if (s) { s.originalAvailable = false; s.urls = { safe: s.urls.safe }; }
    return { burned: true };
  },
  async adminStats() {
    await wait(250);
    if (location.hash.includes('denied=1')) throw new ApiError(403, 'Forbidden: ADMIN group required', '/admin/stats');
    return STATS;
  },
};

export function install() {
  setMockMapStyle(mockMapStyle);
  installApi(mockApi);
  setFixedSession({ status: 'authenticated', email: 'analyst@demo.local', signOut: () => undefined });
}

/** Exposed for screenshot tooling. */
export const mockOriginal = ORIGINAL;
