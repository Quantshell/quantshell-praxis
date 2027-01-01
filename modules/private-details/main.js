// The module's program. Its working folder is the copy of the project that it may read.

import { readFileSync, statSync } from 'node:fs';
import { privateDetails } from './find.js';
import { serve } from './serve.js';

function look(files) {
  const skipped = [];
  const items = files.flatMap((name) => {
    try {
      if (statSync(name).size > 2_000_000) { skipped.push(name); return privateDetails(name, ''); }
      const bytes = readFileSync(name);
      return privateDetails(name, bytes.includes(0) ? '' : bytes.toString('utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') skipped.push(name); // a deleted file has nothing to find
      return [];
    }
  });
  items.push(...skipped.map((name) => ({ title: 'Not read, because it is too large or cannot be opened', level: 'medium', where: name })));
  const order = ['high', 'medium', 'low'];
  items.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { ok: items.length === 0, summary: items.length ? `${items.length} to look at in ${files.length} changed files.` : `No private details found in ${files.length} changed files.`, items };
}

const files = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' }, description: 'Paths from the top of the project' } }, required: ['files'] };

serve('private-details', {
  check: { description: 'Look at the changed files of a result.', inputSchema: files, run: ({ files: list }) => look(list) },
  find: {
    description: 'Find keys, passwords, email addresses, home folders and private network addresses in files. It gives the places only. Use it before you finish.',
    inputSchema: files,
    run: ({ files: list }) => { const { summary, items } = look(list); return [summary, ...items.map((item) => `${item.where}: ${item.title}`)].join('\n'); },
  },
});
