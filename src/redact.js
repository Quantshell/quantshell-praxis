// Keeps secrets out of the log.
// Adapted from Overstory, src/logging/sanitizer.ts. Copyright (c) 2026 Jaymin West, MIT.
// Changes: more token shapes, and names such as API_KEY=… in general.

const PATTERNS = [
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /(?:xai|nvapi)-[a-zA-Z0-9_-]{16,}/g,
  /github_pat_[a-zA-Z0-9_]+/g,
  /gh[pousr]_[a-zA-Z0-9]{16,}/g,
  /xox[abprs]-[a-zA-Z0-9-]+/g,
  /AKIA[0-9A-Z]{16}/g,
  /Bearer\s+[a-zA-Z0-9._~+/-]+=*/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b([A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*\s*=\s*)[^\s"']+/g,
];

export function redact(value) {
  if (typeof value === 'string') {
    return PATTERNS.reduce(
      (text, pattern) => text.replace(pattern, (all, name) => (typeof name === 'string' ? `${name}[removed]` : '[removed]')),
      value,
    );
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redact(item)]));
  }
  return value;
}

/** The environment for a command, without anything that looks like a secret. */
export function safeEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(
    ([name, value]) => !/KEY|TOKEN|SECRET|PASS|CREDENTIAL|AUTH|COOKIE|SESSION|(^|_)(PAT|PW|DSN)($|_)/i.test(name) && !name.startsWith('GIT_') && !/:\/\/[^/\s@]*:[^/\s@]+@/.test(value), // the last one is an address with a password in it
  ));
}
