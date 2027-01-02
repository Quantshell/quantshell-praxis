// One job, from the plan to the person's decision.

import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  appendFileSync, cpSync, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { MOST_STEPS, safeStep, whyLook } from './approve.js';
import { Browser, browserInstalled, startServer } from './browser.js';
import { findTestCommand, OLD_ROOT, projectState, stateRoot } from './config.js';
import { putInFiles, snapshot } from './fix.js';
import { Memory } from './memory.js';
import {
  addCopy, author, changes, clearLeftover, commitAll, currentBranch, diff, git, head, removeCopy, uncommitted,
} from './git.js';
import { Hub } from './hub.js';
import { fromCommit, kindOf, share } from './looks.js';
import { abandonMerge, finishMerge, mergeBranch } from './merge.js';
import { loadAgent } from './profile.js';
import { readKey } from './keys.js';
import { NAME } from '../web/name.js';
import { explain } from './programs/find.js';
import { crew } from '../art/bees/crew.js';
import { writeLibrary } from '../practice/library.js';
import { writePages } from '../practice/pages.js';
import { getProgram } from './programs/index.js';
import * as prompts from './prompts.js';
import { redact } from './redact.js';
import { notice, Screen, screenInstalled } from './screen.js';
import { LINKED } from './reads.js';
import { checkSandbox, killGroup, runCommand } from './sandbox.js';
import { clip, oneLine, plain } from './text.js';
import { fileIn, nameIn, touched } from './places.js';
import { Modules, runCheck, Running } from './modules.js';
import { checkPlan, describeRequest, READS, toolsFor } from './tools.js';
import { fileURLToPath } from 'node:url';

const BRIDGE = fileURLToPath(new URL('./bridge.js', import.meta.url));
const FINISH = { plan: 'submit_plan', work: 'finish_task', review: 'submit_review', goal: 'submit_goal', look: 'submit_findings', merge: 'submit_merge', check: 'submit_check' };
const MOST_BYTES = 40 * 1024 * 1024; // of one picture or recording
const MAX_CALLS = 400;
const GOAL_TRIES = 3; // repairs before the person decides
const GIVEN = '.quantshell-given'; // the person's files for the job, in each copy

class Stopped extends Error {}
// Several jobs can run at the same time. These are shared by all of them.
let questions = 0; // so that an answer can never reach the question of another job
const screen = { user: null }; // one agent at a time uses the person's screen
let merging = Promise.resolve(); // results reach the person's branch one after another

// A lost connection, for example when the computer slept. The agent tries again after these waits.
const LOST = /network|connection (?:error|closed|reset|lost)|unable to connect|fetch failed|socket hang up|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|overloaded|\b(?:502|503|529)\b/i;
const AGAIN = (process.env.QUANTSHELL_PRAXIS_WAITS ?? '15,60,240').split(',').map((seconds) => Number(seconds) * 1000);
const markOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

export class Run extends EventEmitter {
  constructor({ project, job, config, lead, workers, practice = false, fix = null }) {
    super();
    this.project = project;
    this.config = config;
    this.state = {
      id: `${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}-${Math.random().toString(36).slice(2, 5)}`,
      project, job: plain(job).trim(), practice, phase: 'starting', note: null, thinking: config.thinking,
      goal: null, // { text, met, why, tries }: when the person says the job is done
      auto: false, // start the plan without asking, for a scheduled job
      timed: false, // the schedule started it, so the person always decides on the result
      approved: [], // what Praxis approved by itself: { at, agent, title, detail }
      look: null, // why the person must look at this result, when Praxis could have accepted it
      byRule: false, // Praxis accepted the result, as the person chose
      fix, // { review, items }: the review and the findings that this job repairs
      loose: false, // it started from files that were not committed, so the result comes back as changes in the files
      earlier: null, // { id, job, text }: the job that this one follows
      startedAt: Date.now(), endedAt: null, activeMs: 0,
      lead, workers, plan: null, agents: [], todos: [], messages: [], asks: [],
      joined: [], // tasks whose work is in the combined copy, in order
      base: null, branch: null, target: null, copies: {}, tests: null, review: null, changes: [],
    };
    this.live = new Map(); // agent id -> its running parts
    this.stopper = new AbortController();
    this.allowed = new Set(); // exact requests that the person allowed for this job
    if (config.browser && !practice && !browserInstalled()) throw new Error('Install the browser tool first: quantshell-praxis browser');
    if (config.screen && !practice && !screenInstalled()) throw new Error('Install screen control first: quantshell-praxis screen');
    this.testCommand = config.test ?? findTestCommand(project);
  }

  static load(project, id, config) {
    const file = join(projectState(project), 'runs', id, 'run.json');
    if (!/^[\w-]+$/.test(id) || !existsSync(file)) throw new Error(`There is no job ${id} in this project.`);
    // Jobs from before the folder was renamed hold its old path.
    let state;
    try { state = JSON.parse(readFileSync(file, 'utf8').replaceAll(`"${OLD_ROOT}/`, `"${stateRoot()}/`)); }
    catch { throw new Error(`The record of this job is damaged, so it cannot be opened. Its branches are safe in your repository. The file is ${file}`); }
    const run = new this({ project, job: state.job, config, lead: state.lead, workers: state.workers, practice: state.practice });
    run.looked = Boolean(state.review); // a result that waited for the person still waits
    run.state = { joined: [], approved: [], ...state, asks: [], screen: null, note: null, endedAt: null, interrupted: false };
    return run;
  }

  get folder() { return join(projectState(this.project), 'runs', this.state.id); }
  /** Tokens that can cost money, but whose cost the program does not report. Grok and Mistral do not say how they are paid. */
  get unpriced() { return this.state.agents.reduce((sum, agent) => sum + ((agent.key || ['grok', 'mistral'].includes(agent.program)) && agent.cost === null && agent.program !== 'claude' ? agent.tokens : 0), 0); }
  get cost() { return this.state.agents.reduce((sum, agent) => sum + (agent.cost ?? 0), 0); }

  changed() {
    this.emit('change');
    this.saveSoon ??= setTimeout(() => {
      this.saveSoon = null;
      try { this.save(); this.state.unsaved = null; } catch (error) { // for example a full disk: the agents go on, and the next try can work
        const first = !this.state.unsaved;
        this.state.unsaved = oneLine(error.message, 200);
        if (first) this.emit('change');
        this.saveSoon = setTimeout(() => { this.saveSoon = null; this.changed(); }, 5000);
      }
    }, this.saveEvery ?? 300);
  }

  save() {
    const file = join(this.folder, 'run.json');
    writeFileSync(`${file}.new`, JSON.stringify(redact(this.state)), { mode: 0o600 });
    renameSync(`${file}.new`, file);
  }

  log(type, data = {}) {
    appendFileSync(join(this.folder, 'log.jsonl'), `${JSON.stringify(redact({ time: new Date().toISOString(), type, ...data }))}\n`, { mode: 0o600 });
    this.emit('event', { type, ...data });
  }

  phase(name) {
    this.state.phase = name;
    this.log('phase', { phase: name });
    this.changed();
  }

  // ---- The job -----------------------------------------------------------------------

