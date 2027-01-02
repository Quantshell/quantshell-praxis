// What a command in the sandbox may read.
//
// The home folder, other disks and the project's own folder are closed. Then only what a command needs is
// opened: its copy, the installed packages of the project, its git data, and the folders of languages and
// their tools. An opened folder must never be one that keeps sign-ins, because Claude's sandbox lets an
// opened path win over a closed one. So this names `.cargo/registry`, for example, and not `.cargo`.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { stateRoot } from './config.js';

/** Folders with packages that git ignores. A copy gets a link to them. */
export const LINKED = ['node_modules', '.venv', 'venv'];

const TOOLS = [
  '.nvm', '.volta/bin', '.volta/tools', '.fnm', '.asdf', '.nodenv', '.bun/bin', '.bun/install/cache', '.bun/install/global/node_modules', '.deno/bin',
  '.local/lib', '.local/share/mise', '.local/share/fnm', '.local/share/uv', '.local/share/pnpm', '.local/share/virtualenvs', '.local/share/pypoetry/venv',
  '.pyenv', '.rbenv', '.rvm/rubies', '.rvm/gems', '.rvm/scripts', '.gem/ruby', '.jenv', '.sdkman/candidates', '.ghcup/bin', '.ghcup/ghc', '.cabal/packages', '.cabal/store', '.opam',
  '.cargo/bin', '.cargo/registry', '.cargo/git', '.cargo/env', '.rustup', 'go/bin', 'go/pkg',
  '.gradle/caches', '.gradle/wrapper', '.gradle/jdks', '.m2/repository', '.m2/wrapper', '.nuget/packages', '.dotnet', '.pub-cache/bin', '.pub-cache/hosted', '.composer/vendor', '.mix/archives', '.mix/elixir', '.hex/packages', '.swiftly/bin', '.swiftly/toolchains',
  ...['miniconda3', 'anaconda3', 'miniforge3', 'mambaforge'].flatMap((name) => ['bin', 'lib', 'envs', 'ssl', 'include'].map((part) => `${name}/${part}`)),
  ...['uv', 'pip', 'yarn', 'pnpm', 'node', 'go-build', 'ms-playwright', 'puppeteer', 'Cypress', 'deno', 'pypoetry/virtualenvs'].map((name) => `.cache/${name}`),
  ...['uv', 'pip', 'Yarn', 'pnpm', 'go-build', 'ms-playwright', 'Cypress', 'deno', 'pypoetry/virtualenvs'].map((name) => `Library/Caches/${name}`),
  'Library/pnpm', 'Library/Application Support/fnm', 'Library/Java/JavaVirtualMachines', 'Library/Developer/Toolchains', 'Library/Python',
];
const PARTS = ['bin', 'lib', 'lib64', 'libexec', 'include', 'share', 'pkg', 'packages', 'pyvenv.cfg'];

/** Places that keep keys and sign-ins. They stay closed for the file tools of agents, and when the person opens more. */
export const PRIVATE = [
  '.ssh', '.aws', '.gnupg', '.netrc', '.azure', '.config/gh', '.config/gcloud', '.config/git/credentials', '.docker', '.kube', '.claude', '.claude.json', '.codex', '.grok', '.vibe',
  '.npmrc', '.yarnrc', '.yarnrc.yml', '.git-credentials', '.pgpass', '.my.cnf', '.pypirc', '.config/pypoetry', '.cargo/credentials', '.cargo/credentials.toml', '.gem/credentials', '.bundle/config',
  '.m2/settings.xml', '.gradle/gradle.properties', '.composer/auth.json', '.pub-cache/credentials.json', '.hex/hex.config', '.terraform.d', '.terraformrc', '.vault-token', '.config/op', '.password-store',
  '.cache/huggingface/token', '.huggingface', '.config/hub', '.config/rclone', '.s3cfg', '.boto', '.local/share/keyrings', 'Library/Keychains', 'Library/Cookies',
  '.bash_history', '.zsh_history', '.zsh_sessions', '.node_repl_history', '.python_history', '.psql_history', '.local/share/fish/fish_history',
  // Browsers keep sign-ins, and the addresses that were open.
  'Library/Safari', 'Library/Containers/com.apple.Safari', ...['Google', 'Chromium', 'BraveSoftware', 'Microsoft Edge', 'Firefox', 'Arc', 'Vivaldi', 'com.operasoftware.Opera', 'Orion'].map((name) => `Library/Application Support/${name}`),
  '.mozilla', 'snap/firefox', 'snap/chromium', ...['google-chrome', 'chromium', 'BraveSoftware', 'microsoft-edge', 'vivaldi'].map((name) => `.config/${name}`),
];

const real = (path) => { try { return realpathSync(path); } catch { return null; } };
const within = (path, root) => path === root || path.startsWith(root === '/' ? '/' : `${root}/`);

