// What the scripted agents do. Nothing here is written by an AI while it runs.

import { readdirSync, rmSync } from 'node:fs';
import { CLAIMS } from './pages.js';

export const JOB = 'Let readers tag their books and find books by tag. Add a CSV export, and remove the old text export.';

const OLD_EXPORT = "export { toText } from './text-export.js';\n";

const TAGS = `/** Add a tag to a book. Tags are lower case and never repeat. */
export function addTag(book, tag) {
  const name = tag.trim().toLowerCase();
  if (!name) throw new Error('A tag needs a name.');
  const tags = book.tags ?? [];
  return tags.includes(name) ? book : { ...book, tags: [...tags, name] };
}

export function booksWithTag(shelf, tag) {
  const name = tag.trim().toLowerCase();
  return shelf.filter((book) => book.tags?.includes(name));
}
`;
const TAGS_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addTag, booksWithTag } from '../src/index.js';

test('a tag is added once, in lower case', () => {
  const book = addTag(addTag({ title: 'Middlemarch' }, ' Classic '), 'classic');
  assert.deepEqual(book.tags, ['classic']);
});

test('books are found by tag', () => {
  const shelf = [{ title: 'Emma', tags: ['classic'] }, { title: 'Dune' }];
  assert.deepEqual(booksWithTag(shelf, 'Classic').map((book) => book.title), ['Emma']);
});
`;
const CSV = `const FIELDS = ['title', 'author', 'year', 'tags'];

