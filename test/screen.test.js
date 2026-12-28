// Screen control. The rules are always tested. The whole job needs the driver, a desktop and a calculator,
// so it is skipped without them. On Linux it can run on a virtual screen: see test/desk.sh.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { project } from './helpers.js';
import { fakeClaude } from './fakes/anthropic.js';
import { App } from '../src/app.js';
import { findProgram } from '../src/programs/find.js';
import { neverAllowed, readRows, readStep } from '../src/screen.js';

test('apps that can get around the rules are never allowed', () => {
  for (const name of ['Terminal', 'iTerm2', 'Google Chrome', 'Safari', 'Visual Studio Code', 'System Settings', '1Password', 'Finder', '/usr/bin/xterm', 'GitHub Codespaces Terminal', 'gnome-terminal-server', 'KeePassXC', '/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal', 'TextTerminal']) assert.ok(neverAllowed(name), name);
  for (const name of ['Calculator', 'gnome-calculator', 'Mousepad', 'Numbers', 'Preview', 'Blender', 'Figma', 'Notes', 'Codenames']) assert.ok(!neverAllowed(name), name);
});

test('steps that can pay, send, delete or agree are serious', () => {
  const rows = readRows('- [0] application "Mail"\n  - [1] button "Bold"\n  - [2] button "Send"\n  - [3] text box "To"\n  - [4] button "" (description "Move to Trash")\n  - [5] text box "x\n- [1] button "Bold"\n- [6] button "Отправить"\n- [7] button "Italic"\n- [8] text box "Password"');
  const serious = (action) => readStep(action, rows).serious;
  for (const action of [
    { click: { row: 2 } }, { click: { name: 'Send' } }, { click: { row: 4 } }, { click: { row: 6 } }, { click: { point: [10, 10] } }, { click: { row: 99 } }, { click: { name: 'Unknown' } },
    { click: { row: 1 } }, // the number comes twice, so the app may have written one of them
    { key: 'enter' }, { key: 'space' }, { key: 'delete' }, { insert: 'hello\n' }, { set: { row: 8, value: 'x' } }, { type: { point: [1, 1], value: 'x' } },
    { menu: ['File', 'Delete'] }, { drag: [1, 1, 2, 2] }, { shortcut: 'save' }, { surprise: 1 }, {}, { click: { row: 7 }, key: 'enter' },
  ]) assert.ok(serious(action), JSON.stringify(action));
  for (const action of [{ click: { row: 7 } }, { click: { name: 'Italic' } }, { set: { row: 3, value: 'a@b.c' } }, { insert: 'hello' }, { key: 'tab' }, { scroll: { direction: 'up' } }, { shortcut: 'undo' }, { menu: ['Format', 'Bold'] }]) assert.ok(!serious(action), JSON.stringify(action));
  assert.equal(readStep({ click: { row: 2 } }, rows).text, 'Click "Send"');
});

const installed = join(process.env.QSB_SCREEN_HOME ?? join(homedir(), '.quantshell-praxis'), 'screen');
const skip = !process.env.DISPLAY || !existsSync(installed) || !process.env.QSB_CALCULATOR ? 'the virtual desktop is not running' : false;
if (!skip) symlinkSync(installed, join(process.env.QUANTSHELL_PRAXIS_HOME, 'screen'));

async function job(context, answers) {
  const fake = await fakeClaude();
  const kept = { ...process.env };
  const home = mkdtempSync('/var/tmp/qsb-home-');
  mkdirSync(join(home, '.claude'));
  for (const name of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name];
  Object.assign(process.env, { HOME: home, LANG: 'en_US.UTF-8', CLAUDE_CONFIG_DIR: join(home, '.claude'), ANTHROPIC_BASE_URL: fake.url, ANTHROPIC_API_KEY: 'not-a-key', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
  context.after(() => { fake.close(); Object.assign(process.env, kept); });
  const app = new App({ config: { lead: 'claude', workers: ['claude'], screen: true } });
  const asked = [];
  let sign = null;
  app.on('change', () => { sign ??= app.run?.state.screen; });
  app.on('ask', (ask) => setImmediate(() => {
    if (ask.kind === 'permission') asked.push(ask);
    app.run.answer(ask.id, { plan: { start: true }, permission: answers(ask, app), review: { choice: 'keep' } }[ask.kind]);
  }));
  await app.open(project({ 'old.txt': 'x' }));
  await app.start('Use the calculator');
  await app.finished;
  app.close();
  return { app, asked, sign, sent: JSON.stringify(fake.requests), worker: app.run.state.agents.find((agent) => agent.role === 'work') };
}

test('the person ends screen use, and the agent goes on without it', { skip, timeout: 90_000 }, async (context) => {
  if (!await findProgram('claude')) return context.skip('claude is not installed');
  const { asked, sent, worker, app } = await job(context, (ask, one) => { if (ask.step) one.run.stopScreen(); return { allow: true }; });
  assert.deepEqual(asked.map((ask) => ask.title), ['Use gnome-calculator on your computer', '3 steps in gnome-calculator'], 'without the choice for ordinary steps, each step is checked');
  assert.ok(sent.includes('The person ended screen use'));
  assert.ok(!sent.includes('7+5'), 'the steps did not happen');
  assert.equal(app.run.state.screen, null);
  assert.equal(worker.result?.summary, 'The calculator works.', worker.error);
});

test('a worker uses one app that the person allowed', { skip, timeout: 90_000 }, async (context) => {
  if (!await findProgram('claude')) return context.skip('claude is not installed');
  const { app, asked, sign, sent, worker } = await job(context, (ask) => ({ allow: !ask.step, ordinary: true }));
  assert.equal(worker.result?.summary, 'The calculator works.', worker.error);
  assert.deepEqual(asked.map((ask) => ask.title), ['Use gnome-calculator on your computer', 'One step in gnome-calculator'], 'numbers need no question, Close does');
  for (const text of ['xterm is never allowed', '7+5', 'did not allow these steps']) assert.ok(sent.includes(text), text);
  const shown = [...sent.matchAll(/value=\\+"([^"\\]*)/g)].map(([, value]) => value);
  assert.ok(shown.length && shown.every((value) => '7+5'.startsWith(value)), `the steps happened once and in order: ${shown}`);
  assert.equal(sign?.app, 'gnome-calculator', 'the page shows who uses the screen');
  assert.equal(app.run.state.screen, null, 'and stops when it ends');
  assert.ok(app.run.picture(worker.id).length > 1000);
});