/** The git folder that all copies of this project share. */
function gitOf(project) {
  const path = join(project, '.git');
  try {
    if (lstatSync(path).isDirectory()) return path;
    const own = resolve(project, readFileSync(path, 'utf8').replace(/^gitdir:\s*/, '').trim());
    return existsSync(join(own, 'commondir')) ? resolve(own, readFileSync(join(own, 'commondir'), 'utf8').trim()) : own;
  } catch { return null; }
}

/** The programs that the person can start by name, with the libraries beside them. */
function programs() {
  const open = [];
  const add = (folder) => { // a folder with programs
    open.push(folder);
    const above = dirname(folder);
    if (['bin', 'sbin'].includes(basename(folder)) && ![homedir(), join(homedir(), '.local')].includes(above)) open.push(...PARTS.map((name) => join(above, name)));
  };
  for (const folder of new Set((process.env.PATH ?? '').split(delimiter).filter(isAbsolute))) {
    const home = real(folder);
    if (!home || !closed().some((root) => within(home, root))) continue;
    add(home);
    for (const entry of readdirSync(home, { withFileTypes: true })) {
      const target = entry.isSymbolicLink() && real(join(home, entry.name));
      if (!target || within(target, home)) continue;
      if (basename(dirname(target)) === 'bin' && dirname(dirname(target)) !== real(homedir())) add(dirname(target)); else open.push(target);
    }
  }
  return open;
}

/** Packages in a linked folder can be links to other parts of the same project, as in a workspace. */
function packages(folder, project) {
  const open = [];
  const look = (place) => {
    for (const entry of readdirSync(place, { withFileTypes: true })) {
      if (entry.name.startsWith('@') && entry.isDirectory()) look(join(place, entry.name));
      const target = entry.isSymbolicLink() && real(join(place, entry.name));
      if (target && target !== project && within(target, project) && !within(target, folder)) open.push(target);
    }
  };
  try { look(folder); } catch { /* not a folder */ }
  return open;
}

const closed = () => [...new Set([homedir(), ...(platform() === 'darwin' ? ['/Volumes'] : ['/mnt', '/media'])].map(real))].filter((path) => path && path !== '/');

/** Git stops when it cannot read the person's settings, and those can hold a sign-in. So a command gets these instead. */
function gitSettings() {
  const file = join(stateRoot(), 'gitconfig');
  const text = '[user]\n\tname = Praxis\n\temail = build@localhost\n[init]\n\tdefaultBranch = main\n[core]\n\texcludesFile = /dev/null\n\tattributesFile = /dev/null\n';
  try { if (readFileSync(file, 'utf8') === text) return file; } catch { /* not there yet */ }
  mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}

/** What a command needs in its environment, because the files that usually say it are closed. */
export const readsEnv = () => ({
  PATH: [...new Set((process.env.PATH ?? '').split(delimiter).map((folder) => (isAbsolute(folder) && real(folder)) || folder))].join(delimiter), // a link in a closed folder cannot be followed
  GIT_CONFIG_GLOBAL: gitSettings(), npm_config_userconfig: '/dev/null',
});

/**
 * What to close and then open again, as real paths. `secret` is never in what is open, and a sandbox can close it once more.
 * `project` comes from the person and never from the copy, because an agent can change its copy.
 */
export function reads({ project = null, more = [] } = {}) {
  const home = real(homedir()) ?? homedir();
  const root = real(stateRoot()) ?? stateRoot();
  const own = project && real(project);
  const node = real(process.execPath);
  const linked = own ? LINKED.map((name) => real(join(own, name))).filter(Boolean) : [];
  const shared = linked.flatMap((folder) => packages(folder, own));
  const open = [
    ...TOOLS.map((name) => join(home, name)), ...programs(),
    gitSettings(), node, join(dirname(dirname(node)), 'lib'),
    ...(own ? [gitOf(own), ...linked, ...shared] : []),
  ];
  const secret = [
    join(root, 'open.json'),
    ...PRIVATE.map((name) => join(home, name)),
    ...shared.flatMap((folder) => { try { return readdirSync(folder).filter((name) => /^\.env(\.|$)|^\.npmrc$/.test(name)).map((name) => join(folder, name)); } catch { return []; } }),
  ];
  const held = [...new Set(secret.flatMap((path) => [path, real(path)]))].filter(Boolean);
  const shut = [...new Set([...closed(), root, ...(own ? [own] : [])])];
  // Open what is around a place for sign-ins, and not the folder that holds it.
  const around = (path) => {
    if (held.some((place) => within(path, place))) return [];
    if (!held.some((place) => within(place, path))) return [path];
    try { return readdirSync(path).map((name) => real(join(path, name))).filter((child) => child && within(child, path)).flatMap(around); } catch { return []; }
  };
  const ways = [...new Set([...open.map((path) => path && real(path)), ...more.map((path) => real(path.replace(/^~(?=\/)/, home)))])].filter(Boolean);
  // Never a folder that holds all of a closed one.
  return { closed: shut, open: [...new Set(ways.filter((path) => !shut.some((place) => within(place, path))).flatMap(around))], secret: held.filter((path) => existsSync(path)) };
}
