// The page that a module may add: what module.json may say, when it is shown, and what it can't reach.
import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './helpers.js';
import { App } from '../src/app.js';
import { stateRoot } from '../src/config.js';
import { Modules, readModule } from '../src/modules.js';
import { serve } from '../src/server.js';
import { build } from '../modules/stress-test/build.mjs';
import { clock, Playback, readRecording } from '../modules/stress-test/parts/recording.js';

const STRESS = new URL('../modules/stress-test/', import.meta.url).pathname;
function make(view, files = { 'view.html': '<h1>x</h1>' }) {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-view-'));
  writeFileSync(join(folder, 'module.json'), JSON.stringify({ praxis: 1, id: 'probe-view', name: 'Probe', version: '1', description: 'A probe.', adds: { view } }));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text); }
  return folder;
}
const good = { title: 'Probe', file: 'view.html' };

test('module.json: a page is one plain .html file of the module', () => {
  assert.deepEqual(readModule(make(good)).adds.view, good);
  for (const [view, why] of [
    [{ ...good, network: true }, /"network"/], [{ file: 'view.html' }, /title/], [{ ...good, title: 'x'.repeat(41) }, /title/], [{ ...good, file: '../view.html' }, /plain name/],
    [{ ...good, file: 'a/view.html' }, /plain name/], [{ ...good, file: 'view.js' }, /plain name/], [{ ...good, file: 'gone.html' }, /not in the module/], ['view.html', /must be an object/], [null, /must be an object/],
  ]) assert.throws(() => readModule(make(view, { 'view.html': 'x', 'a/view.html': 'x' })), why);
  assert.throws(() => readModule(make(good, { 'view.html': 'x'.repeat(6_000_001) })), /at most 6 MB/);
});

test('a page is shown only while its module is on and unchanged', async () => {
  const app = new App({ practice: true });
  await app.open();
  const folder = make(good);
  await assert.rejects(app.modules({ do: 'open', id: 'probe-view' }), /Turn its module on/);
  const { card } = await app.modules({ do: 'look', folder });
  assert.deepEqual([card.program, card.adds.view], [false, good]);
  await app.modules({ do: 'add', folder, mark: card.mark });
  const status = async (address) => (await fetch(address)).status;
  const { page } = await app.modules({ do: 'open', id: 'probe-view' });
  const answer = await fetch(page.address);
  assert.equal(await answer.text(), '<h1>x</h1>');
  const policy = answer.headers.get('content-security-policy');
  assert.match(policy, /^sandbox allow-scripts; default-src 'none'; /);
  assert.doesNotMatch(policy, /http|connect-src|same-origin/);
  assert.equal(await status(page.address.replace('view.html', 'module.json')), 404);
  await app.modules({ do: 'off', id: 'probe-view' });
  assert.equal(await status(page.address), 404);
  await app.modules({ do: 'on', id: 'probe-view' });
  assert.equal(await status(page.address), 200);
  const again = await app.modules({ do: 'open', id: 'probe-view' });
  assert.deepEqual([await status(page.address), await status(again.page.address)], [404, 200]); // one page at a time
  appendFileSync(join(stateRoot(), 'modules', 'probe-view', card.mark, 'view.html'), 'changed');
  assert.equal(await status(again.page.address), 404);
  await assert.rejects(app.modules({ do: 'open', id: 'probe-view' }), /not here/);
  assert.match((await app.modules({})).list.find((item) => item.id === 'probe-view').problem, /changed/); // and the rest still works
  await app.modules({ do: 'remove', id: 'probe-view' });
  app.close();
});

// A browser for this test: the one of the browser tool, or a folder with the package playwright.
const place = process.env.QSB_PLAYWRIGHT ?? join(homedir(), '.quantshell-praxis', 'browser', 'node_modules');
let chromium = null;
try { ({ chromium } = createRequire(join(place, 'x.js'))(existsSync(join(place, 'playwright')) ? 'playwright' : 'playwright-core')); } catch { /* skipped */ }

