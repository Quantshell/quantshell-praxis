// Faults that Praxis found in its own code, in its first large review with real agents.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { git, project } from './helpers.js';
import { App } from '../src/app.js';
import { Browser } from '../src/browser.js';
import { loadConfig, projectState, stateRoot } from '../src/config.js';
import { snapshot } from '../src/fix.js';
import { closeInstance, rememberInstance } from '../src/instance.js';
import { Modules } from '../src/modules.js';
import { explain } from '../src/programs/find.js';
import { unfitFor } from '../src/programs/grok.js';
import { Run } from '../src/run.js';
import { checkSandbox, runCommand } from '../src/sandbox.js';
import { Schedule } from '../src/schedule.js';
import { serve } from '../src/server.js';
import { Swarm } from '../src/swarm.js';

const LOOSE = new URL('../modules/loose-ends/', import.meta.url).pathname;
const run = (folder = project()) => new Run({ project: folder, job: 'x', config: loadConfig(), lead: 'practice', workers: ['practice'], practice: true });

test('modules add asks in a terminal, and turns the module on', { timeout: 30_000, skip: process.platform !== 'darwin' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-add-'));
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ praxis: 1, id: 'asked', name: 'Asked', version: '1', description: 'A probe.', adds: { reviews: [{ for: 'code', title: 'T', ask: 'A?' }] } }));
  // `expect` gives the command a terminal, and answers.
  const words = [process.execPath, new URL('../bin/quantshell-praxis.js', import.meta.url).pathname, 'modules', 'add', folder].map((word) => `{${word}}`).join(' ');
  const out = await new Promise((done) => execFile('/usr/bin/expect', ['-c', `set timeout 15; spawn ${words}; expect "(y/n)"; send "y\\r"; expect eof`], (_, text) => done(text)));
  assert.match(out, /is on\./);
  assert.equal(new Modules().list().find((item) => item.id === 'asked')?.on, true);
  new Modules().set('asked', 'remove');
});

test('a tool with the name of another module\'s tool is left out, and the first module keeps it', { timeout: 30_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-same-'));
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ praxis: 1, id: 'aa', name: 'Second', version: '1', description: 'A probe.', run: ['node', 'main.mjs'], adds: { tools: ['b_go'] } }));
  const code = readFileSync(join(LOOSE, 'serve.js'), 'utf8');
  writeFileSync(join(folder, 'serve.mjs'), code);
  writeFileSync(join(folder, 'main.mjs'), "import { serve } from './serve.mjs'; serve('p', { b_go: { description: 'Go', inputSchema: { type: 'object' }, run: () => 'second' } });");
  const first = mkdtempSync(join(tmpdir(), 'qsb-same-'));
  writeFileSync(join(first, 'module.json'), JSON.stringify({ praxis: 1, id: 'aa-b', name: 'First', version: '1', description: 'A probe.', run: ['node', 'main.mjs'], adds: { tools: ['go'] } }));
  writeFileSync(join(first, 'serve.mjs'), code);
  writeFileSync(join(first, 'main.mjs'), "import { serve } from './serve.mjs'; serve('p', { go: { description: 'Go', inputSchema: { type: 'object' }, run: () => 'first' } });");
  const modules = new Modules();
  for (const one of [first, folder]) modules.add(one, (await modules.look(one)).mark);
  const copy = project();
  const job = run(copy);
  const heard = [];
  job.heard = (_, event) => heard.push(event.text);
  const live = { agent: {}, copy: { path: copy } };
  try {
    const names = (await job.openModules(live, false)).map((tool) => tool.name).filter((name) => name === 'mod_aa_b_go');
    assert.equal(names.length, 1);
    const { running, own } = live.modules.get('mod_aa_b_go');
    assert.equal((await running.call(own, {})).text, 'first');
    assert.match(heard.join(), /Second has a tool with the same name/);
  } finally { job.closeTools(live); for (const id of ['aa', 'aa-b']) modules.set(id, 'remove'); }
});

test('a damaged schedule is kept aside, and new jobs can be planned', () => {
  const folder = project();
  mkdirSync(projectState(folder), { recursive: true });
  const list = new Schedule(folder);
  for (const bad of ['{ "a', '{}']) {
    writeFileSync(list.file, bad);
    assert.deepEqual(list.read(), []);
    assert.ok(existsSync(`${list.file}.damaged`));
  }
  list.add({ job: 'x', when: { repeat: 'daily', time: '10:00' } });
  assert.equal(list.read().length, 1);
});

test('a damaged job says what happened', () => {
  const folder = project();
  const place = join(projectState(folder), 'runs', 'broken');
  mkdirSync(place, { recursive: true });
  writeFileSync(join(place, 'run.json'), '{ "id": ');
  assert.throws(() => Run.load(folder, 'broken', loadConfig()), /damaged.*branches are safe/);
});

test('a program that is gone is named, with what to do', () => {
  assert.match(explain('spawn claude ENOENT', 'Claude'), /Claude is no longer on this computer.*Install it again/);
  assert.equal(explain("ENOENT: no such file or directory, open 'x'", 'Claude'), "ENOENT: no such file or directory, open 'x'");
});

