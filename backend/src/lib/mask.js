// Masking helpers: findings must describe sensitive text without re-exposing it.

// Keep first char (and last char when long enough); star the middle.
export function maskToken(s) {
  const str = String(s ?? '');
  if (str.length <= 1) return '*';
  if (str.length <= 3) return str[0] + '*'.repeat(str.length - 1);
  if (str.length <= 5) return str[0] + '*'.repeat(str.length - 2) + str[str.length - 1];
  return str.slice(0, 1) + '*'.repeat(Math.min(str.length - 2, 8)) + str.slice(-1);
}

// "mohamed@gmail.com" -> "m***@g***.com"
export function maskEmail(email) {
  const m = String(email).match(/^([^@\s]+)@([^@\s.]+)((?:\.[^@\s.]+)+)$/);
  if (!m) return maskToken(email);
  return `${m[1][0]}***@${m[2][0]}***${m[3]}`;
}

// Keep up to the first 2 and last 2 digits; replace the rest with '*', preserving separators.
export function maskDigits(s) {
  const str = String(s);
  const total = (str.match(/\d/g) || []).length;
  if (total === 0) return maskToken(str);
  const keepHead = total > 6 ? 2 : 1;
  const keepTail = total > 6 ? 2 : 0;
  let idx = 0;
  return str.replace(/\d/g, (d) => {
    const i = idx++;
    return i < keepHead || i >= total - keepTail ? d : '*';
  });
}

// Mask every word of a free-text line (first/last char kept), digits always masked.
export function maskLine(line) {
  return String(line)
    .split(/(\s+)/)
    .map((tok) => {
      if (/^\s+$/.test(tok) || tok.length === 0) return tok;
      if (/@/.test(tok)) return maskEmail(tok);
      if (/\d/.test(tok)) return maskDigits(tok);
      return tok.length <= 3 ? tok : maskToken(tok);
    })
    .join('');
}
