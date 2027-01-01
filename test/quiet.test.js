// What Praxis starts before the person chooses an AI service, and what those programs may report.
// Every AI program here is a stand-in that notes its arguments and settings. No account is used.
import { project } from './helpers.js';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { App } from '../src/app.js';
import { programs } from '../src/programs/index.js';

const bin = mkdtempSync(join(tmpdir(), 'qsb-quiet-'));
const NAMES = ['claude', 'codex', 'grok', 'vibe-acp'];
for (const name of NAMES) {
  writeFileSync(join(bin, name), `#!/bin/sh
said=$(env | grep -E '^[A-Z_]*(TELEMETRY|REPORTING|FEEDBACK|MONITORING)[A-Z_]*=')
printf 'ARGS %s\\n%s\\nEND\\n' "$*" "$said" >> '${bin}/${name}.log'.$$ # a file for each start, because two can run at once
case "$*" in
  --version) echo "${name} 1.2.3" ;;
  *"auth status"*) echo '{"loggedIn": true}' ;;
  *"login status"*) echo 'Logged in using a stand-in' ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
}
process.env.PATH = `${bin}:${process.env.PATH}`;
for (const name of Object.keys(process.env)) if (/TELEMETRY|ERROR_REPORTING|_API_KEY$/.test(name)) delete process.env[name];

/** Every start of a stand-in so far: { args, env }. */
const starts = (name) => readdirSync(bin).filter((file) => file.startsWith(`${name}.log.`)).flatMap((file) => readFileSync(join(bin, file), 'utf8').split(/^END\n/m).filter(Boolean).map((text) => {
  const [first, ...rest] = text.split('\n');
  return { args: first.slice(5), env: Object.fromEntries(rest.map((line) => [line.split('=')[0], line.slice(line.indexOf('=') + 1)])) };
}));
const asked = (name) => starts(name).map(({ args }) => args).filter((args) => args !== '--version');

function isQuiet(name, { args, env }) {
  if (name === 'claude') assert.deepEqual([env.DISABLE_TELEMETRY, env.DISABLE_ERROR_REPORTING], ['1', '1'], args);
  if (name === 'codex' && args !== '--version') assert.match(args, /analytics\.enabled=false/);
  if (name === 'grok') assert.deepEqual([env.GROK_TELEMETRY_ENABLED, env.GROK_TELEMETRY_TRACE_UPLOAD, env.GROK_FEEDBACK_ENABLED, env.DISABLE_TELEMETRY, env.DISABLE_ERROR_REPORTING], ['0', '0', '0', '1', '1'], args);
  if (name === 'vibe-acp') assert.deepEqual([env.VIBE_ENABLE_TELEMETRY, env.VIBE_DISABLE_EXTERNAL_MONITORING], ['false', '1'], args);
}

test('before the person chooses a service, its program only says its version', async () => {
  const app = new App();
  await app.open(project());
  await app.lookAgain();
  app.refreshAll();
  await wait(500);
  for (const name of NAMES) {
    assert.ok(starts(name).length > 0, `${name} was looked for`);
    assert.deepEqual(asked(name), [], name);
  }
  assert.deepEqual(app.installed, []);
  await assert.rejects(app.start('Say hello'), /Choose an AI service first.*Claude/);

  await app.use('claude');
  assert.ok(asked('claude').some((args) => args.startsWith('auth status')));
  assert.deepEqual([asked('codex'), asked('grok'), asked('vibe-acp')], [[], [], []], 'the others are still asked nothing');
  assert.deepEqual(app.installed, ['claude']);
  app.close();

  // The choice is kept, and it can be taken back.
  const next = new App();
  await next.open(null);
  assert.deepEqual(next.installed, ['claude']);
  await next.use('claude', false);
  await wait(500);
  const before = asked('claude').length;
  next.refreshAll();
  await next.lookAgain();
  await wait(300);
  assert.equal(asked('claude').length, before);
  assert.deepEqual(next.installed, []);
  await assert.rejects(next.use('constructor'), /Not found/);
  next.close();
});

test('every start of an AI program switches off its reports to its maker, for agents too', async () => {
  const folder = join(bin, 'copy');
  mkdirSync(folder);
  await programs.codex.signedIn();
  await programs.codex.allowance();
  await programs.codex.models();
  for (const inherit of [false, true]) for (const [id, program] of Object.entries(programs)) {
    const spec = { folder, project: folder, role: 'worker', prompt: 'Hello', instructions: 'Say hello.', tools: ['tell'], bridge: ['bridge.js'], key: id === 'nvidia' ? 'not-a-key' : null, inherit, raw() {}, ready: Promise.resolve() };
    await new Promise((done) => { program.start(spec, (event) => { if (event.type === 'exit') done(); }); });
  }
  for (const name of NAMES) {
    assert.ok(asked(name).length >= 2, `${name} was started for an agent`);
    for (const start of starts(name)) isQuiet(name, start);
  }
});
