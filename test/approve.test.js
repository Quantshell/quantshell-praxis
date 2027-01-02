// What Praxis may approve by itself, and attempts to get more out of it.
import './helpers.js';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { deletesInside, MOST_FILES, MOST_LINES, safeStep, whyLook } from '../src/approve.js';
import { loadConfig, stateRoot } from '../src/config.js';
import { Swarm } from '../src/swarm.js';
import { git, project } from './helpers.js';

test('only plain deletions inside the copy are safe', () => {
  const copy = project({ 'src/a.js': 'a', 'src/b c.js': 'b', 'old/x.js': 'x' });
  const other = project();
  symlinkSync(other, join(copy, 'out'));
  for (const good of ['rm src/a.js', 'rm -rf old', 'rm -r -f ./old', 'rm -- src/a.js', 'rmdir old', 'unlink src/a.js', `rm ${copy}/src/a.js`, 'rm .cache', 'rm src/a.js old/x.js', 'rm out', 'rm -rf old/']) assert.equal(deletesInside(good, copy), true, good);
  for (const bad of ['rm', 'rm -rf .', 'rm -rf ./', 'rm -rf ..', 'rm -rf /', 'rm -rf ~', 'rm -rf ~/x', 'rm -rf *', 'rm src/*.js', 'rm $HOME', 'rm `x`', 'rm src/a.js; id', 'rm src/a.js && id', 'rm src/a.js\nid', 'rm src/a.js | id', 'rm src/a.js > x', 'rm "src/a.js"', "rm 'src/b c.js'", 'rm src\\a', 'rm ../x', 'rm src/../../x', `rm ${other}/old.txt`, `rm -rf ${copy}`, `rm -rf ${copy}/`, `rm ${copy}x/a`, 'rm .git', 'rm -rf .git/hooks', 'rm -rf .GIT', 'rm out/old.txt', 'rm -rf out/', 'rm --no-preserve-root -rf old', 'sudo rm old/x.js', 'FOO=1 rm old/x.js', '/bin/rm old/x.js', 'rm {src,old}', 'rm old #', 'git rm src/a.js', 'git push', '', null, ['rm old']]) assert.equal(deletesInside(bad, copy), false, String(bad));
  const step = (tool, input, walled = true) => safeStep({ tool, input }, copy, walled);
  assert.ok(step('Bash', { command: 'rm old/x.js' }) && step('WebSearch', { query: 'x' }));
  assert.equal(step('Bash', { command: 'rm old/x.js', dangerouslyDisableSandbox: true }), null);
  assert.equal(step('Bash', { command: 'rm old/x.js' }, false), null);
  const writes = "cat > test/b.test.js <<'EOF'\ntest('x', () => { a(`${b}`); });\nEOF\nnpm test 2>&1 | tail -3";
  for (const good of [writes, 'npm test', 'sed -i "" "s/a/b/" src/a.js && cat src/a.js', 'node --test 2>&1 | grep -E "^# (pass|fail)"', `cat ${copy}/src/a.js > /dev/null`, '/usr/bin/env node x.js', "cat > a.test.js <<'EOF'\n// a note\nassert.match(a, /home-made/);\nEOF"]) assert.ok(step('Bash', { command: good }), good);
  for (const more of [{ dangerouslyDisableSandbox: true }, { run_in_background: true }]) assert.equal(step('Bash', { command: writes, ...more }), null);
  assert.equal(step('Bash', { command: writes }, false), null);
  for (const bad of ['rm -rf *', 'cat a; rm b', 'git push', 'x=$(git config -l)', 'sh -c "rm x"', 'find . -delete', 'cat ~/x', 'cat $HOME/x', 'cat ../x', 'curl example.com', 'server & npm test', 'npm publish', 'echo x > .git/config', 'eval "$x"', '/bin/rm x', 'open a', 'SUDO ls', 'cat /Users/someone/.npmrc', 'cat "/home/x/.pgpass" | head', 'node -e "x" </etc/passwd', 'X=/private/tmp/a cat', 'cat //Users/x', 'cd / && ls', `cat ${copy}x/a`, '/usr/bin/../../etc/x', 'x'.repeat(20_000), ['npm test'], undefined]) assert.equal(step('Bash', { command: bad }), null, String(bad).slice(0, 40));
  for (const tool of ['WebFetch', 'SandboxNetworkAccess', 'Write', 'Edit', 'mcp__x__y']) assert.equal(step(tool, { command: 'rm old/x.js', url: 'https://example.com', query: 'x' }), null, tool);
});

