// Copies of a project that are made at the same moment.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { git, project } from './helpers.js';
import { App } from '../src/app.js';
import { addCopy, addView, commitAll, inTurn, removeCopy } from '../src/git.js';

test('work in one repository waits its turn, and work in another does not', async () => {
  let running = 0; let most = 0;
  const work = async () => { running += 1; most = Math.max(most, running); await wait(10); running -= 1; };
  await Promise.all([1, 2, 3, 4].map(() => inTurn('one', work)));
  assert.equal(most, 1);
  let other = false;
  const slow = inTurn('one', () => wait(300));
  await inTurn('two', () => { other = true; });
  assert.ok(other);
  assert.equal(await Promise.race([slow.then(() => 'ended'), wait(0, 'still running')]), 'still running');
  await slow;
});

test('work that fails or never ends does not stop the work after it', async () => {
  await assert.rejects(inTurn('three', () => { throw new Error('no'); }), /no/);
  assert.equal(await inTurn('three', () => 'next'), 'next');
  inTurn('three', () => new Promise(() => {}), 50); // it never ends
  const late = setTimeout(() => {}, 5000); // the timer of the queue does not keep the program open
  assert.equal(await inTurn('three', () => 'after it'), 'after it');
  clearTimeout(late);
  let first = true; // the time counts from the start of the work, not from its place in the queue
  inTurn('four', async () => { await wait(120); first = false; }, 1000);
  inTurn('four', async () => { await wait(60); first = 'second'; }, 80);
  assert.equal(await inTurn('four', () => first), 'second');
});

test('many copies of one project are made and removed at once', { timeout: 120_000 }, async () => {
  const root = project();
  const place = project({ 'x.txt': 'x' }); // only a folder for the copies
  const commit = git(root, 'rev-parse', 'HEAD');
  const copies = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 3 ? addCopy(root, join(place, `c${i}`), `b${i}`, commit) : addView(root, join(place, `c${i}`), commit))));
  assert.equal(git(root, 'worktree', 'list').split('\n').length, 13);
  await Promise.all(copies.map((copy) => removeCopy(root, copy, { branch: Boolean(copy.branch) })));
  assert.equal(git(root, 'worktree', 'list').split('\n').length, 1);
  assert.equal(git(root, 'branch', '--format=%(refname:short)'), 'main');
});

test('when git cannot make a copy, the record of the job has all that git said', async (context) => {
  const app = new App({ practice: true });
  context.after(() => app.close());
  await app.open();
  writeFileSync(join(app.project, '.git', 'worktrees'), 'in the way');
  const run = await app.start('One');
  assert.equal(await app.finished, 'failed');
  const { git: said } = readFileSync(join(run.folder, 'log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).find((line) => line.type === 'error');
  assert.match(said.command, /^worktree add/);
  assert.equal(said.code, 128);
  assert.match(said.err, /worktrees/);
});

test('a git command waits while another one holds the lock', async () => {
  const folder = project();
  const lock = join(folder, '.git', 'index.lock');
  writeFileSync(lock, '');
  writeFileSync(join(folder, 'new.txt'), 'new\n');
  setTimeout(() => rmSync(lock), 300);
  await commitAll({ path: folder, gitDir: join(folder, '.git'), links: [] }, 'second');
  assert.equal(git(folder, 'log', '-1', '--format=%s'), 'second');
});
