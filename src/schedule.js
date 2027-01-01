// Jobs that start at a time. They are kept with the project, and run only while this tool is
// open on that project. A job starts late only if the computer was busy or asleep for a short time.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectState } from './config.js';
import { redact } from './redact.js';

const MOST = 50;
const LATE_MS = 60 * 60_000; // later than this, the person decides
export const REPEATS = ['once', 'daily', 'weekdays', 'weekly'];

/** The next time after `after`, in the computer's own time zone, or null when there is none. */
export function nextTime({ repeat, time, date, day }, after = Date.now()) {
  const [hour, minute] = time.split(':').map(Number);
  if (repeat === 'once') {
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    const at = new Date(year, month - 1, dayOfMonth, hour, minute).getTime();
    return at > after ? at : null;
  }
  const start = new Date(after);
  for (let days = 0; days <= 8; days += 1) {
    const at = new Date(start.getFullYear(), start.getMonth(), start.getDate() + days, hour, minute);
    const right = repeat === 'daily' || (repeat === 'weekdays' ? at.getDay() % 6 !== 0 : at.getDay() === day);
    if (right && at.getTime() > after) return at.getTime();
  }
  return null;
}

function checkWhen({ repeat, time, date, day }) {
  if (!REPEATS.includes(repeat)) throw new Error('Choose how often the job runs.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '')) throw new Error('Choose a time.');
  if (repeat === 'once' && !/^\d{4}-\d\d-\d\d$/.test(date ?? '')) throw new Error('Choose a date.');
  if (repeat === 'weekly' && !(Number.isInteger(day) && day >= 0 && day <= 6)) throw new Error('Choose a day of the week.');
  return { repeat, time, ...(repeat === 'once' ? { date } : {}), ...(repeat === 'weekly' ? { day } : {}) };
}

export class Schedule {
  constructor(project) { this.file = join(projectState(project), 'schedule.json'); }

  read() {
    if (!existsSync(this.file)) return [];
    try {
      const list = JSON.parse(readFileSync(this.file, 'utf8'));
      if (Array.isArray(list)) return list;
    } catch { /* it is damaged */ }
    renameSync(this.file, `${this.file}.damaged`); // kept for the person, so that new jobs can be planned
    console.error(`The schedule could not be read, so it is empty now. The old file is ${this.file}.damaged`);
    return [];
  }

  write(list) {
    writeFileSync(`${this.file}.new`, JSON.stringify(list, null, 1), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }

  add({ job, when, choices, auto }, now = Date.now()) {
    const text = redact(String(job ?? '')).trim().slice(0, 20_000);
    if (!text) throw new Error('Describe the job first.');
    const list = this.read();
    if (list.length >= MOST) throw new Error('The schedule is full. Remove a job first.');
    const checked = checkWhen(when ?? {});
    const next = nextTime(checked, now);
    if (!next) throw new Error('That time is in the past.');
    this.write([...list, { id: randomBytes(4).toString('hex'), job: text, when: checked, choices, auto: auto === true, next, missed: null, last: null }]);
  }

  change(id, change) { this.write(this.read().map((item) => (item.id === id ? { ...item, ...change } : item))); }
  remove(id) { this.write(this.read().filter((item) => item.id !== id)); }
  find(id) {
    const found = this.read().find((item) => item.id === id);
    if (!found) throw new Error('That job is no longer in the schedule.');
    return found;
  }

  /** The jobs to start now. The ones that are too late are marked as missed. */
  due(now = Date.now()) {
    const list = this.read();
    const late = list.filter((item) => item.next && now - item.next > LATE_MS);
    if (late.length) this.write(list.map((item) => (late.includes(item) ? { ...item, missed: item.next, next: nextTime(item.when, now) } : item)));
    return list.filter((item) => item.next && item.next <= now && !late.includes(item));
  }

  /** A job was started, or could not start. One that runs once leaves the list when it has started. */
  ran(id, last, now = Date.now()) {
    const item = this.find(id);
    const next = item.next && item.next > now ? item.next : nextTime(item.when, now);
    if (!next && !last.problem) this.remove(id);
    else this.change(id, { last: { ...last, at: now }, next, missed: last.problem ? now : null });
  }
}