  async start() {
    mkdirSync(join(this.folder, 'agents'), { recursive: true, mode: 0o700 });
    this.hub = new Hub();
    const extra = join(this.project, '.claude'); // Claude's sandbox can leave an empty folder here
    const had = existsSync(extra);
    this.ticker = setInterval(() => this.tick(), 1000);
    try {
      await this.hub.listen();
      this.sandbox = await checkSandbox();
      if (!this.sandbox.works) this.log('note', { text: `Tests ask first, because ${this.sandbox.why}.` });
      await this.work();
    } catch (error) {
      if (!(error instanceof Stopped)) { this.failure = error; this.log('error', { text: error.message, stack: error.stack, ...(error.git?.command && { git: error.git }) }); }
      await this.finish(error instanceof Stopped ? 'stopped' : 'failed', error.message);
    } finally {
      clearInterval(this.ticker);
      this.stopAgents();
      this.hub.close();
      if (!had) for (const dir of [join(extra, '.cc-writes'), extra]) try { rmdirSync(dir); } catch { /* not there, or in use */ }
      clearTimeout(this.saveSoon);
      this.saveSoon = null;
      this.save();
    }
    return this.state.phase;
  }

  async work() {
    if (!this.state.base) await this.prepare();
    else await abandonMerge(this.state.copies.combined); // a stop can come in the middle of a merge
    if (!this.state.plan) await this.makePlan();
    if (!this.state.review) await this.buildAndReview();
    if (!this.state.goal?.why) await this.reachGoal();
    await this.decide();
  }

  async buildAndReview() {
    await this.build();
    await this.check();
    await this.leadReview(prompts.reviewPrompt(this.state.job, this.state.base, this.state.plan.tasks, this.state.tests, this.state.checks, this.state.fix));
  }

  /** The parts of the plan that failed. A result without them is never "accepted". */
  get unfinished() { return this.state.plan?.tasks.filter((task) => task.status !== 'done') ?? []; }

  async prepare() {
    const { state } = this;
    state.base = await head(this.project);
    if (state.fix && await uncommitted(this.project)) {
      state.loose = true;
      state.base = state.now = await snapshot(this.project, this.folder, 'Your changes that were not committed');
    }
    state.target = await currentBranch(this.project);
    state.branch = `quantshell/${state.id}`;
    this.log('start', { job: state.job, base: state.base, target: state.target });
    await this.copy('combined', state.branch, state.base);
  }

  /** Keep pictures and other files that the person gives with the job: [{ name, data }], with data in base64. */
  give(files) {
    if (!Array.isArray(files) || !files.length) return;
    if (files.length > 10) throw new Error('A job can have 10 files at most.');
    const kept = files.map(({ name, data }, index) => ({ name: `${index + 1}-${oneLine(name, 80).replace(/[^\p{L}\p{N}._-]+/gu, '-') || 'file'}`, bytes: Buffer.from(String(data), 'base64') }));
    if (kept.reduce((sum, file) => sum + file.bytes.length, 0) > 11_000_000) throw new Error('The files are too large together. The most is 11 MB.');
    mkdirSync(join(this.folder, 'given'), { recursive: true, mode: 0o700 });
    for (const { name, bytes } of kept) writeFileSync(join(this.folder, 'given', name), bytes, { mode: 0o600 });
    this.state.given = kept.map((file) => file.name);
  }

  async copy(name, branch, from) {
    mkdirSync(join(this.folder, 'copies'), { recursive: true });
    // A crash can leave a copy that this job does not know. If it could hold work, it stays, and the new one gets another name.
    let place = join(this.folder, 'copies', name);
    let own = branch;
    for (let n = 2; !await clearLeftover(this.project, place, own, from); n += 1) {
      this.log('note', { text: `An older copy is still there, so it was left alone: ${own}` });
      place = join(this.folder, 'copies', `${name}-${n}`);
      own = `${branch}-again-${n}`;
    }
    const copy = await addCopy(this.project, place, own, from);
    // Installed packages are not in git. Agents can read them through a link but not change them.
    for (const link of LINKED) {
      if (!existsSync(join(this.project, link)) || existsSync(join(copy.path, link))) continue;
      const ignored = await git(this.project, ['check-ignore', '-q', link], { ok: [0, 1] });
      if (ignored.code !== 0) continue;
      symlinkSync(join(this.project, link), join(copy.path, link));
      copy.links.push(link);
    }
    // Files that the person gave with the job. They are in each copy to read, and are not committed.
    if (this.state.given?.length) {
      cpSync(join(this.folder, 'given'), join(copy.path, GIVEN), { recursive: true });
      copy.links.push(GIVEN);
    }
    this.state.copies[name] = copy;
    this.save(); // at once, before an agent works in it
    this.changed();
    return copy;
  }

  /** The script of a practice fix needs to know what to repair. Real agents read it in the job. */
  get repairs() { return this.state.practice && this.state.fix ? { title: null, repairs: this.state.fix.items } : undefined; }

  async makePlan() {
    let change;
    for (;;) {
      this.phase('planning');
      const agent = await this.agent('plan', 'lead', prompts.planPrompt(this.state.job, change, this.state.earlier, this.state.goal, this.state.fix), this.state.copies.combined, this.state.lead, this.repairs);
      if (!agent.result) throw new Error(agent.error || 'The lead did not make a plan.');
      const plan = agent.result;
      this.phase('plan ready');
      const answer = this.state.auto || this.approves('Start the plan', plan.summary) ? { start: true } : await this.ask({ kind: 'plan', title: 'Start this plan?', plan });
      if (answer?.start) {
        this.state.plan = { ...plan, tasks: plan.tasks.map((task) => ({ ...task, status: 'waiting' })) };
        this.log('plan', { plan });
        return;
      }
      change = { plan, note: plain(answer?.note) };
    }
  }

  async build() {
    this.phase('building');
    const { tasks } = this.state.plan;
    for (const task of tasks) { if (task.status !== 'done') task.status = 'waiting'; delete task.error; }
    const running = new Map();
    let turn = 0;
    const ready = (task) => task.status === 'waiting' && task.after.every((n) => tasks[n - 1].status === 'done');
    for (;;) {
      if (this.stopper.signal.aborted) await Promise.all(running.values()); // a copy that is being made must be noted first
      this.checkStopped();
      for (const task of tasks.filter(ready)) {
        if (running.size >= this.config.agents) break;
        const program = this.state.workers[turn++ % this.state.workers.length];
        task.status = 'working';
        running.set(task.id, this.doTask(task, program).then(() => running.delete(task.id)));
      }
      this.changed();
      if (!running.size) break;
      await Promise.race(running.values());
    }
    for (const task of tasks.filter((item) => item.status === 'waiting')) {
      task.status = 'failed';
      task.error = 'it waited for a task that was not finished';
    }
    if (!tasks.some((task) => task.status === 'done')) throw new Error(`No task was finished. ${tasks[0].error ?? ''}`);
  }

  async doTask(task, program) {
    try {
      const name = `worker-${task.id}`;
      const again = Boolean(this.state.copies[name]);
      const copy = this.state.copies[name] ?? await this.copy(name, `${this.state.branch}-${task.id}`, await head(this.state.copies.combined));
      const agent = await this.agent('work', name, prompts.workPrompt(this.state.job, this.state.plan, task, again), copy, program, task);
      agent.files = await touched(copy.path).catch(() => agent.files);
      agent.at = null;
      await commitAll(copy, task.title);
      if (!agent.result) throw new Error(agent.error || 'the worker stopped before it finished');
      task.result = agent.result;
      // Branches are combined one at a time.
      this.joining = (this.joining ?? Promise.resolve()).catch(() => {}).then(() => this.join(task, copy));
      await this.joining;
      task.status = 'done';
    } catch (error) {
      const stopped = this.stopper.signal.aborted; // then the part did not fail: it goes on with the job
      task.status = stopped ? 'waiting' : 'failed';
      if (!stopped) task.error = error.message;
      if (!stopped) this.log('task failed', { task: task.title, text: error.message, ...(error.git?.command && { git: error.git }) });
    }
    this.changed();
  }

