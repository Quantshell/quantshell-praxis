// Programs that speak the Agent Client Protocol (https://agentclientprotocol.com): Grok Build,
// and Mistral Vibe, which also runs NVIDIA's models. Their own shell tools stay off. Commands go
// through this tool's run_command, so that every service gets the same sandbox.

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { killGroup } from '../sandbox.js';
import { clip, oneLine, plain } from '../text.js';
import { quiet } from './quiet.js';
import { NAME } from '../../web/name.js';
import { VERSION } from '../version.js';

const TOOLS_MS = 30_000;
const pause = (ms) => new Promise((done) => { setTimeout(done, ms).unref(); });
const VERBS = { read: 'Reading', search: 'Searching for', edit: 'Editing', delete: 'Deleting', move: 'Moving', fetch: 'Opening', execute: 'Running' };
const PATHS = ['path', 'file_path', 'target_file', 'target_directory', 'filePath'];

const firstOf = (input, names) => names.map((name) => input?.[name]).find((value) => typeof value === 'string' && value);

/** What a tool call wants to touch. */
const files = (call) => [...(call.locations ?? []).map((place) => place.path), firstOf(call.rawInput, PATHS)].filter(Boolean);

/**
 * A call to one of this tool's own tools, which do their own checks. The programs say the
 * tool's name in _meta, so text that an agent writes cannot pretend to be one.
 */
export function isOurs(call) {
  const name = call._meta?.['x.ai/tool']?.name === 'use_tool' ? call.rawInput?.tool_name : call._meta?.tool_name;
  return /^(quantshell__|mcp_quantshell_[0-9a-f]{6}\.)[a-z_]+$/.test(String(name ?? ''));
}

/** True when a path is in the agent's copy, and is not git's own data. Follows links. */
export function isInside(folder, path) {
  const full = isAbsolute(path) ? path : resolve(folder, path);
  let real = full;
  const rest = [];
  for (;;) {
    try { real = join(realpathSync(real), ...rest); break; } catch { /* does not exist yet, so look at its folder */ }
    if (dirname(real) === real) return false;
    rest.unshift(basename(real));
    real = dirname(real);
  }
  const way = relative(realpathSync(folder), real);
  return !way.startsWith('..') && !isAbsolute(way) && way.split('/')[0] !== '.git';
}

/** 'allow', 'refuse' or 'ask' (the person) for one request from the program. */
export function decide(spec, call) {
  if (isOurs(call)) return 'allow';
  const places = files(call);
  const inside = places.length > 0 && places.every((path) => isInside(spec.folder, path));
  if (call.kind === 'execute' || call.rawInput?.command) return 'refuse';
  if (call.kind === 'read' || call.kind === 'search') return inside || !places.length ? 'allow' : 'ask';
  if (call.kind === 'edit' || call.kind === 'delete' || call.kind === 'move') return spec.readOnly ? 'refuse' : inside ? 'allow' : 'ask';
  return 'ask';
}

function describe(call) {
  const url = firstOf(call.rawInput, ['url']);
  if (url) return { title: 'Open a web page', detail: plain(url) };
  if (['edit', 'delete', 'move'].includes(call.kind)) return { title: 'Change files outside its copy', detail: plain(files(call).join('\n')) };
  if (call.kind === 'read' || call.kind === 'search') return { title: 'Read files outside its copy', detail: plain(files(call).join('\n')) };
  return { title: `Use ${oneLine(call.title ?? 'a tool', 80)}`, detail: plain(JSON.stringify(call.rawInput ?? {}, null, 2)) };
}

/** Turn the program's updates into events. Exported for the tests. */
export function reader(spec, emit, calls = new Map()) {
  let text = '';
  let shown = new Set();
  const flush = () => { if (text.trim()) emit({ type: 'text', text }); text = ''; };
  const read = (update) => {
    if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') { text += update.content.text; return; }
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      flush();
      const known = calls.get(update.toolCallId);
      const call = { ...known, ...Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined && value !== null)) };
      if (known?.rawInput && update.rawInput) call.rawInput = { ...known.rawInput, ...update.rawInput };
      calls.set(update.toolCallId, call);
      const verb = VERBS[call.kind];
      const target = firstOf(call.rawInput, ['command', 'query', 'pattern', 'url', ...PATHS]) ?? call.locations?.[0]?.path;
      if (shown.has(update.toolCallId) || !verb || !target || isOurs(call)) return;
      shown.add(update.toolCallId);
      emit({ type: 'action', text: oneLine(`${verb} ${target.replace(`${spec.folder}/`, '')}`) });
    }
    if (update.sessionUpdate === 'usage_update') {
      const { promptTokens, completionTokens, cachedTokens = 0 } = update._meta ?? {};
      if (Number.isFinite(promptTokens)) emit({ type: 'usage', tokens: promptTokens + completionTokens - cachedTokens });
      if (update.cost?.currency === 'USD') emit({ type: 'cost', cost: update.cost.amount });
    }
  };
  return { read, flush };
}

