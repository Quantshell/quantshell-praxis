import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stateRoot } from '../config.js';
import { startAcp } from './acp.js';
import { findProgram } from './find.js';
import { NAME } from '../../web/name.js';

// Runs the unmodified `grok` program (Grok Build) that the person has installed and signed in to.

const READ = ['read_file', 'list_dir', 'grep', 'web_search', 'search_tool', 'use_tool'];
const WORK = [...READ, 'search_replace', 'write', 'todo_write'];

/** An agent file for Grok: which of its tools are on, and what this agent must know. */
function profile(spec) {
  const folder = join(stateRoot(), 'grok');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `${spec.role}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.md`);
  writeFileSync(file, `---\nname: quantshell-${spec.role}\ndescription: An agent of ${NAME}\ntools: ${(spec.readOnly ? READ : WORK).join(', ')}\n---\n${spec.instructions}\n`, { mode: 0o600 });
  return file;
}

// Off: settings and connectors of other programs, and features that work outside this job.
const OFF = Object.fromEntries([
  ...['CLAUDE', 'CURSOR'].flatMap((name) => ['SKILLS', 'RULES', 'AGENTS', 'MCPS', 'HOOKS'].map((part) => `GROK_${name}_${part}_ENABLED`)),
  'GROK_SUBAGENTS', 'GROK_MEMORY', 'GROK_GOAL',
].map((name) => [name, '0']));

export const grok = {
  id: 'grok',
  name: 'Grok',
  signIn: 'Install Grok Build, then run "grok" once and sign in.',
  efforts: ['low', 'medium', 'high'], // for its reasoning models
  // Another program is also called grok, so look at the way that it says its version.
  find: () => findProgram('grok', /^grok \d/),

  start(spec, emit) {
    const { XAI_API_KEY: _, ...env } = process.env; // use the signed-in account unless a key was chosen
    const file = profile(spec);
    return startAcp({
      command: 'grok',
      args: [
        '--no-auto-update', '--sandbox', 'workspace', '--permission-mode', 'default',
        'agent', '--no-leader', '--agent-profile', file, ...(spec.model ? ['--model', spec.model] : []), ...(spec.effort ? ['--reasoning-effort', spec.effort] : []), 'stdio',
      ],
      env: { ...env, ...(spec.inherit ? {} : OFF), GROK_DISABLE_AUTOUPDATER: '1', ...(spec.key ? { XAI_API_KEY: spec.key } : {}) },
      sign: spec.key ? 'xai.api_key' : 'cached_token',
      servers: [{ name: 'quantshell', command: process.execPath, args: spec.bridge, env: [] }],
      tokens: ({ _meta }) => (_meta?.usage ? _meta.usage.totalTokens - (_meta.usage.cachedReadTokens ?? 0) : 0),
    }, spec, (event) => {
      if (event.type === 'exit') rmSync(file, { force: true });
      emit(event);
    });
  },

  // Grok shows usage on its own screen (/usage). It documents no way for a program to read it.
  allowance: null,
};
