// A swarm review with scripted agents, and the way that its report counts.
import { git } from './helpers.js';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Modules } from '../src/modules.js';
import { App } from '../src/app.js';
import { practice } from '../src/programs/practice.js';
import { Queue } from '../src/queue.js';
import { makeReport, Swarm } from '../src/swarm.js';
import { toolsFor } from '../src/tools.js';

const code = new Modules().on().flatMap((module) => module.adds.reviews).filter((review) => review.for === 'code');
const angles = code.slice(0, 8).map(({ title, ask }) => ({ title, ask }));
const choices = (more) => ({ subject: { kind: 'project' }, angles, each: 1, tokenLimit: 400_000, ...more });
async function open() { const app = new App({ practice: true }); await app.open(); return app; }

test('a swarm reviews, counts who agrees, and changes nothing', async () => {
  const app = await open();
  const before = git(app.project, 'rev-parse', 'HEAD');
  app.on('ask', () => assert.fail('a swarm never asks'));
  app.swarm(choices({ question: 'Is it ready?' }));
  assert.equal(await app.finished, 'reviewed');
  const { report, agents, copies } = app.run.state;
  assert.equal(agents.filter((agent) => agent.role === 'look').length, 8);
  assert.deepEqual(report.verdicts, { ready: 4, work: 4, unsure: 0 });
  assert.equal(report.findings.length, 5);
  assert.deepEqual(report.findings[0].by, ['bee-1', 'bee-2']);
  assert.equal(report.findings[0].level, 'high');
  assert.deepEqual(report.splits[0].sides.map((side) => side.by), [['bee-5'], ['bee-7']]);
  assert.equal(git(app.project, 'rev-parse', 'HEAD'), before);
  assert.equal(git(app.project, 'status', '--porcelain'), '');
  assert.equal(git(app.project, 'worktree', 'list').split('\n').length, 1);
  assert.deepEqual(copies, {});
  // It can be opened again, but not continued.
  const { id } = app.run.state;
  assert.throws(() => app.resume(id), /cannot be continued/);
  app.show(id);
  assert.equal(app.run.state.report.findings.length, 5);
  assert.ok(app.run.state.endedAt);
});

test('an agent of a swarm cannot reach the others', () => {
  assert.deepEqual(toolsFor('look', 'claude').map((tool) => tool.name), ['submit_findings', 'approve']);
  assert.deepEqual(toolsFor('look', 'codex').map((tool) => tool.name), ['submit_findings']);
  assert.ok(!toolsFor('work', 'codex').some((tool) => /findings|merge/.test(tool.name)));
});

test('the copy holds the files as they are now, but no secrets, and the index stays as it was', async () => {
  const app = await open();
  writeFileSync(join(app.project, 'src/new.js'), 'export const A = 1;\n');
  writeFileSync(join(app.project, '.env.local'), 'KEY=1\n');
  const status = git(app.project, 'status', '--porcelain');
  let seen;
  app.on('event', ({ type, phase }) => {
    if (type !== 'phase' || phase !== 'looking') return;
    const { path } = app.run.state.copies.view;
    seen = { new: existsSync(join(path, 'src/new.js')), secret: existsSync(join(path, '.env.local')), diff: readFileSync(join(path, '.quantshell-review/change.diff'), 'utf8') };
  });
  app.swarm(choices({ subject: { kind: 'change' } }));
  await app.finished;
  assert.deepEqual([seen.new, seen.secret], [true, false]);
  assert.match(seen.diff, /^\+export const A = 1;$/m);
  assert.ok(!seen.diff.includes('KEY'));
  assert.equal(git(app.project, 'status', '--porcelain'), status);
});

test('text and files from outside the project get a safe name', async () => {
  const app = await open();
  let names;
  app.on('event', ({ type, phase }) => { if (type === 'phase' && phase === 'looking') names = readdirSync(join(app.run.state.copies.view.path, '.quantshell-review')); });
  app.swarm(choices({ subject: { kind: 'upload', file: '../../x/My plan$.md', data: Buffer.from('Hi').toString('base64') }, angles: angles.slice(0, 2) }));
  await app.finished;
  assert.deepEqual(names, ['My plan_.md']);
});

test('a stop keeps what was found, and wrapping up puts it together', async () => {
  for (const how of ['stop', 'wrapUp']) {
    const app = await open();
    app.on('change', () => { if (app.run?.looks?.length >= 2 && app.run.state.phase === 'looking') app.run[how](); });
    app.swarm(choices({ atOnce: 1 }));
    assert.equal(await app.finished, how === 'stop' ? 'stopped' : 'reviewed');
    const { report } = app.run.state;
    assert.ok(report.looked >= 2 && report.looked < 8);
    assert.equal(report.merged, how !== 'stop');
    assert.ok(report.findings.length >= 1);
    if (how === 'wrapUp') assert.match(report.limited, /of 8 agents finished/);
  }
});

