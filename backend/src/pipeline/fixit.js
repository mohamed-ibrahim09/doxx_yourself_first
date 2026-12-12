// "Fix-it mode": a deterministic checklist built from the findings. done=true means the app already handled it;
// done=false is something only the user can do (retake, crop, wait to post, delete).
import { sevRank } from './constants.js';

const item = (id, action, reason, severity, done) => ({ id, action, reason, severity, done });

export function buildFixIt({ findings = [], metadata = {}, blurredCount = 0, attackerView = null } = {}) {
  const items = [];
  const cats = new Map(); // category -> highest severity
  for (const f of findings) {
    if (!cats.has(f.category) || sevRank(f.severity) > sevRank(cats.get(f.category))) cats.set(f.category, f.severity);
  }
  const has = (c, min = 'LOW') => cats.has(c) && sevRank(cats.get(c)) >= sevRank(min);

  if (metadata.gps || metadata.hadExif || metadata.device || metadata.takenAt) {
    items.push(item('strip-metadata', 'Strip GPS and camera metadata',
      metadata.gps ? 'The original carried exact GPS coordinates; the safe copy has all metadata removed.' : 'Device model and timestamps were embedded in the file; the safe copy has them removed.',
      metadata.gps ? 'CRITICAL' : 'MEDIUM', true));
  }
  if (blurredCount > 0) {
    items.push(item('blur-regions', `Blur ${blurredCount} sensitive region${blurredCount === 1 ? '' : 's'}`,
      'Faces, readable text, plates and other sensitive regions are blurred in the safe copy.', 'HIGH', true));
  }
  if (has('TRAVEL')) {
    items.push(item('no-travel-docs', 'Do not post boarding passes or booking codes, even blurred',
      'Blurring helps, but a retake without the document is the only fully safe option.', 'CRITICAL', false));
  }
  if (has('IDENTITY', 'HIGH')) {
    items.push(item('no-id', 'Retake the photo without IDs, cards or name labels in frame',
      'Identity details enable impersonation and targeted fraud.', 'CRITICAL', false));
  }
  if (has('CONTACT', 'HIGH')) {
    items.push(item('no-contact', 'Retake without screens or papers showing emails or phone numbers',
      'Readable contact details enable phishing and harassment.', 'HIGH', false));
  }
  if (has('PLACE', 'HIGH') || metadata.gps || (attackerView?.geoClues?.length ?? 0) > 0) {
    items.push(item('delay-post', 'Post it after you have left this place, or crop out signs and recognizable backgrounds',
      'Street signs, house numbers, skylines and landmarks can be matched to maps and street-level imagery.', 'HIGH', false));
  }
  if (has('VEHICLE')) {
    items.push(item('vehicle', 'Keep your vehicle out of photos taken near your home or workplace',
      'A car (even with a blurred plate) can link you to a home area.', 'MEDIUM', false));
  }
  if (has('SCREEN')) {
    items.push(item('screens', 'Turn screens off or lock them before taking the photo',
      'Notifications, chats and open tabs can be read when zoomed in.', 'MEDIUM', false));
  }
  if (has('FACE')) {
    items.push(item('consent', 'Get consent from the people in the photo before posting',
      'Faces are blurred here, but bystanders may still be recognizable from clothing or context.', 'MEDIUM', false));
  }
  items.push(item('use-safe-copy', 'Post the sanitized copy, never the original', 'Only the safe copy has been cleaned.', 'LOW', false));
  items.push(item('burn-original', 'Burn the original after you download the safe copy',
    'Removes the uploaded original from storage now instead of waiting for its 24-hour expiry.', 'LOW', false));

  return items.sort((a, b) => Number(b.done) - Number(a.done) || sevRank(b.severity) - sevRank(a.severity)).slice(0, 10);
}
