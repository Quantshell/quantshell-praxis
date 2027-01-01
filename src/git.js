import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NAME } from '../web/name.js';

// Agents write files in their copies, so a copy can't be trusted to say where its
// repository is or which programs git should start. Hooks, the file monitor and
// signing are off, and every call on a copy names its repository explicitly.
const SAFE = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'commit.gpgsign=false',
  '-c', 'submodule.recurse=false', '-c', 'diff.external=', '-c', 'core.quotepath=false',
];

// Another git command in the same folder, such as an agent's own one, holds this lock for a moment.
const BUSY = /index\.lock': File exists/;
const BUSY_WAITS = [50, 100, 200, 400, 800, 1500, 3000];

export async function git(place, args, options) {
  for (const wait of BUSY_WAITS) {
    try { return await once(place, args, options); } catch (error) {
      if (!BUSY.test(error.git?.err ?? '')) throw error;
      await new Promise((resolve) => { setTimeout(resolve, wait); });
    }
  }
  return once(place, args, options);
}

function once(place, args, { ok = [0], input, config = [], env: more = {}, timeout = 0 } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }, more);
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

/**
 * Remove a copy that a crash left half made. It goes only when it is sure that nothing in it is new:
 * its branch has no commit that `known` does not have, and its folder has no changed, new or ignored
 * file. Files that are missing do not count. Says if the name is free now.
 */
export async function clearLeftover(root, path, branch, known) {
  const ref = await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { ok: [0, 1] });
  const there = existsSync(path);
  if (ref.code !== 0 && !there) return true;
  try {
    if (ref.code === 0 && (await git(root, ['merge-base', '--is-ancestor', branch, known], { ok: [0, 1] })).code !== 0) return false;
    if (there && readdirSync(path).length) {
      if (ref.code !== 0) return false;
      // The repository says which record belongs to this folder. The folder itself is not asked.
      const records = join(await repository(root), 'worktrees');
      const real = join(realpathSync(path), '.git');
      const gitDir = readdirSync(records).map((name) => join(records, name)).find((dir) => { try { return realpathSync(readFileSync(join(dir, 'gitdir'), 'utf8').trim()) === real; } catch { return false; } });
      if (!gitDir || readFileSync(join(gitDir, 'HEAD'), 'utf8').trim() !== `ref: refs/heads/${branch}`) return false;
      // Compare with the commit through an index of our own, because the copy's own one can be half written.
      const scratch = mkdtempSync(join(tmpdir(), 'praxis-index-'));
      try {
        const env = { GIT_INDEX_FILE: join(scratch, 'index') };
        await git({ path, gitDir }, ['read-tree', branch], { env });
        const { out } = await git({ path, gitDir }, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--ignored'], { env });
        if (out.split('\0').some((line) => line && !line.startsWith(' D '))) return false;
      } finally { rmSync(scratch, { recursive: true, force: true }); }
    }
    await worktree(root, [[['worktree', 'unlock', path], { ok: [0, 128] }]]); // git locks a copy while it makes it
    await removeCopy(root, { path, branch }, { branch: ref.code === 0 });
  } catch { return false; }
  return !existsSync(path) && (await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { ok: [0, 1] })).code !== 0;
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

/** `without`: names of files to leave out. */
export async function diff(place, from, to = 'HEAD', without = []) {
  return (await git(place, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all', from, to, ...(without.length ? ['--', ':/', ...without.map((name) => `:(top,exclude,literal)${name}`)] : [])])).out;
}
