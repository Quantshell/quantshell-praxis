// From the report of a review to repaired files, with scripted agents.
import { git } from './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { fixOf } from '../src/fix.js';
import { Modules } from '../src/modules.js';

const angles = new Modules().on().flatMap((module) => module.adds.reviews).filter((review) => review.for === 'code').slice(0, 8).map(({ title, ask }) => ({ title, ask }));

/** A finished review of the bookshelf. `before` changes files first. */
async function reviewed(before = () => {}) {
  const app = new App({ practice: true });
  await app.open();
  before(app.project);
  app.swarm({ subject: { kind: 'project' }, angles, each: 1, tokenLimit: 400_000 });
  assert.equal(await app.finished, 'reviewed');
  return { app, review: app.run.state.id, read: (name) => readFileSync(join(app.project, name), 'utf8'), put: (name, text) => writeFileSync(join(app.project, name), text) };
}
/** Answer the question about the result, and fail on any other. */
function decide(app, answer) {
  app.on('ask', async (ask) => {
    if (ask.kind === 'permission') { app.answer(ask.id, { allow: true }); return; } // the tests, where this computer has no sandbox
    assert.equal(ask.kind, 'review', 'a fix asks only about its result');
    const { id } = ask;
    app.answer(id, await answer(app.run.state));
  });
}

test('chosen findings are repaired in one job, and land as a merge when all is committed', async () => {
  const { app, review, read } = await reviewed();
  decide(app, () => ({ choice: 'accept' }));
  app.fix({ review, numbers: [0, 1, 2] });
  assert.equal(await app.finished, 'accepted');
  const { state } = app.run;
  assert.equal(state.plan.tasks.length, 2);
  assert.equal(state.tests.passed, true);
  assert.match(state.job, /^Fix 3 findings/);
  assert.match(read('src/index.js'), /title\?\.trim\(\)/);
  assert.match(git(app.project, 'log', '-1', '--format=%s'), /^Fix 3 findings/);
  assert.equal(git(app.project, 'status', '--porcelain'), '');
  // The report knows about its fix, now and later.
  app.show(review);
  assert.deepEqual((await app.view()).run.fixes, [{ id: state.id, phase: 'accepted', numbers: [0, 1, 2] }]);
});

test('a fix of uncommitted work comes back as changes in the files, and commits nothing', async () => {
  const { app, review, read } = await reviewed((folder) => {
    writeFileSync(join(folder, 'src/index.js'), `// My own change\n${readFileSync(join(folder, 'src/index.js'), 'utf8')}`);
    writeFileSync(join(folder, 'src/new.js'), 'export const mine = 1;\n');
    writeFileSync(join(folder, '.env.local'), 'KEY=1\n');
    git(folder, 'add', 'src/index.js');
  });
  const before = git(app.project, 'rev-parse', 'HEAD');
  decide(app, (state) => { assert.ok(!state.changes.some((item) => item.file === 'src/new.js'), 'only the fix is shown'); return { choice: 'accept' }; });
  app.fix({ review, numbers: [0] });
  assert.equal(await app.finished, 'accepted');
  assert.equal(git(app.project, 'rev-parse', 'HEAD'), before);
  assert.match(read('src/index.js'), /^\/\/ My own change\n[^]*title\?\.trim\(\)/);
  assert.equal(read('src/new.js'), 'export const mine = 1;\n');
  assert.equal(read('.env.local'), 'KEY=1\n');
  assert.ok(existsSync(join(app.project, 'test/title.test.js')));
  assert.match(git(app.project, 'diff', '--cached'), /My own change/); // what was staged stays staged, and no more
  assert.doesNotMatch(git(app.project, 'diff', '--cached'), /trim/);
  assert.equal(git(app.project, 'branch', '--format=%(refname:short)'), 'main');
});

test('files that change while the fix runs are joined with it, and the person looks once more', async () => {
  const { app, review, read, put } = await reviewed((folder) => writeFileSync(join(folder, 'notes.txt'), 'one\n'));
  let times = 0;
  decide(app, (state) => {
    times += 1;
    if (times === 1) put('notes.txt', 'one\ntwo\n');
    else assert.match(state.note, /now part of the result/);
    return { choice: 'accept' };
  });
  app.fix({ review, numbers: [0] });
  assert.equal(await app.finished, 'accepted');
  assert.equal(times, 2);
  assert.equal(read('notes.txt'), 'one\ntwo\n');
  assert.match(read('src/index.js'), /trim/);
});

test('when the person changes the same place, their files stay as they are', async () => {
  const { app, review, read, put } = await reviewed((folder) => writeFileSync(join(folder, 'notes.txt'), 'one\n'));
  const mine = read('src/index.js').replace('if (!book.title)', 'if (!book.title || !book.year)');
  let times = 0;
  decide(app, (state) => {
    times += 1;
    if (times === 1) { put('src/index.js', mine); return { choice: 'accept' }; }
    assert.match(state.note, /Nothing changed in your files.*src\/index\.js/);
    return { choice: 'keep' };
  });
  app.fix({ review, numbers: [0] });
  assert.equal(await app.finished, 'kept');
  assert.equal(read('src/index.js'), mine);
  assert.match(app.run.state.note, /had not committed/);
});

test('the large practice repairs every file that has the fault', async () => {
  const app = new App({ practice: true });
  await app.open();
  app.on('ask', (ask) => app.answer(ask.id, ask.kind === 'permission' ? { allow: true } : ask.kind === 'trial' ? { start: false } : { choice: 'accept' }));
  await app.practiseLarge();
  assert.equal(await app.finished, 'reviewed');
  const { report, id } = app.run.state;
  app.fix({ review: id, numbers: report.findings.map((_, i) => i) });
  assert.equal(await app.finished, 'accepted');
  assert.ok(app.run.state.changes.length > 5);
});

test('a fix needs findings that are in the report, about files in the project', () => {
  const review = { id: 'r', kind: 'swarm', swarm: { subject: { kind: 'project' } }, report: { findings: [{ title: 'A', detail: 'B', where: 'c.js', check: null }] } };
  assert.match(fixOf(review, [0, 0], 'Keep the name').job, /^Fix: A\n\nB\nPlace: c\.js\n\nThe person adds:\nKeep the name$/);
  assert.throws(() => fixOf(review, []), /at least one/);
  assert.throws(() => fixOf(review, [3]), /not in the report/);
  assert.throws(() => fixOf({ ...review, swarm: { subject: { kind: 'text' } } }, [0]), /not about files/);
});
