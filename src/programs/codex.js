import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { reads, readsEnv } from '../reads.js';
import { killGroup } from '../sandbox.js';
import { oneLine, plain } from '../text.js';
import { ask, findProgram } from './find.js';
import { QUIET_CODEX } from './quiet.js';
import { NAME } from '../../web/name.js';
import { VERSION } from '../version.js';

// Runs the unmodified `codex` program that the person has installed and signed in to,
// through its app server (JSON messages on standard input and output).

// Codex features that reach the person's account, desktop or other agents.
const OFF = ['apps', 'plugins', 'multi_agent', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'image_generation', 'hooks', 'goals'];

// With an API key, Codex talks to the API directly. Its own sign-in file is not changed.
const KEY = 'QUANTSHELL_OPENAI_API_KEY';
const withKey = () => ({
  model_provider: 'quantshell_openai',
  model_providers: { quantshell_openai: { name: 'OpenAI API', base_url: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', env_key: KEY, wire_api: 'responses', requires_openai_auth: false } },
});

function server(raw = () => {}, key = null) {
  const child = spawn('codex', ['app-server', ...QUIET_CODEX, ...OFF.flatMap((name) => ['--disable', name])], {
    detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PATH: readsEnv().PATH, ...(key ? { [KEY]: key } : {}) },
  });
  const waiting = new Map();
  const self = { child, errors: '', onNotice: () => {}, onRequest: async () => null, onClose: () => {} };
  let next = 1;
  const write = (message) => child.stdin.writable && child.stdin.write(`${JSON.stringify(message)}\n`);
  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', (chunk) => { self.errors = (self.errors + chunk).slice(-4000); raw(chunk); });
  createInterface({ input: child.stdout }).on('line', async (line) => {
    raw(line);
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.method && message.id !== undefined) {
      const result = await self.onRequest(message.method, message.params);
      write(result ? { id: message.id, result } : { id: message.id, error: { code: -32601, message: 'Not supported' } });
    } else if (message.method) {
      self.onNotice(message.method, message.params);
    } else {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) call?.reject(new Error(message.error.message));
      else call?.resolve(message.result);
    }
  });
  const closed = (error) => {
    for (const call of waiting.values()) call.reject(new Error(error || 'codex ended'));
    waiting.clear();
    self.onClose(error);
  };
  child.on('error', (error) => closed(error.message));
  child.on('close', (code) => closed(code ? oneLine(self.errors, 400) || `codex ended with code ${code}` : null));
  self.call = (method, params) => new Promise((resolve, reject) => {
    waiting.set(next, { resolve, reject });
    write({ id: next++, method, params });
  });
  self.open = async () => {
    await self.call('initialize', { clientInfo: { name: 'quantshell_praxis', title: NAME, version: VERSION }, capabilities: { experimentalApi: true } });
    write({ method: 'initialized' });
  };
  return self;
}

/** Turn the app server's notices into events. Exported for the tests. */
export function reader(spec, emit) {
  return (method, params) => {
    if (method === 'item/started') {
      const { item } = params;
      if (item.type === 'commandExecution') emit({ type: 'action', text: oneLine(`Running ${bare(item.command)}`) });
      if (item.type === 'webSearch') emit({ type: 'action', text: oneLine(`Searching the web for ${item.query ?? ''}`) });
      if (item.type === 'fileChange') {
        emit({ type: 'action', text: oneLine(`Editing ${item.changes.map((change) => change.path.replace(`${spec.folder}/`, '')).join(', ')}`) });
      }
    } else if (method === 'item/completed' && params.item.type === 'agentMessage' && params.item.text.trim()) {
      emit({ type: 'text', text: params.item.text });
    } else if (method === 'thread/tokenUsage/updated') {
      const { total } = params.tokenUsage;
      emit({ type: 'usage', tokens: total.totalTokens - total.cachedInputTokens });
    } else if (method === 'error' && !params.willRetry) {
      emit({ type: 'note', text: oneLine(params.error.message, 400) });
    } else if (method === 'turn/completed') {
      const { status, error } = params.turn;
      emit({ type: 'idle', error: status === 'completed' ? null : oneLine(error?.message ?? `codex stopped: ${status}`, 400) });
    }
  };
}

/**
 * Codex calls this a permission profile, and it is new. Only the places for sign-ins are closed here, and not
 * the whole home folder: Codex keeps a closed folder closed even for a command that the person allowed.
 */
const PROFILE = 'praxis';
function profile(spec) {
  const { secret } = reads({ project: spec.project, more: spec.reads });
  return {
    default_permissions: PROFILE,
    permissions: { [PROFILE]: { extends: spec.readOnly ? ':read-only' : ':workspace', filesystem: Object.fromEntries(secret.map((path) => [path, 'deny'])) } },
  };
}

