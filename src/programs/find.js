import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { quiet } from './quiet.js';

// An app that does not start from a terminal gets a short PATH, so add the usual install
// folders at the end. Programs that the person's own PATH finds first stay first.
const USUAL = ['.local/bin', '.claude/local', '.npm-global/bin', '.bun/bin', '.volta/bin', '.grok/bin'].map((name) => join(homedir(), name));
// Programs from npm are beside the Node that installed them, which can be another one than ours.
const NODES = join(homedir(), '.nvm/versions/node');
if (existsSync(NODES)) USUAL.push(...readdirSync(NODES).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((name) => join(NODES, name, 'bin')));
const known = new Set((process.env.PATH ?? '').split(delimiter));
const more = [...USUAL, '/opt/homebrew/bin', '/usr/local/bin', dirname(process.execPath)].filter((folder) => !known.has(folder) && existsSync(folder));
process.env.PATH = [process.env.PATH, ...more].filter(Boolean).join(delimiter);

/** The version of an installed program, or null. `like` tells it from another program with the same name. */
export function findProgram(command, like) {
  return new Promise((resolve) => {
    execFile(command, ['--version'], { timeout: 15_000, env: quiet(command) }, (error, stdout) => {
      resolve(error || (like && !like.test(stdout)) ? null : { version: stdout.match(/\d+\.\d+[\w.-]*/)?.[0] ?? 'unknown' });
    });
  });
}

/** What a program prints, with its exit code. Null if it did not run. */
export function ask(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 20_000, env: quiet(command) }, (error, out, err) => resolve(error && typeof error.code !== 'number' ? null : { code: error?.code ?? 0, text: `${out}\n${err}` }));
  });
}

const CAUSES = [ // the pattern, what the person can do, and a name for a report
  [/\bspawn \S+ ENOENT\b/, (name) => `The program of ${name} is no longer on this computer, or it has moved. Install it again, then continue this job.`, 'its program was not found'],
  [/not logged in|please run \/login|log ?in again|sign ?in again|oauth token|token (has )?expired|unauthorized|invalid (x-)?api[- ]key|authentication|\b401\b/i,
    (name, key) => (key ? `${name} did not accept your API key. Press ${name} at the lower left of the page to see how to save it again.` : `${name} needs you to sign in again. Open its own program in a terminal, sign in, then continue this job.`), 'not signed in, or the key was refused'],
  [/usage limit|limit reached|out of (credits|usage)|insufficient_quota|credit balance|\b402\b/i, (name) => `${name} has no usage left. Wait for the reset time, or continue this job with another service.`, 'no usage left'],
  [/rate.?limit|too many requests|overloaded|\b(429|529)\b/i, (name) => `${name} asks for a pause. Wait a few minutes, then continue this job.`, 'asked for a pause'],
  [/network|connection|unable to connect|fetch failed|socket hang up|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i, (name) => `${name} could not be reached. Check your internet connection, then continue this job.`, 'could not be reached'],
];

/** What kind of error a service gave, without the service's own words: they can repeat what an agent wrote. */
export const kindOfError = (error) => CAUSES.find(([pattern]) => pattern.test(error))?.[2] ?? null;

/** Say what the person can do about an error, and keep the program's own words. */
export function explain(error, name, key) {
  const cause = CAUSES.find(([pattern]) => pattern.test(error));
  return cause ? `${cause[1](name, key)} (${error})` : error;
}
