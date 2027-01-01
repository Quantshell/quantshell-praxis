// Runs the commands that this tool starts itself, such as the final test run.
// Writing outside the copy and using the network are blocked by the operating system:
// sandbox-exec on macOS, bubblewrap on Linux. The agents' own commands run in the
// sandboxes that Claude and Codex bring with them. Agents of the other services use this one.

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { safeEnv } from './redact.js';
import { stateRoot } from './config.js';
import { pagePorts } from './instance.js';
import { clip } from './text.js';

const PRIVATE = ['.ssh', '.aws', '.gnupg', '.netrc', '.config/gh', '.config/gcloud', '.docker', '.kube',
  '.claude', '.claude.json', '.codex', '.grok', '.vibe', 'Library/Keychains'];

const quote = (path) => `"${path.replace(/[\\"]/g, '\\$&')}"`;

/**
 * Our own folder holds the address of the page with its secret, and the logs and copies of other agents.
 * A command sees nothing of it except its own copy, its temporary folder and the Node that runs us.
 */
const ours = () => { const root = stateRoot(); return existsSync(root) ? realpathSync(root) : root; };
const ownNode = (root) => { const home = dirname(dirname(realpathSync(process.execPath))); return home.startsWith(`${root}/`) ? [home] : []; };

export function macProfile(folder, temp) {
  const root = ours();
  return `(version 1)
(allow default)
(deny network*)
(allow network-bind (local ip "localhost:*"))
(allow network-inbound (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
${pagePorts().map((port) => `(deny network-outbound (remote ip "localhost:${port}"))\n`).join('')}(deny file-write*)
(allow file-write* (subpath ${quote(folder)}) (subpath ${quote(temp)}) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (subpath "/dev/fd"))
(deny file-write* (literal ${quote(join(folder, '.git'))}) (subpath ${quote(join(folder, '.git'))}))
(deny file-read* ${PRIVATE.map((name) => `(subpath ${quote(join(homedir(), name))})`).join(' ')})
(deny file-read* (subpath ${quote(root)}))
(allow file-read-metadata (subpath ${quote(root)}))
(allow file-read* ${[folder, temp, ...ownNode(root)].map((path) => `(subpath ${quote(path)})`).join(' ')})
(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/bin/launchctl") (literal "/usr/bin/security") (literal "/usr/bin/crontab"))
`;
}

function linuxArgs(folder, temp) {
  const root = ours();
  const hide = PRIVATE.map((name) => join(homedir(), name)).filter(existsSync);
  return [
    '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/run',
    ...(existsSync(root) ? ['--tmpfs', root, ...ownNode(root).flatMap((path) => ['--ro-bind', path, path])] : []),
    '--bind', folder, folder, '--bind', temp, temp,
    ...(existsSync(join(folder, '.git')) ? ['--ro-bind', join(folder, '.git'), join(folder, '.git')] : []),
    ...hide.flatMap((path) => (path.endsWith('.json') || path.endsWith('.netrc') ? ['--ro-bind', '/dev/null', path] : ['--tmpfs', path])),
    '--unshare-net', '--unshare-pid', '--die-with-parent', '--chdir', folder,
  ];
}

function wrap(command, folder, temp) {
  if (platform() === 'darwin') return ['/usr/bin/sandbox-exec', ['-p', macProfile(folder, temp), '/bin/sh', '-c', command]];
  return ['bwrap', [...linuxArgs(folder, temp), '/bin/sh', '-c', command]];
}

// ---- Modules -----------------------------------------------------------------------

/** The folders above these paths. A program may see that they are there, but not what is in them. */
const above = (...paths) => {
  const all = new Set(['/']);
  for (let path of paths) for (path = dirname(path); path !== '/'; path = dirname(path)) all.add(path);
  return [...all];
};

/**
 * The wall on macOS. It refuses everything, and then allows only what Node needs to run one
 * module. The only program that can start is this Node.
 */
export function macModuleProfile({ home, node, temp, copy, write }) {
  const git = copy && join(copy, '.git');
  const each = (kind, paths) => paths.map((path) => `(${kind} ${quote(path)})`).join(' ');
  const libraries = ['/usr/lib', '/usr/share/icu', '/usr/share/zoneinfo', '/System/Library', '/System/Volumes/Preboot/Cryptexes', '/System/Cryptexes', '/private/var/db/dyld', '/private/var/db/timezone',
    ...['/opt/homebrew', '/usr/local'].flatMap((place) => ['Cellar', 'opt', 'lib'].map((name) => `${place}/${name}`))]; // Node from Homebrew keeps its libraries there
  const mine = [home, node, join(dirname(dirname(node)), 'lib'), temp, ...(copy ? [copy] : [])];
  return `(version 1)
(deny default)
(allow process-exec (literal ${quote(node)}))
(allow signal (target self))
(allow process-info* (target self))
(allow sysctl-read)
(allow file-read* ${each('subpath', [...libraries, ...mine])} ${each('literal', ['/dev/null', '/dev/random', '/dev/urandom', '/private/etc/localtime'])})
(allow file-read-metadata ${each('literal', [...above(...mine), '/etc', '/var', '/tmp', '/dev'])})
(allow file-read-data (literal "/")) ; macOS lists this folder before any program starts. It shows only the names at the top of the disk.
(allow file-write* (subpath ${quote(temp)})${write && copy ? ` (subpath ${quote(copy)})` : ''})
(allow file-write-data (literal "/dev/null"))
${git && write ? `(deny file-write* (literal ${quote(git)}) (subpath ${quote(git)}))` : ''}
`;
}

