import assert from 'node:assert/strict';
import { existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { answering, project } from './helpers.js';
import { App } from '../src/app.js';
import { kindOf, share } from '../src/looks.js';
import { fileIn } from '../src/places.js';
import { Run } from '../src/run.js';

const installed = join(process.env.QSB_BROWSER_HOME ?? join(homedir(), '.quantshell-praxis'), 'browser');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#f00"/></svg>';

test('files for looking at have a secret address, no origin of their own, and no way to the internet', async () => {
  assert.deepEqual(['a.SVG', 'b.html', 'c.webm', 'd.js', 'e'].map(kindOf), ['image', 'page', 'video', null, null]);
  const place = await share((path) => (path === 'a b.svg' ? Buffer.from('0123456789') : null));
  const whole = await fetch(`${place.base}a%20b.svg`);
  assert.equal(await whole.text(), '0123456789');
  assert.match(whole.headers.get('content-security-policy'), /^sandbox allow-scripts; default-src http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{36}\/ /);
  const part = await fetch(`${place.base}a%20b.svg`, { headers: { Range: 'bytes=2-4' } });
  assert.deepEqual([part.status, await part.text(), part.headers.get('content-range')], [206, '234', 'bytes 2-4/10']);
  assert.equal((await fetch(`${place.base}other`)).status, 404);
  assert.equal((await fetch(`${new URL(place.base).origin}/${'0'.repeat(36)}/a%20b.svg`)).status, 404);
  place.end();
  assert.equal((await fetch(`${place.base}a%20b.svg`)).status, 404);
});

test('a practice job shows two options beside the result, and they stay after it ends', { timeout: 60_000 }, async () => {
  const app = new App({ practice: true });
  await app.open();
  let seen;
  answering(app, { plan: () => ({ start: true }), permission: () => ({ allow: true }), review: () => ({ choice: 'keep' }) });
  app.on('ask', (ask) => { if (ask.kind === 'review') seen = app.view(); });
  await app.start('x');
  await app.finished;
  const { run } = await seen;
  assert.deepEqual(run.gallery.map(({ caption, group, kind }) => [caption, group, kind]), [['Soft and filled', 'How a tag looks', 'image'], ['Square with a line', 'How a tag looks', 'image']]);
  assert.match(await (await fetch(run.gallery[0].now)).text(), /^<svg/);
  assert.equal((await app.view()).run.gallery.length, 2);
  app.close();
});

test('an agent can show only what is in its copy', async () => {
  const folder = project({ 'a.svg': SVG, 'b.txt': 'x' });
  symlinkSync('/etc/hostname', join(folder, 'c.svg'));
  const see = (args) => Run.prototype.toSee.call(Run.prototype, { copy: { path: folder } }, args);
  assert.deepEqual(see({ file: 'a.svg' }), { file: 'a.svg', bytes: Buffer.from(SVG) });
  assert.equal(see({ file: join(folder, 'a.svg') }).file, 'a.svg');
  assert.equal(see({ content: `<?xml version="1.0"?>\n${SVG}` }).file, 'drawing.svg');
  assert.equal(see({ content: '<h1>x</h1>' }).file, 'page.html');
  for (const file of ['c.svg', '../x.svg', '/etc/x.svg', '.git/x.svg']) assert.throws(() => see({ file }), /not in the result/);
  // The folder under another name, as /var is for /private/var on a Mac. Links inside it still lead nowhere.
  const other = `${folder}-link`;
  symlinkSync(folder, other);
  assert.equal(see({ file: join(other, 'a.svg') }).file, 'a.svg');
  assert.equal(Run.prototype.toSee.call(Run.prototype, { copy: { path: other } }, { file: join(folder, 'a.svg') }).file, 'a.svg');
  assert.equal(fileIn(`Reading ${join(other, 'b.txt')}`, folder), 'b.txt');
  symlinkSync('/etc', join(folder, 'out'));
  for (const file of ['c.svg', 'out/hostname', '../x.svg', '.git/x.svg']) assert.throws(() => see({ file: join(other, file) }), /not in the result/);
  assert.throws(() => see({ file: 'b.txt' }), /not a picture/);
  assert.throws(() => see({}), /either/);
});

test('an agent sees its own drawing, and a page in it loads files beside it but nothing else', { timeout: 60_000, skip: existsSync(installed) ? false : 'the browser tool is not installed' }, async () => {
  symlinkSync(installed, join(process.env.QUANTSHELL_PRAXIS_HOME, 'browser'));
  const folder = project({ 'art/a.svg': SVG, 'page.html': '<link rel="stylesheet" href="s.css"><h1>x</h1><script type="module" src="m.js"></script>', 's.css': 'body{background:#00f}', 'm.js': "document.title='ran';fetch('https://example.com').catch(()=>console.error('blocked outside'))" });
  const run = new Run({ project: folder, job: 'x', config: (await import('../src/config.js')).loadConfig(), lead: 'practice', workers: ['practice'], practice: true });
  (await import('node:fs')).mkdirSync(run.folder, { recursive: true });
  const live = { copy: { path: folder }, agent: { id: 1 } };
  try {
    const drawing = await run.lookAt(live, { file: 'art/a.svg', width: 200, height: 200 });
    assert.equal(drawing.image.type, 'image/png');
    const page = await run.lookAt(live, { file: 'page.html' });
    assert.match(page.text, /blocked outside/);
    if (process.env.QSB_KEEP) { writeFileSync(`${process.env.QSB_KEEP}/a.png`, Buffer.from(drawing.image.data, 'base64')); writeFileSync(`${process.env.QSB_KEEP}/b.png`, Buffer.from(page.image.data, 'base64')); }
    assert.equal(live.agent.page.address, 'page.html');
  } finally { run.closeTools(live); }
});
