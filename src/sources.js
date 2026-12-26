// Saved web pages that a research swarm reads. A page is a Markdown file with its title, address and
// date at the top. A finding counts only when its quote is really in the page that it names.

import { clip, oneLine } from './text.js';

export const SOURCES = 'sources/'; // the folder in the project

export function readPage(text) {
  const [, head = '', body = text] = String(text).match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const field = (name) => oneLine(head.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1], 300) || null;
  const address = field('address');
  return { title: field('title'), address: /^https?:\/\/\S+$/.test(address ?? '') ? address : null, date: field('date'), body };
}

const same = (text) => String(text).normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

/** The page that a finding names, and its quote as one line, or why the finding has no source. */
export function sourceOf({ where, quote }, page) {
  const file = String(where ?? '').match(/sources\/[^\s,;:]+/)?.[0];
  const found = file && page(file);
  if (!found) return { problem: 'it names no page that was read' };
  const words = same(quote ?? '');
  if (words.length < 20) return { problem: 'it has no quote of at least 20 letters' };
  if (!same(found.body).includes(words)) return { problem: `its quote is not in ${file}` };
  return { source: { file, quote: clip(oneLine(quote), 400) } };
}
