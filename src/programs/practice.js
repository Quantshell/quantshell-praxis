import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { killGroup } from '../sandbox.js';

// A scripted stand-in. No AI runs: it replays the steps in practice/steps.js, but it uses
// the same tools, copies, permissions and merging as real agents. The page always says so.

const AGENT = fileURLToPath(new URL('../../practice/agent.js', import.meta.url));

export const practice = {
  id: 'practice',
  name: 'Scripted',
  find: async () => ({ version: 'scripted' }),
  allowance: async () => null,
  start(spec, emit) {
    const child = spawn(process.execPath, [AGENT, ...spec.bridge], {
      cwd: spec.folder, detached: true, stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, PRACTICE_SPEC: JSON.stringify({ role: spec.role, task: spec.task, speed: Number(process.env.PRACTICE_SPEED ?? 1) }) },
    });
    createInterface({ input: child.stdout }).on('line', (line) => { spec.raw(line); emit(JSON.parse(line)); });
    child.stdin.on('error', () => {});
    child.on('close', (code) => emit({ type: 'exit', error: code ? `ended with code ${code}` : null }));
    return { send: () => {}, end: () => child.stdin.end(), stop: () => killGroup(child) };
  },
};
