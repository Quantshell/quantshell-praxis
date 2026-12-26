// The repository page: commits, branches, conflicts, and the exchange with a remote.
// The remote is a bare repository in a temporary folder, and gh is a scripted stand-in.
import { git, project } from './helpers.js';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const box = mkdtempSync(join(tmpdir(), 'qsb-gh-'));
mkdirSync(join(box, 'bin'));
copyFileSync(fileURLToPath(new URL('./fakes/gh', import.meta.url)), join(box, 'bin/gh'));
process.env.PATH = `${join(box, 'bin')}${delimiter}${process.env.PATH}`;
process.env.FAKE_GH = box;
const { App } = await import('../src/app.js');
const { clone, githubState } = await import('../src/github.js');

const open = (folder) => { const app = new App(); app.project = folder; return app; };
const save = (folder, name, text) => { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text); };
const calls = () => readFileSync(join(box, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ args }) => /create/.test(args[1]));
const identity = (folder) => { git(folder, 'config', 'user.name', 'T'); git(folder, 'config', 'user.email', 't@localhost'); };

/** A project with a remote. git goes to a local folder in place of github.com. */
function shared() {
  const folder = project({ 'a.txt': 'one\ntwo\nthree\n' });
  identity(folder);
  const bare = mkdtempSync(join(tmpdir(), 'qsb-bare-'));
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(folder, 'config', `url.${bare}.insteadOf`, 'https://github.com/tester/shelf.git');
  return { folder, bare };
}
/** Another person who pushes to the same remote. */
function colleague(bare, name, text, branch = 'main') {
  const other = mkdtempSync(join(tmpdir(), 'qsb-other-'));
  git(other, 'clone', '-q', bare, '.');
  identity(other);
  if (branch !== 'main') git(other, 'switch', '-q', '-c', branch);
  save(other, name, text);
  git(other, 'add', '-A');
  git(other, 'commit', '-qm', `their ${name}`);
  git(other, 'push', '-q', 'origin', `HEAD:${branch}`);
}
before(() => githubState(true));

test('a person commits only the files they choose, and can undo it', async () => {
  const folder = project({ 'a.txt': 'one\n', 'gone.txt': 'x\n' });
  identity(folder);
  const app = open(folder);
  save(folder, 'a.txt', 'two\n');
  save(folder, 'new/b [1].txt', 'b\n');
  save(folder, '.env', 'KEY=1\n');
  rmSync(join(folder, 'gone.txt'));
  const start = await app.repo();
  assert.deepEqual(start.files.map(({ file, kind }) => [file, kind]).sort(), [['.env', 'new'], ['a.txt', 'changed'], ['gone.txt', 'deleted'], ['new/b [1].txt', 'new']]);
  assert.match(start.files.find((item) => item.file === '.env').warning, /secret/);
  assert.match((await app.repoDo({ do: 'diff', file: 'new/b [1].txt' })).diff, /^\+b$/m);

  await assert.rejects(app.repoDo({ do: 'commit', files: ['a.txt'], title: ' ' }), /summary/);
  await assert.rejects(app.repoDo({ do: 'commit', files: ['../outside'], title: 'x' }), /have changed/);
  const { repo } = await app.repoDo({ do: 'commit', files: ['a.txt', 'gone.txt', 'new/b [1].txt'], title: '# A title', body: 'More' });
  assert.deepEqual(repo.files.map((item) => item.file), ['.env']);
  assert.equal(repo.history[0].title, '# A title');
  const undone = await app.repoDo({ do: 'undo', id: repo.history[0].id });
  assert.equal(undone.title, '# A title');
  assert.equal(undone.repo.files.length, 4);
  assert.equal(undone.repo.history.length, 1);
});

