// GitHub, through its own command-line program (gh). gh keeps the person's sign-in: we never
// read it. Git and gh talk to GitHub only when the person opens the page or presses a button.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { git } from './git.js';
import './programs/find.js'; // adds the usual install folders to PATH

const NAME = /^[\w.-]+\/[\w.-]+$/;

export function gh(args, { cwd = homedir(), input, timeout = 60_000 } = {}) {
  return new Promise((done, fail) => {
    const child = execFile('gh', args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' } }, (error, out, err) => {
      if (!error) return done(out);
      if (error.code === 'ENOENT') return fail(new Error('GitHub\'s program, gh, is not installed.'));
      return fail(new Error((err || out || error.message).trim().split('\n').slice(0, 4).join(' ')));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}
const json = async (args, options) => JSON.parse(await gh(args, options) || '[]');

let account = null; // { at, state }
/** Is gh there, and who is signed in? */
export async function githubState(again = false) {
  if (account && !again && Date.now() - account.at < 60_000) return account.state;
  let state;
  try {
    await gh(['--version'], { timeout: 10_000 });
    try { state = { installed: true, user: (await gh(['api', 'user', '--jq', '.login'], { timeout: 20_000 })).trim() }; } catch (error) {
      state = { installed: true, user: null, problem: /auth login|not logged|401/i.test(error.message) ? null : error.message };
    }
  } catch { state = { installed: false, user: null }; }
  account = { at: Date.now(), state };
  return state;
}

/** Let git use gh's sign-in for GitHub. For other remotes, git uses what the person set up. */
export async function credentials(remote) {
  const env = { GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' };
  if (!remote?.github || !(await githubState()).user) return { env };
  return { env, config: ['credential.https://github.com.helper=', 'credential.https://github.com.helper=!gh auth git-credential'] };
}

const checks = (list) => {
  const states = (list ?? []).map((item) => item.conclusion || item.state || item.status);
  if (!states.length) return null;
  if (states.some((state) => /FAIL|ERROR|TIMED_OUT|CANCELLED|ACTION_REQUIRED/.test(state))) return 'fail';
  return states.every((state) => /SUCCESS|NEUTRAL|SKIPPED/.test(state)) ? 'pass' : 'run';
};

/** Where pull requests go: the repository itself, or the one that it is a fork of. */
export async function home(root, repo) {
  const info = JSON.parse(await gh(['repo', 'view', repo, '--json', 'parent,defaultBranchRef'], { cwd: root }));
  const parent = info.parent ? `${info.parent.owner.login}/${info.parent.name}` : null;
  return { repo: parent ?? repo, main: info.defaultBranchRef?.name || 'main', head: (branch) => (parent ? `${repo.split('/')[0]}:${branch}` : branch) };
}

export async function pullRequests(root, repo) {
  const list = await json(['pr', 'list', '-R', repo, '--limit', '50', '--json', 'number,title,author,headRefName,baseRefName,isDraft,isCrossRepository,url,updatedAt,reviewDecision,statusCheckRollup'], { cwd: root });
  return list.map((item) => ({ number: item.number, title: item.title, by: item.author?.login ?? '', branch: item.headRefName, base: item.baseRefName, draft: item.isDraft, fork: item.isCrossRepository, url: item.url, at: Date.parse(item.updatedAt), review: item.reviewDecision || null, checks: checks(item.statusCheckRollup) }));
}

export async function issues(root, repo) {
  const list = await json(['issue', 'list', '-R', repo, '--limit', '50', '--json', 'number,title,body,author,url,updatedAt,labels'], { cwd: root });
  return list.map((item) => ({ number: item.number, title: item.title, body: String(item.body ?? '').slice(0, 6000), by: item.author?.login ?? '', url: item.url, at: Date.parse(item.updatedAt), labels: (item.labels ?? []).map((label) => label.name) }));
}

export async function makePullRequest(root, repo, { head, base, title, body, draft }) {
  if (!String(title ?? '').trim()) throw new Error('Write a title first.');
  const out = await gh(['pr', 'create', '-R', repo, `--head=${head}`, `--base=${base}`, `--title=${title.trim()}`, '--body-file=-', ...(draft ? ['--draft'] : [])], { cwd: root, input: String(body ?? '') });
  return out.match(/https:\/\/\S+/)?.[0] ?? null;
}

/** Make a new repository on GitHub and connect the project to it. This sends no files. */
export async function makeRepository(root, { name, isPublic }) {
  if (!/^([\w.-]+\/)?[\w.-]+$/.test(name ?? '') || name.startsWith('-')) throw new Error('Use letters, numbers, dots and dashes in the name.');
  await gh(['repo', 'create', name, isPublic === true ? '--public' : '--private', '--source=.', '--remote=origin'], { cwd: root });
}

export const myRepositories = async () => (await json(['repo', 'list', '--limit', '100', '--json', 'nameWithOwner,isPrivate,pushedAt']))
  .map((item) => ({ name: item.nameWithOwner, isPrivate: item.isPrivate, at: Date.parse(item.pushedAt) }));

/** Copy a repository to this computer. Returns its folder. */
export async function clone(source, into) {
  const text = String(source ?? '').trim().replace(/\/$/, '');
  const short = NAME.test(text) ? text : text.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/.*)?$/i)?.[1];
  // Only addresses that go to a server. Git also has forms that run a program.
  if (!short && !/^(https:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:)[^\s]+$/.test(text)) throw new Error('Use OWNER/NAME, or the address of a repository.');
  const name = basename((short ?? text).replace(/\.git$/, '').replace(/:/g, '/'));
  if (!name || name.startsWith('.') || name.startsWith('-')) throw new Error('That repository has no usable name.');
  const parent = resolve(String(into || '~/Projects').trim().replace(/^~(?=\/|$)/, homedir()));
  const folder = join(parent, name);
  if (existsSync(folder)) throw new Error(`There is already a folder ${folder}.`);
  if (!existsSync(parent)) {
    if (!existsSync(dirname(parent))) throw new Error('There is no folder with that path.');
    mkdirSync(parent);
  }
  const url = short ? `https://github.com/${short}.git` : text;
  try { await git(parent, ['clone', '--quiet', '--', url, folder], { ...(await credentials({ github: /github\.com/i.test(url) })), timeout: 30 * 60_000 }); } catch (error) {
    if (/not found|could not read Username|Authentication failed|Permission denied/i.test(error.message)) throw new Error('GitHub did not find that repository, or you do not have access. For a private one, run "gh auth login" in a terminal first.');
    throw new Error(error.message.replace(/^git clone failed: /, ''));
  }
  return folder;
}
