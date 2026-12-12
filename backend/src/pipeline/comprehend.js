// Amazon Comprehend PII detection over the OCR text. It catches sensitive text that the regex rules miss
// (names, addresses, card / ID numbers in free text). Values are NEVER stored: only the entity TYPE.
import { DetectPiiEntitiesCommand } from '@aws-sdk/client-comprehend';
import { randomUUID } from 'node:crypto';
import { normalizeBox } from './boxes.js';

// entity type -> [category, severity, label]
export const PII_MAP = Object.freeze({
  NAME: ['IDENTITY', 'HIGH', 'Personal name (PII)'],
  ADDRESS: ['PLACE', 'HIGH', 'Postal address (PII)'],
  EMAIL: ['CONTACT', 'HIGH', 'Email address (PII)'],
  PHONE: ['CONTACT', 'HIGH', 'Phone number (PII)'],
  USERNAME: ['CONTACT', 'MEDIUM', 'Username / handle (PII)'],
  PASSWORD: ['IDENTITY', 'CRITICAL', 'Password visible (PII)'],
  PIN: ['IDENTITY', 'CRITICAL', 'PIN visible (PII)'],
  CREDIT_DEBIT_NUMBER: ['IDENTITY', 'CRITICAL', 'Payment card number (PII)'],
  CREDIT_DEBIT_CVV: ['IDENTITY', 'CRITICAL', 'Card security code (PII)'],
  CREDIT_DEBIT_EXPIRY: ['IDENTITY', 'HIGH', 'Card expiry date (PII)'],
  BANK_ACCOUNT_NUMBER: ['IDENTITY', 'CRITICAL', 'Bank account number (PII)'],
  BANK_ROUTING: ['IDENTITY', 'HIGH', 'Bank routing number (PII)'],
  SWIFT_CODE: ['IDENTITY', 'MEDIUM', 'SWIFT code (PII)'],
  SSN: ['IDENTITY', 'CRITICAL', 'National ID number (PII)'],
  PASSPORT_NUMBER: ['IDENTITY', 'CRITICAL', 'Passport number (PII)'],
  DRIVER_ID: ['IDENTITY', 'CRITICAL', 'Driver licence number (PII)'],
  LICENSE_PLATE: ['VEHICLE', 'HIGH', 'Licence plate (PII)'],
  VEHICLE_IDENTIFICATION_NUMBER: ['VEHICLE', 'HIGH', 'Vehicle identification number (PII)'],
  IP_ADDRESS: ['SCREEN', 'MEDIUM', 'IP address (PII)'],
  MAC_ADDRESS: ['SCREEN', 'MEDIUM', 'MAC address (PII)'],
  AWS_ACCESS_KEY: ['IDENTITY', 'CRITICAL', 'Cloud access key (PII)'],
  AWS_SECRET_KEY: ['IDENTITY', 'CRITICAL', 'Cloud secret key (PII)'],
  URL: ['TEXT', 'LOW', 'Web address (PII)'],
});

const MAX_CHARS = 8000;
const MIN_SCORE = 0.8;
const MAX_FINDINGS = 12;

// Comprehend sees OCR text as one block with no layout, so it sometimes reads dates, licence numbers or
// field labels as phone numbers, names and so on. These guards drop entities that cannot be what they claim.
const NUMERIC_TYPES = new Set(['PHONE', 'SSN', 'BANK_ACCOUNT_NUMBER', 'BANK_ROUTING', 'CREDIT_DEBIT_NUMBER', 'CREDIT_DEBIT_CVV', 'PIN']);
const MULTILINE_OK = new Set(['ADDRESS', 'NAME']);
const DATE_LABEL = /(?:EXP(?:IRY|IRES)?|ISS(?:UED|\.)?(?:\s*DATE)?|DATE|DOB|DOFB|D\.O\.B|BORN|VALID(?:\s*(?:FROM|UNTIL|THRU))?|1ST\s*ISS)\W*$/i;
const DATE_ANY = /\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/;
const FIELD_LABELS = new Set(['NAME', 'SURNAME', 'ADDRESS', 'SEX', 'CLASS', 'STATE', 'DATE', 'SIGN', 'NO', 'ID', 'EXP', 'ISS', 'HT', 'BG']);
const digits = (s) => (s.match(/\d/g) || []).length;

export function isPlausibleEntity(e, text) {
  const value = text.slice(e.BeginOffset, e.EndOffset);
  const before = text.slice(Math.max(0, e.BeginOffset - 16), e.BeginOffset);
  if (!value.trim()) return false;
  if (value.includes('\n') && !MULTILINE_OK.has(e.Type)) return false;
  if (NUMERIC_TYPES.has(e.Type) || e.Type === 'DRIVER_ID' || e.Type === 'PASSPORT_NUMBER') {
    if (DATE_LABEL.test(before)) return false;
  }
  if (NUMERIC_TYPES.has(e.Type)) {
    if (DATE_ANY.test(value)) return false;
    if (digits(value.replace(DATE_ANY, '')) < 4) return false;
  }
  if (e.Type === 'PHONE') {
    const d = digits(value);
    if (d < 8 || d > 15 || /[A-Za-z]/.test(value)) return false;
    if (!(e.Score >= 0.9)) return false;
  }
  if (e.Type === 'NAME') {
    const v = value.trim();
    if (v.length < 3 || /\d/.test(v) || FIELD_LABELS.has(v.replace(/[^A-Za-z]/g, '').toUpperCase())) return false;
  }
  if (e.Type === 'EMAIL' && !/@/.test(value)) return false;
  return true;
}

// Join OCR LINE detections into one text and remember each line's [start,end) so entity offsets map back to a box.
export function buildOcrIndex(textDetections = []) {
  const lines = [];
  let text = '';
  for (const t of textDetections) {
    if (t?.Type !== 'LINE' || !t.DetectedText) continue;
    if (text.length + t.DetectedText.length + 1 > MAX_CHARS) break;
    const start = text.length;
    text += t.DetectedText;
    lines.push({ start, end: text.length, box: normalizeBox(t.Geometry?.BoundingBox) });
    text += '\n';
  }
  return { text, lines };
}

export async function detectPii(client, index) {
  if (!client || !index.text.trim()) return [];
  const r = await client.send(new DetectPiiEntitiesCommand({ Text: index.text, LanguageCode: 'en' }));
  return r.Entities || [];
}

export function piiFindings(entities = [], index) {
  const out = [];
  for (const e of entities) {
    const rule = PII_MAP[e?.Type];
    if (!rule || !(e.Score >= MIN_SCORE) || !isPlausibleEntity(e, index.text)) continue;
    const line = index.lines.find((l) => e.BeginOffset >= l.start && e.BeginOffset < l.end + 1);
    const [category, severity, label] = rule;
    out.push({
      id: randomUUID(),
      category,
      label,
      detail: `Amazon Comprehend flagged a ${String(e.Type).replace(/_/g, ' ').toLowerCase()} in the readable text (value withheld).`,
      confidence: Math.round(e.Score * 100),
      severity,
      box: line?.box ?? null,
      source: 'COMPREHEND',
      blurred: false,
      sensitive: true,
    });
    if (out.length >= MAX_FINDINGS) break;
  }
  return out;
}
