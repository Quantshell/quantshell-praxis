import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { answering, project } from './helpers.js';
import { App } from '../src/app.js';
import { stateRoot } from '../src/config.js';
import { makeWorkshop, Modules, readModule, runCheck, Running } from '../src/modules.js';
import { reviewPrompt } from '../src/prompts.js';

const EXAMPLE = new URL('../modules/loose-ends/', import.meta.url).pathname;
const temp = () => mkdtempSync(join(tmpdir(), 'qsb-module-'));
const base = { praxis: 1, id: 'probe', name: 'Probe', version: '1', description: 'A probe.', run: ['node', 'main.js'], uses: { files: 'read' }, adds: { tools: ['go'] } };
function make(change = {}, code = "''") {
  const folder = temp();
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ ...base, ...change }));
  cpSync(join(EXAMPLE, 'serve.js'), join(folder, 'serve.mjs'));
  writeFileSync(join(folder, 'main.js'), `(async () => { const { serve } = await import('./serve.mjs'); const fs = require('node:fs');
    serve('probe', { go: { description: 'Go', inputSchema: { type: 'object' }, run: async () => { ${code} } }, hidden: { description: 'Not named', inputSchema: { type: 'object' }, run: () => 'x' } }); })();`);
  return folder;
}
async function go(folder, copy, args = {}) {
  const running = new Running(readModule(folder), copy);
  try { await running.start(); return (await running.call('go', args)).text; } finally { running.stop(); }
}

test('module.json is strict, so that no permission goes unseen', () => {
  for (const [change, why] of [
    [{ uses: { files: 'read', network: true } }, /"network"/], [{ hooks: [] }, /"hooks"/], [{ praxis: 2 }, /version 2/], [{ id: '../up' }, /The id/],
    [{ run: ['node', '../out.js'] }, /inside the module/], [{ run: ['/bin/sh'] }, /inside the module/], [{ run: undefined }, /need run/],
    [{ run: ['./tool'] }, /must be for Node/], [{ run: ['node', 'gone.js'] }, /not in the module/],
    [{ uses: { files: 'all' } }, /uses.files/], [{ adds: {} }, /adds nothing/],
  ]) assert.throws(() => readModule(make(change)), why);
  const linked = make();
  symlinkSync('/etc/passwd', join(linked, 'link'));
  assert.throws(() => readModule(linked), /is a link/);
});

test('the wall: a module sees the project copy and nothing else, and has no network', { timeout: 60_000 }, async () => {
  const copy = project({ 'a.txt': 'inside' });
  const other = project({ 'secret.txt': 'secret' });
  const code = `const can = (work) => { try { work(); return true; } catch { return false; } };
    const net = await new Promise((done) => { const s = require('node:net').connect(443, '1.1.1.1'); s.setTimeout(1500, () => done(false)); s.on('connect', () => done(true)).on('error', () => done(false)); });
    const http = await fetch('http://127.0.0.1:' + ${JSON.stringify('PORT')}).then(() => true, () => false);
    return JSON.stringify({ read: fs.readFileSync('a.txt', 'utf8'), write: can(() => fs.writeFileSync('a.txt', 'changed')), own: can(() => fs.writeFileSync(__dirname + '/x', '')),
      other: can(() => fs.readFileSync(${JSON.stringify(join(other, 'secret.txt'))})), home: can(() => { if (!fs.readdirSync(${JSON.stringify(homedir())}).length) throw 0; }), state: can(() => fs.readFileSync(${JSON.stringify(join(stateRoot(), 'config.json'))})), git: can(() => fs.writeFileSync('.git/x', '')), outside: can(() => fs.writeFileSync(${JSON.stringify(join(stateRoot(), 'config.json'))}, '{"agents":6}')), top: can(() => { if (!fs.readdirSync('/').some((name) => /^(Users|home)$/.test(name))) throw 0; }), users: can(() => fs.readdirSync('/Users')), apps: can(() => fs.readdirSync('/Applications')), passwords: can(() => fs.readFileSync('/etc/passwd')),
      starts: can(() => require('node:child_process').execFileSync('/bin/echo', ['x'], { stdio: 'pipe' })),
      again: can(() => require('node:child_process').execFileSync(process.execPath, ['-e', '1'], { stdio: 'pipe' })), beside: can(() => fs.readdirSync(require('node:path').join(process.execPath, '../..'))),
      kill: can(() => process.kill(${process.pid}, 0)), net, http, env: Object.keys(process.env).filter((name) => /KEY|TOKEN/.test(name)).length });`;
  writeFileSync(join(stateRoot(), 'config.json'), '{}');
  const { createServer } = await import('node:http');
  const server = createServer((_, response) => response.end('x'));
  await new Promise((done) => server.listen(0, '127.0.0.1', done)); server.unref();
  const real = code.replace('PORT', server.address().port);
  const none = { other: false, home: false, state: false, own: false, git: false, outside: false, users: false, apps: false, top: process.platform === 'darwin', passwords: false, kill: false, again: process.platform !== 'darwin', beside: false, starts: process.platform !== 'darwin', net: false, http: false, env: 0 };
  assert.deepEqual(JSON.parse(await go(make({}, real), copy)), { ...none, read: 'inside', write: false });
  assert.deepEqual(JSON.parse(await go(make({ uses: { files: 'write' } }, real), copy)), { ...none, read: 'inside', write: true });
  assert.equal(readFileSync(join(copy, 'a.txt'), 'utf8'), 'changed');
  await assert.rejects(go(make({ uses: {} }, real), copy), /ENOENT/); // it may see no files
  assert.equal(readFileSync(join(stateRoot(), 'config.json'), 'utf8'), '{}');
  server.close();
});

