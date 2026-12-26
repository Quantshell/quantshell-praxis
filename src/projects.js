// Choosing a project on the page: a folder picker, the projects used before, and
// git for a folder that does not have it yet.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { loadConfig, saveSetting } from './config.js';
import { author, git } from './git.js';
import { NAME } from '../web/name.js';

const IGNORED = ['node_modules/', '.venv/', 'venv/', 'dist/', 'build/', '.env', '.env.*', '*.pem', '*.key', '.DS_Store'];

/** The system's own folder picker. Null when the person cancels; undefined when there is none. */
export function pickFolder() {
  const [command, args] = process.platform === 'darwin'
    ? ['osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Choose a project folder")']]
    : ['zenity', ['--file-selection', '--directory', '--title=Choose a project folder']];
  return new Promise((done) => {
    execFile(command, args, { timeout: 600_000 }, (error, stdout, stderr) => {
      if (!error) done(stdout.trim() || null);
      else if (process.platform === 'darwin') done(/-128/.test(stderr) ? null : undefined); // -128: the person cancelled
      else done(error.code === 1 && !stderr.includes('display') ? null : undefined);
    });
  });
}

/** The full path of a folder that can be a project. */
export function checkFolder(text) {
  const path = resolve(String(text ?? '').trim().replace(/^~(?=\/|$)/, homedir()));
  if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error('There is no folder with that path.');
  const real = realpathSync(path);
  try { readdirSync(real); } catch {
    throw new Error(process.platform === 'darwin'
      ? `macOS did not let ${NAME} read this folder. Open System Settings, Privacy & Security, Files and Folders, allow it for ${NAME}, or for Terminal if you started it there, and try again.`
      : 'You do not have permission to read this folder.');
  }
  if (real === dirname(real) || real === realpathSync(homedir())) throw new Error('Choose one project folder, not your whole home folder or disk.');
  return real;
}

/** What a folder needs before agents can work in it: 'git', 'commit' or null. */
export async function missing(folder) {
  try { await git(folder, ['rev-parse', '--show-toplevel']); } catch { return 'git'; }
  try { await git(folder, ['rev-parse', '--verify', 'HEAD']); } catch { return 'commit'; }
  return null;
}

/** Give a folder git and a first commit, on this computer only. */
export async function setUpGit(folder) {
  const need = await missing(folder);
  if (!need) return;
  if (need === 'git') await git(folder, ['init', '--quiet', '-b', 'main']);
  // Keep downloaded packages and likely secrets out of the first commit.
  if (!existsSync(join(folder, '.gitignore'))) writeFileSync(join(folder, '.gitignore'), `${IGNORED.join('\n')}\n`);
  await git(folder, ['add', '-A']);
  await git(folder, [...(await author(folder)), 'commit', '--quiet', '-m', `Before ${NAME}`]);
}

export const isEmpty = (folder) => readdirSync(folder).every((name) => name.startsWith('.'));

export const rememberProject = (path) => saveSetting('recent', { [path]: Date.now() });

export function recentProjects() {
  return Object.entries(loadConfig().recent).filter(([path]) => existsSync(path)).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([path, at]) => ({ path, name: basename(path), at }));
}
