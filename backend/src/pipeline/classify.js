// Turn raw Rekognition output into privacy Findings. Sensitive strings are masked in `detail`.
import { randomUUID } from 'node:crypto';
import { normalizeBox, iou, overlapOfSmaller } from './boxes.js';
import { sevRank } from './constants.js';
import { maskEmail, maskDigits, maskLine, maskToken } from '../lib/mask.js';

export const RE = Object.freeze({
  email: /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i,
  phone: /(?:\+|00)?\d[\d\s().-]{6,}\d/,
  boarding: /\b(?:BOARDING(?:\s+PASS)?|GATE|SEAT|FLIGHT|PNR)\b/i,
  identityWords: /\b(?:PASSPORT|NATIONAL\s+ID|ID\s*NO\.?|DOB|DOFB|D\.O\.B\.?|DATE\s+OF\s+BIRTH|DRIVER'?S?\s+LICEN[CS]E|DRIVING\s+LICEN[CS]E|LICEN[CS]E\s+(?:NO|NUMBER)|L\/NO)\b|الرقم\s*القومي|رقم\s*قومي|جواز\s*سفر|تاريخ\s*الميلاد/i,
  nationalId14: /(?<!\d)\d{14}(?!\d)/,
  plateA: /^[A-Z]{1,3}[ -]?\d{1,4}$/,
  plateB: /^\d{3,4}[ -]?[A-Z]{2,3}$/,
  plateArabic: /^(?:[ء-ي]\s*){1,3}[٠-٩\d\s]{1,5}$|^[٠-٩\d]{1,4}\s*(?:[ء-ي]\s*){1,3}$/,
  date: /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/,
  street: /\b(?:ST|STREET|RD|ROAD|AVE|AVENUE)\b\.?|شارع/i,
  // Personal names: labelled fields or boarding-pass style "SURNAME/GIVEN"
  personName: /\b(?:NAME|SURNAME|GIVEN\s+NAMES?|FULL\s+NAME|PASSENGER)\b|\b[A-Z]{2,}\/[A-Z]{2,}\b|الاسم/i,
  // House / building / flat numbers
  handle: /(?:^|\s)@[A-Za-z0-9_.]{3,}\b|\b(?:INSTAGRAM|SNAPCHAT|TIKTOK|FACEBOOK|TWITTER|WHATSAPP|TELEGRAM|LINKEDIN)\b/i,
  url: /\b(?:https?:\/\/|www\.)\S+|\b[A-Z0-9-]+\.(?:COM|NET|ORG|EDU|IO|EG|CO)\b/i,
  credential: /\b(?:PASSWORD|PASSWD|PWD|PIN\s*CODE|WI-?FI|SSID|USERNAME|LOGIN|API[ _-]?KEY|TOKEN)\b/i,
  addressLabel: /\b(?:ADDRESS|ADDR|RESIDENCE|ADRESSE)\b\s*[:.-]/i,
  idToken: /\b[A-Z]{2,4}\d{5,}[A-Z0-9]*\b|\b\d{2,4}[A-Z]{1,3}\d{5,}\b/,
  docDate: /\b(?:EXP(?:IRY|IRES)?|ISS(?:UED)?(?:\s*DATE)?|DATE\s+OF\s+ISSUE|VALID\s+(?:UNTIL|THRU))\b[^0-9]{0,12}\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/i,
  houseNo: /\b(?:NO\.?|NUMBER|BLDG|BUILDING|APT|FLAT|BLOCK|FLOOR)\s*\d+|#\s*\d+\b|عمارة|شقة|رقم\s*[٠-٩\d]+/i,
});

// Central severity table: rule key -> [category, severity].
export const SEVERITY_TABLE = Object.freeze({
  egyptNationalId: ['IDENTITY', 'CRITICAL'],
  passportNumber: ['IDENTITY', 'CRITICAL'],
  passportMrz: ['IDENTITY', 'CRITICAL'],
  studentCard: ['IDENTITY', 'HIGH'],
  docDate: ['IDENTITY', 'MEDIUM'],
  address: ['PLACE', 'HIGH'],
  idToken: ['IDENTITY', 'HIGH'],
  identityText: ['IDENTITY', 'CRITICAL'],
  personName: ['IDENTITY', 'CRITICAL'],
});
const fromTable = (key, label, detail) => ({ category: SEVERITY_TABLE[key][0], severity: SEVERITY_TABLE[key][1], label, detail, sensitive: true });
const normDigits = (s) => s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660));

