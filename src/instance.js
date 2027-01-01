// The address of the page that is open now, so that a second double-click shows it again.
// The address holds the page's secret, so only this person can read the file.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stateRoot } from './config.js';

const file = () => join(stateRoot(), 'open.json');
const read = () => { try { return JSON.parse(readFileSync(file(), 'utf8')); } catch { return null; } };

// An agent's command may reach servers on this computer, but never a page of Praxis: a yes there must come from the person.
const mine = new Set();
export const openedPage = (port) => { mine.add(port); return () => mine.delete(port); };
/** The ports of the pages of Praxis: those of this process, and the one that the person opened. */
export const pagePorts = () => [...new Set([...mine, Number(/^http:\/\/127\.0\.0\.1:(\d+)\//.exec(read()?.url ?? '')?.[1])])].filter(Boolean);

/** The page that is open now: { url, version, jobs }, or null. Before 0.8.0-preview.14, a copy did not say the last two. */
export async function openInstance() {
  const { url } = read() ?? {};
  if (!/^http:\/\/127\.0\.0\.1:\d+\/#\w+$/.test(url ?? '')) return null;
  try {
    // Only the same program knows the secret, so another program on this port is not mistaken for it.
    const answer = await (await ask(url, 'ping')).json();
    return answer.name === 'quantshell-praxis' ? { url, version: answer.version ?? null, jobs: answer.jobs ?? await jobsOf(url) } : null;
  } catch { return null; }
}

function ask(url, path, body) {
  const [address, secret] = url.split('#');
  return fetch(`${address}api/${path}`, { method: body ? 'POST' : 'GET', body, headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(4000) });
}

/** How many jobs an older copy runs, from the first line that it sends to its page. */
async function jobsOf(url) {
  const reader = (await ask(url, 'events')).body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (!text.includes('\n')) {
    const { value, done } = await reader.read();
    if (done) throw new Error('It ended.');
    text += value;
  }
  await reader.cancel();
  return JSON.parse(text.split('\n')[0]).jobs.length;
}

/** Ask the open copy to close, and wait until it has. */
export async function endInstance(url) {
  await ask(url, 'quit', '{}');
  for (let tries = 0; tries < 40; tries += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    if (!read()) return true;
  }
  return false;
}

export function rememberInstance(url) {
  mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
  rmSync(file(), { force: true });
  writeFileSync(file(), JSON.stringify({ pid: process.pid, url }), { mode: 0o600 });
}

export function closeInstance() {
  if (read()?.pid === process.pid) rmSync(file(), { force: true });
}
