// A made-up project for practising with a megaswarm: a city library with 40 small files.
// Some files have a fault on purpose, so that the scripted agents have something to find.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const AREAS = {
  loans: ['borrow', 'return', 'extend', 'overdue', 'history'], people: ['members', 'cards', 'families', 'staff', 'visits'],
  catalog: ['books', 'films', 'music', 'search', 'labels'], branches: ['places', 'hours', 'rooms', 'shelves', 'moves'],
  money: ['fines', 'gifts', 'orders', 'budget', 'receipts'], events: ['talks', 'clubs', 'tickets', 'courses', 'calendar'],
  messages: ['letters', 'notices', 'reminders', 'news', 'answers'], reports: ['daily', 'monthly', 'popular', 'missing', 'export'],
};

function file(area, name, n) {
  const one = name.replace(/s$/, '');
  const Name = one[0].toUpperCase() + one.slice(1);
  return [
    `// ${area}: ${name}`, '',
    n % 4 === 1 ? "const pad = (number) => String(number).padStart(2, '0');\n" : null,
    `const items = [];`, '',
    `export function add${Name}(name, more = {}) {`,
    n % 3 === 0 ? "  if (!name) throw new Error('Give a name.');" : "  if (!name?.trim()) throw new Error('Give a name.');",
    `  const item = { id: items.length + 1, name${n % 9 === 4 ? ', code: Math.floor(Math.random() * 10000)' : ''}, ...more };`,
    '  items.push(item);', '  return item;', '}', '',
    `export const find${Name} = (id) => items.find((item) => item.id === id) ?? null;`, '',
    `export function describe${Name}(item) {`,
    n % 5 === 2 ? "  return `${item.name}, for ${item.person}`;" : "  return `${item.name}, for ${item.person ?? 'nobody yet'}`;", '}', '',
    n % 4 === 1 ? 'export const day = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;\n' : null,
    n % 7 === 3 ? 'export async function save(store) {\n  try { await store.write(items); } catch {}\n}\n' : 'export const save = (store) => store.write(items);\n',
    name === 'export' ? "// Shown in the help text. It opens nothing.\nexport const EXAMPLE_KEY = 'demo-1234';\n" : null,
    n % 11 === 5 ? '// TODO: what happens when two people do this at the same time?\n' : null,
  ].filter((line) => line !== null).join('\n');
}

export function writeLibrary(folder) {
  let n = 0;
  const put = (name, text) => { mkdirSync(dirname(join(folder, name)), { recursive: true }); writeFileSync(join(folder, name), text); };
  for (const [area, names] of Object.entries(AREAS)) for (const name of names) put(`src/${area}/${name}.js`, file(area, name, n++));
  put('package.json', `${JSON.stringify({ name: 'city-library', type: 'module', private: true }, null, 2)}\n`);
}
