// Whole jobs with the scripted agents: real copies, merges, permissions and tests.
import './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { answering, git } from './helpers.js';

async function practice(answers) {
  const app = new App({ practice: true });
  await app.open();
  answering(app, { plan: () => ({ start: true }), permission: () => ({ allow: true }), review: () => ({ choice: 'accept' }), ...answers });
  return app;
}

test('an accepted job reaches the project, and the copies are removed', async () => {
  const app = await practice();
  await app.start('job');
  await app.finished;
  assert.equal(app.run.state.phase, 'accepted');
  assert.equal(app.run.state.tests.passed, true);
  assert.ok(existsSync(join(app.project, 'src/csv.js')));
  assert.ok(!existsSync(join(app.project, 'src/text-export.js')));
  assert.equal(git(app.project, 'branch', '--format=%(refname:short)'), 'main');
  assert.equal(git(app.project, 'worktree', 'list').split('\n').length, 1);
  assert.equal(git(app.project, 'status', '--porcelain'), '');
});

test('a refused deletion does not happen', async () => {
  const app = await practice({ permission: () => ({ allow: false }) });
  await app.start('job');
  await app.finished;
  assert.ok(existsSync(join(app.project, 'src/text-export.js')));
});

test('discarding leaves the project as it was', async () => {
  const app = await practice({ review: () => ({ choice: 'discard' }) });
  const before = git(app.project, 'rev-parse', 'HEAD');
  await app.start('job');
  await app.finished;
  assert.equal(app.run.state.phase, 'discarded');
  assert.equal(git(app.project, 'rev-parse', 'HEAD'), before);
  assert.equal(git(app.project, 'branch', '--format=%(refname:short)'), 'main');
});

test('a stopped job changes nothing, and can continue', async () => {
  let stopped = false;
  const app = await practice({ permission: () => { if (!stopped) { stopped = true; app.run.stop(); } return { allow: true }; } });
  const before = git(app.project, 'rev-parse', 'HEAD');
  await app.start('job');
  await app.finished;
  assert.equal(app.run.state.phase, 'stopped');
  assert.equal(app.run.live.size, 0);
  assert.equal(git(app.project, 'rev-parse', 'HEAD'), before);
  app.resume(app.run.state.id);
  await app.finished;
  assert.equal(app.run.state.phase, 'accepted');
  assert.ok(existsSync(join(app.project, 'src/tags.js')) && existsSync(join(app.project, 'src/csv.js')));
});

const FILE = 'src/index.js';
test('the person edits the result before it is merged', async () => {
  let reviews = 0;
  const app = await practice();
  app.removeAllListeners('ask');
  const problems = [];
  app.on('ask', (ask) => setImmediate(() => (async () => {
    if (ask.kind !== 'review') { app.run.answer(ask.id, ask.kind === 'plan' ? { start: true } : { allow: true }); return; }
    reviews += 1;
    if (reviews > 1) { app.run.answer(ask.id, { choice: 'accept' }); return; }
    const file = await app.run.file(FILE);
    symlinkSync('/etc/passwd', join(app.run.state.copies.combined.path, 'link'));
    for (const bad of ['../../../run.json', '.git', 'link', '/etc/passwd', 'missing.txt']) await app.run.file(bad).then(() => problems.push(bad), () => {});
    await app.run.edit({ ...file, text: 'x', mark: 'old' }).then(() => problems.push('an old mark'), () => {});
    await app.run.edit({ file: FILE, text: `${file.now}\n// My own line.\n`, mark: file.mark });
  })().catch((error) => { problems.push(error.message); app.run.stop(); })));
  await app.start('Do the practice job');
  await app.finished;
  assert.deepEqual(problems, []);
  assert.equal(reviews, 2, 'the review comes again after the edit');
  assert.equal(app.run.state.phase, 'accepted');
  assert.match(readFileSync(join(app.project, FILE), 'utf8'), /My own line/);
  await assert.rejects(app.run.file(FILE), /only while you review/);
});

/** Stop the job at the moment when `when(state)` is true for the first time. */
function stopWhen(app, when) {
  let stopped = false;
  app.on('change', () => { if (!stopped && app.run && when(app.run.state)) { stopped = true; app.run.stop(); } });
}

test('a job that is stopped while an agent\'s copy is being made continues with all its parts', async () => {
  const app = await practice();
  stopWhen(app, ({ plan, copies }) => plan?.tasks.some((task) => task.status === 'working' && !copies[`worker-${task.id}`]));
  await app.start('job');
  await app.finished;
  const { id, plan, copies } = app.run.state;
  assert.equal(app.run.state.phase, 'stopped');
  assert.ok(copies['worker-1'], 'the job ends only when the copy is there and noted');
  assert.deepEqual(plan.tasks.filter((task) => task.status === 'failed' || task.error), [], 'a stopped part waits, it did not fail');
  app.resume(id);
  await app.finished;
  assert.equal(app.run.state.phase, 'accepted');
  assert.deepEqual(app.run.state.plan.tasks.map((task) => [task.status, task.error]), app.run.state.plan.tasks.map(() => ['done', undefined]));
  assert.ok(existsSync(join(app.project, 'src/tags.js')) && existsSync(join(app.project, 'src/csv.js')));
});

