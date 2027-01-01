// What counts as a private detail. Each rule: what to say, how serious it is, and the pattern.
// An answer has the place only, so that a key never gets into a report or to an AI service.

const RULES = [
  ['Private key', 'high', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['Key of a service', 'high', /\b(?:sk-[\w-]{20,}|(?:xai|nvapi)-[\w-]{20,}|github_pat_\w{20,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[\w-]{20,}|npm_[A-Za-z0-9]{30,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|[rs]k_live_[A-Za-z0-9]{16,})/],
  ['Password in an address', 'high', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`$<{]+:[^\s/@"'`$<{]{3,}@[^\s/]/i],
  ['Password or key written in the code', 'high', /\b\w*(?:password|passwd|secret|api_?key|access_?token|auth_?token)\w*["']?\s*[:=]\s*["'](?!.*(?:example|your|change|placeholder|dummy|xxx|\*\*\*|process\.|\$\{|<))(?=[^"']*\d)[^\s"']{8,}["']/i],
  ['Home folder of a person', 'medium', /(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)(?!(?:you|user|username|name|me|example|runner|shared|public|node)\b)[\w.-]+[/\\]/i],
  ['Email address', 'medium', /(?<!:\/\/\S*)\b[\w.+-]+@(?!(?:[\w-]+\.)*(?:example|test|localhost|invalid)\b)(?!users\.noreply\.)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?!(?:png|jpe?g|svg|gif|webp|js|ts|css)\b)[a-z]{2,}\b/i, (line) => !/\b(?:git@|no-?reply@)/i.test(line)],
  ['Private network address', 'low', /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b/],
];
const NAMES = /(^|\/)(\.env(\..+)?|.*\.(pem|key|p12|pfx|skey)|id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc|credentials(\.json)?)$/i;
const EXAMPLE = /\.(example|sample|template)$/i;

/** The private details in one file, each with its place. */
export function privateDetails(name, text) {
  const file = NAMES.test(name) && !EXAMPLE.test(name) ? [{ title: 'File that usually holds a secret', level: 'high', where: name }] : [];
  return [...file, ...text.split('\n').flatMap((line, index) => (line.length > 5000 ? [] : RULES
    .filter(([, , pattern, also]) => pattern.test(line) && (!also || also(line)))
    .map(([title, level]) => ({ title, level, where: `${name}:${index + 1}` }))))];
}
