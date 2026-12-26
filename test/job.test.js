// Whole jobs with the scripted agents: real copies, merges, permissions and tests.
import './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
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
