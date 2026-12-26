import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { answering, git, project } from './helpers.js';
import { App } from '../src/app.js';
import { projectState } from '../src/config.js';
import { listRuns, Run } from '../src/run.js';

const until = async (check) => { for (let i = 0; i < 2400 && !check(); i += 1) await new Promise((done) => { setTimeout(done, 25); }); assert.ok(check(), String(check)); };
const yes = { plan: () => ({ start: true }), permission: () => ({ allow: true }) };
/** Answer in every job; `review(run)` decides about a result. */
function everyJob(app, review) {
  app.on('ask', (ask) => setImmediate(() => { const value = ask.kind === 'review' ? review(ask) : yes[ask.kind](ask); if (value) app.answer(ask.id, value); }));
}

test('three jobs run at once, and each question belongs to one job', { timeout: 180_000 }, async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close()); // also when it fails, so that no agent keeps running
  await app.open();
  const reviews = [];
  everyJob(app, (ask) => { reviews.push(ask.id); });
  const first = await app.start('One'); const one = app.finished;
  const second = await app.start('Two'); const two = app.finished;
  const third = await app.start('Three'); const three = app.finished;
  await assert.rejects(app.start('Four'), /3 jobs are running/);
  await assert.rejects(app.openPractice(), /3 jobs are running/);
  await until(() => reviews.length === 3);
  assert.equal(new Set(reviews).size, 3);
  assert.equal(new Set([first, second, third].map((run) => run.state.branch)).size, 3);
  app.show(first.state.id);
  const view = await app.view();
  assert.equal(view.run.id, first.state.id);
  assert.deepEqual(view.jobs.map((job) => [job.job, job.asks]), [['One', 1], ['Two', 1], ['Three', 1]]);
  assert.deepEqual(view.history, []);
  app.stop(third.state.id);
  assert.equal(await three, 'stopped');
  assert.equal(first.state.endedAt, null);

  // The first result is merged. The second then gets that work before it is merged too.
  app.answer(first.state.asks[0].id, { choice: 'accept' });
  assert.equal(await one, 'accepted');
  const before = git(app.project, 'rev-parse', 'HEAD');
  app.answer(second.state.asks[0].id, { choice: 'accept' });
  await until(() => second.state.endedAt || reviews.length === 4);
  if (!second.state.endedAt) app.answer(second.state.asks[0].id, { choice: 'accept' });
  assert.equal(await two, 'accepted');
  assert.equal(second.state.base, before);
  assert.equal(git(app.project, 'status', '--porcelain'), '');
  assert.equal(app.jobs.size, 0);
  app.close();
});

test('new work on the branch comes into the result, and a result without tests is looked at again', { timeout: 60_000 }, async () => {
  const folder = project({ 'a.txt': 'one\n', 'b.txt': 'one\n' });
  const run = new Run({ project: folder, job: 'x', config: new App().config ?? (await import('../src/config.js')).loadConfig(), lead: 'practice', workers: ['practice'], practice: true });
  const { mkdirSync } = await import('node:fs');
  mkdirSync(run.folder, { recursive: true });
  await run.prepare();
  const { path } = run.state.copies.combined;
  writeFileSync(join(path, 'a.txt'), 'two\n');
  git(path, 'add', '-A'); git(path, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'job');
  writeFileSync(join(folder, 'b.txt'), 'person\n');
  git(folder, 'add', '-A'); git(folder, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'person');
  run.sandbox = { works: true };
  const answer = await run.accept();
  assert.match(answer.again, /Nothing is merged yet.*No tests ran/);
  assert.deepEqual(run.state.changes.map((item) => item.file), ['a.txt'], 'the person sees only what the job changed');
  assert.equal(readFileSync(join(folder, 'a.txt'), 'utf8'), 'one\n');
  assert.equal(await run.accept(), null);
  assert.deepEqual(['a.txt', 'b.txt'].map((name) => readFileSync(join(folder, name), 'utf8')), ['two\n', 'person\n']);
});

test('a job that was cut off is offered again and goes on', { timeout: 60_000 }, async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close()); // also when it fails, so that no agent keeps running
  await app.open();
  everyJob(app, () => null);
  const run = await app.start('Cut off');
  await until(() => run.state.phase === 'building');
  app.close(); // the tool closes
  await app.finished;
  assert.equal(listRuns(app.project)[0].cut, true);

  // A crash leaves no goodbye: the file says that the job still builds.
  const file = join(projectState(app.project), 'runs', run.state.id, 'run.json');
  const state = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...state, phase: 'building', interrupted: false, endedAt: null }));
  assert.equal(listRuns(app.project)[0].cut, true);
  assert.equal(listRuns(app.project)[0].phase, 'stopped');

  app.removeAllListeners('ask');
  everyJob(app, () => ({ choice: 'accept' }));
  app.resume(run.state.id);
  assert.throws(() => app.resume(run.state.id), /already running/);
  assert.equal(await app.finished, 'accepted');
  assert.equal(listRuns(app.project)[0].cut, false);
});

test('an agent that loses its connection goes on by itself; other errors do not repeat', { timeout: 20_000 }, async () => {
  const { loadConfig } = await import('../src/config.js');
  const run = new Run({ project: project(), job: 'x', config: loadConfig(), lead: 'practice', workers: ['practice'], practice: true });
  const prompts = [];
  let errors = ['API Error: Connection error.', 'fetch failed'];
  run.log = () => {};
  run.agentOnce = async (_role, _name, prompt) => { prompts.push(prompt); const error = errors.shift(); return error ? { error } : { result: { ok: true } }; };
  assert.deepEqual((await run.agent('work', 'worker-1', 'Do it')).result, { ok: true });
  assert.equal(prompts.length, 3);
  assert.match(prompts[1], /connection was lost before/);
  errors = ['You are not signed in.'];
  assert.equal((await run.agent('work', 'worker-1', 'Do it')).error, 'You are not signed in.');
  assert.equal(prompts.length, 4);
});

test('files that the person gives are in each copy to read, and never in the result', { timeout: 60_000 }, async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close()); // also when it fails, so that no agent keeps running
  await app.open();
  let copy;
  everyJob(app, () => { copy = app.run.state.copies.combined.path; return { choice: 'keep' }; });
  const file = (name) => ({ name, data: Buffer.from('hello').toString('base64') });
  await assert.rejects(app.start('x', { files: Array(11).fill(file('a')) }), /10 files/);
  const run = await app.start('x', { files: [file('../my sketch.png'), file('.env')] });
  assert.deepEqual(run.state.given, ['1-..-my-sketch.png', '2-.env']);
  const { copies } = run.state;
  await until(() => copies['worker-1']);
  assert.equal(readFileSync(join(copies['worker-1'].path, '.quantshell-given', '2-.env'), 'utf8'), 'hello');
  assert.equal(await app.finished, 'kept');
  assert.ok(copy);
  assert.ok(!git(app.project, 'ls-tree', '-r', '--name-only', run.state.branch).includes('given'));
  app.close();
});
