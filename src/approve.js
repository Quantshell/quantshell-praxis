// What Praxis may approve by itself, if the person chose that. Everything here is a short list of
// what is allowed: a request that is not on it goes to the person, and so does one that is not understood.

import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { git } from './git.js';
import { SECRET } from './repo.js';

export const MOST_STEPS = 30; // in one job. After that the person answers again
export const MOST_FILES = 20;
export const MOST_LINES = 600;

const DELETE = /^(?:rm(?: -[rfRv]+)*(?: --)?|rmdir|unlink)((?: [\w@%+][\w@%+.,/-]*| \.?\/[\w@%+.,/-]+| \.[\w@%+][\w@%+.,/-]*)+)$/;

/** Is this a plain command that deletes only things inside the agent's own copy? */
export function deletesInside(command, folder) {
  const found = typeof command === 'string' && command.length < 2000 && DELETE.exec(command.trim());
  if (!found) return false; // also for every quote, variable, pattern, pipe, second command or new line
  const root = realpathSync(folder);
  return found[1].trim().split(/ +/).every((name) => {
    if (name.split('/').some((part) => part === '..' || part.toLowerCase() === '.git')) return false;
    const path = resolve(root, name);
    const inside = [root, folder].some((top) => path.startsWith(`${top}/`));
    if (!inside) return false;
    if (name.endsWith('/') && lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return false; // this would empty the place behind the link
    let above = dirname(path);
    while (!existsSync(above)) above = dirname(above);
    above = realpathSync(above); // a folder on the way can be a link that leads out
    return above === root || above.startsWith(`${root}/`);
  });
}

// Claude runs a command in its sandbox without asking, but it asks when it cannot read the command well, for
// example one that writes a file from text. The sandbox holds such a command all the same: it can change only
// the agent's copy, and it has no network. With any of these words in it, the person still decides.
const PERSON = /\b(rm|rmdir|unlink|shred|git|gh|sudo|su|doas|security|secret-tool|publish|deploy|launchctl|crontab|osascript|open|defaults|kill|killall|pkill|eval|exec|base64|xxd|chmod|chown|ln|nohup|disown|ssh|scp|curl|wget|mkfifo)\b|-delete\b|\.git\b|~\/|\$HOME|\.\.\//i;
// A path outside the copy is for the person too, except programs and empty devices.
const PLACES = /(?<![\w.)}\]*-])\/+((Users|home|root|Volumes|private|var|etc|tmp|mnt|media|opt|Library|System|Applications|proc|dev|usr|bin|sbin|run|srv)(?![\w-])[^\s"'`;|&()<>]*|(?=[\s"';|&)]|$))/gi;
const leaves = (command, folder) => [...command.split(`${folder}/`).join('./').matchAll(PLACES)].some(([path]) => path !== '//' && !/^\/(dev\/(null|stdin|stdout|stderr)|(usr\/)?bin\/[\w-]+)$/.test(path));
const staysInside = (command, folder) => typeof command === 'string' && command.length < 20_000 && !PERSON.test(command) && !/(^|[^&>])&(?![&>\d])/.test(command) && !leaves(command, folder);

/** A request from Claude's own tools that needs no person. Gives its name for the list, or null. */
export function safeStep({ tool, input }, folder, walled) {
  if (tool === 'WebSearch' && typeof input?.query === 'string') return 'Search the web';
  if (tool === 'Bash' && walled && !input?.dangerouslyDisableSandbox && !input?.run_in_background && deletesInside(input?.command, folder)) return 'Delete in its own copy';
  if (tool === 'Bash' && walled && !input?.dangerouslyDisableSandbox && !input?.run_in_background && staysInside(input?.command, folder)) return 'Run a command in the sandbox';
  return null;
}

// Files that decide what runs on the computer or for other people, what the tests check, or what agents are told.
const SERIOUS = [
  [/(^|\/)\.(github|gitlab|circleci|husky|githooks|buildkite|claude|codex|cursor|vscode|idea|devcontainer)\//i, 'settings'],
  [/(^|\/)(\.gitlab-ci\.ya?ml|\.travis\.yml|azure-pipelines\.ya?ml|Jenkinsfile|\.pre-commit-config\.yaml|\.gitattributes|\.gitmodules|\.gitignore|\.mcp\.json|\.envrc|\.yarnrc(\.yml)?|CLAUDE(\.local)?\.md|AGENTS\.md|CODEOWNERS)$/i, 'settings'],
  [/(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|deno\.jsonc?|Cargo\.(toml|lock)|build\.rs|go\.(mod|sum|work)|Package\.(swift|resolved)|pyproject\.toml|setup\.(py|cfg)|requirements[^/]*\.txt|poetry\.lock|uv\.lock|Pipfile(\.lock)?|conftest\.py|pytest\.ini|tox\.ini|Gemfile(\.lock)?|composer\.(json|lock)|pom\.xml|[^/]*\.gradle(\.kts)?|(GNU)?makefile|justfile|CMakeLists\.txt|[^/]*\.mk|(Docker|Container)file[^/]*|(docker-)?compose[^/]*\.ya?ml|[^/]*\.(config|rc)\.[cm]?[jt]s)$/i, 'the build, its packages or the tests'],
  [/\.(sh|bash|zsh|fish|ps1|bat|cmd|command|sql|tf|tfvars)$/i, 'commands'],
  [/(^|\/)(migrations?|deploy(ment)?s?|infra|terraform|k8s|helm)\//i, 'data or a server'],
];
const TEST = /(^|\/)(tests?|__tests__|spec|specs|e2e)\/|(^|\/)test_[^/]*$|[._-](test|tests|spec)\.[^/]+$/i;

/** Every change between two commits, with what makes one worth a look: kind and right to run. */
async function changed(copy, base) {
  const args = ['--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none', '-z', base, 'HEAD'];
  const [raw, counts] = await Promise.all([git(copy, ['diff', '--raw', ...args]), git(copy, ['diff', '--numstat', ...args])]);
  const parts = raw.out.split('\0').filter(Boolean);
  const files = new Map();
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [before, after] = parts[i].slice(1).split(' ');
    files.set(parts[i + 1], { file: parts[i + 1], odd: [before, after].some((mode) => !['000000', '100644', '100755'].includes(mode)) || (after === '100755' && before !== after), lines: 0, removed: 0, binary: false });
  }
  for (const row of counts.out.split('\0').filter(Boolean)) {
    const [added, removed, ...name] = row.split('\t');
    const item = files.get(name.join('\t'));
    if (item) Object.assign(item, { binary: added === '-', removed: Number(removed) || 0, lines: (Number(added) || 0) + (Number(removed) || 0) });
  }
  return [...files.values()];
}

/** Why the person must look at this result, in words, or null if it passes every rule. */
export async function whyLook(state, copy) {
  const { tests, review, goal, checks = [], plan } = state;
  if (state.loose) return 'You have changes that are not committed.';
  if (state.timed) return 'It was a scheduled job.';
  if (!state.target) return 'Your project is not on a branch.';
  if (!plan || plan.tasks.some((task) => task.status !== 'done')) return 'A part of the plan is not finished.';
  if (!tests) return 'No tests ran.';
  if (!tests.passed) return 'The tests fail.';
  if (!review?.finished) return 'The lead did not finish its review.';
  if (review.concerns.length || plan.tasks.some((task) => task.result?.concerns)) return 'The agents have a concern.';
  if (goal && goal.met !== true) return 'Your goal is not reached.';
  const bad = checks.find((check) => check.failed || check.more || check.items.some((item) => item.level !== 'low') || (check.ok === false && !check.items.length));
  if (bad) return `${bad.name} found something, or did not finish.`;
  const files = await changed(copy, state.base);
  if (!files.length) return 'Nothing changed.';
  if (files.length > MOST_FILES) return `It changes ${files.length} files. The most is ${MOST_FILES}.`;
  const lines = files.reduce((sum, item) => sum + item.lines, 0);
  if (lines > MOST_LINES) return `It changes ${lines} lines. The most is ${MOST_LINES}.`;
  for (const { file, odd, removed, binary } of files) {
    if (SECRET(file)) return `${file} can hold a secret.`;
    const serious = SERIOUS.find(([pattern]) => pattern.test(file));
    if (serious) return `${file} can change ${serious[1]}.`;
    if (odd) return `${file} is a link or a program.`;
    if (binary) return `${file} is not text.`;
    if (removed && TEST.test(file)) return `${file} is a test that was there before, and it changed.`;
  }
  return null;
}
