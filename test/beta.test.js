// Reports, versions and updates. Everything here is made up, and nothing contacts a server.
import './helpers.js';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { stateRoot } from '../src/config.js';
import { clean, keepCrash, makeReport, places } from '../src/report.js';
import { back, earlier, install, keepSettings, newer, readNotice } from '../src/update.js';
import { compareVersions, ROOT, VERSION } from '../src/version.js';
import { answering, project } from './helpers.js';

const SECRETS = ['blue-heron', 'sk-ant-api03-' + 'a'.repeat(40), 'invoice', 'someone@example.com', 'example.com', 'customers.csv', '/Users/', 'payroll'];
const clear = (text) => { for (const secret of SECRETS) assert.ok(!text.includes(secret), `${secret} is in:\n${text}`); };

test('an error keeps its meaning and loses names, paths, addresses, quotes and keys', () => {
  for (const [text, keeps] of [
    ["ENOENT: no such file or directory, open '/Users/blue-heron/payroll/customers.csv'", 'ENOENT: no such file or directory, open'],
    ['Cannot read "invoice 12" in payroll/customers.csv', 'Cannot read'],
    ['git failed in /Users/blue-heron/My\\ payroll/x: exit code 128', 'exit code 128'],
    ['401 from https://api.example.com/v1?key=1 for someone@example.com', '401 from'],
    [`the key sk-ant-api03-${'a'.repeat(40)} was refused`, 'was refused'],
    ["Can't find module `payroll`, and it's needed", "Can't find module"],
    ['spawn ~/payroll/run.sh EACCES', 'EACCES'],
  ]) { const found = clean(text); clear(found); assert.ok(found.includes(keeps), found); }
  clear(clean('fatal: blue-heron is not a repository', ['blue-heron']));
});

test('only places in our own code are told', () => {
  const stack = `Error: x\n    at a (file://${ROOT}src/run.js:12:3)\n    at b (/Users/blue-heron/payroll/index.js:1:1)\n    at c (node:fs:1:1)\n    at http://127.0.0.1:47218/app.js:9:9\n    at https://example.com/app.js:9:9`;
  assert.deepEqual(places(stack), ['src/run.js:12:3', 'page app.js:9:9']);
});

test('the report of a failed job tells what failed, and nothing that the person or an agent wrote', { timeout: 60_000 }, async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close());
  await app.open();
  answering(app, { plan: () => ({ start: true }), permission: () => ({ allow: false }), review: () => ({ choice: 'discard' }) });
  const run = await app.start('Pay the invoice of blue-heron');
  await app.finished;
  Object.assign(run.state, { phase: 'failed', job: 'Pay the invoice of blue-heron', project: '/Users/blue-heron/payroll', note: 'No task was finished. Claude said: usage limit reached while reading customers.csv for blue-heron' });
  run.state.agents.push({ name: 'worker-1', role: 'work', program: 'claude', status: 'failed', activity: [{ kind: 'text', text: 'invoice' }], error: 'Claude said: usage limit reached while reading customers.csv for blue-heron' });
  run.state.note = `No task was finished. ${run.state.agents.at(-1).error}`;
  app.problem(new Error('Could not open "/Users/blue-heron/payroll"'));
  keepCrash(new Error("Cannot read properties of undefined (reading 'invoice')"));
  const text = await makeReport(app, { browser: 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537', size: '1200 x 800', view: 'light', errors: [{ message: 'x is not a function at https://example.com', stack: '' }] });
  clear(text);
  for (const part of [`Version: ${VERSION}`, 'Chrome 140.0.0.0', 'practice, build', 'Reached: failed', 'No task was finished. no usage left', 'work, claude: no usage left', 'ended by itself', 'x is not a function']) assert.ok(text.includes(part), `${part} is not in:\n${text}`);
  app.forgetCrash();
  assert.ok(!(await makeReport(app)).includes('ended by itself'));
});

test('versions are put in order', () => {
  const order = ['0.7.9', '0.8.0-preview.2', '0.8.0-preview.13', '0.8.0', '0.8.1', '0.10.0'];
  for (let i = 1; i < order.length; i += 1) { assert.ok(compareVersions(order[i], order[i - 1]) > 0, order[i]); assert.ok(compareVersions(order[i - 1], order[i]) < 0); }
  assert.equal(compareVersions('0.8.0', '0.8.0'), 0);
});

/** A made-up maker with a key, and a made-up copy of the program. */
function maker() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const place = mkdtempSync(join(tmpdir(), 'qsb-app-'));
  const copy = (folder, version) => { mkdirSync(join(folder, 'bin'), { recursive: true }); writeFileSync(join(folder, 'package.json'), JSON.stringify({ version })); writeFileSync(join(folder, 'bin/quantshell-praxis.js'), `// ${version}`); };
  const root = join(place, 'praxis');
  copy(root, '1.0.0');
  const publish = (version, more = {}, inside = version) => {
    const folder = mkdtempSync(join(tmpdir(), 'qsb-zip-'));
    copy(join(folder, `praxis-${version}`), inside);
    execFileSync('zip', ['-qr', 'x.zip', `praxis-${version}`], { cwd: folder });
    const zip = readFileSync(join(folder, 'x.zip'));
    const sha256 = createHash('sha256').update(zip).digest('hex');
    const signed = JSON.stringify({ product: 'quantshell-praxis', version, sha256, notes: ['Faster.'], ...more });
    const home = join(stateRoot(), 'update');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, `${sha256}.zip`), zip);
    writeFileSync(join(home, 'notice.json'), JSON.stringify({ signed, signature: sign(null, Buffer.from(signed), privateKey).toString('base64') }));
    return join(home, `${sha256}.zip`);
  };
  const now = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  return { key, root, publish, now };
}

