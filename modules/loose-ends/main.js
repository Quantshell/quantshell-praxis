// The module's program. Its working folder is the copy of the project that it may read.

import { readFileSync, statSync } from 'node:fs';
import { looseEnds } from './find.js';
import { serve } from './serve.js';

function look(files) {
  const items = files.flatMap((name) => {
    try { return statSync(name).size < 1_000_000 ? looseEnds(name, readFileSync(name, 'utf8')) : []; } catch { return []; } // deleted, or not readable
  });
  return { ok: items.length === 0, summary: items.length ? `${items.length} found in ${files.length} changed files.` : `Nothing left behind in ${files.length} changed files.`, items };
}

const files = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' }, description: 'Paths from the top of the project' } }, required: ['files'] };

serve('loose-ends', {
  check: { description: 'Look at the changed files of a result.', inputSchema: files, run: ({ files: list }) => look(list) },
  find: {
    description: 'Find debug output, notes to fix something later, unfinished merges and skipped tests in files. Use it before you finish.',
    inputSchema: files,
    run: ({ files: list }) => { const { summary, items } = look(list); return [summary, ...items.map((item) => `${item.where}: ${item.title}`)].join('\n'); },
  },
});
