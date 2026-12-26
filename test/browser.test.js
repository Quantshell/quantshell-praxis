// The browser tool against local pages. Skipped when the tool or Chrome is not installed.
// To run it: quantshell-praxis browser, then set QSB_BROWSER_HOME to that settings folder if it is not ~/.quantshell-praxis.
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { project } from './helpers.js';
import { App } from '../src/app.js';
import { Browser } from '../src/browser.js';
import { findProgram } from '../src/programs/find.js';
import { fakeClaude } from './fakes/anthropic.js';

const installed = join(process.env.QSB_BROWSER_HOME ?? join(homedir(), '.quantshell-praxis'), 'browser');
const skip = existsSync(installed) ? false : 'the browser tool is not installed';
if (!skip) symlinkSync(installed, join(process.env.QUANTSHELL_PRAXIS_HOME, 'browser'));

async function site(html) {
  const seen = [];
  const server = createServer((request, response) => { seen.push(request.url); response.setHeader('Content-Type', 'text/html').end(html(server.address().port)); });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, seen, close: () => { server.close(); server.closeAllConnections(); } };
}

async function open(answer) {
  const asked = [];
  const pictures = [];
  const browser = new Browser({ output: mkdtempSync(join(tmpdir(), 'qsb-b-')), ask: async (request) => { asked.push(request); return answer(request); }, show: (picture) => pictures.push(picture) });
  await browser.start();
  return { browser, asked, pictures };
}
const ref = (text, name) => text.match(new RegExp(`${name}.*?\\[ref=(\\w+)\\]`))[1];

test('each site needs a yes, also when a link leads there', { skip, timeout: 60_000 }, async (context) => {
  // The title tries to look like an address that was allowed.
  const page = await site((port) => `<title>a](http://127.0.0.1:${port}/)</title><h1>SECRET WORD</h1><a href="http://other.localhost:${port}/next">Go on</a>`);
  const { browser, asked, pictures } = await open((request) => !request.detail.startsWith('other'));
  context.after(() => { browser.stop(); page.close(); });
  const names = browser.tools.map((tool) => tool.name);
  for (const unsafe of ['browser_evaluate', 'browser_run_code_unsafe', 'browser_file_upload', 'browser_drop']) assert.ok(!names.includes(unsafe));
  await assert.rejects(browser.call('browser_evaluate', { function: '1' }), /no tool/);
  await assert.rejects(browser.call('browser_navigate', { url: 'file:///etc/passwd' }), /full address/);

  await browser.call('browser_navigate', { url: `http://127.0.0.1:${page.port}/` });
  const { text } = await browser.call('browser_snapshot', {});
  assert.match(text, /SECRET WORD/);
  assert.ok(pictures.length > 0);
  await assert.rejects(browser.call('browser_click', { element: 'Go on', target: ref(text, 'link') }), /did not allow/);
  assert.deepEqual(asked.map((request) => request.detail), [`127.0.0.1:${page.port}`, `other.localhost:${page.port}`]);
  assert.ok(!(await browser.call('browser_snapshot', {})).text.includes('SECRET WORD'), 'the refused page is closed');
});

test('typing on a site that is not on this computer needs a yes', { skip, timeout: 60_000 }, async (context) => {
  const page = await site(() => '<title>Form</title><input aria-label="Name">');
  const { browser, asked } = await open((request) => !request.title.startsWith('Type'));
  context.after(() => { browser.stop(); page.close(); });
  await browser.call('browser_navigate', { url: `http://far.localhost:${page.port}/` });
  const target = ref((await browser.call('browser_snapshot', {})).text, 'textbox');
  await assert.rejects(browser.call('browser_type', { element: 'Name', target, text: 'private' }), /did not allow/);
  await assert.rejects(browser.call('browser_press_key', { key: 'a' }), /did not allow/);
  assert.match(asked[1].detail, /private/);
});

test('a worker opens its own project in the browser', { skip, timeout: 90_000 }, async (context) => {
  if (!await findProgram('claude')) return context.skip('claude is not installed');
  const fake = await fakeClaude();
  const kept = { ...process.env };
  const home = mkdtempSync('/var/tmp/qsb-home-');
  mkdirSync(join(home, '.claude'));
  for (const name of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name];
  Object.assign(process.env, { HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), ANTHROPIC_BASE_URL: fake.url, ANTHROPIC_API_KEY: 'not-a-key', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
  context.after(() => { fake.close(); Object.assign(process.env, kept); });
  const app = new App({ config: { lead: 'claude', workers: ['claude'], browser: true } });
  const asked = [];
  app.on('ask', (ask) => setImmediate(() => {
    if (ask.kind === 'permission') asked.push(ask.title);
    app.run.answer(ask.id, { plan: { start: true }, permission: { allow: true }, review: { choice: 'keep' } }[ask.kind]);
  }));
  await app.open(project({ 'old.txt': 'A page from this project' }));
  await app.start('Look at the page');
  await app.finished;
  app.close();
  const worker = app.run.state.agents.find((agent) => agent.role === 'work');
  assert.equal(worker.result?.summary, 'The page opens.', worker.error);
  assert.deepEqual(asked, ['Start a server without the sandbox', 'Open a site in the browser']);
  assert.match(JSON.stringify(fake.requests), /A page from this project/);
  assert.ok(app.run.picture(worker.id).length > 1000);
});
