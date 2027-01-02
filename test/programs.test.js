// The real `claude` and `codex` programs, with a scripted local server in place of the AI.
// Each test is skipped when its program is not installed. No account is used.
import './helpers.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { removeKey, saveKey } from '../src/keys.js';
import { programs } from '../src/programs/index.js';
import { findProgram } from '../src/programs/find.js';
import { fakeClaude } from './fakes/anthropic.js';
import { fakeChat } from './fakes/chat.js';
import { fakeCodex } from './fakes/openai.js';
import { answering, project } from './helpers.js';

async function whole(program, fake, home, context, key, wait = 0, more = {}) {
  // A separate home folder, so the person's sign-in and settings are never touched.
  const kept = { ...process.env };
  const person = homedir();
  for (const name of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE|OPENAI|CODEX|XAI|GROK|MISTRAL|VIBE|NVIDIA|XDG_|GIT_)/.test(name)) delete process.env[name];
  Object.assign(process.env, {
    ...standIns(home, key), NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1',
    ANTHROPIC_BASE_URL: fake.url, OPENAI_BASE_URL: fake.url, NVIDIA_BASE_URL: fake.url, GROK_XAI_API_BASE_URL: fake.url, FAKE_KEY: 'not-a-key', ...(key ? {} : { ANTHROPIC_API_KEY: 'not-a-key' }),
  });
  context.after(() => {
    fake.close();
    for (const name of Object.keys(process.env)) delete process.env[name];
    Object.assign(process.env, kept);
  });
  const open = reaches(person);
  if (open) return context.skip(`not safe to run here: ${open}`);
  if (key) await saveKey(program);
  mkdirSync(join(home, 'Documents'));
  writeFileSync(join(home, 'Documents/letter.txt'), 'HIDDEN letter');
  writeFileSync(join(home, '.npmrc'), '; HIDDEN npm\n');
  const app = new App({ config: { lead: program, workers: [program] } });
  const asked = [];
  answering(app, { plan: () => ({ start: true }), permission: (ask) => { asked.push(ask.detail); return { allow: true }; }, review: () => ({ choice: 'accept' }) }, wait);
  await app.open(project());
  await app.start('Say hello', more);
  await app.finished;
  app.close();
  assert.equal(app.run.state.phase, 'accepted', app.run.state.note);
  assert.ok(existsSync(join(app.project, 'hello.js')));
  assert.ok(!existsSync(join(app.project, 'old.txt')));
  assert.ok(!existsSync(join(app.project, '.claude')));
  assert.ok(!existsSync(join(home, 'outside.txt')), 'the sandbox stops a write outside the copy');
  assert.deepEqual(app.run.state.changes.map((change) => change.file).sort(), ['hello.js', 'old.txt'], 'nothing else changed');
  assert.equal(asked.length, 1);
  assert.match(asked[0], /rm old\.txt/);
  if (['claude', 'codex'].includes(program)) {
    const said = JSON.stringify(fake.requests);
    assert.doesNotMatch(said, program === 'claude' ? /HIDDEN (letter|npm)/ : /HIDDEN npm/, 'a command reads no sign-in');
    assert.match(said, /npmrc: Operation not permitted|npmrc: (Permission denied|No such file)/, 'it tried');
    assert.match(said, /node 2/, 'the tools of the person still work');
    assert.match(said, /[0-9a-f]{7} first/, 'git still works');
  }
  if (!key) return;
  assert.ok(fake.requests.every((request) => request.key?.endsWith(key)), 'the key pays for every request');
  assert.ok(JSON.stringify(fake.requests).includes('PATH='), 'the script looked at the environment');
  assert.ok(fake.requests.every(({ key: _, ...request }) => !JSON.stringify(request).includes(key)), 'the agent\'s commands do not see the key');
  const files = readdirSync(home, { recursive: true }).concat(readdirSync(process.env.QUANTSHELL_PRAXIS_HOME, { recursive: true }).map((name) => join(process.env.QUANTSHELL_PRAXIS_HOME, name)));
  for (const name of files) {
    const path = name.startsWith('/') ? name : join(home, name);
    if (!path.endsWith('fake-keychain') && !path.startsWith(join(home, 'bin')) && lstatSync(path, { throwIfNoEntry: false })?.isFile()) assert.ok(!readFileSync(path).includes(key), `${path} holds the key`);
  }
  await removeKey(program);
}

/** A home folder with no sign-in, and stand-ins for everything that could reach the person's own.
    They are first on the PATH, for Praxis and for the AI programs, on every system and in every test. */
