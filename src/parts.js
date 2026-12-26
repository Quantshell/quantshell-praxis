// Split a project into parts for a large swarm, so that each agent reads a little and reads it well.

import { extname } from 'node:path';

export const MOST_PARTS = 60;
const PART = 40_000; // bytes that one small agent can read with care
const TOO_LARGE = 400_000; // of one file: made by a program, or data
const SKIP = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.mp4', '.mov', '.wasm', '.bin', '.lock', '.map', '.svg']);
const LOCKS = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|go\.sum)$/;

/** Files that are worth reading, from [{ name, size }]. */
export const readable = (files) => files.filter(({ name, size }) => size > 0 && size <= TOO_LARGE && !SKIP.has(extname(name).toLowerCase()) && !LOCKS.test(name) && !/\.min\.\w+$/.test(name));

export const goodSize = (files) => Math.max(1, Math.min(MOST_PARTS, files.length, Math.ceil(files.reduce((sum, file) => sum + file.size, 0) / PART)));

/** `count` parts of about the same size. Files that lie together stay together. */
export function split(files, count) {
  const list = readable(files).sort((a, b) => (a.name < b.name ? -1 : 1));
  const most = Math.max(1, Math.min(count, list.length, MOST_PARTS));
  const parts = [];
  let rest = list.reduce((sum, file) => sum + file.size, 0);
  let at = 0;
  for (let part = 0; part < most; part += 1) {
    const aim = rest / (most - part);
    const mine = [];
    let size = 0;
    // Each later part needs at least one file.
    while (at < list.length - (most - part - 1) && (!mine.length || size + list[at].size / 2 <= aim)) { size += list[at].size; mine.push(list[at].name); at += 1; }
    rest -= size;
    parts.push({ title: titleOf(mine), files: mine });
  }
  if (parts.length) while (at < list.length) { parts.at(-1).files.push(list[at].name); at += 1; }
  return parts;
}

function titleOf(files) {
  if (files.length === 1) return files[0];
  const folders = files.map((name) => name.split('/').slice(0, -1));
  const shared = [];
  while (folders.every((folder) => folder[shared.length] !== undefined && folder[shared.length] === folders[0][shared.length])) shared.push(folders[0][shared.length]);
  return shared.length > 1 || (shared.length && shared[0] !== 'src') ? `${shared.join('/')}/` : `${files[0]} and ${files.length - 1} more`;
}
