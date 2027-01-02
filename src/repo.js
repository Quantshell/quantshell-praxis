// The person's own repository: what changed, commits, branches, and the exchange with
// GitHub or another remote. Only the person starts these, from the page. Agents cannot.
//
// Nothing here rewrites what is on the remote: there is no forced push. A push sends only
// the commit that the person saw when they agreed to it.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stateRoot } from './config.js';
import { author, changes, currentBranch, diff, git } from './git.js';
import { credentials } from './github.js';
import { NAME } from '../web/name.js';

const SECRETS = /(^|\/)(\.env(\..+)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc|\.git-credentials|\.pgpass|\.pypirc|\.htpasswd|\.dockercfg|credentials(\.(json|toml|ya?ml|xml|csv))?|(auth|secrets?)\.(json|toml|ya?ml)|service[-_]?account[^/]*\.json|.*\.(token|secret|keystore|jks|ppk|kdbx|tfstate|tfvars))$/i;
const EXAMPLE = /\.(example|sample|template)$|(^|\/)(locales?|i18n|lang(uages)?|translations?|messages)\//i; // a translation can be called auth.json
/** Can a file with this name hold a key or a password? */
export const SECRET = (file) => SECRETS.test(file) && !EXAMPLE.test(file);
const TOO_LARGE = 100 * 1024 * 1024; // GitHub refuses a file that is larger
const HISTORY = 100;
const ASIDE = /Quantshell (?:Build|Praxis), put aside from /; // the first name is from before 0.8
const NETWORK = 10 * 60_000;

/** Git's own message, without its command line. */
const said = (error) => error.message.replace(/^git [\w-]+ failed: /, '').replace(/^(error|fatal|hint): ?/gm, '').replace(/\/\/[^@/\s]+@/g, '//').trim();
const lines = (text) => text.split('\n').filter(Boolean);
const one = async (root, args, options) => (await git(root, args, { ok: [0, 1, 2, 128], ...options })).out.trim();

// ---- What the page shows ---------------------------------------------------------------

