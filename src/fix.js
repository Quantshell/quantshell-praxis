// A fix: a job that repairs the findings that the person chose in the report of a review.
//
// It starts from the files as they are now, also when they are not committed. Then the fix cannot be
// a normal merge, because the person's own commit does not exist yet. So it comes back as changes in
// the person's files, next to their own, and nothing is committed for them.

import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { author, git, head } from './git.js';
import { SECRET } from './repo.js';
import { clip, oneLine, plain } from './text.js';

/** What a review can be about when its findings are places in the project. */
export const FIXABLE = ['change', 'commit', 'branch', 'file', 'project'];

/**
 * The files as they are now, as a commit that is on no branch. The person's own index is not touched.
 * New files that can hold a secret stay out, and committed ones stay as they were committed.
 * `bare`: for agents that only read, committed files that can hold a secret stay out too.
 */
export async function snapshot(project, folder, message, { parent = null, bare = false } = {}) {
  const base = await head(project);
  const index = join(folder, 'index');
  const env = { GIT_INDEX_FILE: index };
  try {
    await git(project, ['read-tree', base], { env });
    const { out } = await git(project, ['ls-files', '-z', '--others', '--exclude-standard']);
    const edited = (await git(project, ['diff', '--name-only', '--no-renames', '--ignore-submodules=all', '-z', base])).out;
    const secret = `${out}${edited}`.split('\0').filter((name) => SECRET(name)).map((name) => `:(top,exclude,literal)${name}`);
    await git(project, ['add', '-A', '--', ':/', ...secret], { env });
    if (bare) {
      const held = (await git(project, ['ls-files', '-z', '--full-name', ':/'], { env })).out.split('\0').filter((name) => SECRET(name));
      if (held.length) await git(project, ['update-index', '-z', '--force-remove', '--stdin'], { env, input: `${held.join('\0')}\0` });
    }
    const tree = (await git(project, ['write-tree'], { env })).out.trim();
    return (await git(project, [...(await author(project)), 'commit-tree', tree, '-p', parent ?? base, '-m', message])).out.trim();
  } finally { rmSync(index, { force: true }); }
}

/** The job for the findings with these numbers. */
export function fixOf(review, numbers, note) {
  const { report, swarm, kind } = review;
  if (kind !== 'swarm' || !report) throw new Error('That review has no report.');
  if (!FIXABLE.includes(swarm.subject.kind)) throw new Error('This review was not about files in the project, so there is nothing to fix here.');
  const items = [...new Set(Array.isArray(numbers) ? numbers : [])].map((number) => {
    const found = report.findings[number];
    if (!found) throw new Error('That finding is not in the report.');
    return { number, title: found.title, detail: found.detail, where: found.where, check: found.check ?? null };
  });
  if (!items.length) throw new Error('Choose at least one finding.');
  const said = (item) => [item.detail, item.where && `Place: ${item.where}`, item.check && `A second agent looked at it: ${item.check.verdict}. ${item.check.reason}`].filter(Boolean).join('\n');
  const own = clip(plain(note ?? ''), 2000).trim();
  const job = [
    items.length === 1 ? `Fix: ${oneLine(items[0].title, 160)}` : `Fix ${items.length} findings from the review`,
    ...items.map((item, i) => (items.length === 1 ? said(item) : `${i + 1}. ${item.title}\n${said(item)}`)),
    own && `The person adds:\n${own}`,
  ].filter(Boolean).join('\n\n');
  return { job, fix: { review: review.id, items } };
}

/** Put the difference between two commits into the person's files. All of it, or nothing. */
export async function putInFiles(project, folder, from, to) {
  const patch = join(folder, 'fix.patch');
  const { out } = await git(project, ['diff', '--binary', '--full-index', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', from, to]);
  if (!out) return;
  writeFileSync(patch, out, { mode: 0o600 });
  await git(project, ['apply', '--whitespace=nowarn', patch]);
}
