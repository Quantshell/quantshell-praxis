import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { stateRoot } from '../config.js';
import { PRIVATE, reads, readsEnv } from '../reads.js';
import { killGroup } from '../sandbox.js';
import { oneLine } from '../text.js';
import { ask, findProgram } from './find.js';
import { quiet } from './quiet.js';

// Runs the unmodified `claude` program that the person has installed and signed in to.
// This tool never reads, stores or passes on the sign-in.

const READ = ['Read', 'Glob', 'Grep'];
const WORK = [...READ, 'Edit', 'Write', 'NotebookEdit', 'Bash', 'BashOutput', 'KillShell', 'WebSearch', 'WebFetch', 'Skill'];
const ASK_FIRST = ['rm', 'rmdir', 'unlink', 'shred', 'git push', 'git clean', 'git reset', 'git rm', 'git checkout', 'git restore', 'git worktree', 'git config', 'git remote', 'gh', 'sudo', 'npm publish', 'security', 'secret-tool'];

const SECRETS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENAI_API_KEY'];

/** Settings for one agent: a sandbox for commands, and rules for what must ask. */
export function settings(spec) {
  const may = reads({ project: spec.project, more: spec.reads });
  const own = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  return {
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: true, // commands inside the sandbox run; the rest ask
      credentials: { envVars: SECRETS.map((name) => ({ name, mode: 'deny' })) }, // commands do not see the keys
      filesystem: { denyWrite: [join(spec.project, '.git')], denyRead: may.closed, allowRead: [...may.open, spec.folder, join(own, 'shell-snapshots')] }, // Claude starts each command from its snapshot of the shell
    },
    permissions: {
      ask: ASK_FIRST.flatMap((command) => [`Bash(${command})`, `Bash(${command} *)`]),
      deny: [...PRIVATE.filter((name) => !name.startsWith('.claude')).flatMap((name) => [`Read(~/${name})`, `Read(~/${name}/**)`]), `Read(/${join(stateRoot(), 'open.json')})`], // the last one is the address of the page, with its secret
    },
  };
}

export function args(spec) {
  const list = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--append-system-prompt', spec.instructions,
    '--permission-mode', spec.readOnly ? 'manual' : 'acceptEdits',
    '--permission-prompt-tool', 'mcp__quantshell__approve',
    '--allowedTools', spec.tools.map((name) => `mcp__quantshell__${name}`).join(','),
    '--mcp-config', JSON.stringify({ mcpServers: { quantshell: { type: 'stdio', command: process.execPath, args: spec.bridge } } }),
    '--settings', JSON.stringify(settings(spec)),
    '--tools', (spec.readOnly ? READ : WORK).join(','),
  ];
  // Without `inherit`, the person's own hooks, connectors and looser rules stay out.
  if (!spec.inherit) list.push('--setting-sources', '', '--strict-mcp-config');
  if (spec.model) list.push('--model', spec.model);
  if (spec.effort) list.push('--effort', spec.effort);
  if (spec.costLeft) list.push('--max-budget-usd', spec.costLeft.toFixed(2));
  if (spec.resume) list.push('--resume', spec.resume);
  return list;
}

const ACTIONS = {
  Read: ['Reading', 'file_path'], Glob: ['Finding files', 'pattern'], Grep: ['Searching for', 'pattern'],
  Edit: ['Editing', 'file_path'], Write: ['Writing', 'file_path'], NotebookEdit: ['Editing', 'notebook_path'],
  Bash: ['Running', 'command'], WebSearch: ['Searching the web for', 'query'], WebFetch: ['Opening', 'url'], Skill: ['Using skill', 'skill'],
};