  async join(task, copy) {
    this.checkStopped();
    const { combined } = this.state.copies;
    const merge = await mergeBranch(combined, copy.branch, task.title);
    if (merge.clean) { this.state.joined.push(task.id); return this.log('combined', { task: task.title }); }
    this.log('conflict', { task: task.title, files: merge.conflicts });
    const agent = await this.agent('review', 'lead', prompts.joinPrompt(task, merge.conflicts), combined, this.state.lead, { ...task, conflicts: merge.conflicts });
    const open = agent.result ? await finishMerge(combined, merge.conflicts) : merge.conflicts;
    if (open.length) {
      await abandonMerge(combined);
      throw new Error(`its changes conflict with another task in ${open.join(', ')}`);
    }
    this.state.joined.push(task.id);
    return this.log('combined', { task: task.title, settled: merge.conflicts });
  }

  async check() {
    this.checkStopped();
    await this.runTests();
    await this.moduleChecks();
  }

  /** What the modules of the person find in the combined result. */
  async moduleChecks() {
    const modules = new Modules().on().filter((module) => module.adds.check);
    if (!modules.length) { this.state.checks = []; return; }
    this.phase('testing');
    const { path } = this.state.copies.combined;
    const files = (await changes(this.state.copies.combined, this.state.base)).map((item) => item.file ?? item.name);
    this.state.checks = [];
    for (const module of modules) {
      this.checkStopped();
      const found = await runCheck(module, path, files, this.state.base);
      this.state.checks.push(found);
      this.log('note', { text: `${found.name}: ${found.summary}` });
    }
  }

  async runTests() {
    this.checkStopped();
    if (!this.testCommand) { this.state.tests = null; return; }
    this.phase('testing');
    const result = await this.test(this.state.copies.combined.path, 'the combined result');
    this.state.tests = result && { command: this.testCommand, passed: result.code === 0, output: clip(result.output, 12_000) };
    if (result) this.log('tests', { passed: result.code === 0, output: clip(result.output, 4000) });
  }

  async test(folder, what, agent) {
    const { works, why } = this.sandbox;
    if (!works) {
      const yes = await this.permit({ title: 'Run the tests without a sandbox', detail: this.testCommand, reason: `For ${what}. ${why}.` }, agent);
      if (!yes) return null;
    }
    return runCommand(this.testCommand, { folder, walled: works, signal: this.stopper.signal, project: this.project, more: this.config.reads });
  }

  async leadReview(prompt) {
    this.phase('reviewing');
    const { combined } = this.state.copies;
    const agent = await this.agent('review', 'lead', prompt, combined, this.state.lead, this.repairs);
    const unfinished = this.state.plan.tasks.filter((task) => task.status === 'failed').map((task) => `Not done: ${task.title} (${task.error}).`);
    this.state.review = {
      finished: Boolean(agent.result),
      summary: agent.result?.summary ?? `The lead did not finish its review. ${agent.error ?? ''}`.trim(),
      concerns: [...unfinished, ...(agent.result?.concerns ?? [])],
    };
    if (await commitAll(combined, 'Repairs from the review')) await this.check();
    this.state.changes = await changes(combined, this.state.base);
    this.log('review', this.state.review);
  }

  /** Another agent, which only reads, checks the person's own goal. The lead repairs what is missing, a few times. */
  async reachGoal() {
    const { goal } = this.state;
    if (!goal) return;
    const judge = this.state.workers.find((program) => program !== this.state.lead) ?? this.state.lead; // a second opinion, if there is one
    for (goal.tries = 0; ; goal.tries += 1) {
      this.phase('checking the goal');
      const agent = await this.agent('goal', 'lead', prompts.goalPrompt(this.state.job, goal.text, this.state.base, this.state.tests), this.state.copies.combined, judge);
      Object.assign(goal, { met: agent.result?.met ?? null, why: agent.result?.why ?? `The check did not finish. ${agent.error ?? ''}`.trim() });
      this.log('goal', { ...goal });
      if (goal.met !== false || goal.tries >= GOAL_TRIES) return;
      await this.leadReview(prompts.goalRepairPrompt(this.state.job, goal.text, goal.why, this.state.base));
    }
  }

  /** Accept the result without the person, if they chose that and it passes every rule. It gets one try. */
  async acceptByRule() {
    if (this.looked || this.config.approve !== 'good') return false;
    this.looked = true;
    let why = await whyLook(this.state, this.state.copies.combined).catch((error) => `The rules could not be checked: ${oneLine(error.message, 200)}`);
    // Newer work on the branch makes another result than the one that was checked.
    if (!why) why = await (merging = merging.catch(() => {}).then(async () => {
      this.checkStopped();
      if (this.config.approve !== 'good') return 'You changed what Praxis approves.';
      if (await uncommitted(this.project)) return 'You have changes that are not committed.';
      if (await head(this.project) !== this.state.base) return `${this.state.target} got newer work while this job ran.`;
      return this.accept();
    }));
    if (why) {
      this.state.look = why;
      this.log('note', { text: `This result needs you. ${why}` });
      return false;
    }
    this.state.byRule = true;
    this.log('permission', { title: 'Use this result', allowed: true, byRule: true });
    await this.finish('accepted', `${NAME} accepted this result for you, and it is on ${this.state.target}. To undo it, open the repository page and reverse its commit.`);
    return true;
  }

  async decide() {
    for (;;) {
      if (await this.acceptByRule()) return;
      this.phase('your review');
      const answer = await this.ask({ kind: 'review', title: 'Use this result?' });
      this.state.look = null;
      if (answer?.choice === 'change' && answer.note?.trim()) {
        await this.leadReview(prompts.changePrompt(this.state.job, this.state.base, plain(answer.note)));
        await this.reachGoal();
        continue;
      }
      if (answer?.choice === 'edited') {
        if (this.state.goal) Object.assign(this.state.goal, { met: null, why: 'You changed files after the check.' });
        await this.check();
        this.state.changes = await changes(this.state.copies.combined, this.state.base);
        continue;
      }
      const left = this.unfinished.length;
      const missing = left ? ` ${left === 1 ? 'One part' : `${left} parts`} of the plan ${left === 1 ? 'is' : 'are'} not finished.` : '';
      if (answer?.choice === 'finish' && left) {
        Object.assign(this.state, { review: null, note: null });
        if (this.state.goal) Object.assign(this.state.goal, { met: null, why: null });
        await this.buildAndReview();
        await this.reachGoal();
        continue;
      }
      if (answer?.choice === 'accept' && left && !answer.partly) {
        this.state.note = `Nothing changed in your project.${missing} Try again, or choose to use only what is finished.`;
        this.log('note', { text: this.state.note });
        continue;
      }
      if (answer?.choice === 'accept') {
        const problem = await (merging = merging.catch(() => {}).then(() => this.accept()));
        if (problem?.again) { this.state.note = problem.again; this.log('note', { text: problem.again }); continue; }
        if (problem) { this.state.note = problem; this.log('note', { text: problem }); continue; }
        await this.finish(left ? 'partly' : 'accepted', `${this.state.loose ? 'The fix is in your files, next to your own changes. Nothing is committed yet.' : `The result is on ${this.state.target}.`}${missing}`);
      } else if (answer?.choice === 'discard') {
        await this.cleanUp({ branches: true });
        await this.finish('discarded', 'The result was discarded. Your project is unchanged.');
      } else {
        await this.finish('kept', `The result is on the branch ${this.state.branch}. Your own branch is unchanged.${this.state.loose ? ' That branch also holds the changes that you had not committed.' : ''}${missing}`);
      }
      return;
    }
  }