export async function repoState(root) {
  const [files, branch, head] = await Promise.all([changed(root), currentBranch(root), one(root, ['rev-parse', '--verify', '-q', 'HEAD'])]);
  const [remote, list, history, merging, aside, hooks] = await Promise.all([
    remoteOf(root, branch), branches(root), log(root, ['HEAD']), one(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']), stashes(root), hasHooks(root)]);
  const sync = await syncState(root, branch, remote);
  const unsent = new Set(sync.unsent);
  return {
    branch, head, files, branches: list, remote, sync: { ...sync, unsent: history.filter((item) => unsent.has(item.id)), count: sync.unsent.length },
    history: history.map((item) => ({ ...item, sent: Boolean(remote) && !unsent.has(item.id) })), merging: Boolean(merging), aside: aside.filter((item) => item.branch === branch), hooks,
  };
}

/** The files that differ from the last commit. A renamed file shows as one deleted and one new. */
async function changed(root) {
  const { out } = await git(root, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=all']);
  return out.split('\0').filter(Boolean).map((entry) => {
    const code = entry.slice(0, 2);
    const file = entry.slice(3);
    const conflict = code.includes('U') || code === 'AA' || code === 'DD';
    const path = join(root, file);
    const size = existsSync(path) ? statSync(path).size : 0;
    return {
      file, kind: conflict ? conflictKind(code, path) : code === '??' || code[0] === 'A' ? 'new' : code.includes('D') && !existsSync(path) ? 'deleted' : 'changed',
      warning: SECRET(file) ? 'It can hold a secret' : size > TOO_LARGE ? 'Too large for GitHub' : null,
    };
  });
}

/** A conflict is over when the person has removed git's marks from the file. */
function conflictKind(code, path) {
  if (code !== 'UU' && code !== 'AA') return 'choose'; // deleted on one side
  return /^<{7} /m.test(readIf(path)) ? 'conflict' : 'resolved';
}

async function log(root, range) {
  const text = await one(root, ['log', `-${HISTORY}`, '--format=%H%x1f%an%x1f%at%x1f%P%x1f%s%x1f%b%x1e', ...range, '--']);
  return text.split('\x1e').map((row) => row.trim()).filter(Boolean).map((row) => {
    const [id, by, at, parents, title, body] = row.split('\x1f');
    return { id, by, at: Number(at) * 1000, title, body: body.trim(), merge: parents.includes(' '), first: !parents };
  });
}

async function branches(root) {
  const text = await one(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(committerdate:unix)%09%(symref)', 'refs/heads', 'refs/remotes']);
  const rows = lines(text).map((row) => row.split('\t')).filter(([, , pointer]) => !pointer);
  const local = rows.filter(([name]) => name.startsWith('refs/heads/')).map(([name, at]) => ({ name: name.slice(11), at: at * 1000 }));
  const known = new Set(local.map((item) => item.name));
  const away = rows.filter(([name]) => name.startsWith('refs/remotes/')).map(([name, at]) => ({ name: name.slice(13).replace(/^[^/]+\//, ''), from: name.slice(13), at: at * 1000 })).filter((item) => !known.has(item.name));
  return [...local, ...away].slice(0, 200);
}

/** The remote that a branch goes to, and its GitHub name if it is on GitHub. */
async function remoteOf(root, branch) {
  const names = lines(await one(root, ['remote']));
  const own = branch && await one(root, ['config', '--get', `branch.${branch}.remote`]);
  const name = names.includes(own) ? own : names.includes('origin') ? 'origin' : names[0];
  if (!name) return null;
  const url = await one(root, ['remote', 'get-url', name]);
  const plain = await one(root, ['config', '--get', `remote.${name}.url`]); // before git replaces a short form
  const GITHUB = /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
  const github = (url.match(GITHUB) ?? plain.match(GITHUB))?.[1];
  const main = (await one(root, ['symbolic-ref', '-q', '--short', `refs/remotes/${name}/HEAD`])).slice(name.length + 1);
  // An address can hold a password, which must not reach the page.
  return { name, url: url.replace(/\/\/[^@/]+@/, '//'), github: github ?? null, main: main || null };
}

async function syncState(root, branch, remote) {
  if (!branch || !remote) return { upstream: null, unsent: [], behind: 0 };
  const upstream = await one(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{upstream}`]);
  const unsent = lines(await one(root, ['rev-list', '--max-count=1000', 'HEAD', ...(upstream ? [`^${upstream}`] : ['--not', `--remotes=${remote.name}`])]));
  return { upstream: upstream || null, unsent, behind: upstream ? Number(await one(root, ['rev-list', '--count', `HEAD..${upstream}`])) || 0 : 0 };
}

async function stashes(root) {
  return lines(await one(root, ['stash', 'list', '--format=%H%x09%at%x09%gs'])).map((row) => row.split('\t'))
    .filter(([, , text]) => ASIDE.test(text)).map(([id, at, text]) => ({ id, at: at * 1000, branch: text.split(ASIDE)[1] }));
}

/** Hooks that the person set up. They do not run here, so the page says so. */
async function hasHooks(root) {
  const values = lines(await one(root, ['config', '--get-all', 'core.hooksPath'])).slice(0, -1); // the last one is ours
  const folder = join(root, values.at(-1) || await one(root, ['rev-parse', '--git-common-dir']).then((path) => join(path, 'hooks')));
  try { return readdirSync(folder).some((name) => /^(pre-commit|commit-msg|prepare-commit-msg|pre-push)$/.test(name)); } catch { return false; }
}

// ---- What the person can do ------------------------------------------------------------

const ours = async (root, files) => {
  const names = new Set((await changed(root)).map((item) => item.file));
  const list = [...new Set(files ?? [])];
  if (!list.length) throw new Error('Choose at least one file.');
  if (!list.every((file) => names.has(file))) throw new Error('The files have changed. Look at them again.');
  return list;
};
const commitId = (id) => { if (!/^[0-9a-f]{40,64}$/.test(id ?? '')) throw new Error('That is not a commit.'); return id; };
async function branchName(root, text) {
  const name = String(text ?? '').trim().replace(/\s+/g, '-');
  if (name.startsWith('-') || (await git(root, ['check-ref-format', '--branch', name], { ok: [0, 1, 128] })).code) throw new Error('A branch cannot have that name. Use letters, numbers and dashes.');
  return name;
}
const localBranch = async (root, name) => {
  if (!(await branches(root)).some((item) => item.name === name && !item.from)) throw new Error('There is no branch with that name.');
  return name;
};
/** Sign the person's commits if they set that up. Our safe settings turn it off for agents. */
async function signing(root) {
  return lines(await one(root, ['config', '--type=bool', '--get-all', 'commit.gpgsign'])).at(-2) === 'true' ? ['-S'] : [];
}
const literal = { env: { GIT_LITERAL_PATHSPECS: '1' } };

export const actions = {
  diff: async (root, { file, id }) => {
    if (id) {
      commitId(id);
      const parent = await one(root, ['rev-parse', '--verify', '-q', `${id}^1`]) || (await git(root, ['hash-object', '-t', 'tree', '/dev/null'])).out.trim();
      return { files: await changes(root, parent, id), diff: await diff(root, parent, id) };
    }
    const [name] = await ours(root, [file]);
    const tracked = (await git(root, ['cat-file', '-e', `HEAD:${name}`], { ok: [0, 1, 128] })).code === 0;
    const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
    return { diff: (await git(root, tracked ? [...args, 'HEAD', '--', name] : [...args, '--no-index', '--', '/dev/null', name], { ok: [0, 1], ...literal })).out };
  },

  commit: async (root, { files, title, body }) => {
    if (!String(title ?? '').trim()) throw new Error('Write a short summary first.');
    const list = await ours(root, files);
    const all = await changed(root);
    if (all.some((item) => item.kind === 'conflict')) throw new Error('Some files still have a conflict. Resolve them first.');
    const merging = await one(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
    if (merging && list.length < all.length) throw new Error('A merge is not finished. Git can only commit all of its files together.');
    await git(root, ['add', '-A', '--', ...list], literal);
    const message = [String(title).trim(), String(body ?? '').trim()].filter(Boolean).join('\n\n');
    await git(root, [...(await author(root)), 'commit', ...(await signing(root)), '--quiet', '--cleanup=whitespace', '-F', '-', ...(merging ? [] : ['--only', '--', ...list])], { input: message, timeout: 120_000, ...literal });
  },

  /** Put files back as they were in the last commit. A copy is kept, in case it was a mistake. */
  discard: async (root, { files }) => {
    const list = await ours(root, files);
    const copy = join(stateRoot(), 'discarded', new Date().toISOString().replace(/[:.]/g, '-'));
    for (const file of list) {
      if (!existsSync(join(root, file))) continue;
      mkdirSync(dirname(join(copy, file)), { recursive: true, mode: 0o700 });
      cpSync(join(root, file), join(copy, file), { recursive: true, verbatimSymlinks: true });
    }
    await git(root, ['reset', '--quiet', '--', ...list], literal);
    const inHead = new Set((await git(root, ['ls-tree', '-r', '-z', '--name-only', 'HEAD'])).out.split('\0'));
    const old = list.filter((file) => inHead.has(file));
    if (old.length) await git(root, ['checkout', '--quiet', 'HEAD', '--', ...old], literal);
    for (const file of list.filter((name) => !inHead.has(name))) rmSync(join(root, file), { force: true });
    return { note: existsSync(copy) ? `The changes are gone. A copy is in ${copy}.` : 'The files are back.' };
  },

  undo: async (root, { id }) => {
    const { history, merging } = await repoState(root);
    const [last] = history;
    if (merging || last?.id !== id) throw new Error('This is no longer the last commit.');
    if (last.sent) throw new Error('This commit is already on the remote. Use "Reverse it" instead.');
    if (last.first || last.merge) throw new Error('This commit cannot be undone here.');
    await git(root, ['reset', '--soft', 'HEAD~1']);
    await git(root, ['reset', '--quiet']);
    return { title: last.title, body: last.body };
  },

  /** A new commit that takes an older one back. For a merge, such as an accepted job, it takes back all that came in. */
  reverse: async (root, { id }) => {
    const item = (await repoState(root)).history.find((one) => one.id === commitId(id));
    if (!item || item.first) throw new Error('This commit cannot be reversed here.');
    try { await git(root, [...(await author(root)), 'revert', ...(await signing(root)), '--no-edit', ...(item.merge ? ['-m', '1'] : []), id]); } catch (error) {
      await git(root, ['revert', '--abort'], { ok: [0, 1, 128] });
      throw new Error(/local changes|not possible because you have/i.test(error.message) ? 'Commit or put aside your changes first.' : 'Later commits changed the same lines, so it cannot be reversed by itself. Nothing changed.');
    }
  },

  branch: async (root, { name, from }) => {
    const start = from ? [await localBranch(root, from)] : [];
    await move(root, ['switch', '--quiet', '--no-track', '-c', await branchName(root, name), ...start]);
  },
  switch: async (root, { name }) => {
    const target = (await branches(root)).find((item) => item.name === name);
    if (!target) throw new Error('There is no branch with that name.');
    await move(root, target.from ? ['switch', '--quiet', '-c', target.name, '--track', target.from] : ['switch', '--quiet', target.name]);
  },
  rename: async (root, { name, to }) => { await git(root, ['branch', '-m', await localBranch(root, name), await branchName(root, to)]); },
  /** Git refuses when the branch holds commits that are nowhere else. */
  remove: async (root, { name }) => {
    try { await git(root, ['branch', '-d', await localBranch(root, name)]); } catch (error) {
      throw new Error(/not fully merged/.test(error.message) ? `${name} has commits that are not in this branch or on the remote, so it was not deleted.` : said(error));
    }
  },
  /** With "leave", a merge that has a conflict stays open, so that the person can resolve it. */
  merge: async (root, { name, leave }) => {
    const target = (await branches(root)).find((item) => item.name === name);
    if (!target) throw new Error('There is no branch with that name.');
    return mergeIn(root, target.from ?? target.name, leave);
  },
  cancel: async (root) => { await git(root, ['merge', '--abort']); },

  aside: async (root) => {
    const branch = await currentBranch(root);
    if (!(await changed(root)).length) throw new Error('There are no changes.');
    await git(root, [...(await author(root)), 'stash', 'push', '--quiet', '--include-untracked', '-m', `Quantshell Praxis, put aside from ${branch}`]);
  },
  back: async (root, { id }) => {
    const list = lines(await one(root, ['stash', 'list', '--format=%H']));
    const index = list.indexOf(id);
    if (index < 0) throw new Error('Those changes are no longer there.');
    try { await git(root, ['stash', 'pop', '--quiet', `stash@{${index}}`]); } catch (error) {
      throw new Error((await changed(root)).some((item) => item.kind === 'conflict') ? 'The changes are back, but some lines conflict. They are also still kept aside.' : `Commit your changes first. ${said(error)}`);
    }
  },

  fetch: async (root) => {
    const remote = await needRemote(root);
    await online(root, ['fetch', '--quiet', '--prune', remote.name], 60_000);
    if (!remote.main) await git(root, ['remote', 'set-head', remote.name, '--auto'], { ok: [0, 1, 128], ...(await credentials(remote)), timeout: 30_000 }).catch(() => {});
  },
  pull: async (root, { leave }) => {
    await actions.fetch(root);
    const { sync } = await repoState(root);
    if (!sync.upstream) throw new Error('This branch is not on the remote yet.');
    if (!sync.behind) return {};
    if (sync.count) return mergeIn(root, sync.upstream, leave);
    await move(root, ['merge', '--ff-only', '--quiet', sync.upstream]);
    return {};
  },
  /** Send a branch. "id" is the commit that the person saw and agreed to. */
  push: async (root, { id, name }) => {
    const branch = name ? await localBranch(root, name) : await currentBranch(root);
    if (!branch) throw new Error('Switch to a branch first.');
    const remote = await needRemote(root);
    if (await one(root, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]) !== commitId(id)) throw new Error('The branch has changed. Look at what will be sent, and try again.');
    if (/filter=lfs/.test(readIf(join(root, '.gitattributes')))) throw new Error(`This project uses Git LFS, which ${NAME} cannot send yet. Push it from a terminal.`);
    const target = (await one(root, ['config', '--get', `branch.${branch}.merge`])).replace('refs/heads/', '') || branch;
    try { await online(root, ['push', '--quiet', remote.name, `${id}:refs/heads/${target}`]); } catch (error) {
      if (/non-fast-forward|fetch first/.test(error.message)) throw new Error('The remote has commits that you do not have. Pull them first.');
      throw error;
    }
    await git(root, ['branch', '--quiet', `--set-upstream-to=${remote.name}/${target}`, branch], { ok: [0, 1, 128] });
    return { note: `${branch} is on ${remote.github ?? remote.name}.` };
  },
};

const readIf = (path) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

async function needRemote(root) {
  const remote = await remoteOf(root, await currentBranch(root));
  if (!remote) throw new Error('This project is not on GitHub yet. Publish it first.');
  return remote;
}

async function move(root, args) {
  try { await git(root, args); } catch (error) {
    throw new Error(/would be overwritten|local changes/.test(error.message) ? 'Your changes are in files that differ there. Commit them or put them aside first.' : said(error));
  }
}

async function mergeIn(root, name, leave) {
  if (leave && (await changed(root)).length) throw new Error('Commit your changes or put them aside first.');
  try { await git(root, [...(await author(root)), 'merge', '--no-edit', '--quiet', ...(await signing(root)), name]); } catch (error) {
    const files = lines(await one(root, ['diff', '--name-only', '--diff-filter=U']));
    if (files.length && leave) return {};
    await git(root, ['merge', '--abort'], { ok: [0, 1, 128] });
    if (files.length) return { conflict: { name, files } };
    throw new Error(/would be overwritten|local changes/.test(error.message) ? 'Commit your changes or put them aside first.' : said(error));
  }
  return {};
}

/** A git command that talks to the remote. It never waits for a password in the terminal. */
export async function online(root, args, timeout = NETWORK) {
  const remote = await remoteOf(root, await currentBranch(root)).catch(() => null);
  try { return await git(root, args, { ...(await credentials(remote)), timeout }); } catch (error) {
    if (/could not read Username|Authentication failed|Permission denied|terminal prompts disabled|Repository not found/i.test(error.message)) throw new Error('GitHub did not accept your sign-in for this repository. Run "gh auth login" in a terminal, and check that you have access.');
    if (/Could not resolve host|unable to access|Connection (timed out|refused)|Host key verification/i.test(error.message)) throw new Error(`The remote did not answer. ${said(error).split('\n')[0]}`);
    throw new Error(said(error));
  }
}

export { remoteOf };
