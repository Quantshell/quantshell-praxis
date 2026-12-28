// "Report a problem": a text that the person reads, can change, and sends by hand.
// Praxis sends nothing. The report holds no code, job texts, agent texts, keys, project names or
// paths: it is made only from the fields below, and every error goes through `clean`.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, release, totalmem } from 'node:os';
import { basename, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateRoot } from './config.js';
import { git } from './git.js';
import { kindOfError } from './programs/find.js';
import { redact } from './redact.js';
import { checkSandbox } from './sandbox.js';
import { duration, oneLine, plain } from './text.js';
import { ROOT, VERSION } from './version.js';
import { NAME } from '../web/name.js';

/** An error in one line, without what it quotes, addresses, paths, file names or keys. */
export function clean(text, known = []) {
  const names = [...known, homedir()].filter((name) => name?.length > 2).sort((a, b) => b.length - a.length);
  return oneLine(names.reduce((all, name) => all.replaceAll(name, '[path]'), redact(plain(text)))
    .replace(/(?<!\w)(["'`“‘])(?:(?!\1|[”’\n]).){1,}(?:\1|[”’])/g, '[text]')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[address]')
    .replace(/[\w.+-]+@[\w.-]+/g, '[address]')
    .replace(/(?:~|\b[A-Za-z]:|[\w@.-]+)?[\\/](?:\\ |[^\s:,;()])+/g, '[path]')
    .replace(/\b[\w-]+(?:\.[\w-]+)*\.[a-z][a-z0-9]{0,9}\b/gi, '[file]')
    .replace(/\b[0-9a-f]{12,}\b/gi, '[id]'), 300);
}

/** Where in our own code an error came from. Other places are left out. */
export function places(stack) {
  const own = [];
  for (const line of String(stack ?? '').split('\n')) {
    const at = line.match(/(?:file:\/\/|https?:\/\/127\.0\.0\.1:\d+\/|\/)[^\s()]*:\d+:\d+/)?.[0];
    if (!at) continue;
    const page = at.match(/^https?:\/\/127\.0\.0\.1:\d+\/((?:3d\/)?[\w-]+\.js:\d+:\d+)$/)?.[1];
    if (page) { own.push(`page ${page}`); continue; }
    let path = at;
    try { if (at.startsWith('file:')) path = fileURLToPath(at); } catch { continue; }
    if (path.startsWith(ROOT)) { const inside = path.slice(ROOT.length).split(sep).join('/'); if (/^(src|bin|web|practice)\/[\w/-]+\.js:\d+:\d+$/.test(inside)) own.push(inside); }
  }
  return own.slice(0, 6);
}

const errorLines = ({ message, stack }, known) => [`  ${clean(message, known)}`, ...places(stack).map((at) => `    at ${at}`)];

const BROWSERS = [['Edge', /Edg\/([\d.]+)/], ['Firefox', /Firefox\/([\d.]+)/], ['Chrome', /Chrome\/([\d.]+)/], ['Safari', /Version\/([\d.]+).*Safari/]];
const browserOf = (agent) => { for (const [name, pattern] of BROWSERS) { const found = String(agent ?? '').match(pattern); if (found) return `${name} ${found[1]}`; } return 'not known'; };

const word = (value) => (/^[\w .:/@[\]-]{1,60}$/.test(String(value ?? '')) ? String(value) : 'other');

/** A job without its text: what kind it was, how far it came, and what went wrong. */
function jobLines({ state }, stack) {
  const known = [state.project, basename(state.project ?? '')];
  // The words of an AI service can repeat a job or a file, so only the kind of its error is told.
  const kind = (error) => kindOfError(error) ?? `another error (${String(error).length} characters, left out)`;
  const all = state.agents ?? [];
  const wrong = all.filter((agent) => agent.error);
  const sums = Object.entries(Object.groupBy ? Object.groupBy(all, (agent) => agent.status) : all.reduce((sum, agent) => ({ ...sum, [agent.status]: [...(sum[agent.status] ?? []), agent] }), {}));
  return [
    `Kind: ${state.practice ? 'practice, ' : ''}${state.kind === 'swarm' ? `swarm review with ${state.swarm?.count ?? all.length} agents` : 'build'}`,
    `Reached: ${word(state.phase)}, after ${duration((state.endedAt ?? Date.now()) - state.startedAt)}`,
    `Services: ${[...new Set([state.lead, ...(state.workers ?? [])])].map(word).join(', ')}`,
    `Agents: ${sums.map(([status, list]) => `${list.length} ${word(status)}`).join(', ') || 'none'}`,
    ...(state.phase === 'failed' ? ['It failed with:', ...errorLines({ message: wrong.reduce((note, agent) => note.replaceAll(agent.error, kind(agent.error)), String(state.note ?? '')), stack }, known)] : []),
    ...(wrong.length ? ['Agents that stopped with an error:', ...wrong.slice(-5).map((agent) => `  ${word(agent.role)}, ${word(agent.program)}: ${kind(agent.error)}`)] : []),
  ];
}

/** `page`: what the page knows: { browser, size, view, errors }. */
export async function makeReport(app, page = {}) {
  const [{ out }, sandbox] = await Promise.all([git(process.cwd(), ['--version']).catch(() => ({ out: 'not found' })), checkSandbox().catch((error) => ({ works: false, why: error.message }))]);
  const known = [app.project, app.project && basename(app.project)];
  const errors = [...(Array.isArray(page.errors) ? page.errors.slice(-5) : []), ...(app.problems ?? [])];
  const crash = readCrash();
  const { run } = app;
  const section = (title, lines) => (lines.length ? ['', title, ...lines] : []);
  return [
    `${NAME}: a problem`,
    '',
    'What happened (write it here):',
    '',
    'What I expected:',
    '',
    '----',
    `Version: ${VERSION}`,
    `Made: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `System: ${process.platform === 'darwin' ? 'macOS, Darwin' : process.platform} ${word(release())}, ${process.arch}, ${Math.round(totalmem() / 1024 ** 3)} GB memory`,
    `Node: ${process.versions.node}`,
    `git: ${word(out.match(/\d[\w.]*/)?.[0] ?? 'not found')}`,
    `Sandbox: ${sandbox.works ? 'works' : `off, ${clean(sandbox.why)}`}`,
    ...(page.browser ? [`Browser: ${browserOf(page.browser)}, window ${word(page.size)}, view ${word(page.view)}`] : []),
    ...section('AI services', app.services.filter((item) => item.version || item.missing === 'key').map((item) => `  ${item.name}: ${word(item.version ?? 'no key')}, ${!item.chosen ? 'not in use' : item.key ? 'API key' : item.signedIn === false ? 'not signed in' : item.signedIn ? 'signed in' : 'sign-in not known'}${item.limited ? ', limit reached' : ''}`)),
    ...section('The job on the page', run ? jobLines(run, run.failure?.stack) : []),
    ...section(`${NAME} ended by itself (${crash?.version === VERSION ? 'this version' : word(crash?.version)}, ${word(crash?.at)})`, crash ? errorLines(crash) : []),
    ...section('Errors since it was opened', errors.flatMap((error) => errorLines(error, known))),
    '',
  ].join('\n');
}

// ---- When Praxis itself ends with an error ---------------------------------------------------

const file = () => join(stateRoot(), 'ended.json');

export function readCrash() {
  try { return JSON.parse(readFileSync(file(), 'utf8')); } catch { return null; }
}

export function keepCrash(error) {
  try {
    mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
    writeFileSync(file(), JSON.stringify({ version: VERSION, at: new Date().toISOString().slice(0, 16), message: redact(String(error?.message ?? error)), stack: String(error?.stack ?? '') }), { mode: 0o600 });
  } catch { /* the disk can be full */ }
}

export const forgetCrash = () => rmSync(file(), { force: true });
