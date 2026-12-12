// Amazon Textract (FORMS) on document-like photos only (boarding passes, IDs, letters, receipts).
// Only the FIELD NAMES (keys) and the position of their values are used; values are never stored.
import { AnalyzeDocumentCommand, AnalyzeIDCommand } from '@aws-sdk/client-textract';
import { randomUUID } from 'node:crypto';
import { normalizeBox } from './boxes.js';

// Textract costs more than the other calls, so it only runs when Rekognition saw a document-like object.
const DOC_LABELS = new Set(['Document', 'Paper', 'Id Cards', 'Passport', 'Driving License', 'Credit Card', 'Receipt', 'Page', 'Invoice', 'Flyer', 'Poster']);
export const looksLikeDocument = (labels = []) => labels.some((l) => DOC_LABELS.has(l?.Name) && (l.Confidence ?? 0) >= 70);

// key regex -> [category, severity]
const KEY_RULES = [
  [/\b(NAME|SURNAME|GIVEN|PASSENGER|HOLDER)\b/i, 'IDENTITY', 'HIGH'],
  [/\b(DOB|BIRTH)\b/i, 'IDENTITY', 'HIGH'],
  [/\b(NATIONALITY|SEX|GENDER|EXP|EXPIRY|ISS|ISSUED)\b/i, 'IDENTITY', 'MEDIUM'],
  [/\b(PASSPORT|ID\s*(NO|NUMBER)?|NATIONAL|LICEN[SC]E|SSN|DOCUMENT\s*(NO|NUMBER))\b/i, 'IDENTITY', 'CRITICAL'],
  [/\b(CARD|ACCOUNT|IBAN|CVV)\b/i, 'IDENTITY', 'CRITICAL'],
  [/\b(FLIGHT|SEAT|GATE|PNR|BOOKING|CONFIRMATION|TICKET|DEPART|ARRIV|FROM|TO)\b/i, 'TRAVEL', 'HIGH'],
  [/\b(ADDRESS|STREET|CITY|ZIP|POSTCODE)\b/i, 'PLACE', 'HIGH'],
  [/\b(PHONE|TEL|MOBILE|EMAIL|E-MAIL)\b/i, 'CONTACT', 'HIGH'],
  [/\b(DATE|TOTAL|AMOUNT)\b/i, 'DOCUMENT', 'LOW'],
];
const MAX_FINDINGS = 10;

export async function runTextract(client, bytes) {
  const r = await client.send(new AnalyzeDocumentCommand({ Document: { Bytes: bytes }, FeatureTypes: ['FORMS'] }));
  return r.Blocks || [];
}

const wordsOf = (block, byId) => (block.Relationships || [])
  .filter((rel) => rel.Type === 'CHILD')
  .flatMap((rel) => rel.Ids)
  .map((id) => byId.get(id))
  .filter((b) => b?.BlockType === 'WORD')
  .map((b) => b.Text)
  .join(' ')
  .trim();

// -> [{ key, valueChars, box }]
export function extractFormFields(blocks = []) {
  const byId = new Map(blocks.map((b) => [b.Id, b]));
  const fields = [];
  for (const b of blocks) {
    if (b.BlockType !== 'KEY_VALUE_SET' || !(b.EntityTypes || []).includes('KEY')) continue;
    const key = wordsOf(b, byId).replace(/[:\s]+$/, '');
    if (!key) continue;
    const valueId = (b.Relationships || []).find((rel) => rel.Type === 'VALUE')?.Ids?.[0];
    const valueBlock = valueId ? byId.get(valueId) : null;
    const valueText = valueBlock ? wordsOf(valueBlock, byId) : '';
    fields.push({ key, valueChars: valueText.length, box: normalizeBox((valueBlock || b).Geometry?.BoundingBox), confidence: b.Confidence ?? 80 });
  }
  return fields;
}