test('discarded changes leave a copy', async () => {
  const folder = project({ 'a.txt': 'one\n', 'keep.txt': '1\n' });
  save(folder, 'a.txt', 'mine\n');
  save(folder, 'new.txt', 'new\n');
  save(folder, 'keep.txt', '2\n');
  const { note, repo } = await open(folder).repoDo({ do: 'discard', files: ['a.txt', 'new.txt'] });
  assert.deepEqual(repo.files.map((item) => item.file), ['keep.txt']);
  assert.equal(readFileSync(join(folder, 'a.txt'), 'utf8'), 'one\n');
  assert.equal(readFileSync(join(note.match(/in (\/.*)\.$/)[1], 'a.txt'), 'utf8'), 'mine\n');
});

test('branches: make, switch, put changes aside, and refuse to delete unmerged work', async () => {
  const folder = project({ 'a.txt': 'one\n' });
  identity(folder);
  const app = open(folder);
  await assert.rejects(app.repoDo({ do: 'branch', name: '-x' }), /cannot have that name/);
  await app.repoDo({ do: 'branch', name: 'my idea' });
  assert.equal(app.branch, 'my-idea');
  save(folder, 'a.txt', 'two\n');
  await app.repoDo({ do: 'commit', files: ['a.txt'], title: 'two' });
  save(folder, 'a.txt', 'three\n');
  await assert.rejects(app.repoDo({ do: 'switch', name: 'main' }), /put them aside/);
  await app.repoDo({ do: 'aside' });
  assert.equal((await app.repoDo({ do: 'switch', name: 'main' })).repo.aside.length, 0);
  await assert.rejects(app.repoDo({ do: 'remove', name: 'my-idea' }), /not deleted/);
  const { repo } = await app.repoDo({ do: 'switch', name: 'my-idea' });
  await app.repoDo({ do: 'back', id: repo.aside[0].id });
  assert.equal(readFileSync(join(folder, 'a.txt'), 'utf8'), 'three\n');
});

test('publish, push and pull send only what the person agreed to', async () => {
  const { folder, bare } = shared();
  const app = open(folder);
  const first = await app.repo();
  await assert.rejects(app.repoDo({ do: 'push', id: first.head }), /not on GitHub yet/);
  const { repo } = await app.repoDo({ do: 'publish', name: 'shelf', id: first.head });
  assert.ok(calls().at(-1).args.includes('--private'));
  assert.equal(repo.remote.github, 'tester/shelf');
  assert.equal(git(bare, 'rev-parse', 'main'), first.head);

  save(folder, 'a.txt', 'one\ntwo\nmine\n');
  const next = (await app.repoDo({ do: 'commit', files: ['a.txt'], title: 'mine' })).repo;
  assert.equal(next.sync.count, 1);
  await assert.rejects(app.repoDo({ do: 'push', id: first.head }), /has changed/); // the person saw an older state
  assert.equal(git(bare, 'rev-parse', 'main'), first.head);

  colleague(bare, 'b.txt', 'b\n');
  await assert.rejects(app.repoDo({ do: 'push', id: next.head }), /Pull them first/);
  const pulled = (await app.repoDo({ do: 'pull' })).repo;
  assert.ok(existsSync(join(folder, 'b.txt')));
  const done = (await app.repoDo({ do: 'push', id: pulled.head })).repo;
  assert.equal(done.sync.count, 0);
  assert.equal(git(bare, 'rev-parse', 'main'), pulled.head);
  await assert.rejects(app.repoDo({ do: 'undo', id: done.head }), /already on the remote/);
});

