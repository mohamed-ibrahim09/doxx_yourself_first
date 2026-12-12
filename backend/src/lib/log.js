// Structured JSON-line logging to stdout. Never pass tokens, image bytes, emails or full subs here.
export function log(level, msg, fields = {}) {
  const line = { ts: new Date().toISOString(), level, msg, ...fields };
  try {
    process.stdout.write(JSON.stringify(line) + '\n');
  } catch {
    /* ignore */
  }
}
export const subRef = (sub) => (typeof sub === 'string' ? sub.slice(0, 8) : undefined);