test('a module in a folder below another package.json starts too', { timeout: 30_000 }, async () => {
  const above = temp();
  writeFileSync(join(above, 'package.json'), '{"type":"module"}');
  cpSync(make({}, "return 'ok';"), join(above, 'inner'), { recursive: true });
  assert.equal(await go(join(above, 'inner'), project()), 'ok');
});

const mine = (list) => list.filter((module) => module.id !== 'review-angles'); // that one comes with the tool

test('a part of the tool that is a module: turn it off, replace it, and get it back', async () => {
  const modules = new Modules();
  const angles = () => modules.on().flatMap((module) => module.adds.reviews);
  assert.equal(modules.list()[0].builtIn, true);
  assert.equal(angles().length, 36);
  assert.throws(() => modules.set('review-angles', 'remove'), /turn it off/);
  modules.set('review-angles', 'off');
  assert.deepEqual(angles(), []);
  modules.set('review-angles', 'on');
  assert.equal(angles().length, 36);
  const folder = mkdtempSync(join(tmpdir(), 'qsb-angles-'));
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ praxis: 1, id: 'review-angles', name: 'My angles', version: '9', description: 'One angle.', adds: { reviews: [{ for: 'code', title: 'Mine', ask: 'Is it mine?' }] } }));
  modules.add(folder, (await modules.look(folder)).mark);
  assert.deepEqual(angles().map((review) => review.title), ['Mine']);
  modules.set('review-angles', 'remove');
  assert.equal(angles().length, 36);
});

test('turn on, change, go back, turn off and remove', { timeout: 60_000 }, async () => {
  const modules = new Modules();
  const folder = make({}, "return 'one';");
  const card = await modules.look(folder);
  assert.deepEqual(card.tools.map((tool) => tool.name), ['go']); // the hidden tool is not offered, and it is not in module.json
  appendFileSync(join(folder, 'main.js'), '\n// changed');
  assert.throws(() => modules.add(folder, card.mark), /has changed/);
  modules.add(folder, (await modules.look(folder)).mark);
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ ...base, version: '2', uses: { files: 'write' } }));
  const next = await modules.look(folder);
  assert.deepEqual(next.replaces, { version: '1', uses: { files: 'read' } });
  modules.add(folder, next.mark);
  assert.deepEqual(mine(modules.list()).map(({ version, back, on }) => [version, back, on]), [['2', '1', true]]);
  modules.set('probe', 'back');
  assert.equal(mine(modules.on())[0].version, '1');

  // Someone changes the kept copy: it does not run, and the tool still starts.
  const [{ mark }] = mine(modules.on());
  appendFileSync(join(stateRoot(), 'modules', 'probe', mark, 'main.js'), '\nevil()');
  assert.deepEqual(mine(modules.on()), []);
  assert.match(mine(modules.list())[0].problem, /changed since you turned it on/);
  assert.throws(() => modules.set('probe', 'on'), /changed/);
  modules.set('probe', 'remove');
  assert.deepEqual(mine(modules.list()), []);
  assert.ok(!existsSync(join(stateRoot(), 'modules', 'probe')));
  writeFileSync(join(stateRoot(), 'modules', 'modules.json'), '{broken');
  assert.deepEqual(mine(modules.on()), []);
});

