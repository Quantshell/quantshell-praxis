// What the agents know about a project, and the jobs that the person saved for later.
// An agent can only suggest a fact. It reaches other agents after the person keeps it.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectState } from './config.js';
import { redact } from './redact.js';
import { oneLine } from './text.js';

const LONGEST = 400;
const MOST = 200;
const FOR_AGENTS = 6000; // characters
const same = (a, b) => a.toLowerCase().replace(/[\s.]+/g, ' ').trim() === b.toLowerCase().replace(/[\s.]+/g, ' ').trim();
const fact = (text, by) => ({ id: randomBytes(4).toString('hex'), text: oneLine(redact(String(text ?? '')), LONGEST), by, at: Date.now() });

export class Memory {
  constructor(project) {
    const folder = projectState(project);
    this.file = join(folder, 'memory.json');
    this.old = join(folder, 'notes.md');
  }

  read() {
    const empty = { facts: [], waiting: [], later: [] };
    if (existsSync(this.file)) return { ...empty, ...JSON.parse(readFileSync(this.file, 'utf8')) };
    // Before 0.8 agents saved notes without asking, so the person has not seen these.
    const notes = existsSync(this.old) ? readFileSync(this.old, 'utf8').split('\n').filter((line) => line.startsWith('- ')) : [];
    return { ...empty, waiting: notes.slice(-50).map((line, i) => ({ ...fact(line.slice(2), 'an earlier job'), id: `old-${i}` })) };
  }

  write(data) {
    writeFileSync(`${this.file}.new`, JSON.stringify(data, null, 1), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }

  /** An agent suggests a fact. */
  suggest(text, by) {
    const data = this.read();
    const next = fact(text, by);
    if (!next.text) return 'Nothing to save.';
    if (data.facts.some((item) => same(item.text, next.text))) return 'The project already has this fact.';
    if (!data.waiting.some((item) => same(item.text, next.text))) this.write({ ...data, waiting: [...data.waiting, next].slice(-MOST) });
    return 'Suggested. The person decides if later agents get it.';
  }

  /** What the person does: keep, change, forget, add, or save a job for later. */
  do({ do: name, id, text }) {
    const data = this.read();
    const without = (list) => list.filter((item) => item.id !== id);
    const own = text === undefined ? null : oneLine(redact(String(text)), LONGEST);
    if (own === '' && name !== 'later') throw new Error('Write the fact first.');
    if (name === 'keep') {
      const found = data.waiting.find((item) => item.id === id);
      if (!found) throw new Error('That suggestion is no longer there.');
      if (data.facts.length >= MOST) throw new Error('The list is full. Remove a fact first.');
      this.write({ ...data, waiting: without(data.waiting), facts: [...data.facts, { ...found, text: own ?? found.text }] });
    } else if (name === 'change') this.write({ ...data, facts: data.facts.map((item) => (item.id === id ? { ...item, text: own } : item)) });
    else if (name === 'forget') this.write({ ...data, facts: without(data.facts), waiting: without(data.waiting) });
    else if (name === 'add') this.write({ ...data, facts: [...data.facts, fact(text, 'you')].slice(-MOST) });
    else if (name === 'later') {
      const job = redact(String(text ?? '')).trim().slice(0, 20_000);
      if (!job) throw new Error('Describe the job first.');
      this.write({ ...data, later: [{ id: randomBytes(4).toString('hex'), text: job, at: Date.now() }, ...data.later].slice(0, MOST) });
    } else if (name === 'done') this.write({ ...data, later: without(data.later) });
    else throw new Error('Not found.');
  }

  /** The kept facts, for an agent's instructions. The newest ones come first if there are too many. */
  forAgents() {
    let room = FOR_AGENTS;
    return this.read().facts.toReversed().filter((item) => (room -= item.text.length + 3) > 0).toReversed().map((item) => `- ${item.text}`).join('\n');
  }
}