/** Put quotes around a value that holds a comma, a quote or a new line. */
function cell(value) {
  const text = Array.isArray(value) ? value.join(' ') : String(value ?? '');
  return /[",\\n]/.test(text) ? \`"\${text.replaceAll('"', '""')}"\` : text;
}

export function toCsv(shelf) {
  return [FIELDS, ...shelf.map((book) => FIELDS.map((field) => cell(book[field])))]
    .map((row) => row.join(','))
    .join('\\n');
}
`;
const CSV_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCsv } from '../src/index.js';

test('the CSV has a header, quotes commas, and joins tags', () => {
  const shelf = [{ title: 'Emma', author: 'Austen, Jane', year: 1815, tags: ['classic', 'novel'] }];
  assert.equal(toCsv(shelf), 'title,author,year,tags\\nEmma,"Austen, Jane",1815,classic novel');
});
`;

async function plan(a) {
  a.say('I will look at the project first.');
  await a.do('Reading src/index.js', 1.2);
  await a.do('Reading src/text-export.js', 1.2);
  await a.do('Reading test/shelf.test.js', 1);
  await a.tool('submit_plan', {
    summary: 'Tags and the CSV export touch different code, so two workers can build them at the same time. Both store tags as a list of lower-case words in book.tags.',
    tasks: [
      { title: 'Tag books and find them', detail: 'Add src/tags.js with addTag(book, tag) and booksWithTag(shelf, tag). Export both from src/index.js. Add tests.', files: ['src/tags.js', 'src/index.js', 'test/tags.test.js'] },
      { title: 'Export the shelf as CSV', detail: 'Add src/csv.js with toCsv(shelf). Columns: title, author, year, tags. Remove src/text-export.js. Export toCsv from src/index.js. Add tests.', files: ['src/csv.js', 'src/index.js', 'test/csv.test.js'] },
    ],
  });
}

async function tags(a) {
  await a.do('Reading src/index.js', 1.2);
  await a.write('src/tags.js', TAGS);
  await a.tool('send_message', { to: 'all', message: 'Tags are stored in book.tags as a list of lower-case words. The field is missing when a book has none.' });
  const line = "export { addTag, booksWithTag } from './tags.js';\n";
  if (!a.read('src/index.js').includes(line)) await a.write('src/index.js', `${a.read('src/index.js')}${line}`);
  await a.write('test/tags.test.js', TAGS_TEST);
  await a.do('Running the tests', 1);
  await a.tool('run_tests');
  await a.tool('remember', { fact: 'Tags are lower-case words in book.tags, and the field is missing when a book has none.' });
  await a.do('Drawing two ways to show a tag', 1);
  await a.tool('show_person', { content: label(14, '#e2ebe4', '#2f5d49', '#e2ebe4'), caption: 'Soft and filled', group: 'How a tag looks' });
  await a.tool('show_person', { content: label(3, 'none', '#6b3b2a', '#a9785f'), caption: 'Square with a line', group: 'How a tag looks' });
  await a.tool('finish_task', { summary: 'Readers can add tags to a book and find books by tag. Tags ignore upper case and repeats.' });
}

/** Two ways to draw a tag, for the person to choose from. */
const label = (corner, fill, ink, edge) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 150" font-family="Georgia, serif">
  <rect width="320" height="150" fill="#f3efe6"/><text x="24" y="48" font-size="22" fill="#2b2a28">Middlemarch</text><text x="24" y="72" font-size="13" fill="#6d6a63">George Eliot, 1871</text>
  ${['classic', 'novel', 'to read'].map((word, i) => `<rect x="${24 + i * 86}" y="94" width="78" height="28" rx="${corner}" fill="${fill}" stroke="${edge}"/><text x="${63 + i * 86}" y="113" font-size="13" text-anchor="middle" fill="${ink}">${word}</text>`).join('')}
</svg>`;

async function csv(a) {
  const old = a.exists('src/text-export.js'); // a second job in the same project does not have it any more
  if (old) await a.do('Reading src/text-export.js', 1.6);
  await a.write('src/csv.js', CSV);
  await a.do('Reading new messages', 0.8);
  await a.tool('check_messages');
  a.say('A book without tags has no tags field, so the export must accept that.');
  const removed = old && await a.remove('src/text-export.js');
  const index = a.read('src/index.js');
  const line = "export { toCsv } from './csv.js';\n";
  if (!index.includes(line)) await a.write('src/index.js', `${removed ? index.replace(OLD_EXPORT, '') : index}${line}`);
  await a.write('test/csv.test.js', CSV_TEST);
  await a.do('Running the tests', 1);
  await a.tool('run_tests');
  await a.tool('finish_task', {
    summary: `The shelf can be exported as CSV, with quotes where a value needs them.${removed ? ' The old text export is gone.' : ''}`,
    ...(removed ? {} : { concerns: 'The old text export is still there, because removing it was refused.' }),
  });
}

async function review(a, task) {
  if (task?.conflicts) {
    a.say('Both tasks added a line at the end of src/index.js. Both lines are needed.');
    const gone = !a.exists('src/text-export.js');
    for (const file of task.conflicts) {
      const both = a.read(file).replace(/^(<{7}|={7}|>{7}).*\n/gm, '');
      await a.write(file, gone ? both.replace(OLD_EXPORT, '') : both);
    }
    await a.tool('submit_review', { summary: 'Kept the exports of both tasks.', concerns: [] });
    return;
  }
  await a.do('Reading the full difference', 1.8);
  await a.do('Running the tests', 1);
  await a.tool('run_tests');
  await a.tool('submit_review', {
    summary: 'Readers can now tag books, find books by tag, and export their shelf as CSV. The export includes the tags.',
    concerns: ['Anyone who still imports the old text export must change to toCsv.'],
  });
}

// What each scripted agent of the practice swarm says about the small bookshelf project.
const EXPORT = 'src/text-export.js';
const LOOKS = [
  { verdict: 'needs work', summary: 'It works for normal books. A title that is only spaces gets through.', findings: [{ title: 'A title of only spaces is accepted', detail: 'addBook checks only that the title is not empty. Trim it before the check.', where: 'src/index.js, line 2', level: 'high' }] },
  { verdict: 'needs work', summary: 'Two kinds of incomplete books cause odd results.', findings: [{ title: 'Spaces count as a title', detail: 'A book with the title "  " is added. The person then sees an empty line.', where: 'src/index.js, line 2', level: 'medium' }, { title: 'A book without an author shows as "undefined"', detail: 'toText prints the author without a check. Leave the brackets out when there is no author.', where: `${EXPORT}, line 2`, level: 'high' }] },
  { verdict: 'ready', summary: 'It reads no outside input and holds no secrets.', findings: [] },
  { verdict: 'needs work', summary: 'The export has no test at all.', findings: [{ title: 'toText has no test', detail: 'A mistake in the export would not be noticed. Add one test with two books.', where: 'test/shelf.test.js', level: 'medium' }] },
  { verdict: 'ready', summary: 'Small and clear. One file could go.', findings: [{ title: 'Put toText in index.js', detail: 'A file for one short function is more than this project needs.', where: EXPORT, level: 'low' }] },
  { verdict: 'needs work', summary: 'Errors are clear, but the export hides a problem.', findings: [{ title: 'A missing author is printed and not reported', detail: 'The export shows the word "undefined" to the person.', where: `${EXPORT}, line 2`, level: 'medium' }] },
  { verdict: 'ready', summary: 'Good names and short functions.', findings: [{ title: 'Keep each export in its own file', detail: 'More exports will come, and the split makes each one easy to find.', where: EXPORT, level: 'low' }] },
  { verdict: 'ready', summary: 'It follows one style in all files.', findings: [{ title: 'The export is not tested', detail: 'The other functions have tests, so this one stands out.', where: 'test/shelf.test.js', level: 'low' }] },
];

// The megaswarm looks at a larger project, practice/library.js. Its scripted agents search their own files for
// words, so what they report is really there. That is all they can do: they do not understand the code.
const has = (words) => (code) => words.test(code);
const FAULTS = {
  spaces: { title: 'A name of only spaces is accepted', detail: 'The check looks only for an empty name. Trim the name before the check.', find: has(/if \(!name\)/) },
  missing: { title: 'A missing person shows as "undefined"', detail: 'The text uses the name without a check, so an incomplete record prints "undefined".', find: has(/\$\{item\.person\}/) },
  silent: { title: 'An error is thrown away', detail: 'An empty catch hides that saving failed. Tell the person, or let the error through.', find: has(/catch \{\}/) },
  guess: { title: 'A code can be guessed', detail: 'Math.random is not made for secrets. Use randomInt from node:crypto.', find: has(/Math\.random/) },
  again: { title: 'The same small function is written again', detail: 'This file has its own copy of pad. Keep one copy and import it.', find: has(/const pad =/) },
  key: { title: 'A key is written in the code', detail: 'Everyone who can read the code can use it. Read it from the environment.', find: has(/_KEY = '/) }, // a false alarm on purpose
  todo: { title: 'Work is left open in the code', detail: 'A comment says that this part is not finished.', find: has(/TODO/) },
};
const EYES = { Correctness: ['spaces', 'guess'], 'Edge cases': ['spaces', 'missing'], Security: ['guess', 'key'], Tests: ['todo'], Simplicity: ['again'], Errors: ['silent', 'missing'], Fit: ['again', 'todo'], Reading: ['todo'] };
const HARD = { spaces: 'high', guess: 'high', key: 'high', silent: 'high', missing: 'medium', again: 'low', todo: 'low' };

async function lookAtPart(a, task) {
  const found = [];
  const eyes = EYES[task.angle] ?? ['todo'];
  if (task.id % 97 === 13) await a.do(`Reading ${task.files[0]} again and again`, 45); // one that gets stuck, for the list
  for (const [i, file] of task.files.entries()) {
    await a.do(`Reading ${file}`, 1 + ((task.id + i) % 5) * 0.8);
    const code = a.read(file);
    for (const eye of eyes) if (FAULTS[eye].find(code)) found.push({ title: FAULTS[eye].title, detail: FAULTS[eye].detail, where: `${file}, line ${code.split('\n').findIndex(FAULTS[eye].find) + 1}`, level: HARD[eye] });
  }
  await a.do(`Thinking about ${task.angle.toLowerCase()}`, 1 + (task.id % 4) * 0.6);
  await a.tool('submit_findings', { verdict: found.some((item) => item.level !== 'low') ? 'needs work' : 'ready', summary: found.length ? `${found.length} thing${found.length > 1 ? 's' : ''} to look at.` : 'Nothing from this angle.', findings: found.slice(0, 6) });
}

// Research reads made-up pages, practice/pages.js. A finding is the sentence that has the words.
async function readPages(a, task) {
  const found = [];
  for (const [i, file] of task.files.entries()) {
    await a.do(`Reading ${file}`, 1.5 + ((task.id + i) % 5) * 0.8);
    const lines = a.read(file).split('\n');
    for (const claim of Object.values(CLAIMS)) {
      const quote = claim.angle === task.angle && lines.find((line) => claim.find.test(line));
      if (quote) found.push({ title: claim.title, detail: `The page says: "${quote}"`, where: file, quote, level: claim.level });
    }
  }
  await a.do(`Thinking about ${task.angle.toLowerCase()}`, 1 + (task.id % 4) * 0.6);
  const give = (findings) => a.tool('submit_findings', { verdict: 'unsure', summary: findings.length ? `${findings.length} thing${findings.length > 1 ? 's' : ''} that the page says.` : 'The page says nothing about this.', findings });
  if (task.id % 40 === 13 && found.length) { // one agent quotes badly on purpose, and must correct it
    await give(found.map((item) => ({ ...item, quote: item.quote.replace(/\d+%/, '90%') })));
    await a.do('Copying the exact words from the page', 1.5);
  }
  await give(found);
}

/** The second look opens the page and reads what stands around the quote. */
async function checkPage(a, { findings: [{ title, where, quote }] }) {
  const [file] = where.match(/sources\/[^\s,;]+/);
  await a.do(`Reading ${file}`, 1.5);
  await a.do('Reading what stands around the quote', 1.5);
  const guess = /forecast/.test(a.read(file)) && /forecast/.test(quote);
  await a.tool('submit_check', guess ? { verdict: 'does not hold', reason: 'The page has these words, but it calls them a forecast. Nobody has counted it.' } : { verdict: 'holds', reason: `Checked in ${a.read(file).match(/^title: (.+)$/m)[1]}. The page says this, and nothing around it takes it back.` });
}

async function joinPages(a, task) {
  await a.do(`Reading ${task.findings.length} findings`, 1.5);
  await a.do('Putting the same claims together', 2);
  const groups = new Map();
  for (const item of task.findings) groups.set(item.title, [...(groups.get(item.title) ?? []), item]);
  const pages = (title) => (groups.get(title) ?? []).reduce((sum, item) => sum + (item.said ?? item.from.length), 0);
  const [more, same, other] = [CLAIMS.more, CLAIMS.same, CLAIMS.other].map(({ title }) => pages(title));
  const ids = (title) => (groups.get(title) ?? []).map((item) => item.id);
  const last = task.id === 0;
  await a.tool('submit_merge', {
    summary: last ? `${more} pages report more visits after longer hours, and ${same} report no change. In ${other} places something else changed in the same months, so these pages do not show that the hours were the reason.` : 'Done.',
    findings: [...groups].map(([title, items]) => ({ title, detail: pages(title) > 1 ? `${pages(title)} pages say this.` : items[0].detail, where: [...new Set(items.map((item) => item.where))].slice(0, 3).join('; '), from: items.map((item) => item.id) })),
    splits: last && more && same ? [{ question: 'Did visits rise?', sides: [{ view: 'Yes, in the first year.', from: ids(CLAIMS.more.title) }, { view: 'No, they stayed the same.', from: ids(CLAIMS.same.title) }] }] : [],
  });
}

// The practice fixes. In the small project the script knows the repair of each finding.
const TITLE_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addBook } from '../src/index.js';

test('a title of only spaces is refused', () => {
  assert.throws(() => addBook([], { title: '   ' }), /title/);
});
`;
const EXPORT_TEST = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toText } from '../src/index.js';

