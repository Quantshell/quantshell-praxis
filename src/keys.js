// A person's own API keys, for people who pay by use and not with a subscription.
// A key stays in the system's keychain or in the environment. This tool gives it
// only to the program that needs it, and never writes it to a file, a log or the page.
// The settings file records only where to look: { "keys": { "claude": "keychain" } }.

import { execFile, spawn } from 'node:child_process';
import { loadConfig, saveSetting } from './config.js';
import { NAME } from '../web/name.js';

export const VARIABLES = { claude: 'ANTHROPIC_API_KEY', codex: 'OPENAI_API_KEY', grok: 'XAI_API_KEY', mistral: 'MISTRAL_API_KEY', nvidia: 'NVIDIA_API_KEY' };
const SERVICE = 'quantshell-praxis';
const OLD = 'quantshell-build'; // keys saved before this tool had its present name
const MAC = process.platform === 'darwin';
const HELP = MAC ? '' : ' Install secret-tool (package libsecret-tools), or use the environment with --env.';

// Both system tools ask for the key themselves, so it is never in a command line.
const save = (id) => (MAC
  ? ['security', ['add-generic-password', '-U', '-s', SERVICE, '-a', id, '-l', `${NAME}, ${id}`, '-w']]
  : ['secret-tool', ['store', `--label=${NAME}, ${id}`, 'service', SERVICE, 'account', id]]);
const read = (id, service = SERVICE) => (MAC
  ? ['security', ['find-generic-password', '-s', service, '-a', id, '-w']]
  : ['secret-tool', ['lookup', 'service', service, 'account', id]]);
const remove = (id, service = SERVICE) => (MAC
  ? ['security', ['delete-generic-password', '-s', service, '-a', id]]
  : ['secret-tool', ['clear', 'service', service, 'account', id]]);

const output = ([command, args]) => new Promise((resolve) => {
  execFile(command, args, { timeout: 120_000 }, (error, stdout) => resolve(error ? null : stdout.trim()));
});

/** Where the key for a program comes from: 'keychain', 'env', or null for a signed-in account. */
export function keySource(id, config = loadConfig()) {
  if (config.keys[id]) return config.keys[id];
  // Claude Code itself uses this variable before an account, so say so and count the cost.
  return id === 'claude' && process.env[VARIABLES.claude] ? 'env' : null;
}

export async function readKey(id, config) {
  const source = keySource(id, config);
  if (!source) return null;
  const key = source === 'env' ? process.env[VARIABLES[id]] : await output(read(id)) || await output(read(id, OLD));
  if (!key) throw new Error(source === 'env' ? `${VARIABLES[id]} is not set in this terminal.` : `The ${id} key is not in the keychain. Save it with: quantshell-praxis key ${id}`);
  return key;
}

export async function saveKey(id, { env = false } = {}) {
  check(id);
  if (env) {
    if (!process.env[VARIABLES[id]]) throw new Error(`${VARIABLES[id]} is not set in this terminal.`);
  } else {
    const [command, args] = save(id);
    const code = await new Promise((resolve) => { spawn(command, args, { stdio: 'inherit' }).on('error', () => resolve(-1)).on('close', resolve); });
    if (code !== 0 || !await output(read(id))) throw new Error(`The key was not saved in the keychain.${HELP}`);
  }
  saveSetting('keys', { [id]: env ? 'env' : 'keychain' });
}

export async function removeKey(id) {
  check(id);
  if (loadConfig().keys[id] === 'keychain') { await output(remove(id)); await output(remove(id, OLD)); }
  saveSetting('keys', { [id]: undefined });
}

function check(id) {
  if (!VARIABLES[id]) throw new Error(`Name a service: ${Object.keys(VARIABLES).join(', ')}.`);
}
