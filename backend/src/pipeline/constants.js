export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
export const CATEGORIES = ['LOCATION', 'IDENTITY', 'TRAVEL', 'VEHICLE', 'FACE', 'SCREEN', 'DOCUMENT', 'CONTACT', 'TEXT', 'PLACE', 'OTHER'];
export const SEVERITY_RANK = Object.freeze({ LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 });
export const SEVERITY_WEIGHT = Object.freeze({ LOW: 2, MEDIUM: 8, HIGH: 18, CRITICAL: 30 });

export const sevRank = (s) => SEVERITY_RANK[s] ?? 0;
export const isSeverity = (s) => SEVERITIES.includes(s);
export const isCategory = (c) => CATEGORIES.includes(c);

export function levelFromScore(score) {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH';
  if (score >= 25) return 'MEDIUM';
  return 'LOW';
}

export function maxSeverity(a, b) {
  return sevRank(a) >= sevRank(b) ? a : b;
}