test('the export has one line for each book', () => {
  const shelf = [{ title: 'Emma', author: 'Jane Austen' }, { title: 'Dune', author: 'Frank Herbert' }];
  assert.equal(toText(shelf), 'Emma (Jane Austen)\\nDune (Frank Herbert)');
});
`;
const NO_AUTHOR_TEST = `
test('a book without an author shows only its title', () => {
  assert.equal(toText([{ title: 'Beowulf' }]), 'Beowulf');
});
`;
const SMALL = { title: /^A title of only spaces/, author: /^A book without an author/, test: /^The export has no test/, join: /^Put toText/, apart: /^Keep each export/ };
const wants = (repairs, name) => repairs.some((item) => SMALL[name].test(item.title));

async function planRepairs(a, repairs) {
  a.say('I will open each place first, to see if the finding is right.');
  for (const file of [...new Set(repairs.flatMap((item) => item.where.match(/[\w./-]+\.js/g) ?? []))].slice(0, 5)) await a.do(`Reading ${file}`, 1.2);
  const large = !a.exists('src/index.js');
  const tasks = [];
  if (large) {
    const areas = readdirSync('src');
    const share = Math.ceil(areas.length / 4);
    for (let i = 0; i < areas.length; i += share) {
      const mine = areas.slice(i, i + share);
      tasks.push({ title: `Repair ${mine.join(' and ')}`, detail: `Repair in ${mine.join(' and ')}: ${repairs.map((item) => item.title).join('; ')}.`, files: mine.map((area) => `src/${area}/`) });
    }
  } else {
    const mine = (names) => repairs.filter((item) => names.some((name) => SMALL[name].test(item.title)));
    for (const [names, title, files] of [[['title'], 'Refuse a title of only spaces', ['src/index.js', 'test/title.test.js']], [['author', 'test', 'join', 'apart'], 'Repair the text export', [EXPORT, 'test/export.test.js']]]) {
      const own = mine(names);
      if (own.length) tasks.push({ title, detail: own.map((item) => `${item.title}. ${item.detail} Place: ${item.where}.`).join('\n'), files });
    }
  }
  await a.tool('submit_plan', { summary: tasks.length > 1 ? 'The findings touch different files, so workers can repair them at the same time.' : 'This is one small repair.', tasks });
}

async function repairSmall(a, { title, detail }) {
  if (title.startsWith('Refuse')) {
    await a.do('Reading src/index.js', 1.2);
    await a.write('test/title.test.js', TITLE_TEST);
    await a.do('Running the tests, which must fail now', 1);
    await a.tool('run_tests');
    await a.write('src/index.js', a.read('src/index.js').replace('if (!book.title)', 'if (!book.title?.trim())'));
    await a.do('Running the tests again', 1);
    await a.tool('run_tests');
    await a.tool('finish_task', { summary: 'A title of only spaces is refused, with the same message as an empty one. A new test shows it.' });
    return;
  }
  const has = (name) => detail.split('\n').some((line) => SMALL[name].test(line));
  const done = [];
  await a.do(`Reading ${EXPORT}`, 1.2);
  if (has('author')) {
    await a.write(EXPORT, a.read(EXPORT).replace('`${book.title} (${book.author})`', '(book.author ? `${book.title} (${book.author})` : book.title)'));
    done.push('A book without an author shows only its title.');
  }
  if (has('author') || has('test')) { await a.write('test/export.test.js', EXPORT_TEST + (has('author') ? NO_AUTHOR_TEST : '')); done.push('The export has tests.'); }
  if (has('join') && !has('apart')) {
    await a.write('src/index.js', a.read('src/index.js').replace(OLD_EXPORT, a.read(EXPORT)));
    await a.do(`Removing ${EXPORT}`, 0.5);
    rmSync(EXPORT);
    done.push('toText is in src/index.js now.');
  }
  await a.do('Running the tests', 1);
  await a.tool('run_tests');
  await a.tool('finish_task', { summary: done.join(' ') || 'Nothing had to change.', ...(has('apart') ? { concerns: has('join') ? 'Two findings ask for the opposite, so the export stays in its own file.' : 'The export already has its own file, so nothing changed for that.' } : {}) });
}

/** In the larger project a repair is a plain change of words, in each file that has the fault. */
const REPAIRS = {
  spaces: (code) => code.replace('if (!name)', 'if (!name?.trim())'),
  missing: (code) => code.replace('${item.person}', "${item.person ?? 'nobody yet'}"),
  silent: (code) => code.replace('  try { await store.write(items); } catch {}', '  await store.write(items);'),
  guess: (code) => code.replace('Math.floor(Math.random() * 10000)', 'randomInt(10_000)').replace('\n\n', "\n\nimport { randomInt } from 'node:crypto';\n\n"),
};
async function repairLarge(a, { files, detail }) {
  const chosen = Object.keys(REPAIRS).filter((name) => detail.includes(FAULTS[name].title));
  const changed = [];
  for (const file of files.flatMap((area) => readdirSync(area).map((name) => `${area}${name}`))) {
    const code = a.read(file);
    const faults = chosen.filter((name) => FAULTS[name].find(code));
    if (!faults.length) continue;
    await a.do(`Reading ${file}`, 0.8);
    await a.write(file, faults.reduce((text, name) => REPAIRS[name](text), code));
    changed.push(file);
  }
  await a.tool('finish_task', { summary: changed.length ? `Repaired ${changed.length} file${changed.length > 1 ? 's' : ''}.` : 'No file here had one of the chosen problems.' });
}

async function reviewRepairs(a, repairs) {
  await a.do('Reading the full difference', 1.8);
  await a.do('Opening the place of each finding again', 1.5);
  await a.tool('run_tests');
  const large = !a.exists('src/index.js');
  const left = large ? repairs.filter((item) => !Object.keys(REPAIRS).some((name) => FAULTS[name].title === item.title)) : [];
  const concerns = left.map((item) => (item.title === FAULTS.key.title ? 'The key in the code is an example for the help text and opens nothing, so it stays.' : `Not repaired: ${item.title}. The script of this practice has no repair for it.`));
  if (!large && wants(repairs, 'apart')) concerns.push(wants(repairs, 'join') ? 'Two findings ask for the opposite. The export stays in its own file.' : 'The export already has its own file, so nothing changed for that finding.');
  const settled = repairs.length - Math.min(concerns.length, repairs.length);
  await a.tool('submit_review', { summary: settled === repairs.length ? (settled === 1 ? 'The finding is settled, with a small change.' : `All ${settled} findings are settled, each with a small change.`) : `${settled} of the ${repairs.length} findings are settled, each with a small change.`, concerns });
}

async function look(a, task) {
  if (task.files?.[0].startsWith('sources/')) return readPages(a, task);
  if (task.files) return lookAtPart(a, task);
  await a.do('Reading src/index.js', 1 + (task.id % 3));
  await a.do(`Reading ${EXPORT}`, 1 + (task.id % 4) * 0.7);
  await a.do(`Thinking about ${task.angle.toLowerCase()}`, 1.5);
  await a.tool('submit_findings', LOOKS[(task.id - 1) % LOOKS.length]);
}

/** The second look. In the larger project it really opens the places. It also reads the line before, where a comment can explain it. */
async function check(a, { findings: [{ title, where, quote }] }) {
  if (where.startsWith('sources/')) return checkPage(a, { findings: [{ title, where, quote }] });
  const fault = Object.values(FAULTS).find((item) => item.title === title);
  const places = [...where.matchAll(/(\S+), line (\d+)/g)].map(([, file, line]) => ({ file, line: Number(line) }));
  for (const { file } of places) await a.do(`Reading ${file}`, 1.2);
  await a.do('Looking for what would make it wrong', 1.5);
  if (!fault) { await a.tool('submit_check', { verdict: 'holds', reason: `Scripted answer: ${where} is as the finding says.` }); return; }
  const lines = places.map(({ file, line }) => a.read(file).split('\n').slice(line - 2, line));
  const wrong = lines.filter(([before, line]) => !fault.find(line) || /opens nothing/.test(before)).length;
  await a.tool('submit_check', wrong ? { verdict: 'does not hold', reason: 'The line above says that this key is an example for the help text and opens nothing.' } : { verdict: 'holds', reason: places.length > 1 ? `The code is there in all ${places.length} places that I opened.` : 'The code is there, and nothing near it prevents this.' });
}

/** A leader joins what has the same title in the same file. The main agent joins what has the same title. */
async function join(a, task) {
  await a.do(`Reading ${task.findings.length} findings`, 1.5);
  await a.do('Putting the same findings together', 2);
  const last = task.id === 0;
  const groups = new Map();
  for (const item of task.findings) { const key = last ? item.title : `${item.title} ${item.where}`; groups.set(key, [...(groups.get(key) ?? []), item]); }
  const places = (items) => [...new Set(items.map((item) => item.where))];
  await a.tool('submit_merge', {
    summary: last ? `The agents found ${groups.size} kinds of problems. The same few come back in many files, so each needs one repair, used everywhere.` : 'Done.',
    findings: [...groups.values()].map((items) => ({ title: items[0].title, detail: last && places(items).length > 1 ? `${items[0].detail} It is in ${places(items).length} places.` : items[0].detail, where: places(items).slice(0, 4).join('; ') + (places(items).length > 4 ? `; and ${places(items).length - 4} more` : ''), from: items.map((item) => item.id) })),
  });
}

async function merge(a, task) {
  if (task.findings[0]?.where.startsWith('sources/')) return joinPages(a, task);
  if (task.findings[0]?.from) return join(a, task);
  await a.do(`Reading ${task.findings.length} findings`, 1.5);
  await a.do('Putting the same findings together', 2);
  const from = (words) => task.findings.filter((item) => words.test(item.title)).map((item) => item.id);
  const inOne = from(/^Put toText/);
  const apart = from(/^Keep each/);
  await a.tool('submit_merge', {
    summary: 'The project is small and clear. Two kinds of incomplete books give a wrong result, and the export has no test.',
    findings: [
      { title: 'A title of only spaces is accepted', detail: 'addBook checks only that the title is not empty. Trim the title before the check.', where: 'src/index.js, line 2', from: from(/spaces/i) },
      { title: 'A book without an author shows as "undefined"', detail: 'toText prints the author without a check. Leave the author out when there is none.', where: `${EXPORT}, line 2`, from: from(/author/) },
      { title: 'The export has no test', detail: 'Add a test for toText with two books.', where: 'test/shelf.test.js', from: from(/test/) },
      { title: 'Put toText in index.js', detail: 'A file for one short function is more than this project needs.', where: EXPORT, from: inOne },
      { title: 'Keep each export in its own file', detail: 'More exports will come, and the split makes each one easy to find.', where: EXPORT, from: apart },
    ],
    splits: [{ question: 'Does the export need its own file?', sides: [{ view: 'No. It is one short function.', from: inOne }, { view: 'Yes. More exports will come.', from: apart }] }],
  });
}

export async function steps(agent, role, task) {
  if (role === 'look') return look(agent, task);
  if (role === 'merge') return merge(agent, task);
  if (role === 'check') return check(agent, task);
  await agent.tool('todo_list');
  if (task?.repairs && !task.conflicts) return role === 'plan' ? planRepairs(agent, task.repairs) : reviewRepairs(agent, task.repairs);
  if (role === 'work' && /^Repair /.test(task.title) && task.files[0].endsWith('/')) return repairLarge(agent, task);
  if (role === 'work' && /^(Refuse a title|Repair the text)/.test(task.title)) return repairSmall(agent, task);
  if (role === 'plan') return plan(agent);
  if (role === 'goal') { await agent.do('Checking the goal', 1.5); await agent.tool('submit_goal', { met: true, why: 'Scripted answer: the tags, the CSV export and their tests are there.' }); return; }
  if (role === 'review') return review(agent, task);
  return task.id === 1 ? tags(agent) : csv(agent);
}
