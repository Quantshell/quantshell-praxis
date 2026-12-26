// Where the agents are: which file an agent looks at, and which files it has changed.
// The hive on the page is drawn from this. Nothing here is guessed: a file counts as
// changed when git says so, and an agent is at a file when its own action names it.

import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { git } from './git.js';

const MOST = 48; // cells in the comb of the project
const NAME = /[\p{L}\p{N}_@.+~$()[\]/\\-]*[\p{L}\p{N}_)\]]/gu;

/**
 * A full path as a name in the folder. The same folder can have several names: on a Mac /var is a
 * link to /private/var. This only reads the name, so the caller must check that no link leads out.
 */
export function nameIn(folder, path) {
  const direct = relative(folder, path);
  if (!direct.startsWith('..')) return direct;
  const real = (place) => { try { return realpathSync(place); } catch { return null; } };
  const root = real(folder);
  for (let place = dirname(path); root && place !== dirname(place); place = dirname(place)) if (real(place) === root) return relative(place, path);
  return direct;
}

/** The first file of the copy that the text names, or null. */
export function fileIn(text, folder) {
  for (const [word] of String(text).slice(0, 600).matchAll(NAME)) {
    if (!/[./]/.test(word)) continue;
    const name = isAbsolute(word) ? nameIn(folder, word) : word.replace(/^\.\//, '');
    if (!name || name.startsWith('..') || name.startsWith('.git/') || isAbsolute(name)) continue;
    if (/\.[\p{L}\p{N}]{1,8}$/u.test(name) ? /^(Writing|Editing|Creating)/i.test(text) || existsSync(join(folder, name)) : name.includes('/') && existsSync(join(folder, name))) return name;
  }
  return null;
}

/** Files that differ from the last commit in this copy. */
export async function touched(copy) {
  const { out } = await git(copy, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']);
  return out.split('\0').filter(Boolean).slice(0, 200).map((line) => ({ file: line.slice(3), gone: line.slice(0, 2).includes('D') }));
}

/** The project as cells: each file, or each folder where there are too many files. */
export async function cellsOf(root) {
  const files = (await git(root, ['ls-files', '-z'])).out.split('\0').filter(Boolean);
  const group = (list, depth) => {
    const found = new Map();
    for (const file of list) {
      const parts = file.split('/');
      const folder = parts.length > depth + 1;
      const name = parts.slice(0, depth + 1).join('/') + (folder ? '/' : '');
      if (!found.has(name)) found.set(name, { name, files: [], folder, depth });
      found.get(name).files.push(file);
    }
    return [...found.values()];
  };
  let cells = group(files, 0);
  // Open the largest folder again and again, while everything still fits.
  const closed = new Set();
  for (;;) {
    const largest = cells.filter((cell) => cell.folder && !closed.has(cell.name)).sort((a, b) => b.files.length - a.files.length)[0];
    if (!largest) break;
    const inside = group(largest.files, largest.depth + 1);
    if (cells.length - 1 + inside.length > MOST) closed.add(largest.name);
    else cells = cells.flatMap((cell) => (cell === largest ? inside : [cell]));
  }
  const all = cells.map(({ name, files: list, folder }) => ({ name, files: folder ? list.length : 1 }));
  return { cells: all.slice(0, MOST), more: Math.max(0, all.length - MOST), files: files.length };
}
