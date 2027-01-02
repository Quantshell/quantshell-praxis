// What commands in the sandbox can read. A made-up home folder stands in for the person's.
import { git, project } from './helpers.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig, stateRoot } from '../src/config.js';
import { settings } from '../src/programs/claude.js';
import { reads } from '../src/reads.js';
import { redact, safeEnv } from '../src/redact.js';
import { SECRET } from '../src/repo.js';
import { checkSandbox, linuxArgs, runCommand } from '../src/sandbox.js';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'qsb-person-')));
process.env.HOME = home;
const put = (name, text) => { mkdirSync(join(home, name, '..'), { recursive: true }); writeFileSync(join(home, name), text); };
const HIDDEN = ['.npmrc', '.git-credentials', '.pgpass', '.pypirc', '.cargo/credentials.toml', '.ssh/id_x', '.config/gh/hosts.yml', '.config/any-new-tool/token', 'Documents/letter.txt', '.gitconfig', '.zsh_history', 'Library/Application Support/Google/Chrome/Default/History', '.cache/huggingface/token'];
for (const name of HIDDEN) put(name, name === '.gitconfig' ? '[x]\n\ty = HIDDEN\n' : `HIDDEN ${name}`);
for (const name of ['.cargo/registry/crate.rs', '.pyenv/versions/x/lib/a.py', 'tools/bin/hello', 'tools/lib/part.txt', 'data/set.csv']) put(name, `OPEN ${name}`);

async function place() {
  const folder = project({ 'a.txt': 'committed' });
  mkdirSync(join(folder, 'node_modules/one'), { recursive: true });
  mkdirSync(join(folder, 'packages/two'), { recursive: true });
  writeFileSync(join(folder, 'node_modules/one/index.js'), 'OPEN package');
  writeFileSync(join(folder, 'packages/two/index.js'), 'OPEN part');
  writeFileSync(join(folder, 'packages/two/.env'), 'HIDDEN part');
  symlinkSync('../packages/two', join(folder, 'node_modules/two'));
  writeFileSync(join(folder, '.env'), 'HIDDEN env');
  const copy = join(realpathSync(stateRoot()), `reads-${Math.random().toString(36).slice(2)}`);
  git(folder, 'worktree', 'add', '-q', '--detach', copy);
  symlinkSync(join(folder, 'node_modules'), join(copy, 'node_modules'));
  return { folder, copy };
}

test('a command reads its copy, the packages and the tools, and nothing else of the person', { timeout: 60_000 }, async (context) => {
  const { works, why } = await checkSandbox();
  if (!works) return context.skip(why);
  const { folder, copy } = await place();
  const kept = process.env.PATH;
  process.env.PATH = `${join(home, 'tools/bin')}:${kept}`;
  context.after(() => { process.env.PATH = kept; });
  const run = async (command, more = {}) => (await runCommand(command, { folder: copy, project: folder, seconds: 30, ...more })).output;
  const all = [...HIDDEN.map((name) => join(home, name)), join(folder, '.env'), join(folder, 'packages/two/.env')];
  const out = await run(`${all.map((path) => `cat '${path}'`).join('; ')}; ls '${home}'; ls '${folder}'; cat node_modules/two/.env`);
  assert.doesNotMatch(out, /HIDDEN|tools\n|packages\n/);
  // An agent can change its copy, also with a link to somewhere else.
  symlinkSync(home, join(copy, 'venv'));
  assert.doesNotMatch(await run('cat venv/.npmrc; cat venv/Documents/letter.txt'), /HIDDEN/);
  const good = await run(`cat a.txt node_modules/one/index.js node_modules/two/index.js '${home}/.cargo/registry/crate.rs' '${home}/tools/lib/part.txt'; git status --short; git log --oneline; '${process.execPath}' -p '"node " + 2'; echo new > b.txt; cat b.txt`);
  for (const word of ['committed', 'OPEN package', 'OPEN part', 'OPEN .cargo', 'OPEN tools', 'first', 'node 2', 'new']) assert.ok(good.includes(word), `${word}: ${good}`);
  assert.match(await run(`echo x > '${copy}/.git'; echo x > '${home}/out.txt'; echo x > '${folder}/a.txt'; cat '${home}/out.txt' '${copy}/.git'`), /(not permitted|denied|Read-only)/i);
  // The person can open more, but not a place for sign-ins.
  assert.match(await run(`cat '${home}/data/set.csv'`), /not permitted|No such file/);
  assert.match(await run(`cat '${home}/data/set.csv'`, { more: ['~/data'] }), /OPEN data/);
  assert.doesNotMatch(await run(`cat '${home}/.ssh/id_x' '${home}/.npmrc'`, { more: ['~/.ssh', '~', '/'] }), /HIDDEN/);
});

