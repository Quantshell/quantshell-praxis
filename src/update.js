// Newer versions. Jobs, settings, modules and keys are outside this folder, so a new copy finds them.
//
// Praxis asks no server. `~/.quantshell-praxis/update/` can hold a signed notice about a newer
// version (`notice.json`) and its zip. Whatever puts them there, a notice counts only when it is
// signed with the maker's key, and a zip only when it is the one in the notice.

import { createHash, createPublicKey, verify } from 'node:crypto';
import { execFile } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { stateRoot } from './config.js';
import { oneLine } from './text.js';
import { compareVersions, ROOT, VERSION } from './version.js';

/** The maker's public key (Ed25519, base64). Empty until there is one: then no update is offered. */
export const MAKER = '';

const home = () => join(stateRoot(), 'update');
const before = () => join(home(), 'before');
const versionIn = (folder) => { try { return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).version; } catch { return null; } };

/** The notice's own text, if the maker signed it. `signed` is exactly the text that was signed. */
export function readNotice(text, maker = MAKER) {
  if (!maker) return null;
  try {
    const { signed, signature } = JSON.parse(text);
    const key = createPublicKey({ key: Buffer.from(maker, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(signed), key, Buffer.from(signature, 'base64'))) return null;
    const { product, version, notes, sha256, node } = JSON.parse(signed);
    if (product !== 'quantshell-praxis' || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version) || !/^[0-9a-f]{64}$/.test(sha256)) return null;
    return { version, sha256, node: Number(node) || 20, notes: (Array.isArray(notes) ? notes : []).slice(0, 8).map((line) => oneLine(line, 200)) };
  } catch { return null; }
}

/** The newer version that is ready here, or null. An older one is never offered, also when it is signed. */
export function newer(maker = MAKER, now = VERSION) {
  if (!maker) return null;
  let notice = null;
  try { notice = readNotice(readFileSync(join(home(), 'notice.json'), 'utf8'), maker); } catch { return null; }
  if (!notice || compareVersions(notice.version, now) <= 0) return null;
  return { ...notice, here: existsSync(join(home(), `${notice.sha256}.zip`)) };
}

const own = (root) => !existsSync(join(root, '.git')); // a copy that someone develops in is never replaced
/** macOS signs an app as a whole, and a change inside it breaks the signature. So an update must bring a whole, signed
 *  Praxis.app and put it in the place of the old one. The notice does not name such a file yet, so nothing is changed here. */
const notInApp = (root) => { if (/\.app\/Contents(\/|$)/.test(root)) throw new Error('This version is part of an app. Replace the whole app with the newer one. Your jobs and settings stay.'); };

/** Put the newer version in the place of this one, and keep this one to go back to. */
export async function install({ maker = MAKER, root = ROOT.replace(/\/$/, ''), now = VERSION } = {}) {
  const notice = newer(maker, now);
  notInApp(root);
  if (!notice?.here) throw new Error('There is no newer version here.');
  if (!own(root)) throw new Error('This copy is a git repository. Update it with git.');
  if (Number(process.versions.node.split('.')[0]) < notice.node) throw new Error(`Version ${notice.version} needs Node ${notice.node} or later.`);
  const zip = join(home(), `${notice.sha256}.zip`);
  if (createHash('sha256').update(readFileSync(zip)).digest('hex') !== notice.sha256) throw new Error('The file is not the one that the maker signed. Nothing was changed.');
  const fresh = `${root}.new`;
  rmSync(fresh, { recursive: true, force: true });
  try {
    await promisify(execFile)('unzip', ['-q', zip, '-d', fresh]);
    const [folder, ...others] = readdirSync(fresh);
    const inside = join(fresh, folder ?? '');
    if (others.length || versionIn(inside) !== notice.version || !existsSync(join(inside, 'bin/quantshell-praxis.js'))) throw new Error('The file does not hold the version that its notice names. Nothing was changed.');
    swap(inside, root, before());
  } finally { rmSync(fresh, { recursive: true, force: true }); }
  return notice.version;
}

/** The version that `back` returns to, or null. */
export const earlier = () => versionIn(before());

export function back({ root = ROOT.replace(/\/$/, '') } = {}) {
  notInApp(root);
  const version = earlier();
  if (!version) throw new Error('There is no earlier version here.');
  if (!own(root)) throw new Error('This copy is a git repository.');
  const old = `${root}.old`;
  rmSync(old, { recursive: true, force: true });
  move(before(), old);
  swap(old, root, before());
  return version;
}

function move(from, to) {
  try { renameSync(from, to); } catch (error) {
    if (error.code !== 'EXDEV') throw error; // another disk
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

/** `next` takes the place of `root`, and `root` goes to `keep`. If a step fails, `root` stays as it was. */
function swap(next, root, keep) {
  const aside = `${root}.aside`;
  rmSync(aside, { recursive: true, force: true });
  renameSync(root, aside);
  try { renameSync(next, root); } catch (error) { renameSync(aside, root); throw error; }
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  rmSync(keep, { recursive: true, force: true });
  move(aside, keep);
}

/** The first start of a version keeps a copy of the settings and lists that the last one left. */
export function keepSettings(now = VERSION) {
  const root = stateRoot();
  if (!existsSync(root)) return null;
  const mark = join(root, 'version.json');
  let last = null;
  try { last = JSON.parse(readFileSync(mark, 'utf8')).version; } catch { /* the first version that writes it */ }
  if (last === now) return null;
  const saved = join(root, 'backups', `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '')}-before-${now}`);
  const copy = (folder, to) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (!name.endsWith('.json') || ['open.json', 'version.json', 'ended.json'].includes(name) || !statSync(path).isFile()) continue;
      mkdirSync(to, { recursive: true, mode: 0o700 });
      cpSync(path, join(to, name));
      chmodSync(join(to, name), 0o600);
    }
  };
  copy(root, saved);
  for (const entry of readdirSync(root, { withFileTypes: true })) if (entry.isDirectory() && existsSync(join(root, entry.name, 'runs')) && !entry.name.startsWith('practice-')) copy(join(root, entry.name), join(saved, entry.name));
  writeFileSync(mark, `${JSON.stringify({ version: now })}\n`, { mode: 0o600 });
  const list = existsSync(join(root, 'backups')) ? readdirSync(join(root, 'backups')).filter((name) => /^\d{8}T\d{6}-before-/.test(name)).sort() : [];
  for (const name of list.slice(0, -3)) rmSync(join(root, 'backups', name), { recursive: true, force: true });
  return existsSync(saved) ? saved : null;
}