/** Leave a copy that no job knows, as after a crash, and continue. */
async function withLeftover(change) {
  const app = await practice();
  stopWhen(app, ({ copies }) => Boolean(copies['worker-1']));
  await app.start('job');
  await app.finished;
  const { id, branch, copies } = app.run.state;
  const file = join(app.run.folder, 'run.json');
  const state = JSON.parse(readFileSync(file, 'utf8'));
  const { path } = copies['worker-1'];
  delete state.copies['worker-1'];
  writeFileSync(file, JSON.stringify(state));
  change(path);
  app.resume(id);
  await app.finished;
  assert.equal(app.run.state.phase, 'accepted');
  assert.ok(existsSync(join(app.project, 'src/tags.js')) && existsSync(join(app.project, 'src/csv.js')));
  return { path, branch: `${branch}-1`, branches: git(app.project, 'branch', '--format=%(refname:short)').split('\n') };
}

test('a half-made copy from a crash does not stop a job', async () => {
  const record = (copy) => readFileSync(join(copy, '.git'), 'utf8').replace('gitdir:', '').trim();
  for (const change of [
    (copy) => rmSync(join(copy, 'src'), { recursive: true }),
    (copy) => { rmSync(join(record(copy), 'index')); writeFileSync(join(record(copy), 'locked'), 'initializing'); writeFileSync(join(record(copy), 'index.lock'), ''); rmSync(join(copy, 'src'), { recursive: true }); },
    (copy) => { writeFileSync(join(record(copy), 'locked'), 'initializing'); rmSync(copy, { recursive: true }); },
  ]) {
    const { path, branches } = await withLeftover(change);
    assert.ok(!existsSync(path));
    assert.deepEqual(branches, ['main']);
  }
});

test('a copy with anything of its own in it is never removed', async () => {
  for (const change of [
    (copy) => writeFileSync(join(copy, 'mine.txt'), 'mine'),
    (copy) => writeFileSync(join(copy, 'src/index.js'), 'mine'),
    (copy) => { writeFileSync(join(copy, '.gitignore'), 'secret.txt\n'); git(copy, 'add', '-A'); git(copy, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'mine'); },
  ]) {
    const { path, branch, branches } = await withLeftover(change);
    assert.ok(existsSync(path));
    assert.ok(branches.includes(branch));
  }
});

test('a job with a part that failed never ends as accepted', async () => {
  let reviews = 0;
  let failed = false;
  const notes = [];
  const app = await practice({ review: () => {
    reviews += 1;
    if (reviews > 1) notes.push(app.run.state.note);
    return [{ choice: 'accept' }, { choice: 'accept', partly: true }][reviews - 1];
  } });
  app.on('change', () => { const agent = app.run?.state.agents.find((item) => item.name === 'worker-2' && item.status === 'working'); if (agent && !failed) failed = app.run.stopAgent(agent.id); });
  await app.start('job');
  await app.finished;
  assert.ok(failed);
  assert.equal(reviews, 2, 'a plain yes is not enough');
  assert.match(notes[0], /not finished/);
  assert.equal(app.run.state.phase, 'partly');
  assert.match(app.run.state.note, /not finished/);
});

test('a part that failed can be tried again from the review', async () => {
  let failed = false;
  const answers = [{ choice: 'finish' }, { choice: 'accept' }];
  const app = await practice({ review: () => answers.shift() });
  app.on('change', () => { const agent = app.run?.state.agents.find((item) => item.name === 'worker-2' && item.status === 'working'); if (agent && !failed) failed = app.run.stopAgent(agent.id); });
  await app.start('job');
  await app.finished;
  assert.ok(failed);
  assert.equal(app.run.state.phase, 'accepted');
  assert.deepEqual(app.run.state.plan.tasks.map((task) => [task.status, task.error]), app.run.state.plan.tasks.map(() => ['done', undefined]));
  assert.ok(existsSync(join(app.project, 'src/tags.js')) && existsSync(join(app.project, 'src/csv.js')));
});

test('an agent that is stopped at the moment it starts does not start', async () => {
  let failed = false;
  const app = await practice({ review: () => ({ choice: 'keep' }) });
  app.on('event', () => { const agent = app.run?.state.agents.find((item) => item.name === 'worker-2'); if (agent && !failed) setImmediate(() => { failed ||= app.run.stopAgent(agent.id); }); });
  await app.start('job');
  await app.finished;
  const agent = app.run.state.agents.find((item) => item.name === 'worker-2');
  assert.deepEqual([failed, agent.status, agent.activity.length], [true, 'stopped', 0]);
});
