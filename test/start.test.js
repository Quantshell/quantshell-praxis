// Starting and ending: the start file, a second start, and a closed terminal window.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const start = join(root, 'Quantshell Praxis.command');
const temp = () => mkdtempSync(join(tmpdir(), 'qsb-start-'));
const ADDRESS = /http:\/\/127\.0\.0\.1:\d+\/#\w+/;

/** Start the page and wait for its address. */
async function open(t, home, env = {}) {
  const child = spawn(process.execPath, ['bin/quantshell-praxis.js', '--choose', '--no-browser'], { cwd: root, env: { ...process.env, QUANTSHELL_PRAXIS_HOME: home, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  const url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (data) => { out += data; if (ADDRESS.test(out)) resolve(out.match(ADDRESS)[0]); });
    child.on('exit', () => reject(new Error('It ended before it showed an address.')));
  });
  return { child, url, ended: new Promise((resolve) => child.on('exit', resolve)) };
}

test('the start file works through a link, and passes over a Node that is too old', () => {
  const home = temp();
  const old = join(home, 'old');
  mkdirSync(old);
  writeFileSync(join(old, 'node'), '#!/bin/sh\necho 16\n');
  chmodSync(join(old, 'node'), 0o755);
  const volta = join(home, '.volta/bin');
  mkdirSync(volta, { recursive: true });
  // Reports a good version, and prints what it is asked to start.
  writeFileSync(join(volta, 'node'), '#!/bin/sh\n[ "$1" = -p ] && echo 99 || echo "started $* in $PWD"\n');
  chmodSync(join(volta, 'node'), 0o755);
  if (['/opt/homebrew/bin/node', '/usr/local/bin/node'].some(existsSync)) return; // these come first
  const link = join(home, 'Build');
  symlinkSync(start, link);
  const out = execFileSync('bash', [link], { encoding: 'utf8', env: { HOME: home, PATH: `${old}:/usr/bin:/bin`, TERM: 'dumb' } });
  assert.match(out, /started bin\/quantshell-praxis\.js --choose/);
  assert.ok(out.trim().endsWith(realpathSync(root)));
});

test('a second start shows the page that is already open', async (t) => {
  const home = temp();
  const first = await open(t, home);
  try {
    const file = join(home, 'open.json');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const second = spawnSync(process.execPath, ['bin/quantshell-praxis.js', '--choose', '--no-browser'], { cwd: root, encoding: 'utf8', timeout: 15_000, env: { ...process.env, QUANTSHELL_PRAXIS_HOME: home } });
    assert.equal(second.status, 0);
    assert.match(second.stdout, /already open/);
    assert.equal(second.stdout.match(ADDRESS)[0], first.url);
  } finally { first.child.kill(); }
  await first.ended;
  assert.equal(existsSync(join(home, 'open.json')), false);
});

test('a file from a start that crashed does not stop the next one', async (t) => {
  const home = temp();
  writeFileSync(join(home, 'open.json'), JSON.stringify({ pid: 1, url: 'http://127.0.0.1:9/#abc' }));
  const next = await open(t, home);
  assert.equal(JSON.parse(readFileSync(join(home, 'open.json'), 'utf8')).url, next.url);
  next.child.kill();
  await next.ended;
});

test('closing the terminal window stops the agents', { skip: process.platform === 'win32' }, async (t) => {
  const home = temp();
  const { child, url, ended } = await open(t, home, { PRACTICE_SPEED: '3' });
  const [address, secret] = url.split('#');
  const post = (name, body) => fetch(`${address}api/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const agents = () => execFileSync('ps', ['-eo', 'pid,ppid,args'], { encoding: 'utf8' }).split('\n').map((line) => line.trim().split(/\s+/))
    .filter(([, parent, ...args]) => Number(parent) === child.pid && args.join(' ').includes('practice/agent.js')).map(([pid]) => Number(pid));
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.equal((await post('practice', {})).status, 200);
  assert.equal((await post('start', { job: 'Practice' })).status, 200);
  for (let i = 0; i < 40 && !agents().length; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  const running = agents();
  assert.ok(running.length > 0, 'an agent runs');
  child.kill('SIGHUP');
  await ended;
  assert.deepEqual(running.filter(alive), []);
});

test('started by an app, it runs alone and ends by itself when no page is open and no job runs', { skip: process.platform === 'win32' }, async (t) => {
  const home = temp();
  const file = join(home, 'open.json');
  const env = { ...process.env, QUANTSHELL_PRAXIS_HOME: home, QUANTSHELL_PRAXIS_IDLE_SECONDS: '2' };
  const start = () => spawnSync(process.execPath, ['bin/quantshell-praxis.js', '--app', '--no-browser'], { cwd: root, encoding: 'utf8', timeout: 15_000, env });
  assert.equal(start().status, 0, 'the app itself ends at once');
  for (let i = 0; i < 100 && !existsSync(file); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  const { pid, url } = JSON.parse(readFileSync(file, 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  t.after(() => { if (alive()) process.kill(pid, 'SIGKILL'); });
  const [address, secret] = url.split('#');
  const page = new AbortController();
  const events = await fetch(`${address}api/events`, { headers: { Authorization: `Bearer ${secret}` }, signal: page.signal });
  assert.match(new TextDecoder().decode((await events.body.getReader().read()).value), /"asApp":true/);
  assert.doesNotMatch(readFileSync(join(home, 'start.log'), 'utf8'), new RegExp(secret), 'the log does not hold the secret');
  await new Promise((resolve) => setTimeout(resolve, 4500));
  assert.ok(alive(), 'a page is open, so it stays');
  start(); // a second double-click
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).pid, pid, 'the same one goes on');
  page.abort();
  for (let i = 0; i < 100 && alive(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(!alive());
  assert.equal(existsSync(file), false);
});

test('an app gets a window for an error, and a terminal does not', async () => {
  const { showError } = await import('../src/cli.js');
  const calls = [];
  const run = (...call) => { calls.push(call); return { status: 1, stderr: 'It failed. (-1)' }; };
  process.env.QUANTSHELL_PRAXIS_HOME = temp();
  showError('The disk is "full"', { platform: 'linux', run });
  assert.equal(calls.length, 0);
  showError('The disk is "full"', { platform: 'darwin', run });
  assert.equal(calls[0][0], '/usr/bin/osascript');
  assert.equal(calls[0][1].at(-1), 'The disk is "full"');
  const log = readFileSync(join(process.env.QUANTSHELL_PRAXIS_HOME, 'start.log'), 'utf8');
  delete process.env.QUANTSHELL_PRAXIS_HOME;
  assert.match(log, /It failed/, 'a window that fails leaves a trace');
  assert.doesNotMatch(log, /disk/, 'the text of the error can hold private things, so the log does not get it');
});

test('macOS can read every window script', { skip: process.platform !== 'darwin' }, () => {
  const scripts = ['Quantshell Praxis.command', 'src/cli.js', 'src/projects.js', 'src/screen.js'].flatMap((file) => readFileSync(join(root, file), 'utf8').split('\n')
    .map((line) => [...line.matchAll(/-e'?,? (['`])(.*?)\1/g)].map(([, , code]) => code)).filter((lines) => lines.length).map((lines) => [file, lines]));
  assert.ok(scripts.length >= 5, `found ${scripts.length}`);
  for (const [file, lines] of scripts) {
    const { status, stderr } = spawnSync('/usr/bin/osacompile', ['-o', join(temp(), 'window.scpt'), ...lines.flatMap((line) => ['-e', line])], { encoding: 'utf8' });
    assert.equal(status, 0, `${file}: ${lines.join(' / ')}\n${stderr}`);
  }
});
