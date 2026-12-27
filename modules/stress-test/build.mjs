// Puts the page together in one file, because the page of a module can load nothing: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const read = (name, how = 'utf8') => readFileSync(new URL(name, import.meta.url), how);
export function build() {
  const script = ['comb.js', 'recording.js', 'view.js'].map((name) => read(`parts/${name}`).replace(/^import .*\n/gm, '').replace(/^export /gm, '')).join('\n');
  const example = JSON.stringify({ events: read('example/events.jsonl'), blocks: read('example/blocks.csv'), run: read('example/run.json') }).replaceAll('<', '\\u003c');
  const parts = { style: read('parts/view.css').replace('{{font}}', `data:font/woff2;base64,${read('parts/plex-sans.woff2', 'base64')}`), example, script };
  return read('parts/page.html').replace(/\{\{(style|example|script)\}\}/g, (_, name) => parts[name]);
}
if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(new URL('view.html', import.meta.url), build());
