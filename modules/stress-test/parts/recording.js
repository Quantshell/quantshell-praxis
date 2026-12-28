// Reads the record of a stress test and says what every wallet was doing at any moment.
// A record is three files: events.jsonl, blocks.csv and run.json (see README.md). Nothing here
// fills a gap: what the files do not say is null, and the page leaves it out.

export const STATES = ['not sent', 'sent', 'in the queue', 'in a block', 'refused', 'gave up'];
const [IDLE, SENT, QUEUED, DONE, REFUSED, GAVE_UP] = [0, 1, 2, 3, 4, 5];
const AFTER = { built: IDLE, submitted: SENT, retried: SENT, accepted: QUEUED, rejected: REFUSED, in_block: DONE, gave_up: GAVE_UP };

const number = (value) => (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

export function readCsv(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/).map((line) => line.split(','));
  return rows.filter((row) => row.length === head.length).map((row) => Object.fromEntries(head.map((name, i) => [name.trim(), row[i].trim()])));
}

/** `texts` is { events, blocks, run }. Only events is needed. */
export function readRecording({ events, blocks = '', run = '{}' }) {
  const about = JSON.parse(run);
  const list = events.trim().split('\n').map((line, i) => {
    let event;
    try { event = JSON.parse(line); } catch { throw new Error(`Line ${i + 1} of the events is not JSON.`); }
    if (!Object.hasOwn(AFTER, event.event)) throw new Error(`Line ${i + 1} has the event "${String(event.event).slice(0, 40)}", which this module does not know.`);
    const time = number(event.t);
    if (time === null || number(event.wallet) === null) throw new Error(`Line ${i + 1} needs a wallet and a time, t.`);
    return { wallet: Number(event.wallet), time, state: AFTER[event.event], attempt: number(event.attempt), block: number(event.block), why: event.reason ? String(event.reason).slice(0, 300) : null };
  });
  // A wallet that was prepared but never sent anything is not part of the test.
  const wallets = [...new Set(list.filter((event) => event.state !== IDLE).map((event) => event.wallet))].sort((a, b) => a - b);
  const place = new Map(wallets.map((wallet, i) => [wallet, i]));
  const sent = list.filter((event) => event.state === SENT || event.state === QUEUED || event.state === REFUSED).map((event) => event.time);
  if (!sent.length) throw new Error('No transaction was sent in this record.');
  const start = sent.reduce((a, b) => Math.min(a, b));
  // Two events in the same millisecond keep the order of the file.
  const steps = list.filter((event) => place.has(event.wallet)).map((event) => ({ ...event, at: (event.time - start) / 1000, cell: place.get(event.wallet) })).sort((a, b) => a.at - b.at);
  const found = new Map();
  for (const step of steps) if (step.state === DONE && step.block !== null) found.set(step.block, (found.get(step.block) ?? 0) + 1);
  const chain = readCsv(blocks).map((row) => ({
    height: number(row.height), at: (number(row.time_ms) - start) / 1000, count: found.get(number(row.height)) ?? 0,
    used: [['size', row.bytes, row.bytes_limit], ['script memory', row.our_script_memory, row.memory_limit], ['script steps', row.our_script_steps, row.steps_limit], ['script steps', row.total_fill_percent, 100]].flatMap(([name, used, most]) => (number(used) !== null && number(most) ? [{ name, share: number(used) / number(most) }] : [])).sort((a, b) => b.share - a.share),
  })).filter((block) => block.height !== null && Number.isFinite(block.at)).sort((a, b) => a.at - b.at);
  const last = steps.reduce((most, step) => Math.max(most, step.at), 0);
  // "At once" is said only when every wallet sent its first transaction within a second.
  const first = new Map();
  for (const step of steps) if (step.state !== IDLE && !first.has(step.cell)) first.set(step.cell, step.at);
  const together = [...first.values()].every((at) => at <= 1);
  return { about, together, wallets, steps, blocks: chain.filter((block) => block.at >= 0 && block.at <= last + 1), length: last, start };
}

/** Moves through a recording. `to(seconds)` gives the steps that happened since the last call, or null after a jump back. */
export class Playback {
  constructor(recording) { this.recording = recording; this.reset(); }

  reset() {
    const { wallets } = this.recording;
    this.next = 0;
    this.at = -Infinity;
    this.state = new Uint8Array(wallets.length);
    this.counts = STATES.map(() => 0);
    this.counts[IDLE] = wallets.length;
    this.refusals = 0;
  }

  to(at) {
    const back = at < this.at;
    if (back) this.reset();
    this.at = at;
    const { steps } = this.recording;
    const news = [];
    while (this.next < steps.length && steps[this.next].at <= at) {
      const step = steps[this.next];
      this.next += 1;
      const old = this.state[step.cell];
      if (old === DONE) continue; // a late answer about an earlier try changes nothing
      this.counts[old] -= 1;
      this.counts[step.state] += 1;
      this.state[step.cell] = step.state;
      if (step.state === REFUSED) this.refusals += 1;
      news.push(step);
    }
    return back ? null : news;
  }

  /** What happened to one wallet until now. */
  story(cell) { return this.recording.steps.filter((step) => step.cell === cell && step.at <= this.at); }
}

/** Minutes and seconds, or hours, minutes and seconds. */
export function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const two = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(whole / 3600);
  return `${hours ? `${hours}:${two(Math.floor(whole / 60) % 60)}` : Math.floor(whole / 60)}:${two(whole % 60)}`;
}