  // ---- The person's own edits to the result ---------------------------------------------

  /** The names of the files in the result. */
  async files() {
    const { out } = await git(this.reviewed().path, ['ls-files', '-z']);
    return out.split('\0').filter(Boolean);
  }

  /** One text file of the result: as it was before the job, as it is now, and a mark to notice later changes. */
  async file(name) {
    const copy = this.reviewed();
    const path = this.inResult(copy, name);
    const now = readFileSync(path);
    if (now.length > 500_000) throw new Error('This file is too large to edit here.');
    if (now.includes(0) || !Buffer.from(now.toString('utf8')).equals(now)) throw new Error('This is not a text file.');
    const before = await git(copy.path, ['show', `${this.state.base}:${name}`], { ok: [0, 128] });
    return { file: name, before: before.code === 0 ? before.out : '', now: now.toString('utf8'), mark: markOf(now) };
  }

  /** Save an edit in the result, not in the project. Then the tests run again and the review continues. */
  async edit({ file, text, mark }) {
    const copy = this.reviewed();
    const ask = this.state.asks.find((item) => item.kind === 'review');
    const path = this.inResult(copy, file);
    if (typeof text !== 'string' || text.length > 1_000_000) throw new Error('This text cannot be saved.');
    const old = readFileSync(path);
    if (markOf(old) !== mark) throw new Error('This file has changed since you opened it. Copy your text, then open the file again.');
    // A text box on a page drops the \r of Windows line ends, so put them back.
    writeFileSync(path, old.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text);
    if (!await commitAll(copy, `Edit ${oneLine(file, 60)}`)) return;
    this.log('note', { text: `You edited ${file}` });
    this.answer(ask.id, { choice: 'edited' });
  }

  reviewed() {
    if (this.state.phase !== 'your review' || !this.state.asks.some((ask) => ask.kind === 'review')) throw new Error('The result can be edited only while you review it.');
    return this.state.copies.combined;
  }

  inResult(copy, name) {
    const root = realpathSync(copy.path);
    const path = join(root, String(name));
    // A link could lead outside the copy, and .git is not part of the project.
    if (!existsSync(path) || realpathSync(path) !== path || !path.startsWith(`${root}/`) || relative(root, path).split('/').some((part) => part.toLowerCase() === '.git') || !lstatSync(path).isFile()) throw new Error('This file is not in the result.');
    return path;
  }

  /** Merge the result into the person's branch. Returns the problem, if there is one. */
  /**
   * The person's branch can have new work since this job started, for example from another job.
   * Put that work into the result first. Unless this is clean and the tests pass, the person looks again.
   */
  async catchUp() {
    const now = await head(this.project);
    if (now === this.state.base) return null;
    const { combined } = this.state.copies;
    const merge = await mergeBranch(combined, now, `Bring in the newest ${this.state.target}`);
    if (!merge.clean) {
      const title = `the newest work on ${this.state.target}`;
      const agent = await this.agent('review', 'lead', prompts.joinPrompt({ title }, merge.conflicts), combined, this.state.lead, { title, conflicts: merge.conflicts });
      const open = agent.result ? await finishMerge(combined, merge.conflicts) : merge.conflicts;
      if (open.length) {
        await abandonMerge(combined);
        this.phase('your review');
        return `Nothing is merged. ${this.state.target} has newer work that conflicts with this result in ${open.join(', ')}. You can ask for a change, or keep the result as a branch.`;
      }
    }
    this.state.base = now;
    await this.check();
    this.state.changes = await changes(combined, now);
    this.log('note', { text: `The newest ${this.state.target} is now part of the result` });
    if (merge.clean && this.state.tests?.passed) return null;
    this.phase('your review');
    return `Nothing is merged yet. ${this.state.target} got newer work while this job ran, and it is now part of the result. ${this.state.tests ? this.state.tests.passed ? 'The tests pass.' : 'The tests fail.' : 'No tests ran.'} Look at it once more.`;
  }

  async accept() {
    const { branch, target, job } = this.state;
    if (!target) return 'Your project is not on a branch, so there is nothing to merge into. You can keep the result as a branch.';
    if (await currentBranch(this.project) !== target) return `Your project is no longer on ${target}. Switch back to it and try again, or keep the result as a branch.`;
    if (this.state.loose) return this.acceptLoose();
    const again = await this.catchUp();
    if (again) return { again };
    try {
      await git(this.project, [...(await author(this.project)), 'merge', '--no-ff', '--quiet', '-m', oneLine(job, 72), branch]);
    } catch (error) {
      await git(this.project, ['merge', '--abort'], { ok: [0, 128] });
      return `git could not merge the result, and your files are as they were: ${oneLine(error.message, 300)}`;
    }
    await this.cleanUp({ branches: true });
    return null;
  }

  /** The person's own changes are not committed, so the fix goes into their files next to them. */
  async acceptLoose() {
    const { state } = this;
    const now = await snapshot(this.project, this.folder, 'Your newest changes', { parent: state.now });
    const same = (await git(this.project, ['diff', '--quiet', '--ignore-submodules=all', state.now, now], { ok: [0, 1] })).code === 0;
    const result = await head(state.copies.combined);
    if (!same) {
      // Join the person's newer files with the fix, and let them look once more.
      const { combined } = state.copies;
      const merge = await mergeBranch(combined, now, 'Bring in your newest changes');
      if (!merge.clean) {
        await abandonMerge(combined);
        return `Nothing changed in your files. You changed the same places while this job ran: ${merge.conflicts.join(', ')}. Undo your newest change there and try again, or keep the result as a branch.`;
      }
      state.base = state.now = now;
      await this.check();
      state.changes = await changes(combined, now);
      this.phase('your review');
      return { again: `Nothing changed in your files yet. You changed them while this job ran, and those changes are now part of the result. ${state.tests ? state.tests.passed ? 'The tests pass.' : 'The tests fail.' : 'No tests ran.'} Look at it once more.` };
    }
    try { await putInFiles(this.project, this.folder, now, result); } catch (error) {
      return `The fix could not go into your files, and they are as they were: ${oneLine(error.message, 300)}`;
    }
    await this.cleanUp({ branches: true });
    return null;
  }

  async cleanUp({ branches }) {
    for (const [name, copy] of Object.entries(this.state.copies)) {
      await removeCopy(this.project, copy, { branch: branches || name !== 'combined' });
    }
    this.state.copies = {};
  }

  async finish(phase, note) {
    this.state.endedAt = Date.now();
    this.state.asks = [];
    this.state.note = note;
    this.phase(phase);
  }

  // ---- Agents ------------------------------------------------------------------------

