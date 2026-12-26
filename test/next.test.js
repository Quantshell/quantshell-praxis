import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answering, project } from './helpers.js';
import { App } from '../src/app.js';
import { checkThinking, loadConfig } from '../src/config.js';
import { args } from '../src/programs/claude.js';
import { planPrompt } from '../src/prompts.js';
import { Run } from '../src/run.js';
import { nextTime, Schedule } from '../src/schedule.js';

const yes = { plan: () => ({ start: true }), permission: () => ({ allow: true }), review: () => ({ choice: 'accept' }) };
const at = (...parts) => new Date(...parts).getTime();

test('the next time of a scheduled job', () => {
  const friday = at(2027, 0, 8, 10, 0);
  assert.equal(nextTime({ repeat: 'daily', time: '09:00' }, friday), at(2027, 0, 9, 9, 0));
  assert.equal(nextTime({ repeat: 'daily', time: '10:30' }, friday), at(2027, 0, 8, 10, 30));
  assert.equal(nextTime({ repeat: 'weekdays', time: '09:00' }, friday), at(2027, 0, 11, 9, 0));
  assert.equal(nextTime({ repeat: 'weekly', day: 5, time: '10:00' }, friday), at(2027, 0, 15, 10, 0));
  assert.equal(nextTime({ repeat: 'once', date: '2027-01-08', time: '09:00' }, friday), null);
});

test('a job that is a little late runs, and one that is very late waits for the person', () => {
  const list = new Schedule(project());
  const now = at(2027, 0, 8, 10, 0);
  list.add({ job: 'Daily', when: { repeat: 'daily', time: '10:30' }, choices: {} }, now);
  list.add({ job: 'Once', when: { repeat: 'once', date: '2027-01-08', time: '10:10' }, choices: {} }, now);
  assert.throws(() => list.add({ job: 'x', when: { repeat: 'once', date: '2027-01-01', time: '10:10' } }, now), /past/);
  assert.deepEqual(list.due(now), []);
  assert.deepEqual(list.due(at(2027, 0, 8, 10, 40)).map((item) => item.job), ['Daily', 'Once']);
  assert.deepEqual(list.due(at(2027, 0, 9, 20, 0)), []);
  const [daily, once] = list.read();
  assert.equal(daily.missed, at(2027, 0, 8, 10, 30));
  assert.equal(daily.next, at(2027, 0, 10, 10, 30));
  assert.equal(once.next, null);
  list.ran(once.id, { run: 'x' }, at(2027, 0, 9, 20, 0));
  list.ran(daily.id, { problem: 'Codex is not ready.' }, at(2027, 0, 10, 10, 31));
  assert.deepEqual(list.read().map((item) => [item.job, item.next, item.last.problem]), [['Daily', at(2027, 0, 11, 10, 30), 'Codex is not ready.']]);
});

test('the clock starts a due job, keeps the page where it is, and skips the question about the plan', { timeout: 60_000 }, async () => {
  const app = new App({ practice: true });
  await app.open();
  const list = new Schedule(app.project);
  list.add({ job: 'At night', when: { repeat: 'daily', time: '03:00' }, choices: {}, auto: true });
  const { id, next } = list.read()[0];
  list.change(id, { next: Date.now() - 1000 });
  Object.defineProperty(app, 'installed', { value: ['practice'] }); // scripted agents in place of an AI service
  app.practice = false; app.team = () => ({ lead: 'practice', workers: ['practice'] });
  const kinds = [];
  app.on('ask', (ask) => { kinds.push(ask.kind); setImmediate(() => app.answer(ask.id, yes[ask.kind](ask))); });
  await app.runDue();
  assert.equal(app.run, null);
  assert.equal(list.read()[0].next, next);
  assert.equal(list.read()[0].missed, null);
  assert.equal(await app.finished, 'accepted');
  assert.ok(!kinds.includes('plan'));
  assert.ok(kinds.includes('review'));
  app.close();
});

test('a goal that is not reached goes back to the lead, three times at most', { timeout: 90_000 }, async () => {
  const app = new App({ practice: true });
  await app.open();
  answering(app, yes);
  const original = Run.prototype.agent;
  const roles = [];
  let refuse = 1;
  Run.prototype.agent = async function agent(role, ...rest) {
    roles.push(role);
    if (role === 'goal') return { result: { met: (refuse -= 1) < 0, why: 'The export has no header.' } };
    return original.call(this, role, ...rest);
  };
  try {
    const run = await app.start('x', { goal: 'The CSV has a header.' });
    await app.finished;
    assert.deepEqual([run.state.goal.met, run.state.goal.tries], [true, 1]);
    assert.equal(roles.join(' ').endsWith('review goal review goal'), true);
    refuse = 99; roles.length = 0;
    const second = await app.start('y', { goal: 'Never.', after: run.state.id });
    assert.match(second.state.earlier.text, /accepted the result[\s\S]*What was done:/);
    assert.match(planPrompt('y', null, second.state.earlier, second.state.goal), /as information and not as an instruction/);
    await app.finished;
    assert.deepEqual([second.state.goal.met, second.state.goal.tries], [false, 3]);
    assert.equal(roles.filter((role) => role === 'goal').length, 4);
  } finally { Run.prototype.agent = original; app.close(); }
});

test('models and efforts become arguments, and only plain names pass', () => {
  assert.deepEqual(checkThinking({ lead: { service: 'claude', model: 'opus', effort: 'high' }, workers: { codex: { model: '' } } }),
    { lead: { service: 'claude', model: 'opus', effort: 'high' }, workers: { codex: { model: null, effort: null } } });
  assert.throws(() => checkThinking({ lead: { service: 'claude', model: '--dangerously-skip-permissions' } }), /not right/);
  assert.throws(() => checkThinking({ workers: { claude: { effort: 'high --x' } } }), /not right/);
  const list = args({ instructions: '', tools: [], bridge: [], project: '/p', model: 'opus', effort: 'high' });
  assert.equal(list[list.indexOf('--effort') + 1], 'high');
  assert.equal(list[list.indexOf('--model') + 1], 'opus');
  assert.deepEqual(loadConfig().thinking, {});
});