test('the limits are checked before it starts, and stop it while it looks', async () => {
  const app = await open();
  assert.throws(() => app.swarm(choices({ each: 3, parts: 60, angles: code.map(({ title }) => ({ title })) })), /500 agents/);
  assert.throws(() => app.swarm(choices({ tokenLimit: 5 })), /limit/);
  assert.throws(() => app.swarm(choices({ angles: [] })), /angle/);
  assert.throws(() => app.swarm(choices({ subject: { kind: 'text', text: ' ' } })), /Paste/);
  app.swarm(choices({ atOnce: 1 }));
  app.on('change', () => { const [first] = app.run.looks; if (first && !first.tokens) { first.tokens = 350_000; app.run.tick(); } });
  await app.finished;
  assert.match(app.run.state.report.limited, /limit of 400000 tokens/);
});

test('the report does not trust the main agent with the counts', () => {
  const agent = (n, ...titles) => ({ name: `bee-${n}`, task: `Angle ${n}`, result: { verdict: 'unsure', summary: '', findings: titles.map((title) => ({ title, detail: 'd', where: '', level: 'low' })) } });
  const report = makeReport([agent(1, 'a', 'b'), agent(2, 'a2')], {
    summary: 's', findings: [{ title: 'A', detail: 'd', from: ['1.1', '2.1', '9.9', '1.1'] }, { title: 'Again', detail: 'd', from: ['1.1'] }, { title: 'Invented', detail: 'd', from: [] }],
    splits: [{ question: 'q', sides: [{ view: 'x', from: ['1.1'] }, { view: 'y', from: ['7.7'] }] }],
  }, null);
  assert.deepEqual(report.findings.map((item) => [item.title, item.by.length]), [['A', 2], ['b', 1]]);
  assert.equal(report.splits.length, 0);
});

test('each important finding gets a second look by an agent that did not make it, on the models that the person chose', async (t) => {
  const { start } = practice;
  const specs = [];
  practice.start = (spec, emit) => { specs.push(spec); return start(spec, emit); };
  t.after(() => { practice.start = start; });
  const app = await open();
  app.swarm(choices({ models: { small: { practice: 'tiny-1' }, strong: { practice: 'large-1' } } }));
  assert.equal(await app.finished, 'reviewed');
  const { report, agents } = app.run.state;
  const high = report.findings.filter((finding) => finding.level === 'high');
  assert.ok(high.length && high.every((finding) => finding.check.verdict === 'holds' && finding.check.reason));
  assert.ok(report.findings.every((finding) => finding.level === 'high' || !finding.check));
  assert.equal(report.unchecked, 0);
  assert.equal(agents.filter((agent) => agent.role === 'check').length, high.length);
  for (const spec of specs) assert.equal(spec.model, spec.role === 'look' ? 'tiny-1' : 'large-1');
  const asked = specs.find((spec) => spec.role === 'check');
  assert.ok(asked.readOnly);
  assert.deepEqual(asked.tools, ['submit_check', 'approve']);
  assert.doesNotMatch(asked.prompt, /bee-|important|high|\d+ of \d+/i, 'it does not learn who said it, how many, or how important it is');
  assert.throws(() => app.swarm(choices({ models: { small: { practice: '--bad' } } })), /name of the model/);
  app.swarm(choices({ check: false }));
  await app.finished;
  assert.ok(!app.run.state.agents.some((agent) => agent.role === 'check'));
});

test('a second look takes another service, tries again once, and stops at the limit', async () => {
  const run = (answers, tokens = 0) => {
    const used = [];
    const finding = (id) => ({ id, level: 'high', title: `F${id}`, by: ['bee-1'] });
    const swarm = Object.assign(Object.create(Swarm.prototype), {
      live: new Map(), waiters: new Set(), config: { costLimit: 5 }, stopper: new AbortController(), queue: new Queue({ services: ['one', 'two'], most: 4 }), changed() {}, phase() {}, log() {}, checkStopped() {}, keep() {},
      state: { lead: 'one', agents: [{ name: 'bee-1', role: 'look', program: 'one', status: 'done', tokens }], copies: { view: {} }, report: { findings: [finding(1), finding(2)] }, swarm: { check: true, tokenLimit: 100_000 } },
      agent: async (role, name, prompt, copy, service) => { used.push(service); const result = answers.shift(); return { tokens: 0, result: result && { verdict: result, reason: 'x' }, error: result ? null : 'it broke' }; },
    });
    return swarm.check().then(() => ({ used, report: swarm.state.report }));
  };
  const good = await run(['holds', null, 'does not hold']);
  assert.deepEqual(good.used, ['two', 'two', 'two']);
  assert.deepEqual(good.report.findings.map((finding) => finding.check.verdict).sort(), ['does not hold', 'holds']);
  const broken = await run([null, null, null, null]);
  assert.equal(broken.used.length, 4);
  assert.equal(broken.report.unchecked, 2);
  const full = await run(['holds', 'holds'], 60_000);
  assert.equal(full.used.length, 0);
  assert.equal(full.report.unchecked, 2);
});