test('a pull that conflicts changes nothing until the person chooses to resolve it', async () => {
  const { folder, bare } = shared();
  const app = open(folder);
  await app.repoDo({ do: 'publish', name: 'shelf', id: (await app.repo()).head });
  colleague(bare, 'a.txt', 'one\ntheirs\nthree\n');
  save(folder, 'a.txt', 'one\nmine\nthree\n');
  const { head } = (await app.repoDo({ do: 'commit', files: ['a.txt'], title: 'mine' })).repo;
  const answer = await app.repoDo({ do: 'pull' });
  assert.deepEqual(answer.conflict.files, ['a.txt']);
  assert.equal(answer.repo.head, head);
  assert.equal(answer.repo.files.length, 0);

  const left = (await app.repoDo({ do: 'pull', leave: true })).repo;
  assert.equal(left.merging, true);
  assert.equal(left.files[0].kind, 'conflict');
  await assert.rejects(app.repoDo({ do: 'commit', files: ['a.txt'], title: 'x' }), /conflict/);
  save(folder, 'a.txt', 'one\nboth\nthree\n');
  assert.equal((await app.repo()).files[0].kind, 'resolved');
  const { repo } = await app.repoDo({ do: 'commit', files: ['a.txt'], title: 'Merge' });
  assert.equal(repo.merging, false);
  assert.equal(repo.history[0].merge, true);
  await app.repoDo({ do: 'reverse', id: repo.history[0].id });
  assert.equal(readFileSync(join(folder, 'a.txt'), 'utf8'), 'one\nmine\nthree\n');
});

test('pull requests and issues', async () => {
  const { folder, bare } = shared();
  const app = open(folder);
  await app.repoDo({ do: 'publish', name: 'shelf', id: (await app.repo()).head });
  colleague(bare, 'c.txt', 'c\n', 'their-work');
  const request = { number: 7, title: 'Their work', author: { login: 'kim' }, headRefName: 'their-work', baseRefName: 'main', isDraft: false, isCrossRepository: false, url: 'https://github.com/tester/shelf/pull/7', updatedAt: '2026-01-01T00:00:00Z', statusCheckRollup: [{ conclusion: 'SUCCESS' }, { state: 'FAILURE' }] };
  writeFileSync(join(box, 'requests.json'), JSON.stringify([request]));
  writeFileSync(join(box, 'issues.json'), JSON.stringify([{ number: 3, title: 'A bug', body: 'It breaks', author: { login: 'kim' }, url: 'https://github.com/tester/shelf/issues/3', updatedAt: '2026-01-01T00:00:00Z', labels: [] }]));
  const lists = await app.repoDo({ do: 'lists' });
  assert.equal(lists.requests[0].checks, 'fail');
  assert.equal(lists.issues[0].title, 'A bug');
  assert.equal((await app.repoDo({ do: 'take', number: 7 })).repo.branch, 'their-work');
  assert.ok(existsSync(join(folder, 'c.txt')));

  await app.repoDo({ do: 'branch', name: 'mine' });
  save(folder, 'd.txt', 'd\n');
  const { head } = (await app.repoDo({ do: 'commit', files: ['d.txt'], title: 'd' })).repo;
  const answer = await app.repoDo({ do: 'request', id: head, branch: 'mine', base: 'main', title: '--web', body: 'Text' });
  assert.equal(answer.url, 'https://github.com/tester/shelf/pull/8');
  const { args, input } = calls().at(-1);
  assert.ok(args.includes('--title=--web') && args.includes('--head=mine'));
  assert.equal(input, 'Text');
  assert.equal(git(bare, 'rev-parse', 'mine'), head);
});

test('practice stays on this computer, and nothing changes while agents work', async () => {
  const app = open(project());
  app.practice = true;
  await assert.rejects(app.repoDo({ do: 'publish', name: 'x' }), /stays on this computer/);
  app.practice = false;
  app.jobs.set('1', { state: { endedAt: null } });
  await assert.rejects(app.repoDo({ do: 'branch', name: 'x' }), /job is running/);
});

test('clone takes only addresses of servers', async () => {
  const into = mkdtempSync(join(tmpdir(), 'qsb-into-'));
  for (const address of ['ext::sh -c id', '--upload-pack=x', 'file:///etc', '/etc', 'a b']) await assert.rejects(clone(address, into), /OWNER\/NAME/);
  mkdirSync(join(into, 'shelf'));
  await assert.rejects(clone('tester/shelf', into), /already a folder/);
});
