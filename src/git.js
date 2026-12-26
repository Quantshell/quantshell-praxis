import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NAME } from '../web/name.js';

// Agents write files in their copies, so a copy can't be trusted to say where its
// repository is or which programs git should start. Hooks, the file monitor and
// signing are off, and every call on a copy names its repository explicitly.
const SAFE = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false',
  '-c', 'submodule.recurse=false', '-c', 'diff.external=', '-c', 'core.quotepath=false',
];

export function git(place, args, { ok = [0], input, config = [], env: more = {}, timeout = 0 } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C' }, more);
  const cwd = typeof place === 'string' ? place : place.path;
  if (typeof place !== 'string') Object.assign(env, { GIT_DIR: place.gitDir, GIT_WORK_TREE: place.path });
  return new Promise((done, fail) => {
    const child = execFile('git', [...SAFE, ...config.flatMap((item) => ['-c', item]), ...args], { cwd, env, timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error ? error.code : 0;
      if (ok.includes(code)) done({ code, out: stdout, err: stderr });
      else {
        const failed = new Error(`git ${args[0]} failed: ${(stderr || stdout || error.message).trim()}`);
        failed.git = { code, signal: error.signal ?? null, err: stderr.slice(0, 4000), out: stdout.slice(0, 4000) };
        fail(failed);
      }
    });
    child.stdin?.on('error', () => {}); // git may end before it has read everything
    if (input !== undefined) child.stdin.end(input);
  });
}

export async function findProject(folder) {
  try {
    return (await git(folder, ['rev-parse', '--show-toplevel'])).out.trim();
  } catch {
    throw new Error(`${folder} is not in a git repository. Run "git init", commit your files, and try again.`);
  }
}

export async function head(place) {
  try {
    return (await git(place, ['rev-parse', '--verify', 'HEAD'])).out.trim();
  } catch {
    throw new Error('This repository has no commits yet. Commit your files first, because each agent starts from a commit.');
  }
}

export async function currentBranch(root) {
  return (await git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] })).out.trim() || null;
}

export async function uncommitted(root) {
  return (await git(root, ['status', '--porcelain', '--ignore-submodules=all'])).out.split('\n').filter(Boolean).length;
}

// Each `git worktree` command also reads the records of all other copies. One that another command is still
// writing makes it fail, so these commands run one at a time in each repository.
const LONGEST = 10 * 60_000; // a large project takes a while to copy
const turns = new Map();

/** Run `work` after the work before it with the same key. Work that takes longer than `longest` milliseconds no longer holds up the rest. */
export function inTurn(key, work, longest = LONGEST + 60_000) {
  let begin;
  const begun = new Promise((resolve) => { begin = resolve; });
  const mine = (turns.get(key) ?? Promise.resolve()).then(() => { begin(); return work(); });
  let timer;
  const late = begun.then(() => new Promise((next) => { timer = setTimeout(next, longest); timer.unref(); }));
  const over = Promise.race([mine.catch(() => {}), late]).then(() => { clearTimeout(timer); if (turns.get(key) === over) turns.delete(key); });
  turns.set(key, over);
  return mine;
}

/** The same repository can be reached through several folders, so its own git folder is the key. */
async function repository(root) {
  try { return resolve(root, (await git(root, ['rev-parse', '--git-common-dir'])).out.trim()); } catch { return resolve(root); }
}

async function worktree(root, commands) {
  return inTurn(await repository(root), async () => {
    for (const [args, options] of commands) {
      try { await git(root, args, { timeout: LONGEST, ...options }); } catch (error) {
        error.git = { command: args.join(' '), ...error.git }; // for the job's record
        throw error;
      }
    }
  });
}

/** Make a separate copy (a git worktree) on a new branch. */
export async function addCopy(root, path, branch, from) {
  await worktree(root, [[['worktree', 'add', '--quiet', '-b', branch, path, from]]]);
  return openCopy(path, branch, readFileSync(join(path, '.git'), 'utf8'));
}

/** Make a separate copy to read, without a branch. */
export async function addView(root, path, commit) {
  await worktree(root, [[['worktree', 'add', '--quiet', '--detach', path, commit]]]);
  return openCopy(path, null, readFileSync(join(path, '.git'), 'utf8'));
}

function openCopy(path, branch, pointer) {
  return { path, branch, gitDir: resolve(path, pointer.replace(/^gitdir:\s*/, '').trim()), links: [] };
}

export async function removeCopy(root, copy, { branch = false } = {}) {
  await worktree(root, [
    [['worktree', 'remove', '--force', copy.path], { ok: [0, 128] }],
    [['worktree', 'prune']],
    ...(branch ? [[['branch', '-D', copy.branch], { ok: [0, 1] }]] : []), // it reads the records of all copies too
  ]);
}

const paths = (copy) => ['--', '.', ...(copy.links ?? []).map((name) => `:(top,exclude)${name}`)];

/** Commit everything in a copy. Returns false when there was nothing to commit. */
export async function commitAll(copy, message) {
  await git(copy, ['add', '-A', ...paths(copy)]);
  const staged = await git(copy, ['diff', '--cached', '--quiet', '--ignore-submodules=all'], { ok: [0, 1] });
  if (staged.code === 0) return false;
  await git(copy, [...(await author(copy)), 'commit', '--quiet', '-m', message]);
  return true;
}

export async function author(place) {
  const known = await git(place, ['config', 'user.email'], { ok: [0, 1] });
  return known.out.trim() ? [] : ['-c', `user.name=${NAME}`, '-c', 'user.email=build@localhost'];
}

export async function changes(place, from, to = 'HEAD') {
  const { out } = await git(place, ['diff', '--numstat', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all', from, to]);
  return out.split('\n').filter(Boolean).map((line) => {
    const [added, removed, ...file] = line.split('\t');
    return { file: file.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
  });
}

export async function diff(place, from, to = 'HEAD') {
  return (await git(place, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all', from, to])).out;
}