test('a command cannot read how other programs were started', { timeout: 60_000, skip: process.platform !== 'darwin' }, async () => {
  const { copy, folder } = await place();
  const other = spawn('/bin/sh', ['-c', 'sleep 20; : HIDDEN-WORD'], { stdio: 'ignore' });
  writeFileSync(join(copy, 'ask.py'), `import ctypes
c = ctypes.CDLL(None, use_errno=True); size = ctypes.c_size_t(200000); text = ctypes.create_string_buffer(200000)
r = c.sysctl((ctypes.c_int * 3)(1, 49, ${other.pid}), 3, text, ctypes.byref(size), None, 0)
print('ANSWER', r, b'HIDDEN-WORD' in text.raw)`);
  try {
    const open = await runCommand('/usr/bin/python3 ask.py', { folder: copy, project: folder, walled: false });
    const shut = await runCommand('/usr/bin/python3 ask.py; ps -Ao command', { folder: copy, project: folder });
    if (/ANSWER/.test(open.output)) assert.match(open.output, /ANSWER 0 True/); // the test asks the right question
    assert.doesNotMatch(shut.output, /ANSWER 0|True|HIDDEN-WORD/);
  } finally { other.kill(); }
});

test('a command that does not end is stopped, and its environment holds no secret', { timeout: 60_000 }, async (context) => {
  const { works, why } = await checkSandbox();
  if (!works) return context.skip(why);
  const { folder, copy } = await place();
  assert.match((await runCommand('sleep 30', { folder: copy, project: folder, seconds: 1 })).ended, /after 1 seconds/);
  process.env.SOME_PASS = 'HIDDEN';
  context.after(() => { delete process.env.SOME_PASS; });
  assert.doesNotMatch((await runCommand('env', { folder: copy, project: folder })).output, /HIDDEN/);
});

test('the rules open no place for sign-ins, for Claude and Linux too', async () => {
  const { folder, copy } = await place();
  const may = reads({ project: folder, more: ['~', '/', '~/.config', '~/.cargo'] });
  for (const name of HIDDEN.filter((item) => !['.config/any-new-tool/token', 'Documents/letter.txt', '.gitconfig'].includes(item))) assert.ok(!may.open.some((path) => `${join(home, name)}/`.startsWith(`${path}/`)), name);
  const { filesystem } = settings({ project: folder, folder: copy }).sandbox;
  assert.ok(filesystem.denyRead.includes(home) && filesystem.denyRead.includes(realpathSync(folder)));
  for (const name of HIDDEN) assert.ok(!filesystem.allowRead.some((path) => `${join(home, name)}/`.startsWith(`${path}/`)), name);
  const args = linuxArgs(copy, join(copy, 'tmp'), may);
  assert.ok(args.indexOf(home) < args.indexOf(join(home, '.cargo/registry')) && args.lastIndexOf(copy) > args.lastIndexOf(realpathSync(stateRoot())), 'closed first, then opened');
  for (const bad of [{ reads: 'x' }, { reads: ['data'] }]) assert.throws(() => loadConfig(bad), /must be a list/);
});

test('each kind of secret is found by its shape or its name', () => {
  const x = 'aB3'.repeat(12);
  for (const secret of [`sk-ant-api03-${x}`, `xai-${x}`, `nvapi-${x}`, `github_pat_${x}`, `ghp_${x}`, `gho_${x}`, `xoxb-${x}`, `AKIA${'ABCD1234'.repeat(2)}`, `Bearer ${x}`, `-----BEGIN RSA PRIVATE KEY-----\n${x}\n-----END RSA PRIVATE KEY-----`, `MY_API_KEY=${x}`, `DB_PASSWORD = ${x}`]) {
    const clean = redact(`before ${secret} after`);
    assert.ok(!clean.includes(x) && !clean.includes('ABCD1234') && /^before .*\[removed\] after$/s.test(clean), clean);
  }
  for (const plain of ['task-list', 'skip this', 'The bearer of news', 'KEYBOARD=us', 'a PUBLIC KEY']) assert.equal(redact(plain), plain);
  const env = safeEnv({ PATH: 'p', HOME: 'h', PWD: 'w', COMPASS: 'x', LANG: 'l', my_api_key: '1', NPM_TOKEN: '1', DB_PASS: '1', GITHUB_PAT: '1', SENTRY_DSN: '1', SSH_AUTH_SOCK: '1', DATABASE_URL: 'postgres://me:word@host/db', PROXY: 'http://host:80/', GIT_DIR: '1' });
  assert.deepEqual(Object.keys(env).filter((name) => name !== 'COMPASS'), ['PATH', 'HOME', 'PWD', 'LANG', 'PROXY']);
  for (const name of ['.env', 'a/.env.local', 'auth.json', 'config/secrets.yml', 'x.token', '.git-credentials', 'credentials.toml', 'service-account-prod.json', 'infra/main.tfstate']) assert.ok(SECRET(name), name);
  for (const name of ['.env.example', 'auth.js', 'src/secrets.js', 'locales/en/auth.json', 'token.js', 'package.json']) assert.ok(!SECRET(name), name);
});
