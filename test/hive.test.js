// The hive shows only what was reported: which file an agent is at, and what it changed.
import { project } from './helpers.js';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cellsOf, fileIn, touched } from '../src/places.js';
import { hiveOf } from '../web/hive.js';

test('an agent is at a file only when its action names one', () => {
  const folder = project({ 'src/a.js': '1', 'my file.txt': '2' });
  assert.equal(fileIn('Reading src/a.js', folder), 'src/a.js');
  assert.equal(fileIn(`Reading ${folder}/src/a.js`, folder), 'src/a.js');
  assert.equal(fileIn('Writing src/new.js', folder), 'src/new.js');
  for (const text of ['Running npm test', 'Reading ../../etc/passwd.txt', 'Reading /etc/hosts.txt', 'Looking at version 1.2', 'Reading gone.js']) assert.equal(fileIn(text, folder), null, text);
});

test('changed files come from git, and a large project is shown as folders', async () => {
  const files = { 'a.js': '1', 'b.js': '1', ...Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`deep/part${i % 4}/f${i}.js`, '1'])) };
  const folder = project(files);
  assert.deepEqual(await touched(folder), []);
  writeFileSync(join(folder, 'a.js'), '2');
  writeFileSync(join(folder, 'new one.js'), '2');
  rmSync(join(folder, 'b.js'));
  assert.deepEqual(await touched(folder), [{ file: 'a.js', gone: false }, { file: 'b.js', gone: true }, { file: 'new one.js', gone: false }]);
  const { cells, files: all } = await cellsOf(folder);
  assert.equal(all, 82);
  assert.ok(cells.length <= 48);
  assert.equal(cells.reduce((sum, cell) => sum + cell.files, 0), 82);
});

test('cells and bees follow the state of the job', () => {
  const view = { project: '/x/shop', branch: 'main', cells: { cells: [{ name: 'src/', files: 9 }], more: 0 } };
  const more = { look: () => ({ eyes: '#ffffff' }), shown: (name) => name, leadStatus: 'idle', workers: 2 };
  const worker = { id: 2, name: 'worker-1', role: 'work', status: 'working', at: 'src/b.js', seen: ['src/a.js', 'src/b.js'], files: [{ file: 'src/a.js', gone: false }] };
  const run = { id: 'r', phase: 'building', plan: { tasks: [{ id: 1, title: 'One', files: ['src/c.js'], after: [], status: 'working' }] }, agents: [worker], asks: [], joined: [], changes: [] };
  const states = (scene, id) => Object.fromEntries(scene.combs.find((comb) => comb.id === id).cells.map((cell) => [cell.key, cell.state]));
  let scene = hiveOf(view, run, more);
  assert.deepEqual(states(scene, 'worker-1'), { 'src/c.js': 'planned', 'src/a.js': 'filled', 'src/b.js': 'work' });
  assert.deepEqual(scene.bees.map((bee) => [bee.id, bee.comb, bee.cell, bee.doing]), [['lead', 'main', null, 'rest'], ['worker-1', 'worker-1', 'src/b.js', 'work']]);
  assert.deepEqual(states(scene, 'result'), {});
  Object.assign(worker, { status: 'done', at: null });
  scene = hiveOf(view, { ...run, joined: [1] }, more);
  assert.equal(states(scene, 'worker-1')['src/a.js'], 'moved');
  assert.deepEqual(states(scene, 'result'), { 'src/a.js': 'filled' });
  scene = hiveOf(view, { ...run, joined: [1], phase: 'accepted', endedAt: 1 }, more);
  assert.deepEqual(states(scene, 'result'), { 'src/a.js': 'capped' });
  assert.ok(scene.bees.every((bee) => bee.doing === 'rest'));
});