/** Turn one line of the program's output into events. Exported for the tests. */
export function reader(spec, emit) {
  const seen = new Map();
  return (message) => {
    if (message.type === 'system' && message.subtype === 'init') {
      emit({ type: 'session', id: message.session_id, model: message.model });
      const server = message.mcp_servers?.find((item) => item.name === 'quantshell');
      if (server?.status === 'failed') emit({ type: 'note', text: 'The Quantshell tools did not start.' });
    } else if (message.type === 'assistant' && message.message) {
      const { id, usage, content = [] } = message.message;
      if (usage) {
        // One reply can arrive in several lines that repeat its usage, so count each reply once.
        seen.set(id, (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0));
        emit({ type: 'usage', tokens: [...seen.values()].reduce((sum, count) => sum + count, 0) });
      }
      for (const part of content) {
        if (part.type === 'text' && part.text.trim()) emit({ type: 'text', text: part.text });
        if (part.type === 'tool_use' && !part.name.startsWith('mcp__quantshell__')) {
          const [verb, field] = ACTIONS[part.name] ?? [`Using ${part.name}`];
          const target = String(part.input?.[field] ?? '').replace(`${spec.folder}/`, '');
          emit({ type: 'action', text: oneLine(`${verb} ${target}`) });
        }
      }
    } else if (message.type === 'rate_limit_event') {
      emit({ type: 'limit', status: message.rate_limit_info?.status, resetsAt: message.rate_limit_info?.resetsAt });
    } else if (message.type === 'result') {
      if (typeof message.total_cost_usd === 'number') emit({ type: 'cost', cost: message.total_cost_usd });
      const failed = message.is_error || (message.subtype && message.subtype !== 'success');
      emit({ type: 'idle', error: failed ? oneLine(message.result || message.errors?.join(' ') || message.subtype, 400) : null });
    }
  };
}

const say = (text) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;

export const claude = {
  // Short names that the program itself takes. Each one means the newest model of that kind.
  models: async () => ['fable', 'opus', 'sonnet', 'haiku'].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) })),
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  small: 'haiku',
  id: 'claude',
  name: 'Claude',
  signIn: 'Install Claude Code, then run "claude auth login".',
  find: () => findProgram('claude'),

  start(spec, emit) {
    const child = spawn('claude', args(spec), {
      cwd: spec.folder, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...quiet('claude'), ...readsEnv(), ...(spec.key ? { ANTHROPIC_API_KEY: spec.key } : {}),
        MCP_TOOL_TIMEOUT: '7200000', // a person can take long to answer
      },
    });
    const read = reader(spec, emit);
    let errors = '';
    createInterface({ input: child.stdout }).on('line', (line) => {
      spec.raw(line);
      let message;
      try { message = JSON.parse(line); } catch { return; }
      read(message);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { errors = (errors + chunk).slice(-4000); spec.raw(chunk); });
    child.stdin.on('error', () => {});
    child.on('error', (error) => emit({ type: 'exit', error: error.message }));
    child.on('close', (code) => emit({ type: 'exit', error: code ? oneLine(errors, 400) || `claude ended with code ${code}` : null }));
    child.stdin.write(say(spec.prompt));
    return {
      send: (text) => child.stdin.writable && child.stdin.write(say(text)),
      end: () => child.stdin.end(),
      stop: () => killGroup(child),
    };
  },

  async signedIn() {
    const answer = await ask('claude', ['auth', 'status', '--json']);
    return answer && /"loggedIn":\s*true/.test(answer.text) ? true : answer && /"loggedIn":\s*false/.test(answer.text) ? false : null;
  },

  /** Claude's own /usage report. It answers without using a model. */
  allowance() {
    return new Promise((resolve) => {
      const child = spawn('claude', ['-p', '/usage', '--output-format', 'stream-json', '--verbose', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence'],
        { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: quiet('claude') });
      const timer = setTimeout(() => killGroup(child), 30_000);
      let report = null;
      createInterface({ input: child.stdout }).on('line', (line) => {
        try { report = JSON.parse(line).usage_report ?? report; } catch { /* not a message */ }
      });
      child.on('error', () => resolve(null));
      child.on('close', () => { clearTimeout(timer); resolve(readAllowance(report)); });
    });
  },
};

const ROWS = { five_hour: '5 hours', session: '5 hours', seven_day: 'Week', weekly: 'Week' };

export function readAllowance(report) {
  const limits = report?.rate_limits?.limits;
  if (!Array.isArray(limits) || !limits.length) return null;
  return limits.filter((row) => typeof row.percent === 'number').map((row) => {
    const scope = row.scope?.model?.display_name ?? row.scope?.surface?.display_name;
    const name = ROWS[row.group] ?? ROWS[row.kind] ?? oneLine(row.group ?? row.kind, 30).replace(/_/g, ' ');
    return { name: scope ? `${name}, ${oneLine(scope, 30)}` : name, used: row.percent, resetsAt: row.resets_at ? Date.parse(row.resets_at) : null };
  });
}