test('a job that cannot be saved goes on, and is saved when that works again', { timeout: 30_000 }, async () => {
  const job = run();
  mkdirSync(job.folder, { recursive: true });
  job.saveEvery = 10;
  const save = job.save.bind(job);
  job.save = () => { throw new Error('ENOSPC: no space left'); };
  job.changed();
  await new Promise((done) => setTimeout(done, 60));
  assert.match(job.state.unsaved, /no space/);
  job.save = save;
  await new Promise((done) => setTimeout(done, 5200));
  assert.equal(job.state.unsaved, null);
  assert.ok(existsSync(join(job.folder, 'run.json')));
  clearTimeout(job.saveSoon);
  rmSync(job.folder, { recursive: true });
});

test('a Grok that does not keep to the allowed tools is refused', () => {
  for (const version of ['2.0.15', '2.1.0', '10.0.0']) assert.match(unfitFor(version), /cannot use Grok Build/);
  for (const version of ['0.9.1', '1.0.106', 'unknown']) assert.equal(unfitFor(version), null);
});

test('a command in the sandbox sees no address of the page, no logs of other jobs, and cannot reach the page', { timeout: 60_000 }, async (context) => {
  const { works, why } = await checkSandbox();
  if (!works) return context.skip(why);
  const page = await serve(new App({}));
  const other = createServer((_, response) => response.end('REACHED OTHER'));
  await new Promise((done) => { other.listen(0, '127.0.0.1', done); });
  context.after(() => { page.close(); other.close(); closeInstance(); });
  rememberInstance(page.url);
  const root = stateRoot();
  const folder = join(root, 'some-project', 'runs', 'one', 'copies', 'worker');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'own.txt'), 'OWN FILE');
  writeFileSync(join(root, 'some-project', 'runs', 'one', 'log.jsonl'), 'THE LOG');
  const secret = page.url.split('#')[1];
  const port = Number(new URL(page.url).port);
  // The worst case: the command knows the secret from somewhere else.
  const script = `const go = (host, port) => fetch('http://' + host + ':' + port + '/api/ping', { headers: { Authorization: 'Bearer ${secret}' }, signal: AbortSignal.timeout(3000) }).then(async (r) => r.status + ' ' + (await r.text()).slice(0, 40), () => 'blocked');
    Promise.all(['127.0.0.1', 'localhost', '0.0.0.0', '[::1]', '[::ffff:127.0.0.1]'].map((host) => go(host, ${port}))).then(async (all) => console.log(JSON.stringify({ all, other: await go('127.0.0.1', ${other.address().port}) })));`;
  writeFileSync(join(folder, 'try.mjs'), script);
  const { output } = await runCommand(`cat own.txt; cat '${root}/open.json'; cat ../../log.jsonl; ls '${root}'; pwd; '${process.execPath}' try.mjs`, { folder, seconds: 30 });
  assert.match(output, /OWN FILE/);
  assert.ok(!output.includes(secret) && !output.includes('THE LOG'), output);
  const seen = JSON.parse(output.split('\n').find((line) => line.startsWith('{"all"')));
  assert.deepEqual([...new Set(seen.all)], ['blocked']);
  if (process.platform === 'darwin') assert.match(seen.other, /REACHED OTHER/, 'other local servers still work');
  // The same request from outside the sandbox works, so the test asks the right question.
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { Authorization: `Bearer ${secret}` } })).status, 200);
  await assert.rejects(new Browser({ ask: () => true }).allowed(`127.0.0.1:${port}`, page.url), /Only the person/);
});

test('reviewers get no committed file that can hold a secret, in the copy or in the difference', async () => {
  const folder = project({ 'a.js': 'one\n', '.env': 'KEY=committed\n', 'deep/.env.local': 'KEY=deep\n', '.env.example': 'KEY=\n' });
  writeFileSync(join(folder, 'a.js'), 'two\n');
  writeFileSync(join(folder, '.env'), 'KEY=edited\n');
  const place = mkdtempSync(join(tmpdir(), 'qsb-view-'));
  const names = (commit) => git(folder, 'ls-tree', '-r', '--name-only', commit).split('\n');
  const bare = await snapshot(folder, place, 'x', { bare: true });
  assert.deepEqual(names(bare), ['.env.example', 'a.js']);
  // A job that builds keeps the committed file, but not what the person changed in it.
  const whole = await snapshot(folder, place, 'x');
  assert.equal(git(folder, 'show', `${whole}:.env`), 'KEY=committed');
  assert.equal(git(folder, 'show', `${whole}:a.js`), 'two');

  const app = new App({ config: { lead: 'practice', workers: ['practice'] } });
  await app.open(folder);
  const job = new Swarm({ project: folder, config: loadConfig(), practice: true, lead: 'practice', workers: ['practice'], subject: { kind: 'change' }, angles: [{ title: 'Faults', ask: 'Find faults.' }], count: 1 });
  mkdirSync(join(job.folder, 'copies'), { recursive: true });
  job.subject = { kind: 'change' };
  job.state.swarm = { parts: 1 };
  await job.prepareSubject();
  const view = job.state.copies.view.path;
  const all = readdirSync(view, { recursive: true }).filter((name) => name !== '.git' && !lstatSync(join(view, name)).isDirectory());
  assert.ok(all.some((name) => name.endsWith('change.diff')));
  for (const name of all) assert.doesNotMatch(readFileSync(join(view, name), 'utf8'), /KEY=\w/, name);
  app.close();
});