test('an update needs the signature of the maker, a newer version and the right file', async (context) => {
  if (!['zip', 'unzip'].every((name) => { try { execFileSync(name, ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })) return context.skip('zip or unzip is not installed');
  const { key, root, publish, now } = maker();
  const other = maker();
  const options = { maker: key, root, now: '1.0.0' };
  publish('1.1.0');
  assert.equal(newer(), null, 'without a key of the maker nothing is offered');
  assert.equal(newer(other.key, '1.0.0'), null, 'another key does not fit');
  assert.equal(newer(key, '1.1.0'), null);
  assert.equal(newer(key, '1.2.0'), null, 'an older version is not offered');
  assert.deepEqual([newer(key, '1.0.0').version, newer(key, '1.0.0').here, newer(key, '1.0.0').notes], ['1.1.0', true, ['Faster.']]);
  const file = join(stateRoot(), 'update/notice.json');
  const notice = readFileSync(file, 'utf8');
  assert.equal(readNotice(notice.replace('1.1.0', '9.1.0'), key), null, 'a changed notice is not signed');

  assert.equal(await install(options), '1.1.0');
  assert.equal(now(), '1.1.0');
  assert.equal(earlier(), '1.0.0');
  assert.equal(back({ root }), '1.0.0');
  assert.equal(now(), '1.0.0');
  assert.equal(earlier(), '1.1.0', 'and forward again');

  writeFileSync(publish('1.2.0'), 'another file');
  await assert.rejects(install(options), /not the one that the maker signed/);
  publish('1.3.0', {}, '6.6.6');
  await assert.rejects(install(options), /does not hold the version/);
  publish('1.4.0', { node: 99 });
  await assert.rejects(install(options), /needs Node 99/);
  publish('1.5.0');
  mkdirSync(join(root, '.git'));
  await assert.rejects(install(options), /git repository/);
  assert.equal(now(), '1.0.0');
  assert.deepEqual(readdirSync(join(root, '..')), ['praxis'], 'nothing is left beside it');
  writeFileSync(file, '{');
  assert.equal(newer(key, '1.0.0'), null);
});

test('no update while a job runs', async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close());
  await app.open();
  await app.start('x');
  await assert.rejects(app.change('install'), /A job is running/);
});

test('the first start of a version copies the settings, and three copies are kept', () => {
  const root = stateRoot();
  mkdirSync(join(root, 'my-app-12345678/runs/one'), { recursive: true });
  writeFileSync(join(root, 'config.json'), '{"agents":3}');
  writeFileSync(join(root, 'open.json'), '{"url":"secret"}');
  writeFileSync(join(root, 'my-app-12345678/memory.json'), '{"facts":[]}');
  const saved = keepSettings('2.0.0');
  assert.equal(readFileSync(join(saved, 'config.json'), 'utf8'), '{"agents":3}');
  assert.ok(existsSync(join(saved, 'my-app-12345678/memory.json')));
  assert.ok(!existsSync(join(saved, 'my-app-12345678/runs')) && !existsSync(join(saved, 'open.json')));
  assert.equal(statSync(join(saved, 'config.json')).mode & 0o077, 0);
  assert.equal(keepSettings('2.0.0'), null, 'only once');
  for (const version of ['2.0.1', '2.0.2', '2.0.3']) assert.ok(keepSettings(version));
  const kept = readdirSync(join(root, 'backups'));
  assert.equal(kept.length, 3);
  assert.ok(!kept.some((name) => name.endsWith('before-2.0.0')));
});

/** Start a copy like the start file does. `version` makes it look like another version. */
function start(home, version, context) {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-copy-'));
  execFileSync('cp', ['-R', ...['bin', 'src', 'web', 'art', 'practice', 'modules', 'package.json'].map((name) => join(ROOT, name)), folder]);
  if (version) writeFileSync(join(folder, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')), version }));
  const child = spawn(process.execPath, [join(folder, 'bin/quantshell-praxis.js'), '--choose', '--no-browser', '--port', '0'], { cwd: folder, env: { ...process.env, QUANTSHELL_PRAXIS_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { out += data; });
  context.after(() => child.kill('SIGKILL'));
  child.said = async (pattern) => { for (let i = 0; i < 600; i += 1) { if (pattern.test(out)) return out; await new Promise((resolve) => { setTimeout(resolve, 50); }); } throw new Error(`${pattern} was not said:\n${out}`); };
  child.over = new Promise((resolve) => { child.on('close', resolve); });
  return child;
}

test('a newer copy takes over from an open older one, but never from a job that runs', { timeout: 120_000 }, async (context) => {
  const home = mkdtempSync(join(tmpdir(), 'qsb-two-'));
  const old = start(home, '0.8.0', context);
  await old.said(/Press Ctrl/);
  const next = start(home, '0.9.0', context);
  assert.match(await next.said(/Press Ctrl/), /Version 0\.8\.0 is closed. This is version 0\.9\.0/);
  await old.over;

  const older = start(home, '0.8.5', context);
  assert.match(await older.said(/already open/), /already open, in a newer version \(0\.9\.0\)/);
  await older.over;

  const { url } = JSON.parse(readFileSync(join(home, 'open.json'), 'utf8'));
  const [address, secret] = url.split('#');
  const press = (name, body = {}) => fetch(`${address}api/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${secret}` } });
  await press('practice');
  assert.ok((await press('start', { job: 'x' })).ok);
  const third = start(home, '1.0.0', context);
  assert.match(await third.said(/already open/), /in an older version \(0\.9\.0\)\. A job runs there/);
  await third.over;
  await press('quit');
  await next.over;
});