  /** One agent's work. If the connection is lost, wait and let it go on in the same copy. */
  async agent(role, name, prompt, ...rest) {
    for (let tries = 0; ; tries += 1) {
      const agent = await this.agentOnce(role, name, tries ? `${prompt}\n\nYour connection was lost before. Look at what is already in this folder, and continue from there.` : prompt, ...rest);
      if (agent.result || !LOST.test(agent.error ?? '') || tries >= AGAIN.length) return agent;
      this.log('note', { agent: name, text: `The connection was lost. Trying again in ${AGAIN[tries] / 1000} seconds.` });
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, AGAIN[tries]);
        this.stopper.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
      this.checkStopped();
    }
  }

  async agentOnce(role, name, prompt, copy, programId, task) {
    this.checkStopped();
    const program = getProgram(programId);
    const key = programId === 'practice' ? null : await readKey(programId, this.config);
    this.checkStopped();
    const id = this.state.agents.length + 1;
    const agent = {
      id, name, role, program: programId, model: null, task: task?.title ?? null, status: 'working', now: 'Starting',
      startedAt: Date.now(), heardAt: Date.now(), activity: [], tokens: 0, cost: null, key: Boolean(key), activeMs: 0, result: null, error: null,
      at: null, seen: [], files: [], // the file it is at, the files it opened, and the files it changed
    };
    this.state.agents.push(agent);
    this.log('agent started', { agent: name, role, program: programId, task: agent.task });
    const browses = this.config.browser && role !== 'plan';
    const tools = toolsFor(role, programId, browses, browserInstalled());
    const raw = createWriteStream(join(this.folder, 'agents', `${id}-${name}-${role}.log`), { mode: 0o600 });
    const live = { agent, copy, inbox: [], calls: 0, nudged: false, servers: [], late: 0, patience: program.patience, stopper: new AbortController() };
    const ready = new Promise((resolve) => { live.ready = resolve; });
    this.live.set(id, live);
    if (browses) {
      tools.push(...await this.openBrowser(live));
    }
    if (this.config.screen && role !== 'plan') tools.push(...await this.openScreen(live));
    if (!['look', 'merge', 'check'].includes(role)) tools.push(...await this.openModules(live, READS.includes(role)));
    if (this.stopper.signal.aborted) { this.closeTools(live); this.live.delete(id); this.checkStopped(); }
    const connection = this.hub.register({ list: () => { live.ready(); return tools; }, call: (tool, args) => this.call(live, tools, tool, args) });
    const own = loadAgent();
    const { small: smalls, strong } = this.state.swarm?.models ?? {}; // the person's choice for this swarm
    const small = role === 'look' ? smalls?.[programId] ?? this.config.small[programId] ?? program.small ?? null : strong?.[programId] ?? null;
    const { lead: leads, workers: others } = this.state.thinking ?? {};
    const chosen = small ? null : (name === 'lead' && leads?.service === programId ? leads : others?.[programId]) ?? null;
    const notes = new Memory(this.project).forAgents();

    await new Promise((resolve) => {
      let ended = false;
      live.end = (error) => {
        if (ended) return;
        ended = true;
        if (error && !agent.result) agent.error = explain(error, program.name, agent.key);
        resolve();
      };
      if (live.stopper.signal.aborted) { live.end('you stopped it'); return; } // while its tools were being opened
      live.session = program.start({
        role, readOnly: READS.includes(role), prompt, folder: copy.path, project: this.project, reads: this.config.reads, tools: tools.map((tool) => tool.name),
        instructions: prompts.instructions({ name, role, folder: copy.path, notes, own: name === 'lead' ? own : null, given: (this.state.given ?? []).map((file) => `${GIVEN}/${file}`) }),
        model: small ?? chosen?.model ?? this.config.models[programId] ?? (name === 'lead' && own.service === programId ? own.model : null), effort: chosen?.effort ?? null, inherit: this.config.inherit, bridge: [BRIDGE, ...connection.args],
        key,
        costLeft: Math.max(0.05, this.config.costLimit - this.cost),
        task: task && { id: task.id, title: task.title, detail: task.detail, repairs: task.repairs, conflicts: task.conflicts, angle: task.angle, files: task.files, findings: task.findings },
        raw: (line) => raw.writableEnded || raw.write(`${redact(line)}\n`),
        ask: (request) => this.permit(request, agent),
        ready, // settles when the program has loaded the Quantshell tools
      }, (event) => this.heard(live, event));
    });

    connection.remove();
    live.stopper.abort();
    this.closeTools(live);
    for (const { child } of live.servers) killGroup(child);
    this.live.delete(id);
    this.state.asks = this.state.asks.filter((ask) => ask.agent !== id);
    live.session?.end();
    setTimeout(() => live.session?.stop(), 3000).unref();
    raw.end();
    agent.status = agent.result ? 'done' : 'stopped';
    agent.now = null;
    this.log('agent ended', { agent: name, tokens: agent.tokens, cost: agent.cost, error: agent.error });
    this.changed();
    this.emit('allowance', programId);
    this.checkStopped();
    return agent;
  }

  heard(live, event) {
    const { agent } = live;
    agent.heardAt = Date.now();
    const show = (kind, text) => {
      agent.activity.push({ kind, text, at: Date.now() });
      if (agent.activity.length > 120) agent.activity.shift();
      this.log(kind, { agent: agent.name, text });
    };
    if (event.type === 'session') { agent.session = event.id; agent.model = event.model && oneLine(event.model, 60); agent.now = 'Thinking'; }
    if (event.type === 'action') {
      agent.now = plain(event.text);
      agent.at = fileIn(agent.now, live.copy.path);
      if (agent.at && !agent.seen.includes(agent.at)) agent.seen = [...agent.seen, agent.at].slice(-60);
      show('action', agent.now);
    }
    if (event.type === 'text') { agent.now = 'Thinking'; show('text', clip(event.text, 4000)); }
    if (event.type === 'note') show('note', plain(event.text));
    if (event.type === 'usage') agent.tokens = event.tokens;
    if (event.type === 'cost') agent.cost = event.cost;
    if (event.type === 'limit') this.emit('limit', { program: agent.program, ...event });
    if (event.type === 'exit') live.end(event.error ?? 'the program ended');
    if (event.type === 'idle') {
      if (live.late && !event.error && !agent.result) agent.now = 'Waiting';
      else if (event.error || agent.result || live.nudged) live.end(event.error);
      else { live.nudged = true; live.session.send(prompts.nudge(FINISH[agent.role])); }
    }
    this.changed();
  }

  /** One call to a Quantshell tool. */
  async call(live, tools, name, args = {}) {
    const { agent } = live;
    if (!tools.some((tool) => tool.name === name)) throw new Error(`There is no tool ${name} for you.`);
    live.calls += 1;
    if (live.calls > MAX_CALLS) { live.end('it used too many tool calls'); throw new Error('Too many tool calls.'); }
    if (name === 'approve') return { text: await this.approve(agent, args) };
    const work = this.doCall(live, name, args);
    if (!live.patience) return work;
    const late = Symbol('late');
    let timer;
    const first = await Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, live.patience, late); })]).finally(() => clearTimeout(timer));
    if (first !== late) return first;
    live.late += 1;
    work.then(({ text }) => text, (error) => `It failed: ${error.message}`).then((text) => {
      live.late -= 1;
      if (this.live.has(agent.id) && !agent.result) live.session.send(`The result of ${name}:\n${text}`);
    });
    return { text: 'This takes longer than one call can wait. End your turn now, without more tool calls. The result comes to you as the next message.' };
  }

  async doCall(live, name, args) {
    let image;
    let text;
    if (name.startsWith('browser_')) {
      this.heard(live, { type: 'action', text: oneLine(`Browser: ${name.slice(8).replaceAll('_', ' ')} ${args.url ?? args.element ?? args.text ?? ''}`) });
      ({ text, image } = await live.browser.call(name, args));
    } else if (/^screen(_|$)/.test(name)) {
      this.heard(live, { type: 'action', text: oneLine(name === 'screen_apps' ? 'Looking at which apps are open' : name === 'screen_use' ? `Asking to use ${args.app}` : name === 'screen' ? `Using ${live.screen.app ?? 'the screen'}` : 'Finished with the screen') });
      ({ text, image } = await live.screen.call(name, args));
    } else if (name.startsWith('mod_')) {
      const { running, own } = live.modules.get(name);
      this.heard(live, { type: 'action', text: `${running.module.name}: ${own.replaceAll('_', ' ')}` });
      ({ text } = await running.call(own, args));
    } else if (name === 'look_at') {
      this.heard(live, { type: 'action', text: oneLine(`Looking at ${args.file ?? 'a drawing'}`) });
      ({ text, image } = await this.lookAt(live, args));
    } else text = await this[`tool_${name}`](live, args);
    // New messages reach an agent with the answer to its next call.
    const inbox = name === 'check_messages' ? [] : live.inbox.splice(0);
    this.changed();
    return { text: [text, ...inbox.map((message) => `\nNew message from ${message.from}: ${message.text}`)].join('\n'), image };
  }

  /** Start the modules that give tools, each behind its own wall, for one agent. */
  async openModules(live, readOnly) {
    live.modules = new Map();
    const modules = new Modules().on().filter((module) => module.adds.tools.length && !(readOnly && module.uses.files === 'write'));
    const started = await Promise.all(modules.map(async (module) => {
      const running = new Running(module, live.copy.path);
      try { await running.start(); } catch (error) {
        running.stop();
        this.heard(live, { type: 'note', text: `The module ${module.name} did not start: ${error.message}` });
        return [];
      }
      return [running];
    }));
    // Two modules can make the same full name. The first one keeps it, and the built-in modules are first.
    return started.flat().flatMap((running) => {
      const free = running.tools.filter(({ name }) => !live.modules.has(name));
      for (const { name, own } of free) live.modules.set(name, { running, own });
      if (free.length < running.tools.length) this.heard(live, { type: 'note', text: `The module ${running.module.name} has a tool with the same name as one of another module, so that tool is left out.` });
      if (!free.length) running.stop();
      return free.map(({ own, ...tool }) => tool);
    });
  }

  closeTools(live) {
    live.browser?.stop();
    live.viewer?.browser.stop();
    live.viewer?.place.end();
    live.screen?.stop();
    for (const { running } of live.modules?.values() ?? []) running.stop();
  }

  /** Give one agent its own empty browser. Returns the browser's tools. */
  async openBrowser(live) {
    const { agent } = live;
    const output = join(this.folder, 'browser', String(agent.id));
    mkdirSync(output, { recursive: true, mode: 0o700 });
    live.browser = new Browser({
      output,
      ask: (request) => this.permit(request, agent),
      show: (picture, address) => this.picturePage(agent, picture, address),
    });
    try { await live.browser.start(); } catch (error) {
      this.heard(live, { type: 'note', text: `The browser did not start: ${error.message}` });
      return [];
    }
    return live.browser.tools;
  }

  /** Let one agent ask for apps on the person's own screen. Returns the tools. */
  async openScreen(live) {
    const { agent } = live;
    const me = `${this.state.id} ${agent.id}`;
    const mine = () => screen.user === me;
    live.screen = new Screen({
      coat: agent.name === 'lead' ? loadAgent().look : crew(agent.name)[1],
      ask: async (request) => {
        const answer = await this.ask({ kind: 'permission', agent: agent.id, once: true, screen: true, ...request, detail: clip(request.detail, 6000) }, agent);
        this.log('permission', { agent: agent.name, title: request.title, detail: request.detail, allowed: answer?.allow === true });
        return answer;
      },
      show: (picture, app) => {
        writeFileSync(join(this.folder, `page-${agent.id}.jpg`), picture, { mode: 0o600 });
        agent.page = { address: `${app}, on your computer`, app, at: Date.now() };
        this.changed();
      },
      take: () => { if (screen.user && !mine()) return false; screen.user = me; return true; },
      leave: () => { if (mine()) { screen.user = null; this.state.screen = null; this.changed(); } },
      notify: (app) => { this.state.screen = { agent: agent.id, name: agent.name, app }; this.log('note', { agent: agent.name, text: `Started to use ${app} on your computer` }); notice(`An agent now uses ${app}. To end it, press End screen use on the page, or Ctrl+C in the terminal.`); this.changed(); },
    });
    if (this.screenOff) { live.screen.stop(); return []; }
    try { await live.screen.start(); } catch (error) {
      live.screen.stop();
      this.heard(live, { type: 'note', text: `Screen control did not start: ${error.message}` });
      return [];
    }
    return live.screen.tools;
  }

  /** End all use of the person's screen, now and for the rest of the job. The agents continue without it. */
  stopScreen() {
    this.screenOff = true;
    for (const live of this.live.values()) live.screen?.stop();
    for (const ask of this.state.asks.filter((item) => item.screen)) this.answer(ask.id, null);
    this.log('note', { text: 'You ended screen use' });
    this.changed();
  }

  picture(id) {
    const agent = this.state.agents.find((item) => item.id === Number(id));
    return agent?.page ? readFileSync(join(this.folder, `page-${agent.id}.jpg`)) : null;
  }

  /** What an agent wants to look at or show: a file in its copy, or text that it wrote. Gives its name and bytes. */
  toSee({ copy }, { file, content }) {
    if (!file === !content) throw new Error('Give either file or content.');
    if (content) {
      const text = String(content);
      return { file: /^\s*(<\?xml[^>]*>\s*)?(<!--[^]*?-->\s*)*<svg[\s>]/i.test(text) ? 'drawing.svg' : 'page.html', bytes: Buffer.from(text) };
    }
    const root = realpathSync(copy.path);
    const path = this.inResult(copy, nameIn(root, resolve(root, String(file))));
    if (!kindOf(path)) throw new Error('This is not a picture, a page or a recording.');
    if (lstatSync(path).size > MOST_BYTES) throw new Error('This file is too large to show. The most is 40 MB.');
    return { file: relative(root, path), bytes: readFileSync(path) };
  }

  /** Open an agent's drawing in a browser that can see only that agent's files, and give it the picture. */
  async lookAt(live, args) {
    const seen = this.toSee(live, args);
    if (kindOf(seen.file) === 'video') throw new Error('A recording cannot be looked at. Look at single pictures from it.');
    const { copy, agent } = live;
    if (!live.viewer) {
      const place = await share((path) => (live.drawing?.file === path ? live.drawing.bytes : readFileSync(this.inResult(copy, path))));
      const output = join(this.folder, 'browser', `${agent.id}-look`);
      mkdirSync(output, { recursive: true, mode: 0o700 });
      const browser = new Browser({ output, ask: async () => false, show: (picture) => this.picturePage(agent, picture, live.drawing.file) });
      browser.sites.add(new URL(place.base).host);
      live.viewer = { place, browser, ready: browser.start() };
    }
    live.drawing = seen;
    const { place, browser, ready } = live.viewer;
    await ready;
    const size = (value, usual) => Math.min(3840, Math.max(64, Math.round(Number(value)) || usual));
    await browser.call('browser_resize', { width: size(args.width, 1280), height: size(args.height, 800) });
    await browser.call('browser_navigate', { url: place.base + seen.file.split('/').map(encodeURIComponent).join('/') });
    await browser.call('browser_wait_for', { time: 0.5 }).catch(() => {});
    const { image } = await browser.call('browser_take_screenshot', { type: 'png', scale: 'css' });
    const { text } = await browser.call('browser_console_messages', { level: 'error' }).catch(() => ({ text: '' }));
    return { text: `This is ${seen.file}.${/error/i.test(text) ? `\n${clip(text, 3000)}` : ''}`, image };
  }

  tool_show_person(live, args) {
    const { file, bytes } = this.toSee(live, args);
    this.state.shown ??= [];
    if (this.state.shown.length >= 24) throw new Error('There are 24 pictures already, which is the most.');
    const id = this.state.shown.length + 1;
    const kept = `${id}${extname(file).toLowerCase()}`;
    mkdirSync(join(this.folder, 'shown'), { recursive: true, mode: 0o700 });
    writeFileSync(join(this.folder, 'shown', kept), bytes, { mode: 0o600 });
    this.state.shown.push({ id, kept, by: live.agent.name, caption: oneLine(args.caption, 80) || file, group: oneLine(args.group ?? '', 60) || null });
    return 'The person sees it beside the result.';
  }

  /** Everything in this job to look at: what agents showed, then the pictures and pages that the job changed. */
  async gallery() {
    const { combined } = this.state.copies;
    const { base, changes: changed, shown = [], endedAt } = this.state;
    const files = combined && !endedAt && this.state.review ? changed.filter(({ file }) => kindOf(file)).slice(0, 40) : [];
    if (!shown.length && !files.length) return [];
    this.looks ??= await share((path) => {
      const [side, ...rest] = path.split('/');
      const name = rest.join('/');
      if (side === 'shown') return this.state.shown.some((item) => item.kept === name) ? readFileSync(join(this.folder, 'shown', name)) : null;
      return ['old', 'new'].includes(side) ? fromCommit(this.state.copies.combined, side === 'old' ? this.state.base : 'HEAD', name) : null;
    });
    const at = (side, name) => `${this.looks.base}${side}/${name.split('/').map(encodeURIComponent).join('/')}`;
    const now = combined && files.length ? await head(combined) : null; // a new address when the result changes
    if (this.sides?.now !== now) this.sides = { now, has: new Map(await Promise.all(files.map(async ({ file }) => [file, await Promise.all([base, now].map((commit) => fromCommit(combined, commit, file).then(Boolean)))]))) };
    return [
      ...shown.map(({ kept, ...item }) => ({ ...item, kind: kindOf(kept), now: at('shown', kept) })),
      ...files.map(({ file }) => { const [old, is] = this.sides.has.get(file) ?? []; return { file, kind: kindOf(file), old: old ? at('old', file) : null, now: is ? `${at('new', file)}?${now.slice(0, 8)}` : null }; }),
    ];
  }

  picturePage(agent, picture, address) {
    writeFileSync(join(this.folder, `page-${agent.id}.jpg`), picture, { mode: 0o600 });
    agent.page = { address, at: Date.now() };
    this.changed();
  }

  async tool_start_server({ agent, copy, servers }, { command }) {
    if (servers.length >= 3) throw new Error('You have three servers already.');
    if (!await this.permit({ title: 'Start a server without the sandbox', detail: plain(command), reason: 'The browser needs it to open this project. It can use the network and your files.' }, agent)) return 'The person did not allow this.';
    const server = await startServer(String(command), copy.path);
    servers.push(server);
    return server.text;
  }

  tool_todo_list() {
    return this.state.todos.map((todo) => `${todo.id}. [${todo.status}] ${todo.text} (${todo.by})`).join('\n') || 'The list is empty.';
  }

  tool_todo_update({ agent }, { id, text, status }) {
    let todo = this.state.todos.find((item) => item.id === id);
    if (id && !todo) throw new Error(`There is no step ${id}.`);
    if (!todo) {
      if (!text) throw new Error('A new step needs text.');
      if (this.state.todos.length >= 60) throw new Error('The list is full.');
      todo = { id: this.state.todos.length + 1, by: agent.name, status: 'open' };
      this.state.todos.push(todo);
    }
    if (text) todo.text = oneLine(text, 140);
    if (['open', 'working', 'done'].includes(status)) todo.status = status;
    return `Step ${todo.id} is saved.`;
  }

  tool_send_message({ agent }, { to, message }) {
    const names = this.message(agent.name, String(to), message);
    return names.length ? `Sent to ${names.join(', ')}.` : 'Nobody with that name is working now. The lead will see the message in its review.';
  }

  /** Deliver a message from an agent or from the person. */
  message(from, to, text) {
    const message = { from, to: oneLine(to, 40), text: clip(text, 4000), at: Date.now() };
    this.state.messages.push(message);
    this.log('message', message);
    const targets = [...this.live.values()].filter(({ agent }) => agent.name !== from && (to === 'all' || agent.name === to));
    for (const live of targets) {
      if (from === 'the person') live.session?.send(`A message from the person: ${message.text}`);
      else live.inbox.push(message);
    }
    this.changed();
    return targets.map(({ agent }) => agent.name);
  }

  tool_check_messages(live) {
    return live.inbox.splice(0).map((message) => `From ${message.from}: ${message.text}`).join('\n') || 'No new messages.';
  }

  async tool_ask_person({ agent }, { question, options }) {
    const answer = await this.ask({
      kind: 'question', agent: agent.id, title: clip(question, 1000),
      options: Array.isArray(options) ? options.slice(0, 4).map((option) => oneLine(option, 120)) : [],
    }, agent);
    return answer?.text ? `The person answered: ${plain(answer.text)}` : 'The person did not answer. Choose the safest option and report it.';
  }

  tool_remember({ agent }, { fact }) {
    const answer = new Memory(this.project).suggest(fact, agent.name);
    this.changed();
    return answer;
  }

  async tool_run_tests({ agent, copy }) {
    if (!this.testCommand) return 'No test command is known for this project.';
    agent.now = `Running ${this.testCommand}`;
    this.changed();
    const result = await this.test(copy.path, agent.name, agent);
    if (!result) return 'The person did not allow the tests to run.';
    return `${this.testCommand} ${result.ended ?? `ended with code ${result.code}`}.\n${clip(result.output, 12_000)}`;
  }

  async tool_run_command(live, { command, outside }) {
    const { agent, copy, stopper } = live;
    const { works, why } = this.sandbox;
    const free = Boolean(outside) || !works;
    if (free && !await this.permit({ title: 'Run a command outside the sandbox', detail: plain(command), reason: outside ? plain(outside) : `${why}.` }, agent)) {
      return 'The person refused this. Do not try to do it in another way.';
    }
    this.heard(live, { type: 'action', text: oneLine(`Running ${command}`) });
    const result = await runCommand(String(command), { folder: copy.path, walled: !free, signal: stopper.signal, project: this.project, more: this.config.reads });
    return `The command ${result.ended ?? `ended with code ${result.code}`}.\n${clip(result.output, 12_000)}`;
  }

  tool_submit_plan({ agent }, args) {
    agent.result = checkPlan(args);
    return 'The person will look at the plan. Your work is complete, so stop now.';
  }

  tool_finish_task({ agent }, { summary, concerns }) {
    agent.result = { summary: clip(summary, 2000), concerns: concerns ? clip(concerns, 2000) : null };
    return 'Your task is finished. Stop now.';
  }

  tool_submit_goal({ agent }, { met, why }) {
    agent.result = { met: met === true, why: clip(why, 1500) };
    return 'Your answer is saved. Stop now.';
  }

  tool_submit_review({ agent }, { summary, concerns }) {
    agent.result = { summary: clip(summary, 3000), concerns: (Array.isArray(concerns) ? concerns : []).slice(0, 12).map((item) => clip(item, 1000)) };
    return 'Your review is saved. Stop now.';
  }

  async approve(agent, { tool_name: tool, input }) {
    const request = describeRequest(tool, input);
    const folder = this.live.get(agent.id)?.copy.path;
    const safe = folder && !READS.includes(agent.role) && this.config.approve !== 'ask' && safeStep({ tool, input }, folder, this.sandbox.works);
    const allowed = (safe && this.approves(safe, request.detail, agent)) || await this.permit(request, agent);
    return JSON.stringify(allowed ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The person refused this. Do not try to do it in another way.' });
  }

  // ---- The person --------------------------------------------------------------------

  /** Approve one safe step for the person, if they chose that. Each one is kept in the job. */
  approves(title, detail, agent) {
    if (this.config.approve === 'ask' || this.state.approved.length >= MOST_STEPS) return false;
    this.state.approved.push({ at: Date.now(), agent: agent?.name ?? null, title, detail: clip(detail, 1000) });
    this.log('permission', { agent: agent?.name, title, detail, allowed: true, byRule: true });
    this.changed();
    return true;
  }

  /** Ask for permission. True only when the person said yes. */
  async permit(request, agent) {
    const key = JSON.stringify([request.title, request.detail]);
    if (this.allowed.has(key)) return true;
    const answer = await this.ask({ kind: 'permission', agent: agent?.id ?? null, ...request, detail: clip(request.detail, 6000) }, agent);
    const allowed = answer?.allow === true;
    if (allowed && answer.always === true) this.allowed.add(key);
    this.log('permission', { agent: agent?.name, title: request.title, detail: request.detail, allowed });
    return allowed;
  }

  ask(ask, agent) {
    this.checkStopped();
    const entry = { id: ++questions, at: Date.now(), ...ask };
    return new Promise((resolve) => {
      this.answers ??= new Map();
      this.answers.set(entry.id, resolve);
      this.state.asks.push(entry);
      if (agent) agent.status = 'needs you';
      this.emit('ask', entry);
      this.changed();
    }).then((answer) => {
      this.state.asks = this.state.asks.filter((item) => item !== entry);
      if (agent?.status === 'needs you' && !this.state.asks.some((item) => item.agent === agent.id)) agent.status = 'working';
      this.changed();
      if (!agent) this.checkStopped();
      return answer;
    });
  }

  answer(id, value) {
    const resolve = this.answers?.get(id);
    if (!resolve) return false;
    this.answers.delete(id);
    resolve(value);
    return true;
  }

  // ---- Limits and stopping -----------------------------------------------------------

  tick() {
    const { agents } = this.state;
    let active = false;
    for (const live of this.live.values()) {
      const { agent } = live;
      if (agent.status !== 'working') continue; // time that waits for the person does not count
      active = true;
      if (agent.role === 'work' && !live.counting) {
        live.counting = touched(live.copy.path).then((files) => { if (this.live.has(agent.id)) agent.files = files; }).catch(() => {}).finally(() => { live.counting = null; });
      }
      agent.activeMs += 1000;
      if (agent.activeMs > this.config.minutesPerAgent * 60_000) live.end(`it reached its limit of ${this.config.minutesPerAgent} minutes`);
    }
    if (active) this.state.activeMs += 1000;
    if (this.state.activeMs > this.config.minutesPerJob * 60_000) this.stop(`The job reached its limit of ${this.config.minutesPerJob} minutes.`);
    else if (agents.length && this.live.size && this.cost > this.config.costLimit) this.stop(`The job reached its cost limit of $${this.config.costLimit}. To continue it, give a higher limit with --cost.`);
    else if (this.unpriced > this.config.tokenLimit) this.stop(`The job reached its limit of ${this.config.tokenLimit} tokens. To continue it, give a higher limit with --tokens.`);
    this.emit('change');
  }

  /** Stop every agent and command now. Finished work stays in the job's copies. */
  stop(why = 'You stopped the job.') {
    if (this.stopper.signal.aborted) return;
    this.why = why;
    this.stopper.abort();
    this.log('stop', { text: why });
    this.stopAgents();
    for (const resolve of this.answers?.values() ?? []) resolve(null);
    this.answers?.clear();
  }

  stopAgents() {
    for (const live of this.live.values()) {
      live.stopper.abort();
      live.browser?.stop();
      live.screen?.stop();
      for (const { child } of live.servers) killGroup(child);
      live.session?.stop();
      live.end?.('it was stopped');
    }
  }

  /** Stop one agent. The rest of the job goes on. */
  stopAgent(id) {
    const live = this.live.get(id);
    if (!live) return false;
    this.log('stop', { agent: live.agent.name, text: 'You stopped this agent.' });
    live.agent.byPerson = true;
    live.stopper.abort();
    live.session?.stop();
    live.end?.('you stopped it');
    return true;
  }

  checkStopped() {
    if (this.stopper.signal.aborted) throw new Stopped(this.why);
  }

  fullDiff() {
    const { combined } = this.state.copies;
    return combined ? diff(combined, this.state.base) : '';
  }
}