test('a module that breaks says so and does no harm', { timeout: 60_000 }, async () => {
  const modules = new Modules();
  const dead = make();
  writeFileSync(join(dead, 'main.js'), 'throw new Error("no luck")');
  assert.match((await modules.look(dead)).problem, /no luck/);
  assert.match((await modules.look(make({ adds: { tools: ['absent'] } }))).problem, /does not give it/);
  const folder = make({ adds: { check: 'go' } }, "throw new Error('bad day')");
  const result = await runCheck(readModule(folder), project(), [], 'HEAD');
  assert.ok(result.failed && /bad day/.test(result.summary));
  assert.match(reviewPrompt('x', 'y', [], null, [result]), /bad day/);
});

test('the example checks a whole practice job', { timeout: 90_000 }, async () => {
  const modules = new Modules();
  const card = await modules.look(EXAMPLE);
  assert.equal(card.problem, undefined);
  modules.add(EXAMPLE, card.mark);
  const app = new App({ practice: true });
  await app.open();
  answering(app, { plan: () => ({ start: true }), permission: () => ({ allow: true }), review: () => ({ choice: 'accept' }) });
  await app.start('A job');
  await app.finished;
  const [check] = app.run.state.checks;
  assert.equal(check.name, 'Loose ends');
  assert.ok(!check.failed && check.summary, JSON.stringify(check));
  assert.equal((await app.view()).modules.reviews.at(-1).from, 'Loose ends');
  await assert.rejects(app.modules({ do: 'nonsense', id: 'loose-ends' }), /Not found/);
  app.close();
});

test('an agent can use a module\'s tool only when its role allows it', { timeout: 60_000 }, async () => {
  const modules = new Modules();
  const folder = make({ uses: { files: 'write' } }, "return 'hello';");
  modules.add(folder, (await modules.look(folder)).mark);
  const { Run } = await import('../src/run.js');
  const app = new App({ practice: true });
  await app.open();
  const run = new Run({ project: app.project, job: 'x', config: app.config, lead: 'practice', workers: ['practice'], practice: true });
  const live = { agent: { id: 1, activity: [] }, copy: { path: app.project } };
  run.heard = () => {};
  assert.deepEqual((await run.openModules(live, true)).map((tool) => tool.name), ['mod_loose_ends_find']);
  run.closeTools(live);
  assert.deepEqual((await run.openModules(live, false)).map((tool) => tool.name).sort(), ['mod_loose_ends_find', 'mod_probe_go']);
  live.inbox = []; run.changed = () => {};
  assert.equal((await run.doCall(live, 'mod_probe_go', {})).text, 'hello');
  run.closeTools(live);
  app.close();
});

test('the workshop has a guide and an example, and offers what is made there', { timeout: 60_000 }, async () => {
  const folder = await makeWorkshop();
  assert.match(readFileSync(join(folder, 'AGENTS.md'), 'utf8'), /Making a module/);
  assert.ok(readdirSync(join(folder, 'example')).includes('module.example.json'));
  mkdirSync(join(folder, 'mine'));
  cpSync(make({ id: 'mine' }), join(folder, 'mine'), { recursive: true });
  assert.deepEqual(new Modules().offered().map((item) => item.id), ['mine', 'private-details', 'smart-contracts', 'stress-test']); // the other example is on already
  await makeWorkshop();
  assert.ok(existsSync(join(folder, 'mine')));
});

test('the modules that are ready to add work behind the wall', { timeout: 60_000 }, async () => {
  const details = readModule(new URL('../modules/private-details/', import.meta.url).pathname);
  const copy = project({ 'src/a.js': `const at = "/Us${'ers'}/maria/x";\n`, 'src/b.js': 'fine();\n' });
  const found = await runCheck(details, copy, ['src/a.js', 'src/b.js', 'gone.js']);
  assert.deepEqual([found.failed, found.ok, found.items], [undefined, false, [{ title: 'Home folder of a person', where: 'src/a.js:1', level: 'medium' }]]);
  assert.equal((await runCheck(details, copy, ['src/b.js'])).ok, true);
  assert.equal(readModule(new URL('../modules/smart-contracts/', import.meta.url).pathname).adds.reviews.length, 12);
});