const passed = (base) => ({ base, target: 'main', plan: { tasks: [{ status: 'done', result: {} }] }, tests: { passed: true }, review: { finished: true, concerns: [] }, checks: [], goal: null });
async function after(change, state = {}) {
  const folder = project({ 'src/a.js': 'a\n', 'test/a.test.js': 'one\ntwo\n' });
  const base = git(folder, 'rev-parse', 'HEAD');
  change(folder, (name, text = 'x\n') => { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text); });
  git(folder, 'add', '-A');
  git(folder, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'next', '--allow-empty');
  return whyLook({ ...passed(base), ...state }, { path: folder, gitDir: join(folder, '.git') });
}

test('a good result passes, and every doubt sends it to the person', { timeout: 60_000 }, async () => {
  const fine = (_, write) => { write('src/a.js', 'b\n'); write('test/b.test.js'); };
  assert.equal(await after(fine), null);
  assert.equal(await after((_, write) => write('test/a.test.js', 'one\ntwo\nthree\n')), null, 'a test can be added');
  assert.equal(await after(fine, { checks: [{ name: 'M', ok: false, items: [{ level: 'low' }] }] }), null);
  for (const [state, why] of [
    [{ tests: null }, /No tests/], [{ tests: { passed: false } }, /tests fail/], [{ review: { finished: true, concerns: ['x'] } }, /concern/], [{ review: { concerns: [] } }, /did not finish/], [{ review: null }, /did not finish/],
    [{ plan: { tasks: [{ status: 'done', result: { concerns: 'x' } }] } }, /concern/], [{ plan: { tasks: [{ status: 'failed' }] } }, /not finished/], [{ goal: { met: false } }, /goal/], [{ goal: { met: null } }, /goal/],
    [{ loose: true }, /not committed/], [{ timed: true }, /scheduled/], [{ target: null }, /branch/],
    [{ checks: [{ name: 'M', failed: true, items: [] }] }, /M found/], [{ checks: [{ name: 'M', ok: false, items: [{ level: 'high' }] }] }, /M found/], [{ checks: [{ name: 'M', ok: false, items: [] }] }, /M found/],
  ]) assert.match(await after(fine, state), why);
  for (const name of ['.env', 'keys/a.pem', '.github/workflows/x.yml', '.husky/pre-commit', 'CLAUDE.md', 'docs/AGENTS.md', '.claude/settings.json', '.mcp.json', 'package.json', 'a/package-lock.json', 'Makefile', 'vite.config.ts', 'run.sh', 'db/migrations/1.js', 'Dockerfile', 'pyproject.toml']) {
    assert.ok(await after((_, write) => write(name)), name);
  }
  assert.match(await after((_, write) => write('test/a.test.js', 'one\n')), /a test that was there/);
  assert.match(await after((folder) => symlinkSync('/etc/passwd', join(folder, 'link'))), /link or a program/);
  assert.match(await after((folder) => chmodSync(join(folder, 'src/a.js'), 0o755)), /link or a program/);
  assert.match(await after((_, write) => write('a.bin', Buffer.from([0, 1, 2]))), /not text/);
  assert.match(await after((_, write) => { for (let i = 0; i <= MOST_FILES; i += 1) write(`src/${i}.js`); }), /changes 21 files/);
  assert.match(await after((_, write) => write('src/long.js', 'x\n'.repeat(MOST_LINES + 1))), /601 lines/);
  assert.match(await after(() => {}), /Nothing changed/);
});

const angles = ['Correctness', 'Errors', 'Security'].map((title) => ({ title, ask: 'Look.' }));
async function practice(context, level, answers = {}) {
  const app = new App({ practice: true, config: {} });
  context.after(() => { app.close(); app.approve('ask'); });
  await app.open();
  if (level) app.approve(level);
  const asked = [];
  app.on('ask', (ask) => { asked.push(ask.kind); setImmediate(() => app.answer(ask.id, answers[ask.kind]?.(app) ?? { plan: { start: true }, permission: { allow: true }, review: { choice: 'accept' } }[ask.kind])); });
  return { app, asked };
}

test('the person answers everything until they choose otherwise', { timeout: 60_000 }, async (context) => {
  const { app, asked } = await practice(context);
  await app.start('job');
  await app.finished;
  assert.deepEqual(asked, ['plan', 'permission', 'review']);
  assert.deepEqual(app.run.state.approved, []);
});

