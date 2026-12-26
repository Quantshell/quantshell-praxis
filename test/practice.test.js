// Practice jobs one after the other, in every order. Each script needs the project that it was written for.
import './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from '../src/app.js';
import { serve } from '../src/server.js';

const SMALL = 'src/text-export.js'; // only the bookshelf that no job has changed has it
const angles = ['Correctness', 'Errors', 'Security'].map((title) => ({ title, ask: 'Look.' }));

async function open(context) {
  const app = new App({ practice: true });
  context.after(() => app.close());
  app.on('ask', (ask) => setImmediate(() => app.answer(ask.id, { plan: { start: true }, trial: { start: false }, permission: { allow: true }, review: { choice: 'accept' } }[ask.kind])));
  await app.open();
  const { url, close } = await serve(app);
  context.after(close);
  const [address, secret] = url.split('#');
  // The same calls as the buttons on the page.
  const press = async (name, body = {}) => {
    const answer = await fetch(`${address}api/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${secret}` } });
    assert.ok(answer.ok, await answer.text());
    return app.finished;
  };
  const jobs = {
    build: async () => { assert.equal(await press('start', { job: 'Tags' }), 'accepted', app.run.state.note); assert.equal(app.run.state.tests.passed, true); assert.ok(!existsSync(join(app.project, SMALL))); },
    review: async () => { assert.equal(await press('swarm', { subject: { kind: 'project' }, angles, tokenLimit: 200_000 }), 'reviewed', app.run.state.note); assert.equal(app.run.state.report.looked, 3); assert.ok(existsSync(join(app.project, SMALL)), 'it looked at the bookshelf that it speaks of'); },
    large: async () => { assert.equal(await press('crowd'), 'reviewed', app.run.state.note); assert.equal(app.run.state.report.looked, 8); },
    research: async () => { assert.equal(await press('crowd', { kind: 'research' }), 'reviewed', app.run.state.note); assert.equal(app.run.state.report.looked, 8); assert.equal(app.run.state.report.sources.length, 24); },
  };
  return { app, jobs };
}

for (const order of [['large', 'build', 'build', 'large', 'review'], ['build', 'review', 'large', 'large', 'build'], ['review', 'build', 'large', 'review', 'review', 'build'], ['large', 'research', 'build', 'research', 'review']]) {
  test(`practice: ${order.join(', then ')}`, { timeout: 120_000 }, async (context) => {
    const { jobs } = await open(context);
    for (const name of order) await jobs[name]();
  });
}

test('practice keeps its project until a job has changed it', { timeout: 60_000 }, async (context) => {
  const { app, jobs } = await open(context);
  const first = app.project;
  await jobs.review();
  await jobs.build();
  assert.equal(app.project, first);
  await jobs.review();
  assert.notEqual(app.project, first);
  const second = app.project;
  writeFileSync(join(second, 'mine.txt'), 'The person tried something.');
  await jobs.build();
  assert.notEqual(app.project, second);
  assert.ok(existsSync(join(second, 'mine.txt')), 'the older project stays');
});