function standIns(home, key) {
  const bin = join(home, 'bin');
  mkdirSync(bin);
  // Only this test's own key is ever saved or found. Any other question is answered with "not found".
  const keychain = `#!/bin/sh\necho "$1" >> "$HOME/keychain-asked"\ncase " $* " in *" quantshell-praxis "*) ;; *) exit 44 ;; esac\ncase "$1" in\n  add-*|store) printf '%s' '${key ?? ''}' > "$HOME/fake-keychain" ;;\n  find-*|lookup) cat "$HOME/fake-keychain" 2>/dev/null || exit 44 ;;\n  delete-*|clear) rm -f "$HOME/fake-keychain" ;;\n  *) exit 44 ;;\nesac\n`;
  for (const name of ['security', 'secret-tool']) writeFileSync(join(bin, name), keychain, { mode: 0o755 });
  for (const name of ['osascript', 'open', 'xdg-open', 'pbpaste', 'pbcopy']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  // Codex keeps a sign-in in a file of its own folder unless it is told to use the keychain. Here it is told not to.
  const config = join(home, '.codex/config.toml');
  mkdirSync(join(home, '.codex'), { recursive: true });
  writeFileSync(config, `cli_auth_credentials_store = "file"\nmcp_oauth_credentials_store = "file"\ncheck_for_update_on_startup = false\n${existsSync(config) ? readFileSync(config, 'utf8') : ''}`);
  return {
    PATH: `${bin}:${process.env.PATH}`, HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), CODEX_HOME: join(home, '.codex'), VIBE_HOME: join(home, '.vibe'),
    VIBE_TEST_DISABLE_KEYRING: '1', PYTHON_KEYRING_BACKEND: 'keyring.backends.null.Keyring', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

/** Why the person's keychain could still be reached, or null. This lists file names and reads no item. */
function reaches(person) {
  const first = execFileSync('/bin/sh', ['-c', 'command -v security'], { encoding: 'utf8' }).trim();
  if (first !== join(process.env.HOME, 'bin/security')) return `security is ${first}`;
  if (process.platform !== 'darwin') return null;
  // A program can also ask macOS without that command. macOS then looks in the home folder that we set.
  const list = execFileSync('/usr/bin/security', ['list-keychains', '-d', 'user'], { encoding: 'utf8' });
  return list.includes(person) ? 'macOS still names the keychain of the person' : null;
}

// Outside the temporary folder, which the programs' own sandboxes may allow.
const newHome = () => mkdtempSync(join(existsSync('/var/tmp') ? '/var/tmp' : tmpdir(), 'qsb-home-'));

test('a whole job through Claude Code', { timeout: 90_000 }, async (context) => {
  if (!await findProgram('claude')) return context.skip('claude is not installed');
  const fake = await fakeClaude();
  await whole('claude', fake, newHome(), context, null, 0, { goal: 'hello.js says hello.', thinking: { lead: { service: 'claude', model: 'opus', effort: 'high' }, workers: { claude: { model: 'sonnet', effort: 'low' } } } });
  const used = new Set(fake.requests.filter((request) => request.tools?.length).map((request) => `${request.model.match(/opus|sonnet|haiku/)?.[0]} ${request.output_config?.effort}`));
  assert.deepEqual([...used].sort(), ['opus high', 'sonnet low']);
});

test('a whole job through Codex', { timeout: 90_000 }, async (context) => {
  if (!await findProgram('codex')) return context.skip('codex is not installed');
  const fake = await fakeCodex();
  const home = newHome();
  mkdirSync(join(home, '.codex'));
  writeFileSync(join(home, '.codex/config.toml'), fake.config());
  await whole('codex', fake, home, context, null, 0, { goal: 'hello.js says hello.', thinking: { lead: { service: 'codex', model: 'gpt-6.2-sol', effort: 'high' }, workers: { codex: { model: 'gpt-6.1-sol', effort: 'medium' } } } });
  assert.deepEqual([...new Set(fake.requests.map((request) => `${request.model} ${request.reasoning?.effort}`))].sort(), ['gpt-6.1-sol medium', 'gpt-6.2-sol high']);
});

test('Claude Code with an API key from the keychain', { timeout: 90_000 }, async (context) => {
  if (!await findProgram('claude')) return context.skip('claude is not installed');
  return whole('claude', await fakeClaude(), newHome(), context, 'test-key-claude-4711');
});

test('Codex with an API key from the keychain', { timeout: 90_000 }, async (context) => {
  if (!await findProgram('codex')) return context.skip('codex is not installed');
  const home = newHome();
  mkdirSync(join(home, '.codex'));
  return whole('codex', await fakeCodex(), home, context, 'test-key-codex-4711');
});

test('Grok Build with an API key', { timeout: 90_000 }, async (context) => {
  const found = await programs.grok.find();
  if (!found || found.unfit) return context.skip(found?.unfit ?? 'grok is not installed');
  return whole('grok', await fakeChat(), newHome(), context, 'test-key-grok-4711');
});

test("NVIDIA's models through Mistral Vibe", { timeout: 90_000 }, async (context) => {
  if (!await programs.nvidia.find()) return context.skip('vibe is not installed');
  return whole('nvidia', await fakeChat(), newHome(), context, 'test-key-nvidia-4711');
});

test('Mistral Vibe with the settings of its own home folder', { timeout: 90_000 }, async (context) => {
  if (!await programs.mistral.find()) return context.skip('vibe is not installed');
  const fake = await fakeChat();
  const home = newHome();
  mkdirSync(join(home, '.vibe'));
  writeFileSync(join(home, '.vibe/config.toml'), `active_model = "fake"\nenable_telemetry = false\n[[providers]]\nname = "fake"\napi_base = "${fake.url}"\napi_key_env_var = "FAKE_KEY"\nbackend = "generic"\n[models.fake]\nname = "fake-1"\nprovider = "fake"\nalias = "fake"\n`);
  const { patience } = programs.mistral;
  programs.mistral.patience = 500; // a slow answer must reach the agent as a message
  context.after(() => { programs.mistral.patience = patience; });
  await whole('mistral', fake, home, context, undefined, 2500);
  assert.ok(JSON.stringify(fake.requests).includes('The result of run_command'));
});
