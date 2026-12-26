// The scripted stand-in agent. It connects to the same bridge that Claude and Codex use.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { steps } from './steps.js';

const { role, task, speed } = JSON.parse(process.env.PRACTICE_SPEC);
const bridge = spawn(process.execPath, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] });
bridge.on('close', () => process.exit(1));
const waiting = new Map();
let next = 1;
createInterface({ input: bridge.stdout }).on('line', (line) => {
  const message = JSON.parse(line);
  waiting.get(message.id)?.(message.result);
});
const request = (method, params) => new Promise((resolve) => {
  waiting.set(next, resolve);
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next++, method, params })}\n`);
});
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

const agent = {
  pause: (seconds) => new Promise((resolve) => { setTimeout(resolve, seconds * 1000 * speed); }),
  say: (text) => emit({ type: 'text', text }),
  do: async (text, seconds = 1) => { emit({ type: 'action', text }); await agent.pause(seconds); },
  tool: async (name, args = {}) => (await request('tools/call', { name, arguments: args })).content[0].text,
  exists: existsSync,
  read: (file) => readFileSync(file, 'utf8'),
  write: async (file, content) => {
    await agent.do(`Writing ${file}`, 1.6);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  },
  remove: async (file) => {
    const answer = JSON.parse(await agent.tool('approve', { tool_name: 'Bash', input: { command: `rm ${file}`, description: 'Nothing uses the old export now' } }));
    if (answer.behavior === 'allow') { await agent.do(`Running rm ${file}`, 0.5); rmSync(file); }
    return answer.behavior === 'allow';
  },
};

process.stdin.on('end', () => process.exit(0)).resume();
await request('initialize', { protocolVersion: '2025-06-18' });
emit({ type: 'session', id: `scripted-${process.pid}`, model: 'scripted, no AI' });
await steps(agent, role, task);
emit({ type: 'idle', error: null });