export function textractFindings(fields = []) {
  const out = [];
  for (const f of fields) {
    if (!f.valueChars || f.confidence < 60) continue;
    const rule = KEY_RULES.find(([re]) => re.test(f.key));
    if (!rule) continue;
    const [, category, severity] = rule;
    if (severity === 'LOW') continue;
    out.push({
      id: randomUUID(),
      category,
      label: `Document field: ${f.key.slice(0, 30).toUpperCase()}`,
      detail: `Textract read a structured form field "${f.key.slice(0, 30)}" with a filled-in value of ${f.valueChars} characters (value withheld).`,
      confidence: Math.round(f.confidence),
      severity,
      box: f.box,
      source: 'TEXTRACT',
      blurred: false,
      sensitive: true,
    });
    if (out.length >= MAX_FINDINGS) break;
  }
  return out;
}

// ---- AnalyzeID: purpose-built reader for passports and driving licences (cheaper than FORMS per page) ----
const ID_LABELS = new Set(['Id Cards', 'Passport', 'Driving License']);
export const looksLikeId = (labels = []) => labels.some((l) => ID_LABELS.has(l?.Name) && (l.Confidence ?? 0) >= 60);

// field type -> [category, severity, human name]
const ID_FIELDS = Object.freeze({
  FIRST_NAME: ['IDENTITY', 'CRITICAL', 'name'], LAST_NAME: ['IDENTITY', 'CRITICAL', 'name'], MIDDLE_NAME: ['IDENTITY', 'CRITICAL', 'name'],
  DOCUMENT_NUMBER: ['IDENTITY', 'CRITICAL', 'document number'], DATE_OF_BIRTH: ['IDENTITY', 'CRITICAL', 'date of birth'],
  MRZ_CODE: ['IDENTITY', 'CRITICAL', 'machine-readable zone'], PLACE_OF_BIRTH: ['IDENTITY', 'HIGH', 'place of birth'],
  ADDRESS: ['PLACE', 'HIGH', 'address'], CITY_IN_ADDRESS: ['PLACE', 'HIGH', 'address'], ZIP_CODE_IN_ADDRESS: ['PLACE', 'HIGH', 'address'],
  EXPIRATION_DATE: ['IDENTITY', 'MEDIUM', 'expiry date'], DATE_OF_ISSUE: ['IDENTITY', 'MEDIUM', 'issue date'],
});

export async function runAnalyzeId(client, bytes) {
  const r = await client.send(new AnalyzeIDCommand({ DocumentPages: [{ Bytes: bytes }] }));
  return (r.IdentityDocuments || []).flatMap((d) => d.IdentityDocumentFields || []).map((f) => ({
    type: f?.Type?.Text, value: f?.ValueDetection?.Text || '', confidence: f?.ValueDetection?.Confidence ?? 0,
  }));
}

const norm = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9\u0600-\u06FF]/g, '');

// Match each ID field value to the OCR line that contains it, so the right pixels get blurred. Values are never stored.
export function idFindings(fields = [], textDetections = []) {
  const lines = textDetections.filter((t) => t?.Type === 'LINE' && t.DetectedText).map((t) => ({ n: norm(t.DetectedText), box: normalizeBox(t.Geometry?.BoundingBox) }));
  const used = new Set();
  const out = [];
  const kinds = new Set();
  for (const f of fields) {
    const rule = ID_FIELDS[f.type];
    const v = norm(f.value);
    if (!rule || v.length < 3 || f.confidence < 60) continue;
    kinds.add(rule[2]);
    lines.forEach((l, i) => {
      if (used.has(i) || !l.box || l.n.length < 3) return;
      if (l.n.includes(v) || (l.n.length >= 5 && v.includes(l.n))) {
        used.add(i);
        out.push({
          id: randomUUID(), category: rule[0], label: 'Government ID field', severity: rule[1], box: l.box, source: 'TEXTRACT', blurred: false, sensitive: true,
          confidence: Math.round(f.confidence), detail: `Textract ID analysis read the ${rule[2]} on an identity document (value withheld).`,
        });
      }
    });
  }
  if (kinds.size >= 2) {
    out.push({
      id: randomUUID(), category: 'IDENTITY', label: 'Government ID document detected', severity: 'CRITICAL', box: null, source: 'TEXTRACT', blurred: false, sensitive: true,
      confidence: 90, detail: `Textract ID analysis recognised an identity document showing: ${[...kinds].join(', ')}.`,
    });
  }
  return out.slice(0, 14);
}