function linuxModuleArgs({ home, node, temp, copy, write }) {
  const git = copy && join(copy, '.git');
  return [
    '--ro-bind', '/usr', '/usr', ...['/bin', '/sbin', '/lib', '/lib64', '/etc/ld.so.cache', '/etc/alternatives'].flatMap((path) => ['--ro-bind-try', path, path]),
    '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', ...(node.startsWith('/usr/') ? [] : ['--ro-bind', node, node, '--ro-bind-try', join(dirname(dirname(node)), 'lib'), join(dirname(dirname(node)), 'lib')]), '--ro-bind', home, home, '--bind', temp, temp,
    ...(copy ? [write ? '--bind' : '--ro-bind', copy, copy, ...(write && existsSync(git) ? ['--ro-bind', git, git] : [])] : []),
    '--remount-ro', '/tmp', '--remount-ro', '/', // otherwise a write elsewhere would seem to work, and be lost
    '--unshare-all', '--die-with-parent', '--new-session', '--chdir', copy ?? temp,
  ];
}

/** Start a module's program behind its own wall. There is no way to start it without one. */
export function startModule([, main, ...words], { home, copy = null, write = false }) {
  const base = join(realpathSync(stateRoot()), 'tmp', `module-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  const temp = join(base, 'temp');
  mkdirSync(temp, { recursive: true, mode: 0o700 });
  // It runs from a copy, so that it cannot learn or need anything about the folders around the real one.
  const own = join(base, 'module');
  cpSync(home, own, { recursive: true, filter: (path) => !['.git', 'node_modules'].includes(basename(path)) });
  // Node looks for this file in every folder above, too. Those are behind the wall, so one must be here.
  if (!existsSync(join(own, 'package.json'))) writeFileSync(join(own, 'package.json'), '{}');
  const node = realpathSync(process.execPath);
  // Only Node itself and its libraries, not the folder around them: that can be the home folder.
  const place = { home: own, node, temp, copy: copy && realpathSync(copy), write };
  const program = [node, join(own, main), ...words];
  const [file, args] = platform() === 'darwin'
    ? ['/usr/bin/sandbox-exec', ['-p', macModuleProfile(place), ...program]]
    : ['bwrap', [...linuxModuleArgs(place), ...program]];
  const child = spawn(file, args, { cwd: place.copy ?? temp, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', HOME: temp, TMPDIR: temp, OPENSSL_CONF: '/dev/null' } });
  const gone = () => rmSync(base, { recursive: true, force: true });
  child.on('close', gone).on('error', gone);
  return child;
}

/** Run a shell command. `walled: false` is only for a command that the person has approved. */
export function runCommand(command, { folder, walled = true, seconds = 600, signal, env = {} }) {
  const real = realpathSync(folder);
  const temp = join(realpathSync(stateRoot()), 'tmp', `${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(temp, { recursive: true, mode: 0o700 });
  const [file, args] = walled ? wrap(command, real, temp) : ['/bin/sh', ['-c', command]];
  return new Promise((done) => {
    let output = '';
    let ended = null;
    const child = spawn(file, args, {
      cwd: real, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...safeEnv(), TMPDIR: temp, npm_config_cache: join(temp, 'npm'), CI: '1', NO_COLOR: '1', ...env },
    });
    const stop = (why) => { ended ??= why; killGroup(child); };
    const timer = setTimeout(() => stop(`stopped after ${seconds} seconds`), seconds * 1000);
    const abort = () => stop('stopped');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const take = (chunk) => { if (output.length < 2_000_000) output += chunk; };
    child.stdout.setEncoding('utf8').on('data', take);
    child.stderr.setEncoding('utf8').on('data', take);
    const finish = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      rmSync(temp, { recursive: true, force: true });
      done({ code, output: clip(output), ended });
    };
    child.on('error', (error) => { output += error.message; finish(127); });
    child.on('close', (code) => finish(code ?? 1));
  });
}

export function killGroup(child, signal = 'SIGTERM') {
  if (!child.pid) return;
  try { process.kill(-child.pid, signal); } catch { /* already gone */ }
  if (signal === 'SIGTERM') setTimeout(() => killGroup(child, 'SIGKILL'), 2000).unref();
}

let checked;
/** Try the wall for real: writing inside must work; writing outside and the network must not. */
export function checkSandbox() {
  checked ??= (async () => {
    const base = join(stateRoot(), 'tmp', `check-${process.pid}`);
    const inside = join(base, 'inside');
    mkdirSync(inside, { recursive: true });
    const outside = join(base, 'outside.txt');
    try {
      const write = await runCommand(`echo ok > in.txt && cat in.txt; echo no > ${JSON.stringify(outside)}`, { folder: inside, seconds: 20 });
      if (!/^ok/m.test(write.output)) return { works: false, why: `the sandbox did not start: ${write.output.trim().split('\n')[0] || 'no output'}` };
      if (existsSync(outside)) return { works: false, why: 'the sandbox let a command write outside its folder' };
      const script = "const s=require('net').connect(443,'1.1.1.1');s.setTimeout(3000,()=>process.exit(3));s.on('connect',()=>process.exit(0));s.on('error',()=>process.exit(3))";
      const net = await runCommand(`${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`, { folder: inside, seconds: 20 });
      if (net.code === 0) return { works: false, why: 'the sandbox let a command use the network' };
      return { works: true };
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  })();
  return checked;
}
