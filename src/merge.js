// Brings one agent's branch into the combined copy, in steps:
//   1. a plain git merge;
//   2. conflicts that can be settled without losing a line;
//   3. anything else is left with its markers, for the lead agent to settle.
// The steps and the conflict functions are adapted from Overstory, src/merge/resolver.ts.
// Copyright (c) 2026 Jaymin West, MIT. Changes: rewritten for Node, and step 3 hands
// over to a full agent instead of a one-shot prompt.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { author, git } from './git.js';

const CONFLICT = /^<{7} .+\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7} .+\n?/gm;

export const hasMarkers = (content) => /^(<{7}|>{7}) /m.test(content);

/** True when keeping only the incoming side would drop lines from our side. */
export function wouldLoseLines(content) {
  return [...content.matchAll(CONFLICT)].some((match) => match[1].trim() !== '');
}

export const keepIncoming = (content) => content.replace(CONFLICT, (_all, _ours, theirs) => theirs);
export const keepBoth = (content) => content.replace(CONFLICT, (_all, ours, theirs) => ours + theirs);

async function conflicted(copy) {
  return (await git(copy, ['diff', '--name-only', '--diff-filter=U', '-z'])).out.split('\0').filter(Boolean);
}

export async function mergeBranch(copy, branch, message) {
  const merge = await git(copy, [...(await author(copy)), 'merge', '--no-ff', '--quiet', '-m', message, branch], { ok: [0, 1] });
  if (merge.code === 0) return { clean: true, conflicts: [] };

  const left = [];
  for (const file of await conflicted(copy)) {
    const path = join(copy.path, file);
    const content = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const union = (await git(copy, ['check-attr', 'merge', '--', file])).out.trim().endsWith(': merge: union');
    if (!hasMarkers(content) || (!union && wouldLoseLines(content))) {
      left.push(file);
      continue;
    }
    writeFileSync(path, union ? keepBoth(content) : keepIncoming(content));
    await git(copy, ['add', '--', file]);
  }
  if (left.length) return { clean: false, conflicts: left };
  await git(copy, [...(await author(copy)), 'commit', '--quiet', '--no-edit']);
  return { clean: true, conflicts: [], settled: true };
}

/** Finish a merge that an agent has settled. Returns the files that still hold markers. */
export async function finishMerge(copy, files) {
  const open = files.filter((file) => {
    const path = join(copy.path, file);
    return existsSync(path) && hasMarkers(readFileSync(path, 'utf8'));
  });
  if (open.length) return open;
  await git(copy, ['add', '-A', '--', '.', ...copy.links.map((name) => `:(top,exclude)${name}`)]);
  await git(copy, [...(await author(copy)), 'commit', '--quiet', '--no-edit', '--allow-empty']);
  return [];
}

export const abandonMerge = (copy) => git(copy, ['merge', '--abort'], { ok: [0, 128] });
