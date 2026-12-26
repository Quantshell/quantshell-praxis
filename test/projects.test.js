// Choosing a project on the page, and giving a folder git.
import { git, project } from './helpers.js';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { checkFolder } from '../src/projects.js';

test('the home folder and the whole disk cannot be a project', () => {
  assert.throws(() => checkFolder('~'), /not your whole home folder/);
  assert.throws(() => checkFolder(homedir()), /not your whole home folder/);
  assert.throws(() => checkFolder('/'), /not your whole home folder/);
  assert.throws(() => checkFolder('/no/such/folder'), /no folder/);
});

test('a folder without git is changed only after a yes, and secrets stay out', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-plain-'));
  writeFileSync(join(folder, 'index.js'), '1\n');
  writeFileSync(join(folder, '.env'), 'KEY=secret\n');
  const app = new App();
  await app.open();
  const answer = await app.choose(folder);
  assert.equal(answer.need, 'git');
  assert.equal(app.project, null);
  assert.throws(() => git(folder, 'rev-parse', '--show-toplevel'));

  await app.setUp(folder);
  assert.ok(app.project);
  assert.deepEqual(git(folder, 'ls-files').split('\n'), ['.gitignore', 'index.js']);
  assert.equal((await app.choose(folder)).need, undefined);
  clearInterval(app.timer);
});

test('a person can go from practice to a project and back to the start page', async () => {
  const app = new App({ practice: true });
  await app.open();
  assert.equal(app.services.length, 0);
  const folder = project();
  await app.choose(folder);
  assert.equal(app.practice, false);
  assert.equal(app.services.length, 5);
  await app.closeProject();
  const view = await app.view();
  assert.equal(view.project, null);
  assert.equal(view.recent[0].path, git(folder, 'rev-parse', '--show-toplevel'));
  await assert.rejects(app.start('job'), /Choose a project/);
  clearInterval(app.timer);
});