test('in a real browser: a page reaches nothing, and the stress test plays', { timeout: 90_000, skip: chromium ? false : 'no browser for tests' }, async () => {
  const seen = [];
  const outside = createServer((request, response) => { seen.push(request.url); response.setHeader('Access-Control-Allow-Origin', '*'); response.end('x'); });
  await new Promise((done) => { outside.listen(0, '127.0.0.1', done); });
  const talk = createSocket('udp4');
  let packets = 0;
  talk.on('message', () => { packets += 1; });
  await new Promise((done) => { talk.bind(0, '127.0.0.1', done); });
  const to = `http://127.0.0.1:${outside.address().port}`;
  const app = new App({ practice: true });
  await app.open();
  const web = await serve(app);
  const folder = make(good, { 'view.html': `<body><p id="out">waiting</p><script>(async () => {
    const tried = {}; const attempt = async (name, work) => { try { tried[name] = await work(); } catch (error) { tried[name] = 'refused'; } };
    await attempt('fetch', () => fetch('${to}/fetch').then(() => 'reached'));
    await attempt('own server', () => fetch(location.href).then(() => 'reached'));
    await attempt('praxis', () => fetch('${new URL(web.url).origin}/').then(() => 'reached'));
    await attempt('parent', () => parent.document.title);
    await attempt('storage', () => { localStorage.setItem('a', 1); return 'reached'; });
    await attempt('window', () => (window.open('${to}/window') ? 'reached' : 'refused'));
    await attempt('picture', () => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes('reached'); i.onerror = no; i.src = '${to}/picture'; }));
    await attempt('script', () => new Promise((yes, no) => { const i = document.createElement('script'); i.onload = () => yes('reached'); i.onerror = no; i.src = '${to}/script'; document.body.append(i); }));
    await attempt('form', () => { const f = document.createElement('form'); f.action = '${to}/form'; document.body.append(f); f.submit(); return 'refused'; });
    await attempt('webrtc', async () => { const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${talk.address().port}' }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); return 'started'; });
    document.getElementById('out').textContent = JSON.stringify(tried);
  })();</script>` });
  const away = make(good, { 'view.html': `<script>setTimeout(() => { location.href = '${to}/away'; }, 50);</script>` });
  const browser = await chromium.launch({ executablePath: process.env.QUANTSHELL_BUILD_CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(web.url);
    await page.getByRole('button', { name: 'Modules' }).click();
    const show = async (from, name) => {
      const { card } = await app.modules({ do: 'look', folder: from });
      await app.modules({ do: 'add', folder: from, mark: card.mark });
      await page.reload();
      await page.getByRole('button', { name: 'Modules' }).click();
      await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Open' }).click();
      return page.frameLocator('#modules iframe');
    };
    const probe = await show(folder, 'Probe');
    await probe.getByText('{').waitFor();
    const tried = JSON.parse(await probe.locator('#out').textContent());
    await page.waitForTimeout(1500);
    const { webrtc, ...rest } = tried;
    assert.deepEqual([...new Set(Object.values(rest))], ['refused'], JSON.stringify(tried));
    console.log(`WebRTC: ${webrtc}, ${packets} packets got out`); // docs/modules.md says what this means
    await show(away, 'Probe');
    await page.waitForTimeout(1500);
    assert.deepEqual(seen, []); // nothing came to the server outside, from any of these ways
    await app.modules({ do: 'remove', id: 'probe-view' });

    const stress = await show(STRESS, 'Stress test');
    await stress.getByRole('button', { name: 'Play' }).waitFor();
    const { redeemed } = JSON.parse(readFileSync(join(STRESS, 'example/run.json'), 'utf8'));
    await stress.locator('#seek').fill('1000');
    assert.equal(await stress.locator('#done b').textContent(), redeemed.toLocaleString('en-GB'));
    if (process.env.QSB_KEEP) { await stress.locator('#seek').fill('400'); await page.waitForTimeout(1500); await page.screenshot({ path: join(process.env.QSB_KEEP, 'stress.png') }); }
    await page.locator('#lookas select').selectOption('dark');
    await stress.locator('html[data-look=dark]').waitFor({ state: 'attached' });
    assert.equal(await stress.locator('#done b').textContent().then(Boolean), true);
    await stress.locator('#files').setInputFiles({ name: 'events.jsonl', mimeType: 'text/plain', buffer: Buffer.from('nonsense') });
    await stress.getByText('Line 1 of the events is not JSON.').waitFor();
    await page.getByRole('button', { name: 'Back to modules' }).click();
    await page.getByText('Add another').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); web.close(); outside.close(); talk.close(); app.close(); }
});