/**
 * Start one agent. `program` says how: { command, args, env, sign (which sign-in to use, or null),
 * servers (connectors to give in the session), tokens(result) }.
 */
export function startAcp(program, spec, emit) {
  const child = spawn(program.command, program.args, { cwd: spec.folder, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: quiet(program.command, program.env) });
  const waiting = new Map();
  const calls = new Map();
  const queue = [];
  const { read, flush } = reader(spec, emit, calls);
  let errors = '';
  let next = 1;
  let session;
  let busy = false;
  let used = 0;
  const write = (message) => child.stdin.writable && child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const call = (method, params) => new Promise((done, fail) => { waiting.set(next, { done, fail }); write({ id: next++, method, params }); });

  const permission = async ({ toolCall, options }) => {
    const wanted = { ...calls.get(toolCall.toolCallId), ...toolCall };
    const choice = decide(spec, wanted);
    const allowed = choice === 'ask' ? await spec.ask(describe(wanted)) : choice === 'allow';
    const option = options.find((item) => item.kind === (allowed ? 'allow_once' : 'reject_once'));
    return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
  };

  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', (chunk) => { errors = (errors + chunk).slice(-4000); spec.raw(chunk); });
  createInterface({ input: child.stdout }).on('line', async (line) => {
    spec.raw(line);
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.method && message.id !== undefined) {
      if (message.method === 'session/request_permission') write({ id: message.id, result: await permission(message.params) });
      else write({ id: message.id, error: { code: -32601, message: 'Not supported' } });
    } else if (message.method === 'session/update') {
      read(message.params.update);
    } else if (message.id !== undefined) {
      const answer = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) answer?.fail(new Error([message.error.message, typeof message.error.data === 'string' ? message.error.data : message.error.data?.message].filter(Boolean).join(': ')));
      else answer?.done(message.result);
    }
  });
  const closed = (error) => {
    for (const { fail } of waiting.values()) fail(new Error(error || `${program.command} ended`));
    waiting.clear();
    emit({ type: 'exit', error });
  };
  child.on('error', (error) => closed(error.message));
  child.on('close', (code) => closed(code ? oneLine(errors, 400) || `${program.command} ended with code ${code}` : null));

  // The protocol has no way to add to a running turn, so a message waits for the turn to end.
  const turn = async (text) => {
    if (busy) { queue.push(text); return; }
    busy = true;
    let error = null;
    try {
      const result = await call('session/prompt', { sessionId: session, prompt: [{ type: 'text', text }] });
      const tokens = program.tokens?.(result);
      if (tokens) { used += tokens; emit({ type: 'usage', tokens: used }); }
      if (!['end_turn', 'cancelled'].includes(result.stopReason)) error = `it stopped: ${oneLine(result.stopReason, 80).replaceAll('_', ' ')}`;
    } catch (problem) { error = clip(oneLine(problem.message, 400), 400); }
    flush();
    busy = false;
    if (!error && queue.length) turn(queue.splice(0).join('\n\n'));
    else emit({ type: 'idle', error });
  };

  const begin = async () => {
    const hello = await call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'quantshell-praxis', title: NAME, version: VERSION } });
    if (program.sign) {
      if (!hello.authMethods?.some((method) => method.id === program.sign)) throw new Error('not logged in');
      await call('authenticate', { methodId: program.sign, _meta: { headless: true } });
    }
    const started = await call('session/new', { cwd: spec.folder, mcpServers: program.servers ?? [] });
    session = started.sessionId;
    const model = started.configOptions?.find((option) => option.id === 'model');
    emit({ type: 'session', id: session, model: model?.options?.find((option) => option.value === model.currentValue)?.name ?? model?.currentValue });
    // These programs load their tools beside the session, so wait for ours before the first turn.
    await Promise.race([spec.ready.then(() => pause(500)), pause(TOOLS_MS)]);
    await turn(program.first ?? spec.prompt);
  };
  begin().catch((error) => { emit({ type: 'idle', error: oneLine(error.message, 400) }); killGroup(child); });
  return { send: turn, end: () => child.stdin.end(), stop: () => killGroup(child) };
}