const digitCount = (s) => (s.match(/\d/g) || []).length;

function finding(category, label, detail, confidence, severity, box, source = 'REKOGNITION', extra = {}) {
  return {
    id: randomUUID(),
    category,
    label,
    detail,
    confidence: Math.max(0, Math.min(100, Math.round(Number(confidence) || 0))),
    severity,
    box: box ?? null,
    source,
    blurred: false,
    ...extra,
  };
}

// Classify one OCR line. Returns { category, severity, label, detail, sensitive } or null.
export function classifyTextLine(rawLine) {
  const line = String(rawLine || '').replace(/\s+/g, ' ').trim();
  if (!line) return null;
  const upper = line.toUpperCase();

  // A bare field label ("NAME", "ADDRESS :") carries no value: do not flag it as sensitive.
  const lettersOnly = upper.replace(/[^A-Z]/g, '');
  if (lettersOnly.length <= 10 && !/\d/.test(line) && /^(?:NAME|SURNAME|ADDRESS|SEX|DOB|DOFB|CLASS|EXP|ISS|DATE|STATE|HT|BG|SIGN|NO|ID|NATID|ISSDATE|ISSSTATE)$/.test(lettersOnly)) {
    return { category: 'TEXT', severity: 'LOW', label: 'Field label', detail: 'A form field label is visible (no value).', sensitive: false };
  }
  const ascii = normDigits(line);
  if (/\b[23]\d{13}\b/.test(ascii)) {
    return fromTable('egyptNationalId', 'Egyptian national ID number', `Egyptian national ID number visible: "${maskLine(line)}"`);
  }
  const nospace = upper.replace(/\s+/g, '');
  if (/^[A-Z0-9<]{30,}$/.test(nospace) && /^P[<A-Z]/.test(nospace) && nospace.includes('<')) {
    return fromTable('passportMrz', 'Passport MRZ line', `Passport machine-readable line visible: "${maskLine(line)}"`);
  }
  if (/\b[A-Z]\d{7,8}\b/.test(normDigits(upper)) && (/PASSPORT|جواز/i.test(line) || /^[A-Z]\d{7,8}$/.test(nospace))) {
    return fromTable('passportNumber', 'Passport number', `Passport number visible: "${maskLine(line)}"`);
  }
  if (/\b(?:STUDENT\s*ID|FACULTY|UNIVERSITY)\b/.test(upper) && /(?<!\d)\d{6,10}(?!\d)/.test(ascii)) {
    return fromTable('studentCard', 'Student / university card', `Student card details visible: "${maskLine(line)}"`);
  }
  if (RE.docDate.test(line) && !RE.identityWords.test(line)) {
    return { category: 'IDENTITY', severity: 'MEDIUM', label: 'Document date (issue or expiry)', detail: `Issue or expiry date visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.addressLabel.test(line)) {
    return { category: 'PLACE', severity: 'HIGH', label: 'Address text', detail: `Address field visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.idToken.test(upper) && /[A-Z]/.test(upper.match(RE.idToken)[0]) && digitCount(upper.match(RE.idToken)[0]) >= 5) {
    return { category: 'IDENTITY', severity: 'HIGH', label: 'Possible ID or licence number', detail: `ID-number-like code visible: "${maskLine(line)}"`, sensitive: true };
  }

  if (RE.identityWords.test(line) || RE.nationalId14.test(line)) {
    return { category: 'IDENTITY', severity: 'CRITICAL', label: 'Identity document text', detail: `ID-like text visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.personName.test(line)) {
    return { category: 'IDENTITY', severity: 'CRITICAL', label: 'Personal name visible', detail: `Name-bearing text visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.boarding.test(line)) {
    return { category: 'TRAVEL', severity: 'CRITICAL', label: 'Boarding pass / travel details', detail: `Travel document text visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.credential.test(line)) {
    return { category: 'CONTACT', severity: 'CRITICAL', label: 'Credential or Wi-Fi text', detail: `Password/Wi-Fi/login text visible: "${maskLine(line)}"`, sensitive: true };
  }
  const em = line.match(RE.email);
  if (em) {
    return { category: 'CONTACT', severity: 'HIGH', label: 'Email address visible', detail: `Email address readable in photo: ${maskEmail(em[0])}`, sensitive: true };
  }
  const ph = line.match(RE.phone);
  if (ph) {
    const noDates = ph[0].replace(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/g, '');
    const d = digitCount(noDates);
    if (d >= 8 && d <= 15 && !RE.date.test(ph[0].trim()) && !/(?:EXP|ISS|DATE|DOB|VALID|BORN)\W*\d/i.test(line.slice(0, line.indexOf(ph[0]) + ph[0].length))) {
      return { category: 'CONTACT', severity: 'HIGH', label: 'Phone number visible', detail: `Phone-number-like text readable in photo: ${maskDigits(ph[0].trim())}`, sensitive: true };
    }
  }
  const compact = upper.replace(/\s+/g, ' ');
  const alnum = compact.replace(/[^A-Z0-9ء-ي٠-٩]/g, '');
  if (alnum.length >= 3 && (RE.plateA.test(compact) || RE.plateB.test(compact) || RE.plateArabic.test(line))) {
    return { category: 'VEHICLE', severity: 'HIGH', label: 'License-plate-like text', detail: `Possible plate number readable: "${maskToken(compact)}"`, sensitive: true };
  }
  if (RE.handle.test(line)) {
    return { category: 'CONTACT', severity: 'MEDIUM', label: 'Social handle visible', detail: `Social media handle or app name visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.url.test(line)) {
    return { category: 'CONTACT', severity: 'MEDIUM', label: 'Web address visible', detail: `Web address visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.houseNo.test(line)) {
    return { category: 'PLACE', severity: 'HIGH', label: 'House / building number', detail: `Address number visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (RE.street.test(line)) {
    return { category: 'PLACE', severity: 'HIGH', label: 'Street / address text', detail: `Street or address text visible: "${maskLine(line)}"`, sensitive: true };
  }
  if (line.length >= 4) {
    const masked = maskLine(line);
    const shown = masked.length > 60 ? `${masked.slice(0, 57)}...` : masked;
    return { category: 'TEXT', severity: 'LOW', label: 'Readable text', detail: `Visible text: "${shown}"`, sensitive: false };
  }
  return null;
}

export function classifyText(textDetections = []) {
  const out = [];
  for (const t of textDetections) {
    if (t?.Type !== 'LINE') continue;
    const c = classifyTextLine(t.DetectedText);
    if (!c) continue;
    out.push(finding(c.category, c.label, c.detail, t.Confidence, c.severity, normalizeBox(t.Geometry?.BoundingBox), 'REKOGNITION', { sensitive: c.sensitive }));
  }
  return out;
}

// Label name -> rule. Order matters only for documentation; lookup is by exact name.
const LABEL_RULES = new Map([
  ['License Plate', { category: 'VEHICLE', severity: 'HIGH', detail: 'A vehicle license plate is visible; it can be looked up to identify an owner or home area. Will be blurred.' }],
  ['Passport', { category: 'IDENTITY', severity: 'CRITICAL', detail: 'A passport appears in the photo. Identity documents enable impersonation and fraud.' }],
  ['Id Cards', { category: 'IDENTITY', severity: 'CRITICAL', detail: 'An ID card appears in the photo. Identity documents enable impersonation and fraud.' }],
  ['Driving License', { category: 'IDENTITY', severity: 'CRITICAL', detail: 'A driving licence appears in the photo; it exposes name, address and ID number.' }],
  ['Credit Card', { category: 'IDENTITY', severity: 'CRITICAL', detail: 'A payment card appears in the photo; card numbers can be abused.' }],
  ['Document', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'A document is visible; its contents may be readable when zoomed in.' }],
  ['Paper', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'Paperwork is visible; its contents may be readable when zoomed in.' }],
  ['Text', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'Text-bearing objects are visible in the photo.' }],
  ['Monitor', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A screen is visible; on-screen content (chats, emails, tabs) can leak information.' }],
  ['Screen', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A screen is visible; on-screen content (chats, emails, tabs) can leak information.' }],
  ['Computer', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A computer is visible; on-screen content can leak information.' }],
  ['Laptop', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A laptop is visible; on-screen content can leak information.' }],
  ['Mobile Phone', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A phone is visible; notifications or lock-screen content can leak information.' }],
  ['Phone', { category: 'SCREEN', severity: 'MEDIUM', detail: 'A phone is visible; notifications or lock-screen content can leak information.' }],
  ['Electronics', { category: 'SCREEN', severity: 'MEDIUM', detail: 'Electronic devices with possible screens are visible.' }],
  ['Street Sign', { category: 'PLACE', severity: 'HIGH', detail: 'A street sign is visible and can pinpoint the location.' }],
  ['Road Sign', { category: 'PLACE', severity: 'HIGH', detail: 'A road sign is visible and can pinpoint the location.' }],
  ['Signboard', { category: 'PLACE', severity: 'HIGH', detail: 'A signboard is visible; shop or place names narrow down the location.' }],
  ['Building', { category: 'PLACE', severity: 'LOW', detail: 'Buildings in the background can be matched with street-level imagery.' }],
  ['House', { category: 'PLACE', severity: 'LOW', detail: 'A house is visible; facades can be matched with street-level imagery.' }],
  ['Architecture', { category: 'PLACE', severity: 'LOW', detail: 'Distinctive architecture can help geolocate the photo.' }],
  ['Landmark', { category: 'PLACE', severity: 'LOW', detail: 'A landmark can reveal the city or exact spot.' }],
  ['School Uniform', { category: 'IDENTITY', severity: 'MEDIUM', detail: 'A school uniform can reveal which school someone attends and their routine.' }],
  ['Qr Code', { category: 'CONTACT', severity: 'HIGH', detail: 'A QR code is visible; it can hold a link, Wi-Fi login or account data that anyone can scan from the photo.' }],
  ['Barcode', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'A barcode is visible; tickets, parcels and cards often encode account or booking data.' }],
  ['Receipt', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'A receipt is visible; it can reveal places, times, card digits and purchases.' }],
  ['Invoice', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'An invoice is visible; it can reveal names, addresses and account details.' }],
  ['Ticket', { category: 'TRAVEL', severity: 'HIGH', detail: 'A ticket is visible; it can reveal travel or event plans and booking codes.' }],
  ['Boarding Pass', { category: 'TRAVEL', severity: 'CRITICAL', detail: 'A boarding pass is visible; it reveals name, flight and booking code.' }],
  ['Badge', { category: 'IDENTITY', severity: 'HIGH', detail: 'A badge or name tag is visible; it can reveal name, employer or school.' }],
  ['Name Tag', { category: 'IDENTITY', severity: 'HIGH', detail: 'A name tag is visible; it reveals a name and often an employer or school.' }],
  ['Lanyard', { category: 'IDENTITY', severity: 'MEDIUM', detail: 'A lanyard is visible; it usually carries an employee or student badge.' }],
  ['Key', { category: 'OTHER', severity: 'MEDIUM', detail: 'A key is visible; a sharp photo of a key can be used to copy it.' }],
  ['Keys', { category: 'OTHER', severity: 'MEDIUM', detail: 'Keys are visible; a sharp photo of a key can be used to copy it.' }],
  ['Mailbox', { category: 'PLACE', severity: 'HIGH', detail: 'A mailbox is visible; labels and numbers can reveal a home address.' }],
  ['Letterbox', { category: 'PLACE', severity: 'HIGH', detail: 'A letterbox is visible; labels and numbers can reveal a home address.' }],
  ['Package', { category: 'DOCUMENT', severity: 'MEDIUM', detail: 'A parcel is visible; shipping labels carry names, addresses and phone numbers.' }],
  ['Prescription', { category: 'DOCUMENT', severity: 'HIGH', detail: 'A prescription is visible; it can reveal health information and identity.' }],
  ['Uniform', { category: 'IDENTITY', severity: 'MEDIUM', detail: 'A uniform can reveal an employer or school.' }],
]);
const VEHICLE_FALLBACK = new Set(['Car', 'Vehicle', 'Automobile']);
const MAX_INSTANCES_PER_LABEL = 6;

export function classifyLabels(labels = [], { plateAlreadyFound = false } = {}) {
  const out = [];
  const names = new Set(labels.map((l) => l?.Name));
  const hasPlate = plateAlreadyFound || names.has('License Plate');
  let vehicleBoxless = false;
  for (const l of labels) {
    if (!l?.Name) continue;
    let rule = LABEL_RULES.get(l.Name);
    if (!rule && VEHICLE_FALLBACK.has(l.Name) && !hasPlate) {
      rule = { category: 'VEHICLE', severity: 'LOW', detail: 'A vehicle is visible; make, colour and stickers can help identify the owner.' };
    }
    if (!rule) continue;
    const instances = (l.Instances || []).filter((i) => i?.BoundingBox).slice(0, MAX_INSTANCES_PER_LABEL);
    if (instances.length) {
      for (const inst of instances) {
        out.push(finding(rule.category, l.Name, rule.detail, inst.Confidence ?? l.Confidence, rule.severity, normalizeBox(inst.BoundingBox)));
      }
    } else {
      if (rule.category === 'VEHICLE' && rule.severity === 'LOW') {
        if (vehicleBoxless) continue;
        vehicleBoxless = true;
      }
      out.push(finding(rule.category, l.Name, rule.detail, l.Confidence, rule.severity, null));
    }
  }
  return out;
}

export function classifyFaces(faces = []) {
  return faces
    .map((f) => normalizeBox(f?.BoundingBox) && finding('FACE', 'Face', 'Bystander or subject face — will be blurred', f.Confidence, 'MEDIUM', normalizeBox(f.BoundingBox)))
    .filter(Boolean);
}

const better = (a, b) => (sevRank(a.severity) !== sevRank(b.severity) ? sevRank(a.severity) > sevRank(b.severity) : a.confidence >= b.confidence);

// Drop near-duplicate boxes within the same category, and duplicate box-less findings.
export function dedupeFindings(findings) {
  const kept = [];
  const boxless = new Map();
  for (const f of findings) {
    if (!f.box) {
      const k = `${f.category}|${String(f.label).toLowerCase()}`;
      const prev = boxless.get(k);
      if (!prev) { boxless.set(k, f); kept.push(f); } else if (better(f, prev)) { kept[kept.indexOf(prev)] = f; boxless.set(k, f); }
      continue;
    }
    const idx = kept.findIndex((k) => k.box && k.category === f.category && (iou(k.box, f.box) > 0.5 || overlapOfSmaller(k.box, f.box) > 0.85));
    if (idx === -1) kept.push(f);
    else if (better(f, kept[idx])) kept[idx] = { ...f, sensitive: f.sensitive || kept[idx].sensitive };
  }
  return kept;
}

export function sortFindings(findings) {
  return [...findings].sort((a, b) => sevRank(b.severity) - sevRank(a.severity) || b.confidence - a.confidence);
}

// Full classification of Rekognition output (no metadata/Bedrock).
export function classifyRekognition({ textDetections = [], labels = [], faces = [] } = {}) {
  const text = classifyText(textDetections);
  const plateFromText = text.some((f) => f.category === 'VEHICLE' && f.severity === 'HIGH');
  const lbl = classifyLabels(labels, { plateAlreadyFound: plateFromText });
  const fc = classifyFaces(faces);
  return sortFindings(dedupeFindings([...text, ...lbl, ...fc]));
}

// Should this finding's region be blurred in the safe copy?
export function shouldBlur(f) {
  if (!f.box) return false;
  if (f.category === 'FACE') return true;
  // Privacy-first: ANY readable text is blurred in the safe copy. A rule can miss a
  // sensitive pattern (a name, a house number in another language); blurring all text
  // means a classifier miss can never leak into the shared image.
  if (f.category === 'TEXT') return true;
  return sevRank(f.severity) >= sevRank('MEDIUM');
}

// Strip internal-only fields before persisting / returning.
export function publicFinding(f) {
  const { id, category, label, detail, confidence, severity, box, source, blurred } = f;
  return { id, category, label, detail, confidence, severity, box, source, blurred: Boolean(blurred) };
}

// Hide generic or duplicated findings that sit under a stronger finding on the same pixels (display only:
// call it AFTER blurring, because the blur uses every box, including the ones removed here).
export function pruneShadowed(findings = []) {
  const strong = findings.filter((f) => f.box && f.box !== true && f.category !== 'TEXT' && sevRank(f.severity) >= sevRank('MEDIUM') && f.source !== 'REKOGNITION_LABEL');
  return findings.filter((f) => {
    if (!f.box || f.box === true || f.category !== 'TEXT') return true;
    return !strong.some((k) => overlapOfSmaller(f.box, k.box) >= 0.7);
  });
}