export const OVER = ['accepted', 'partly', 'kept', 'discarded', 'reviewed', 'stopped', 'failed'];
export function listRuns(project) {
  const dir = join(projectState(project), 'runs');
  return readdirSync(dir).sort().reverse().flatMap((id) => {
    try {
      const { job, phase, startedAt, practice, branch, kind, interrupted, copies, fix } = JSON.parse(readFileSync(join(dir, id, 'run.json'), 'utf8'));
      const cut = interrupted || !OVER.includes(phase); // the tool or the computer stopped in the middle
      const parts = kind === 'swarm' ? copies?.view : copies?.combined;
      return [{ id, job, phase: OVER.includes(phase) ? phase : 'stopped', startedAt, practice, branch, kind, cut: Boolean(cut && parts), ...(fix && { fix: { review: fix.review, numbers: fix.items.map((item) => item.number) } }) }];
    } catch { return []; }
  });
}

export const BOOKSHELF = 'A small bookshelf'; // the only commit of a practice project that no job has changed

/** Make a project for practice: the small one, or `large`: true for the city library, 'research' for saved pages. */
export async function makePracticeProject(folder, large = false) {
  if (large === 'research') writePages(folder);
  else if (large) writeLibrary(folder);
  else cpSync(fileURLToPath(new URL('../practice/project', import.meta.url)), folder, { recursive: true });
  await git(folder, ['init', '--quiet', '-b', 'main']);
  await git(folder, ['add', '-A']);
  await git(folder, ['-c', 'user.name=Practice', '-c', 'user.email=practice@localhost', 'commit', '--quiet', '-m', large === 'research' ? 'Made-up web pages' : large ? 'A city library' : BOOKSHELF]);
}