// A made-up record: three wallets, two blocks. Wallet 3 is refused once, and wallet 4 is prepared but never sends.
const T = 1_000_000;
const events = [
  [1, 'built', -900, 1], [4, 'built', -800, 1], [1, 'submitted', 0, 1], [2, 'submitted', 0, 1], [3, 'submitted', 0, 1], [3, 'rejected', 200, 1, 'made up'], [1, 'accepted', 100, 1],
  [1, 'in_block', 5000, 1, null, 7], [2, 'in_block', 5000, 1, null, 7], [2, 'accepted', 5300, 1], [3, 'retried', 6000, 2], [3, 'accepted', 6100, 2], [3, 'in_block', 9000, 2, null, 8],
].map(([wallet, event, t, attempt, reason, block]) => JSON.stringify({ wallet, event, t: T + t, attempt, reason, block })).join('\n');
const blocks = `height,time_ms,bytes,bytes_limit,our_script_steps,steps_limit\n7,${T + 5000},50,100,99,100\n8,${T + 9000},10,100,1,100\n9,${T + 99000},0,100,0,100\n`;

test('stress test: every wallet has one state at each moment, and going back gives the same', () => {
  const recording = readRecording({ events, blocks, run: '{}' });
  assert.deepEqual(recording.blocks.map(({ height, count, used }) => [height, count, used[0].name]), [[7, 2, 'script steps'], [8, 1, 'size']]);
  assert.equal(recording.together, true);
  assert.equal(readRecording({ events: events.replace(`"t":${T}`, `"t":${T - 5000}`) }).together, false);
  const play = new Playback(recording);
  const at = (seconds) => { play.to(seconds); return [...play.state]; };
  assert.deepEqual(at(0.15), [2, 1, 1]);
  assert.deepEqual(at(1), [2, 1, 4]);
  assert.deepEqual(at(5.5), [3, 3, 4]); // a wallet in a block stays there, though the answer of the node came later
  assert.deepEqual(at(20), [3, 3, 3]);
  assert.deepEqual([play.counts, play.refusals], [[0, 0, 0, 3, 0, 0], 1]);
  assert.equal(play.to(1), null);
  assert.deepEqual([[...play.state], play.refusals], [[2, 1, 4], 1]);
  assert.deepEqual(play.story(2).map((step) => step.why), [null, 'made up']);
  assert.throws(() => readRecording({ events: '{"wallet":1,"event":"dance","t":1}' }), /"dance"/);
  assert.deepEqual([clock(59.9), clock(3725)], ['0:59', '1:02:05']);
});

test('stress test: the page is built from its parts, and its example adds up', () => {
  assert.equal(readFileSync(join(STRESS, 'view.html'), 'utf8'), build());
  const read = (name) => readFileSync(join(STRESS, 'example', name), 'utf8');
  const recording = readRecording({ events: read('events.jsonl'), blocks: read('blocks.csv'), run: read('run.json') });
  const play = new Playback(recording);
  play.to(recording.length);
  assert.deepEqual([recording.wallets.length, play.counts[3], play.counts[5]], [recording.about.wallets, recording.about.redeemed, recording.about.gave_up]);
  assert.equal(recording.blocks.reduce((sum, block) => sum + block.count, 0), recording.about.redeemed);
});
