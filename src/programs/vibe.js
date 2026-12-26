import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { stateRoot } from '../config.js';
import { startAcp } from './acp.js';
import { findProgram } from './find.js';

// Runs the unmodified Mistral Vibe program: with the person's Mistral account, or with
// NVIDIA's models, for which Vibe is only the program and Mistral gets nothing.

const SHELLS = ['bash', 'git_bash', 'powershell'];
const PATIENCE = 90_000; // Vibe ends a tool call after two minutes, and a person can take longer than that
const NVIDIA = { url: 'https://integrate.api.nvidia.com/v1', model: 'z-ai/glm-5.3-flash' };

/** Vibe remembers a connector's tools by its name, so each set of tools gets its own name. */
const serverName = (spec) => `quantshell_${createHash('sha256').update(JSON.stringify(spec.tools)).digest('hex').slice(0, 6)}`;

function settings(spec) {
  const off = [...SHELLS.flatMap((name) => [name, `${name}_*`]), 'cron', 'task', ...(spec.readOnly ? ['edit', 'write_file'] : [])];
  return {
    VIBE_ENABLE_AUTO_UPDATE: 'false', VIBE_ENABLE_UPDATE_CHECKS: 'false', VIBE_ENABLE_NOTIFICATIONS: 'false',
    VIBE_DEFAULT_APPROVAL_POLICY: spec.readOnly ? 'ask' : 'accept-edits',
    VIBE_OUTSIDE_WORKDIR: 'deny', VIBE_ENABLE_SUBAGENTS: 'false', VIBE_ENABLE_BACKGROUND_PROCESSES: 'false',
    VIBE_ENABLE_CONNECTORS: String(Boolean(spec.inherit)),
    VIBE_DISABLED_TOOLS: JSON.stringify(off),
    VIBE_TOOLS: JSON.stringify(Object.fromEntries(SHELLS.map((name) => [name, { permission: 'never' }]))),
    // Here and not in the session, because only this place takes a longer time limit: a person can take long to answer.
    VIBE_MCP_SERVERS: JSON.stringify([{ name: serverName(spec), transport: 'stdio', command: process.execPath, args: spec.bridge, tool_timeout_sec: 7200, startup_timeout_sec: 30 }]),
  };
}

const start = (more) => (spec, emit) => {
  const { MISTRAL_API_KEY: _, NVIDIA_API_KEY: __, ...env } = process.env;
  return startAcp({
    command: 'vibe-acp', args: [],
    env: { ...env, ...settings(spec), ...more(spec) },
    first: `<instructions>\n${spec.instructions}\nYour bash tool is off. Use run_command from the quantshell tools.\n</instructions>\n\n${spec.prompt}`,
  }, spec, emit);
};

export const mistral = {
  id: 'mistral',
  name: 'Mistral',
  signIn: 'Install Mistral Vibe, then run "vibe" once and sign in.',
  find: () => findProgram('vibe-acp'),
  start: start((spec) => ({ ...(spec.key ? { MISTRAL_API_KEY: spec.key } : {}), ...(spec.model ? { VIBE_ACTIVE_MODEL: spec.model } : {}) })),
  // Mistral documents usage figures only for Enterprise administrators.
  allowance: null,
  patience: PATIENCE,
};

export const nvidia = {
  id: 'nvidia',
  name: 'NVIDIA',
  signIn: 'Install Mistral Vibe, which runs the models, and save a key from build.nvidia.com.',
  keyOnly: true,
  small: NVIDIA.model,
  caution: 'NVIDIA gives these models for trials, not for production. It can keep what agents send and use it to improve its products. Do not use it on private or confidential code.',
  find: () => findProgram('vibe-acp'),
  start: start((spec) => ({
    VIBE_HOME: join(stateRoot(), 'vibe-nvidia'), // apart from the person's own Vibe settings and sign-in
    VIBE_ENABLE_TELEMETRY: 'false',
    NVIDIA_API_KEY: spec.key,
    VIBE_PROVIDERS: JSON.stringify([{ name: 'nvidia', api_base: process.env.NVIDIA_BASE_URL || NVIDIA.url, api_key_env_var: 'NVIDIA_API_KEY', backend: 'generic' }]),
    VIBE_MODELS: JSON.stringify({ nvidia: { name: spec.model || NVIDIA.model, provider: 'nvidia', alias: 'nvidia' } }),
    VIBE_ACTIVE_MODEL: 'nvidia',
  })),
  allowance: null,
  patience: PATIENCE,
};