/** Codex wraps each command in the person's shell. Show only the command. */
const bare = (command) => String(command ?? '').match(/^\S+ -lc (['"])([\s\S]*)\1$/)?.[2] ?? command;

const input = (text) => [{ type: 'text', text, text_elements: [] }];

export const codex = {
  small: 'gpt-6-luna',
  id: 'codex',
  name: 'Codex',
  signIn: 'Install Codex, then run "codex login".',
  find: () => findProgram('codex'),

  start(spec, emit) {
    const app = server(spec.raw, spec.key);
    const read = reader(spec, emit);
    let thread;
    let turn;
    app.onNotice = (method, params) => {
      if (method === 'turn/started') turn = params.turn.id;
      if (method === 'turn/completed') turn = null;
      read(method, params);
    };
    app.onClose = (error) => emit({ type: 'exit', error });
    app.onRequest = async (method, params) => {
      if (method === 'item/commandExecution/requestApproval') {
        const network = params.networkApprovalContext;
        const allowed = await spec.ask({
          title: network ? 'Let a command use the network' : 'Run a command outside the sandbox',
          detail: plain([params.command, network && `Host: ${network.host}`].filter(Boolean).join('\n')),
          reason: plain(params.reason),
        });
        return { decision: allowed ? 'accept' : 'decline' };
      }
      if (method === 'item/fileChange/requestApproval') {
        const allowed = await spec.ask({ title: 'Change files outside its copy', detail: plain(params.grantRoot ?? 'The program did not say which files.'), reason: plain(params.reason) });
        return { decision: allowed ? 'accept' : 'decline' };
      }
      if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
      return null;
    };
    const begin = async () => {
      await app.open();
      const servers = { quantshell: { command: process.execPath, args: spec.bridge, default_tools_approval_mode: 'approve', tool_timeout_sec: 7200, required: true } };
      if (!spec.inherit) {
        // Leave out the connectors in the person's own Codex settings.
        const { config } = await app.call('config/read', { includeLayers: false });
        for (const name of Object.keys(config.mcp_servers ?? {})) servers[name] = { ...config.mcp_servers[name], enabled: false };
      }
      const options = {
        cwd: spec.folder, model: spec.model ?? null, developerInstructions: spec.instructions,
        approvalPolicy: 'on-request', approvalsReviewer: 'user',
        modelProvider: spec.key ? 'quantshell_openai' : null,
        config: {
          ...(spec.key ? withKey() : {}), mcp_servers: servers,
          web_search: 'cached',
          'shell_environment_policy.exclude': ['*KEY*', '*SECRET*', '*TOKEN*', '*PASSWORD*'], // the agent's commands do not see keys
          'shell_environment_policy.set': readsEnv(),
        },
      };
      const open = (more, config) => app.call(spec.resume ? 'thread/resume' : 'thread/start', { ...options, ...more, config: { ...options.config, ...config }, ...(spec.resume ? { threadId: spec.resume } : {}) });
      // An older Codex, or a setting of the person, can leave the profile out. Then the sandbox that Codex had before does the work.
      let started = await open({}, profile(spec)).catch(() => null);
      if (started?.activePermissionProfile?.id !== PROFILE) {
        started = await open({ sandbox: spec.readOnly ? 'read-only' : 'workspace-write' }, { 'sandbox_workspace_write.network_access': false });
        emit({ type: 'note', text: 'This Codex does not close your sign-in files to its commands. Update Codex, or look for sandbox_mode in its settings.' });
      }
      thread = started.thread.id;
      emit({ type: 'session', id: thread, model: started.model });
      await app.call('turn/start', { threadId: thread, input: input(spec.prompt), effort: spec.effort ?? null });
    };
    begin().catch((error) => { emit({ type: 'idle', error: oneLine(error.message, 400) }); killGroup(app.child); });
    return {
      send: (text) => (turn
        ? app.call('turn/steer', { threadId: thread, input: input(text), expectedTurnId: turn })
        : app.call('turn/start', { threadId: thread, input: input(text) })).catch(() => {}),
      end: () => app.child.stdin.end(),
      stop: () => killGroup(app.child),
    };
  },

  async signedIn() {
    const answer = await ask('codex', [...QUIET_CODEX, 'login', 'status']);
    return answer && /^not logged in/im.test(answer.text) ? false : answer && /^logged in/im.test(answer.text) ? true : null;
  },

  /** The models that this Codex offers. It uses no model. */
  async models() {
    const app = server();
    const timer = setTimeout(() => killGroup(app.child), 30_000);
    try {
      await app.open();
      const { data } = await app.call('model/list', {});
      // These two make Codex start helpers of its own, or go on after its task.
      const efforts = (item) => item.supportedReasoningEfforts.map((one) => one.reasoningEffort).filter((name) => !['ultra', 'persistent'].includes(name));
      return data.filter((item) => !item.hidden).map((item) => ({ id: item.model, name: item.displayName, about: item.description, efforts: efforts(item) }));
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
      app.child.stdin.end();
      killGroup(app.child);
    }
  },
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],

  /** The allowance that Codex reports for the signed-in account. It uses no model. */
  async allowance() {
    const app = server();
    const timer = setTimeout(() => killGroup(app.child), 30_000);
    try {
      await app.open();
      return readAllowance(await app.call('account/rateLimits/read', {}));
    } catch {
      return null; // not signed in, or signed in with a key, which has no allowance
    } finally {
      clearTimeout(timer);
      app.child.stdin.end();
      killGroup(app.child);
    }
  },
};

function span(minutes) {
  if (!minutes) return 'Limit';
  if (minutes === 10080) return 'Week';
  if (minutes % 1440 === 0) return `${minutes / 1440} days`;
  return minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`;
}

export function readAllowance(result) {
  const rows = [result?.rateLimits?.primary, result?.rateLimits?.secondary].filter(Boolean)
    .map((row) => ({ name: span(row.windowDurationMins), used: row.usedPercent, resetsAt: row.resetsAt ? row.resetsAt * 1000 : null }));
  return rows.length ? rows : null;
}
