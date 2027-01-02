import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const DEFAULTS = {
  lead: null, // program for the lead agent; null means the first one found
  workers: null, // programs for the workers, used in turn; null means the lead's program
  small: {}, // small models for a swarm, for example { "codex": "gpt-6-luna" }
  models: {}, // for example { "claude": "sonnet" }
  thinking: {}, // the page's choice: { lead: { service, model, effort }, workers: { claude: { model, effort } } }
  agents: 2, // workers that run at the same time
  minutesPerAgent: 20,
  minutesPerJob: 90,
  costLimit: 5, // US dollars, where the program reports a cost
  tokenLimit: 2_000_000, // for each job, where the program reports no cost and an API key pays, or can pay
  keys: {}, // where to find API keys: { "claude": "keychain" } or "env"; never the keys
  test: null, // test command; null means work it out from the project
  recent: {}, // projects opened before, with the time
  agent: {}, // the text of the agent file that the person has approved, as a hash
  browser: false, // let agents use a separate, empty browser; install it with "quantshell-praxis browser"
  screen: false, // let agents ask to use apps on your own screen; install it with "quantshell-praxis screen"
  notify: true, // a notice from the system when an agent needs you and you are not at the page
  approve: 'ask', // what Praxis approves for you: 'ask' nothing, 'safe' small steps, or 'good' also results that pass every rule
  services: {}, // AI services that the person chose to use, for example { "claude": true }; the others are asked nothing
  reads: [], // more folders that commands in the sandbox may read, for example ["~/datasets"]
  inherit: false, // let agents use your own settings, skills, hooks and connectors
};

const APPROVE = ['ask', 'safe', 'good'];
const LIMITS = { agents: [1, 6], minutesPerAgent: [1, 240], minutesPerJob: [1, 720], costLimit: [0.1, 1000], tokenLimit: [10_000, 1e9] };

export function stateRoot() {
  return process.env.QUANTSHELL_PRAXIS_HOME || join(homedir(), '.quantshell-praxis');
}

/** Before 0.8 this tool had another name. Its folder moves once, and the old name leads to the new place. */
export const OLD_ROOT = join(homedir(), '.quantshell-build');
export function moveOldFolder(from = OLD_ROOT, to = stateRoot()) {
  if (existsSync(to) || !lstatSync(from, { throwIfNoEntry: false })?.isDirectory()) return false;
  renameSync(from, to);
  symlinkSync(to, from);
  return true;
}

/** Everything about one project (runs, copies, notes) is kept here, outside the project. */
export function projectState(root) {
  const real = realpathSync(root);
  const id = `${basename(real).replace(/[^\w.-]/g, '_')}-${createHash('sha256').update(real).digest('hex').slice(0, 8)}`;
  const dir = join(stateRoot(), id);
  mkdirSync(join(dir, 'runs'), { recursive: true, mode: 0o700 });
  return dir;
}

function readJson(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}

/** Defaults, then ~/.quantshell-praxis/config.json, then the options given now. */
export function loadConfig(options = {}) {
  const given = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
  const config = { ...DEFAULTS, ...readJson(join(stateRoot(), 'config.json')), ...given };
  for (const [name, [min, max]] of Object.entries(LIMITS)) {
    const value = Number(config[name]);
    if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be from ${min} to ${max}`);
    config[name] = value;
  }
  if (!APPROVE.includes(config.approve)) throw new Error(`approve must be ${APPROVE.join(', ')}`);
  if (!Array.isArray(config.reads) || config.reads.some((path) => typeof path !== 'string' || !/^(~\/|\/)./.test(path))) throw new Error('reads must be a list of folders that start with / or ~/');
  config.agents = Math.round(config.agents);
  return config;
}

const MODEL = /^[a-z0-9][\w.:/@[\]-]{0,99}$/i;
/** Names of models by service, from the page: { claude: 'haiku' }. */
export function checkModels(value) {
  const list = Object.entries(value ?? {}).map(([id, name]) => [id, String(name ?? '').trim()]).filter(([id, name]) => /^[a-z]{1,20}$/.test(id) && name);
  if (list.some(([, name]) => !MODEL.test(name))) throw new Error('The name of the model is not right.');
  return Object.fromEntries(list);
}

/** Models and efforts that the page sent. They become arguments of the AI programs, so only plain names pass. */
export function checkThinking(value) {
  const one = (item) => {
    const model = String(item?.model ?? '').trim();
    const effort = String(item?.effort ?? '').trim();
    if (model && !MODEL.test(model)) throw new Error('The name of the model is not right.');
    if (effort && !/^[a-z]{1,12}$/.test(effort)) throw new Error('The effort is not right.');
    return { model: model || null, effort: effort || null };
  };
  const lead = value?.lead?.service ? { service: String(value.lead.service), ...one(value.lead) } : null;
  return { lead, workers: Object.fromEntries(Object.entries(value?.workers ?? {}).filter(([id]) => /^[a-z]{1,20}$/.test(id)).map(([id, item]) => [id, one(item)])) };
}

/** Change one setting in the file, or a part of a group of settings, and keep the others. */
export function saveSetting(group, changes) {
  const file = join(stateRoot(), 'config.json');
  const settings = readJson(file);
  settings[group] = changes && typeof changes === 'object' ? { ...settings[group], ...changes } : changes;
  mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.new`, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** Whether the person chose this service: on the page, with a key of their own, or by its name in the settings or a command. */
export function isChosen(id, config) {
  if (config.services[id] === false) return false;
  return config.services[id] === true || Boolean(config.keys[id]) || config.lead === id || Boolean(config.workers?.includes(id));
}

/** The command that tests this project, or null. */
export function findTestCommand(root) {
  const has = (name) => existsSync(join(root, name));
  if (has('package.json')) {
    let script;
    try { script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts?.test; } catch { /* not readable */ }
    if (script && !script.includes('no test specified')) {
      if (has('pnpm-lock.yaml')) return 'pnpm test';
      if (has('yarn.lock')) return 'yarn test';
      if (has('bun.lock') || has('bun.lockb')) return 'bun run test';
      return 'npm test';
    }
  }
  if (has('Cargo.toml')) return 'cargo test';
  if (has('go.mod')) return 'go test ./...';
  if (has('Package.swift')) return 'swift test';
  if (has('pytest.ini') || has('conftest.py') || (has('pyproject.toml') && has('tests'))) return 'python3 -m pytest';
  if (has('Makefile') && /^test:/m.test(readFileSync(join(root, 'Makefile'), 'utf8'))) return 'make test';
  return null;
}
