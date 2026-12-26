// Hundreds of scripted agents in one review: the start, the limits, the stops, and going on after a restart.
import './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { goodSize, split } from '../src/parts.js';
import { computerHolds, LIMITED, Queue } from '../src/queue.js';
import { readPage, sourceOf } from '../src/sources.js';
import { Swarm } from '../src/swarm.js';

const until = async (check, seconds = 40) => { for (const end = Date.now() + seconds * 1000; !check(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, `not in time: ${check}`); };
async function large(t, answer) {
  const app = new App({ practice: true });
  t.after(() => { for (const run of app.jobs.values()) run.stop(); });
  if (answer) app.on('ask', (ask) => { assert.equal(ask.kind, 'trial'); app.run.answer(ask.id, answer); });
  await app.practiseLarge();
  return app;
}
const ran = (run) => run.state.agents.filter((agent) => agent.role === 'look').length;
const seats = (run, status) => (run.state.swarm.seats ?? []).filter((seat) => seat.status === status).length;

test('320 agents: the trial comes first, no more than allowed run at once, and the counts are right', { timeout: 120_000 }, async (t) => {
  const app = await large(t);
  let most = 0;
  app.on('change', () => { most = Math.max(most, app.run.live.size); });
  await until(() => app.run.state.phase === 'trial ready');
  assert.equal(ran(app.run), 8);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(ran(app.run), 8, 'nothing starts before the yes');
  app.run.answer([...app.run.answers.keys()][0], { start: true, atOnce: 12 });
  assert.equal(await app.finished, 'reviewed');
  const { swarm, report, agents, copies } = app.run.state;
  assert.ok(most <= 12, `${most} at once`);
  assert.equal(seats(app.run, 'done'), 320);
  assert.equal(report.looked, 320);
  assert.ok(swarm.teams.length > 1 && swarm.teams.every((team) => team.status === 'done'));
  const key = report.findings.find((finding) => /^A key/.test(finding.title));
  assert.equal(key.check.verdict, 'does not hold', 'the false alarm is found, and it stays in the report');
  assert.ok(report.findings.filter((finding) => finding.level === 'high' && finding !== key).every((finding) => finding.check.verdict === 'holds'));
  const names = new Set(agents.filter((agent) => agent.role === 'look').map((agent) => agent.name));
  for (const finding of report.findings) {
    assert.equal(new Set(finding.by).size, finding.by.length, 'nobody counts twice');
    assert.ok(finding.by.length <= finding.asked.of && finding.by.every((name) => names.has(name)));
  }
  assert.ok(agents.filter((agent) => agent.role === 'look').every((agent) => !agent.activity.length), 'what they did is in files');
  assert.ok(app.run.whole('bee-1').activity.length);
  assert.deepEqual(copies, {});
});

test('without a yes, only the trial is reported', { timeout: 60_000 }, async (t) => {
  const app = await large(t, { start: false });
  assert.equal(await app.finished, 'reviewed');
  assert.equal(ran(app.run), 8);
  assert.equal(app.run.state.report.looked, 8);
});

test('one agent can be stopped, all can be stopped, and the rest goes on after a restart', { timeout: 120_000 }, async (t) => {
  const app = await large(t, { start: true });
  await until(() => seats(app.run, 'done') > 40 && app.run.live.size > 3);
  const live = [...app.run.live.values()].find(({ agent }) => agent.role === 'look' && !agent.result);
  const seat = app.run.state.swarm.seats.find((item) => `bee-${item.id}` === live.agent.name);
  assert.ok(app.run.stopAgent(live.agent.id));
  await until(() => seat.status === 'stopped');
  app.run.stop();
  await app.finished;
  const { id, copies } = app.run.state;
  const done = app.run.state.swarm.seats.filter((item) => item.status === 'done').map((item) => item.id);
  assert.ok(done.length < 320);
  assert.ok(existsSync(copies.view.path), 'the copy stays, so that it can go on');

  // As after a restart: a new app reads it from the disk.
  const again = new App({ practice: true });
  again.project = app.project;
  t.after(() => { for (const run of again.jobs.values()) run.stop(); });
  again.on('ask', () => assert.fail('the person already said yes'));
  again.resume(id);
  assert.equal(await again.finished, 'reviewed');
  const { agents } = again.run.state;
  assert.equal(seats(again.run, 'done'), 319);
  assert.equal(seats(again.run, 'stopped'), 1, 'the one that the person stopped stays stopped');
  for (const item of done) assert.equal(agents.filter((agent) => agent.name === `bee-${item}`).length, 1, 'a finished agent does not run again');
  assert.ok(!existsSync(copies.view.path));
});

test('a service that says no gets a pause, then fewer agents, then slowly more', () => {
  let now = 0;
  const queue = new Queue({ services: ['a', 'b'], most: 8, now: () => now });
  const taken = Array.from({ length: 8 }, () => { const id = queue.next(); queue.take(id); return id; });
  assert.equal(taken.filter((id) => id === 'a').length, 4);
  assert.equal(queue.next(), null);
  queue.slower('a', 1000);
  queue.give('a');
  assert.equal(queue.next(), 'b');
  assert.equal(queue.waitsUntil, null);
  queue.slower('b', 500);
  assert.equal(queue.next(), null);
  assert.equal(queue.waitsUntil, 500);
  now = 1001;
  for (let i = 0; i < 3; i += 1) queue.give('a');
  queue.take('a'); queue.take('a');
  assert.notEqual(queue.next(), 'a', 'half as many as before');
  for (let i = 0; i < 4; i += 1) queue.good('a');
  assert.equal(queue.services.get('a').most, 3);
  for (const text of ['429 Too Many Requests', 'You have hit your limit', 'rate_limit_error']) assert.match(text, LIMITED);
  assert.doesNotMatch('The file has no limit on its size', LIMITED);
  assert.equal(computerHolds(8 * 1024 ** 3), 8);
});

test('no agent starts when one more would go over the limit', () => {
  const agents = Array.from({ length: 4 }, () => ({ role: 'look', status: 'done', tokens: 10_000 }));
  const swarm = (tokenLimit) => Object.defineProperties(Object.create(Swarm.prototype), { crowd: { value: true }, live: { value: new Map([[1, { agent: { tokens: 4000 } }]]) }, tokens: { value: 44_000 }, state: { value: { agents, swarm: { tokenLimit } } } });
  assert.equal(swarm(200_000).room(), true);
  assert.equal(swarm(60_000).room(), false); // 44,000 used, 6,000 still to come, 10,000 more
});

test('a project is split into whole files, each one once', () => {
  const files = Array.from({ length: 50 }, (_, i) => ({ name: `src/${i % 5}/file-${i}.js`, size: 500 + ((i * 7919) % 9000) }));
  const parts = split([...files, { name: 'package-lock.json', size: 90_000 }, { name: 'logo.png', size: 9000 }], 12);
  assert.equal(parts.length, 12);
  assert.deepEqual(parts.flatMap((part) => part.files).sort(), files.map((file) => file.name).sort());
  assert.ok(parts.every((part) => part.files.length && part.title));
  assert.equal(split(files.slice(0, 3), 12).length, 3);
  assert.ok(goodSize(files) >= 1);
});

test('research: 96 agents read 24 pages, and a finding needs words that are really in its page', { timeout: 120_000 }, async (t) => {
  const app = new App({ practice: true });
  t.after(() => app.close());
  app.on('ask', (ask) => app.run.answer(ask.id, { start: true }));
  await app.practiseResearch();
  assert.equal(await app.finished, 'reviewed', app.run.state.note);
  const { report, swarm } = app.run.state;
  assert.equal(swarm.count, 96);
  assert.equal(report.looked, 96);
  assert.equal(report.sources.length, 24);
  assert.ok(report.sources.every(({ title, address, date }) => title && /^https:\/\/\S+\.example\//.test(address) && date));
  assert.ok(report.refused >= 1, 'a wrong quote was refused');
  assert.ok(!JSON.stringify(report).includes('90%'));
  for (const finding of report.findings) {
    assert.ok(finding.sources.length, finding.title);
    for (const { number, quote } of finding.sources) assert.ok(page(app.project, number).includes(quote), quote);
  }
  const by = (words) => report.findings.find((finding) => words.test(finding.title));
  assert.equal(by(/^Visits rose/).sources.length, 16);
  assert.equal(by(/^Visits stayed/).sources.length, 8);
  assert.match(report.summary, /^16 pages report more visits after longer hours, and 8 report no change\. In 6 places/);
  assert.deepEqual(report.splits[0].sides.map((side) => side.by.length), [16, 8]);
  assert.equal(by(/young people/).check.verdict, 'does not hold');
  assert.ok(report.findings.filter((finding) => finding.level === 'high' && finding !== by(/young people/)).every((finding) => finding.check.verdict === 'holds'));
});

const page = (project, number) => { const name = readdirSync(join(project, 'sources')).sort()[number - 1]; return readFileSync(join(project, 'sources', name), 'utf8'); };

test('a source is a page that was read, with its exact words', () => {
  const read = (file) => (file === 'sources/a.md' ? readPage('---\ntitle: A\naddress: javascript:alert(1)\ndate: 2020\n---\nVisits  rose by\n7% in the “first” year.') : null);
  assert.deepEqual(sourceOf({ where: 'sources/a.md, line 2', quote: 'visits rose by 7% in the "first" year' }, read).source, { file: 'sources/a.md', quote: 'visits rose by 7% in the "first" year' });
  assert.match(sourceOf({ where: 'sources/a.md', quote: 'visits rose by 70% in the first year' }, read).problem, /not in/);
  assert.match(sourceOf({ where: 'sources/a.md', quote: 'visits' }, read).problem, /quote/);
  assert.match(sourceOf({ where: 'sources/../../secret.md', quote: 'visits rose by 7% in the first year' }, read).problem, /no page/);
  assert.match(sourceOf({ where: null, quote: null }, read).problem, /no page/);
  assert.equal(read('sources/a.md').address, null, 'only web addresses');
});