test('safe steps: only the result waits, and the list says what was approved', { timeout: 60_000 }, async (context) => {
  const { app, asked } = await practice(context, 'safe');
  await app.start('job');
  await app.finished;
  assert.deepEqual(asked, ['review']);
  assert.deepEqual(app.run.state.approved.map((step) => step.title), ['Start the plan', 'Delete in its own copy']);
  assert.match(app.run.state.approved[1].detail, /rm src\/text-export\.js/);
});

test('a change of the choice counts for a job that runs', { timeout: 60_000 }, async (context) => {
  const { app, asked } = await practice(context, null, { plan: (it) => { it.approve('safe'); return { start: true }; } });
  await app.start('job');
  await app.finished;
  assert.deepEqual(asked, ['plan', 'review']);
});

test('good results: a small fix is merged, and a result with a concern waits', { timeout: 90_000 }, async (context) => {
  const { app, asked } = await practice(context, 'good');
  app.swarm({ subject: { kind: 'project' }, angles, tokenLimit: 200_000 });
  await app.finished;
  const review = app.run.state;
  const number = review.report.findings.findIndex((item) => /only spaces/.test(item.title));
  app.fix({ review: review.id, numbers: [number] });
  await app.finished;
  assert.equal(app.run.state.phase, 'accepted', app.run.state.look ?? app.run.state.note);
  assert.equal(app.run.state.byRule, true);
  assert.deepEqual(asked, []);
  assert.match(readFileSync(join(app.project, 'src/index.js'), 'utf8'), /trim\(\)/);
  assert.equal(git(app.project, 'log', '-1', '--format=%P').split(' ').length, 2, 'one merge, which can be reversed');

  await app.openPractice();
  let why;
  app.on('ask', () => { why = app.run.state.look; });
  await app.start('job');
  await app.finished;
  assert.deepEqual(asked, ['review']);
  assert.match(why, /concern/);
});

test('files that are not committed send the result to the person', { timeout: 60_000 }, async (context) => {
  const { app, asked } = await practice(context, 'good');
  app.swarm({ subject: { kind: 'project' }, angles, tokenLimit: 200_000 });
  await app.finished;
  const { id, report } = app.run.state;
  let why;
  app.on('change', () => { if (app.run.state.phase === 'reviewing') writeFileSync(join(app.project, 'mine.txt'), 'mine'); });
  app.on('ask', () => { why ??= app.run.state.look; });
  app.fix({ review: id, numbers: [report.findings.findIndex((item) => /only spaces/.test(item.title))] });
  await app.finished;
  assert.match(why, /not committed/);
  assert.deepEqual(asked, ['review']);
});

test('newer work on the branch sends the result to the person', { timeout: 60_000 }, async (context) => {
  const { app, asked } = await practice(context, 'good');
  app.swarm({ subject: { kind: 'project' }, angles, tokenLimit: 200_000 });
  await app.finished;
  const { id, report } = app.run.state;
  let done = false;
  app.on('change', () => {
    if (done || app.run.state.phase !== 'reviewing') return;
    done = true;
    writeFileSync(join(app.project, 'new.txt'), 'new');
    git(app.project, 'add', '-A');
    git(app.project, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'mine');
  });
  let why;
  app.on('ask', () => { why ??= app.run.state.look; });
  app.fix({ review: id, numbers: [report.findings.findIndex((item) => /only spaces/.test(item.title))] });
  await app.finished;
  assert.match(why, /newer work/);
  assert.ok(asked.includes('review') && existsSync(join(app.project, 'new.txt')));
});

test('the choice is kept, and an unknown one is refused', () => {
  const app = new App({});
  app.config = loadConfig();
  app.approve('safe');
  assert.equal(JSON.parse(readFileSync(join(stateRoot(), 'config.json'), 'utf8')).approve, 'safe');
  assert.throws(() => app.approve('all'), /approve must be/);
  assert.equal(loadConfig().approve, 'safe');
  app.approve('ask');
});

test('an agent that only reads gets nothing more', async () => {
  const folder = project();
  const config = { ...loadConfig(), approve: 'good' };
  const review = Object.assign(new Swarm({ project: folder, config, lead: 'practice', workers: ['practice'], practice: true, swarm: { subject: { kind: 'project' }, angles, tokenLimit: 200_000 } }), { sandbox: { works: true }, log() {}, changed() {} });
  for (const role of ['look', 'check', 'merge', 'plan', 'goal']) {
    review.live.set(1, { copy: { path: folder } });
    assert.equal(JSON.parse(await review.approve({ id: 1, name: 'x', role }, { tool_name: 'Bash', input: { command: 'rm old.txt' } })).behavior, 'deny', role);
  }
  assert.deepEqual(review.state.approved, []);
});
