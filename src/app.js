// What the page and the terminal share: the project, the connected AI services with
// their allowance, and the current job.

import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTestCommand, isChosen, loadConfig, saveSetting, stateRoot } from './config.js';
import { currentBranch, findProject, git, head, uncommitted } from './git.js';
import { acceptAgent, loadAgent, saveAgent } from './profile.js';
import { JOB } from '../practice/steps.js';
import { ANGLES, QUESTION } from '../practice/pages.js';
import { browserInstalled, installBrowser } from './browser.js';
import { keySource } from './keys.js';
import { checkFolder, isEmpty, missing, pickFolder, recentProjects, rememberProject, setUpGit } from './projects.js';
import { clone, githubState, home, issues, makePullRequest, makeRepository, myRepositories, pullRequests } from './github.js';
import { programs } from './programs/index.js';
import { actions, online, remoteOf, repoState } from './repo.js';
import { fixOf } from './fix.js';
import { BOOKSHELF, listRuns, makePracticeProject, OVER, Run } from './run.js';
import { Schedule } from './schedule.js';
import { earlierText } from './prompts.js';
import { Memory } from './memory.js';
import { share } from './looks.js';
import { makeWorkshop, Modules } from './modules.js';
import { cellsOf } from './places.js';
import { FIRST_ANGLES } from './angles.js';
import { suggestParts, Swarm } from './swarm.js';
import { installScreen, screenInstalled, notice } from './screen.js';
import { clip, oneLine, plain } from './text.js';
import { forgetCrash, makeReport, readCrash } from './report.js';
import { back, earlier, install, newer } from './update.js';
import { VERSION } from './version.js';

// How to run a command of this tool in a terminal, for the page to show.
// The start file can download its own Node, which a terminal does not find by name.
const NODE = process.execPath.startsWith(stateRoot()) ? JSON.stringify(process.execPath) : 'node';
const COMMAND = `${NODE} ${JSON.stringify(fileURLToPath(new URL('../bin/quantshell-praxis.js', import.meta.url)))}`;
const FRESH_MS = 5 * 60_000;
const NEARLY_USED = 80;
const ENDS = { reviewed: 'A review is ready', stopped: 'A job stopped', failed: 'A job failed' };
const MOST_JOBS = 3; // at the same time

export class App extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.services = [];
    this.problems = []; // errors since the start, for a report that the person makes
    this.jobs = new Map(); // the jobs that run now. this.run is the one that the page shows.
    Object.assign(this, { run: null, project: null, branch: null, practice: false });
  }

  /** Start with a folder's project, with practice, or (no folder) with nothing chosen yet. */
  async open(folder) {
    this.config = loadConfig(this.options.config);
    this.agent = loadAgent();
    if (this.options.practice) return this.openPractice();
    return folder ? this.openProject(folder) : this.findServices();
  }

  /** Look for the AI programs once. Practice does not need them, so it can start without this. */
  async findServices() {
    if (this.timer) return;
    this.timer = setInterval(() => this.refreshAll(), FRESH_MS);
    this.timer.unref();
    this.clock = setInterval(() => this.runDue().catch(() => {}), 15_000);
    this.clock.unref();
    this.services = await Promise.all(Object.values(programs).map(async (program) => ({
      id: program.id, name: program.name, signIn: program.signIn, reports: Boolean(program.allowance), caution: program.caution ?? null, efforts: program.efforts ?? [], models: [], ...await this.look(program),
      signedIn: null, allowance: null, checkedAt: null, limited: null,
    })));
    this.refreshAll();
  }

  /** Use a service, or stop using it. Before the person chooses one, Praxis only looks whether its program is there. */
  async use(id, on = true) {
    if (!Object.hasOwn(programs, id)) throw new Error('Not found.');
    saveSetting('services', { [id]: on });
    this.config = loadConfig(this.options.config);
    const service = this.services.find((item) => item.id === id);
    if (!service) return;
    Object.assign(service, { chosen: isChosen(id, this.config), signedIn: null, allowance: null, checkedAt: null });
    this.emit('change');
    await this.refresh(id);
  }

  /** Whether a service can be used now, and what is missing if not. It starts the program only to read its version. */
  async look(program) {
    const key = keySource(program.id, this.config);
    const { version = null, unfit = null } = await program.find() ?? {};
    const missing = !version ? 'program' : unfit ? 'fit' : program.keyOnly && !key ? 'key' : null;
    return { key, version: missing ? null : version, missing, unfit, chosen: isChosen(program.id, this.config) };
  }

  problem(error) { this.problems = [...this.problems, { message: error.message, stack: error.stack }].slice(-5); }

  /** The text of a report. The page shows it, and the person saves it. */
  report(page) { return makeReport(this, page); }

  forgetCrash() { forgetCrash(); this.emit('change'); }

  /** Put another version in the place of this one. The person then opens it again. */
  async change(way) {
    this.notBusy();
    return way === 'back' ? back() : install();
  }

  /** Whether a job runs, waits for an answer or is on the schedule of this project. */
  busy() { return this.jobs.size > 0 || (Boolean(this.project) && !this.practice && new Schedule(this.project).read().length > 0); }

  notBusy() {
    if (this.jobs.size) throw new Error(this.jobs.size === 1 ? 'A job is running. Stop it, or wait until it ends.' : `${this.jobs.size} jobs are running. Stop them, or wait until they end.`);
  }

  roomForJob() {
    if (this.jobs.size >= MOST_JOBS) throw new Error(`${MOST_JOBS} jobs are running, which is the most. Save this one for later, or wait until one ends.`);
  }

  /** Give the person's answer to the job that asked. */
  answer(id, value) { return [...this.jobs.values()].some((run) => run.answer(id, value)); }

  /** Stop one job, or all of them. */
  stop(id) { for (const run of id ? [this.jobs.get(id)] : [...this.jobs.values()]) run?.stop(); }

  stopScreen() { for (const run of this.jobs.values()) if (run.state.screen || run.state.asks.some((ask) => ask.screen)) run.stopScreen(); }

  /** A job by its name, so that a message cannot reach another one. */
  job(id) {
    const run = this.jobs.get(id);
    if (!run) throw new Error('That job is not running now.');
    return run;
  }

  async openProject(folder) {
    this.notBusy();
    const project = await findProject(folder);
    await this.findServices();
    await head(project);
    Object.assign(this, { project, branch: await currentBranch(project), practice: false, run: null });
    rememberProject(project);
    this.emit('change');
  }

  /** The script of the practice jobs knows only the untouched bookshelf. After another practice has
      changed it, or in the large project, the next job gets a new one. */
  async freshPractice() {
    if (!this.practice) return;
    const { out } = await git(this.project, ['log', '--format=%s']);
    if (out.trim() !== BOOKSHELF || await uncommitted(this.project)) await this.openPractice();
  }

  async openPractice(large = false) {
    this.notBusy();
    mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
    const project = mkdtempSync(join(stateRoot(), 'practice-'));
    await makePracticeProject(project, large);
    Object.assign(this, { project, branch: await currentBranch(project), practice: true, run: null });
    this.emit('change');
  }

  /** Open a folder that the person chose on the page. Says what is missing instead of failing. */
  async choose(path) {
    this.notBusy();
    const picked = path === undefined ? await pickFolder() : path;
    if (picked === undefined) return { type: true };
    if (picked === null) return {};
    const folder = checkFolder(picked);
    const need = await missing(folder);
    if (need) return { folder, need, empty: isEmpty(folder) };
    await this.openProject(folder);
    return {};
  }

  async setUp(path) {
    const folder = checkFolder(path);
    await setUpGit(folder);
    await this.openProject(folder);
  }

  /** Everything that the repository page shows. */
  async repo() {
    if (!this.project) throw new Error('Choose a project first.');
    return { ...await repoState(this.project), github: this.practice ? null : await githubState() };
  }

  /** One thing on the repository page. They run one after another, and never while agents work. */
  repoDo({ do: name, ...choices }) {
    const next = (this.repoLine ?? Promise.resolve()).then(() => this.repoStep(name, choices));
    this.repoLine = next.catch(() => {});
    return next;
  }

  async repoStep(name, choices) {
    const root = this.project;
    if (!root) throw new Error('Choose a project first.');
    if (name === 'diff') return actions.diff(root, choices);
    const away = ['fetch', 'pull', 'push', 'publish', 'lists', 'request', 'take'];
    if (this.practice && away.includes(name)) throw new Error('This is the practice project, so it stays on this computer.');
    const remote = away.includes(name) ? await remoteOf(root, await currentBranch(root)) : null;
    if (name === 'account') { await githubState(true); return { repo: await this.repo() }; }
    if (name === 'lists') {
      if (!remote?.github) throw new Error('This project is not on GitHub.');
      const place = await home(root, remote.github);
      const [requests, open] = await Promise.all([pullRequests(root, place.repo), issues(root, place.repo).catch(() => [])]); // a repository can have issues turned off
      return { requests, issues: open, place: place.repo, main: place.main };
    }
    this.notBusy();
    let answer;
    if (name === 'publish') {
      if (remote) throw new Error(`This project already has a remote, ${remote.url}.`);
      await makeRepository(root, choices);
      answer = await actions.push(root, { id: choices.id });
    } else if (name === 'request') {
      if (!remote?.github) throw new Error('This project is not on GitHub.');
      const place = await home(root, remote.github);
      const branch = choices.branch;
      if (branch === choices.base && place.repo === remote.github) throw new Error('A pull request needs its own branch.');
      await actions.push(root, { id: choices.id, name: branch });
      const url = await makePullRequest(root, place.repo, { ...choices, head: place.head(branch) });
      answer = { url, note: 'The pull request is open.' };
    } else if (name === 'take') answer = await this.takeRequest(root, remote, choices.number);
    else if (Object.hasOwn(actions, name)) answer = await actions[name](root, choices);
    else throw new Error('Not found.');
    this.branch = await currentBranch(root);
    this.emit('change');
    return { ...answer, repo: await this.repo() };
  }

  /** Get the branch of a pull request and switch to it. */
  async takeRequest(root, remote, number) {
    const place = await home(root, remote.github);
    const request = (await pullRequests(root, place.repo)).find((item) => item.number === number);
    if (!request) throw new Error('That pull request is no longer open.');
    if (!request.fork && place.repo === remote.github) {
      await actions.fetch(root);
      return actions.switch(root, { name: request.branch });
    }
    const name = `pull-${request.number}`;
    if (await currentBranch(root) === name) throw new Error('You are already on it.');
    await online(root, ['fetch', '--quiet', `https://github.com/${place.repo}.git`, `refs/pull/${request.number}/head:refs/heads/${name}`]);
    return actions.switch(root, { name });
  }

  async cloneProject({ from, into }) {
    this.notBusy();
    const folder = await clone(from, into);
    if (await missing(folder)) throw new Error(`The repository is in ${folder}, but it is empty. Choose that folder to set it up.`);
    await this.openProject(folder);
    return {};
  }

  async closeProject() {
    this.notBusy();
    await this.findServices();
    Object.assign(this, { project: null, branch: null, practice: false, run: null });
    this.emit('change');
  }

  /** Look again for the programs, for example after the person installed one. */
  async lookAgain() {
    this.config = loadConfig(this.options.config);
    // A service that was not ready answers first, so that the page can say what is still missing.
    const waits = this.services.filter((service) => !service.version || service.signedIn === false);
    await Promise.all(this.services.map(async (service) => { Object.assign(service, await this.look(programs[service.id])); }));
    await Promise.all(waits.map((service) => this.refresh(service.id)));
    this.emit('change');
    for (const service of this.services) if (!waits.includes(service)) this.refresh(service.id);
  }

  async addBrowser() {
    if (this.addingBrowser) return;
    this.addingBrowser = true;
    this.emit('change');
    try { await installBrowser(); } finally { this.addingBrowser = false; this.emit('change'); }
  }

  async addScreen() {
    if (this.addingScreen) return;
    this.addingScreen = true;
    this.emit('change');
    try { await installScreen(); } finally { this.addingScreen = false; this.emit('change'); }
  }

  refreshAll() {
    for (const service of this.services) this.refresh(service.id);
  }

  /** Ask one service's own program for the allowance that is left. A service that the person did not choose is asked nothing. */
  async refresh(id) {
    const service = this.services.find((item) => item.id === id);
    if (!service?.version || !service.chosen || service.asking) return;
    service.asking = true;
    try {
      const signedIn = service.key || !programs[id].signedIn ? null : await programs[id].signedIn();
      const allowance = service.key || signedIn === false || !service.reports ? null : await programs[id].allowance(); // a key has no allowance
      Object.assign(service, { signedIn, allowance, checkedAt: Date.now() });
      if (!service.models.length && programs[id].models) service.models = await programs[id].models();
      if (allowance && allowance.every((row) => row.used < 100)) service.limited = null;
    } catch { /* the next look tries again */ } finally {
      service.asking = false;
      this.emit('change');
    }
  }

  /** The services that the person chose and that can work now. A program that has not said if it is signed in counts as ready. */
  get installed() { return this.services.filter((service) => service.version && service.chosen && service.signedIn !== false).map((service) => service.id); }

  warnings(ids) {
    return this.services.filter((service) => ids.includes(service.id)).flatMap((service) => (service.allowance ?? [])
      .filter((row) => row.used >= NEARLY_USED && (!row.resetsAt || row.resetsAt > Date.now()))
      .map((row) => `${service.name}: only ${Math.max(0, Math.round(100 - row.used))}% left (${row.name}).`));
  }

  /** `goal`: when it is done. `after`: the job that this one follows. `auto`: start the plan without asking. */
  async start(job, { files, goal, after, auto, timed, ...choices } = {}) {
    this.roomForJob();
    if (!after) await this.freshPractice(); // a job that follows another one stays in its project
    if (!this.project) throw new Error('Choose a project first.');
    if (!String(job ?? '').trim()) throw new Error('Describe the job first.');
    const config = loadConfig({ ...this.options.config, ...choices });
    const run = new Run({ project: this.project, job, config, ...this.team(config), practice: this.practice });
    if (String(goal ?? '').trim()) run.state.goal = { text: plain(clip(goal, 2000)).trim(), met: null, why: null, tries: 0 };
    if (after) {
      const { state } = Run.load(this.project, after, config);
      run.state.earlier = { id: after, job: oneLine(state.job, 200), text: earlierText({ ...state, phase: OVER.includes(state.phase) ? state.phase : 'stopped' }) };
    }
    run.state.auto = auto === true;
    run.state.timed = timed === true;
    run.give(files);
    return this.follow(run);
  }

  /** Repair findings of a review. The person chose them, so the plan starts at once, and they decide on the result. */
  fix({ review, numbers, note }) {
    this.roomForJob();
    if (!this.project) throw new Error('Choose a project first.');
    const { state } = this.run?.state.id === review ? this.run : this.load(String(review), this.config);
    const { job, fix } = fixOf(state, numbers, note);
    const config = loadConfig(this.options.config);
    const run = new Run({ project: this.project, job, config, ...this.team(config), practice: this.practice, fix });
    run.state.auto = true;
    return this.follow(run);
  }

  /** The jobs that repair findings of this review, the newest first. */
  fixesOf(review) {
    const now = [...this.jobs.values()].map(({ state }) => state).filter((state) => state.fix).map(({ id, phase, fix }) => ({ id, phase, fix: { review: fix.review, numbers: fix.items.map((item) => item.number) } }));
    return [...now, ...(this.earlier ?? []).filter((item) => item.fix && !this.jobs.has(item.id))].filter((item) => item.fix.review === review).map(({ id, phase, fix }) => ({ id, phase, numbers: fix.numbers }));
  }

  /** What Praxis approves for the person. It counts at once, also for the jobs that run now. */
  approve(level) {
    const { approve } = loadConfig({ approve: String(level) }); // an unknown level stops here
    saveSetting('approve', approve);
    if (this.options.config) this.options.config.approve = undefined; // the newest choice counts, not the one from the start
    this.config.approve = approve;
    for (const run of this.jobs.values()) run.config.approve = approve;
    this.emit('change');
  }

  /** Fill the form with the same models the next time. */
  keepThinking(thinking) {
    saveSetting('thinking', thinking);
    this.config.thinking = thinking;
  }

  schedule({ do: name, id, ...item }) {
    if (!this.project || this.practice) throw new Error('Choose a project first.');
    const list = new Schedule(this.project);
    if (name === 'add') { this.team(loadConfig({ ...this.options.config, ...item.choices })); list.add(item); }
    else if (name === 'remove') list.remove(id);
    else if (name === 'skip') { const { next } = list.find(id); if (next) list.change(id, { missed: null }); else list.remove(id); }
    else if (name === 'now') { const found = list.find(id); return this.startScheduled(list, found, true); }
    else throw new Error('Not found.');
    this.emit('change');
    return null;
  }

  /** Start the scheduled jobs whose time has come. When there is no room, they wait for it. */
  async runDue() {
    if (!this.project || this.practice || this.starting || !this.installed.length) return;
    this.starting = true;
    try {
      const list = new Schedule(this.project);
      const before = JSON.stringify(list.read());
      for (const item of list.due()) {
        if (this.jobs.size >= MOST_JOBS) break;
        await this.startScheduled(list, item, false);
      }
      if (JSON.stringify(list.read()) !== before) this.emit('change');
    } finally { this.starting = false; }
  }

  async startScheduled(list, item, shown) {
    const page = this.run;
    try {
      const run = await this.start(item.job, { ...item.choices, auto: item.auto, timed: true });
      list.ran(item.id, { run: run.state.id });
      if (!shown) this.run = page; // the person can be in the middle of something else
      if (!shown) this.tell(run, 'A scheduled job started');
    } catch (error) {
      if (shown) throw error;
      list.ran(item.id, { problem: oneLine(error.message, 300) });
    }
    this.emit('change');
  }

  /** Practice with a few hundred scripted agents, in a larger made-up project. */
  async practiseLarge() {
    await this.openPractice(true);
    const angles = new Modules().on().flatMap((module) => module.adds.reviews).filter((review) => review.for === 'code').slice(0, FIRST_ANGLES).map(({ title, ask }) => ({ title, ask }));
    this.swarm({ subject: { kind: 'project' }, angles, parts: 40, atOnce: 16, tokenLimit: 1_000_000 });
  }

  /** Practice in research: scripted agents read made-up web pages, and each finding needs a quote. */
  async practiseResearch() {
    await this.openPractice('research');
    this.swarm({ subject: { kind: 'sources' }, question: QUESTION, angles: ANGLES, parts: 24, atOnce: 12, tokenLimit: 1_000_000 });
  }

  /** How many parts suit this project, for a megaswarm. */
  suggest() { return suggestParts(this.project); }

  /** Let many small agents review one thing. */
  swarm({ workers, costLimit, ...swarm }) {
    this.roomForJob();
    if (!this.project) throw new Error('Choose a project first.');
    const config = loadConfig({ ...this.options.config, workers, costLimit });
    return this.follow(new Swarm({ project: this.project, config, ...this.team(config), practice: this.practice, swarm }));
  }

  /** Show an earlier job or review again. It runs nothing. */
  show(id) {
    if (this.jobs.has(id)) { this.run = this.jobs.get(id); this.emit('change'); return; }
    const run = this.load(id, this.config);
    const last = Math.max(run.state.startedAt, ...run.state.agents.map((agent) => agent.endedAt ?? 0));
    run.state.endedAt = last;
    // The computer or the program stopped in the middle of it.
    if (!OVER.includes(run.state.phase)) Object.assign(run.state, { phase: 'stopped', note: 'This job stopped in the middle. Its work so far is safe.' });
    this.run = run;
    this.emit('change');
  }

  team(config) {
    let lead = 'practice';
    let workers = ['practice'];
    if (!this.practice) {
      lead = config.lead ?? this.lead;
      const found = this.services.filter((service) => service.version && !service.chosen);
      if (!lead && found.length) throw new Error(`Choose an AI service first. On this computer: ${found.map((service) => service.name).join(', ')}. In a terminal: quantshell-praxis use ${found[0].id}`);
      if (!lead) throw new Error(`No AI service is ready. ${Object.values(programs).map((program) => program.signIn).join(' ')}`);
      workers = config.workers?.length ? config.workers : [lead];
      const missing = [lead, ...workers].filter((id) => !this.installed.includes(id));
      if (missing.length) throw new Error(`${programs[missing[0]]?.name ?? missing[0]} is not ready. ${this.services.find((item) => item.id === missing[0])?.unfit ?? programs[missing[0]]?.signIn ?? ''} Ready: ${this.installed.join(', ') || 'none'}.`);
    }
    return { lead, workers };
  }

  resume(id) {
    this.roomForJob();
    if (this.jobs.has(id)) throw new Error('This job is already running.');
    const run = this.load(id, loadConfig(this.options.config));
    if (run.state.kind === 'swarm') {
      if (!run.state.copies.view || !run.state.swarm.seats) throw new Error('This review cannot be continued. Start it again.');
    } else if (!run.state.copies.combined && run.state.base) throw new Error('This job is finished, and its copies are gone.');
    return this.follow(run);
  }

  /** A saved job or review. */
  load(id, config) {
    const run = Run.load(this.project, id, config);
    return run.state.kind === 'swarm' ? Swarm.load(this.project, id, config) : run;
  }

  follow(run) {
    this.run = run;
    this.jobs.set(run.state.id, run);
    for (const name of ['change', 'event', 'ask']) run.on(name, (data) => this.emit(name, data));
    run.on('allowance', (id) => this.refresh(id));
    run.on('limit', ({ program, status, resetsAt }) => {
      if (status === 'rejected' && resetsAt) (run.limits ??= new Map()).set(program, resetsAt * 1000);
      const service = this.services.find((item) => item.id === program);
      if (service && status === 'rejected') service.limited = { resetsAt: resetsAt ? resetsAt * 1000 : null };
    });
    // A Mac that nobody touches goes to sleep, which would stop the agents. This ends when we do.
    const awake = process.platform === 'darwin' && !run.state.practice ? spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {}) : null;
    run.once('over', () => awake?.kill());
    this.finished = run.start().finally(() => { this.jobs.delete(run.state.id); this.earlier = null; this.fresh = 0; run.emit('over'); const end = run.state.byRule ? 'A result was accepted for you' : ENDS[run.state.phase]; if (end) this.tell(run, end); this.emit('change'); });
    run.on('ask', (ask) => this.tell(run, ask.kind === 'review' ? 'A result is ready' : 'An agent needs you'));
    this.emit('change');
    return run;
  }

  /** Tell the person outside the page, when they are not looking at it. The page says if they are. */
  tell(run, text) {
    if (this.watched && !this.here && this.config.notify && !run.state.practice) notice(`${text}: ${oneLine(run.state.job, 90)}`);
  }

  async view() {
    const run = this.run?.state ?? null;
    const used = {};
    for (const agent of run?.agents ?? []) {
      const sum = used[agent.program] ??= { tokens: 0, cost: null };
      sum.tokens += agent.tokens;
      if (agent.cost !== null) sum.cost = (sum.cost ?? 0) + agent.cost;
    }
    // Looking at the project takes some time, so while agents work it happens only now and then.
    const waiting = this.project && !this.jobs.size;
    if (waiting || this.project !== this.seen || Date.now() - (this.fresh ?? 0) > 5000) {
      Object.assign(this, { fresh: Date.now(), seen: this.project });
      this.cells = this.project ? await cellsOf(this.project).catch(() => null) : null;
      this.changedFiles = this.project ? await uncommitted(this.project) : 0;
    }
    return {
      project: this.project, branch: this.branch, practice: this.practice, recent: this.project ? [] : recentProjects(), command: COMMAND,
      version: { now: VERSION, newer: newer(), earlier: earlier(), ended: Boolean(readCrash()) },
      agent: { name: this.agent.name, look: this.agent.look, instructions: this.agent.instructions, offered: this.agent.offered ?? null, problem: this.agent.problem ?? null },
      job: this.practice ? JOB : '',
      services: this.services.map(({ asking, ...service }) => ({ ...service, small: this.config.small[service.id] ?? programs[service.id].small ?? null, used: used[service.id] ?? null })),
      asApp: Boolean(this.asApp),
      warnings: this.warnings(run ? [run.lead, ...run.workers] : this.installed),
      settings: { approve: this.config.approve, agents: this.config.agents, lead: this.lead, workers: this.config.workers ?? null, thinking: this.config.thinking, costLimit: this.config.costLimit, minutesPerJob: this.config.minutesPerJob, inherit: this.config.inherit, browser: this.config.browser, browserInstalled: browserInstalled(), addingBrowser: Boolean(this.addingBrowser), screen: this.config.screen, screenInstalled: screenInstalled(), addingScreen: Boolean(this.addingScreen), test: this.project && !this.practice ? this.config.test ?? findTestCommand(this.project) : null },
      uncommitted: this.changedFiles,
      jobs: [...this.jobs.values()].map(({ state }) => ({ id: state.id, job: state.job, kind: state.kind, phase: state.phase, asks: state.asks.length, screen: state.screen })),
      mostJobs: MOST_JOBS,
      cells: this.cells,
      history: this.project ? this.runs(waiting) : [],
      modules: this.added,
      memory: this.project ? new Memory(this.project).read() : null,
      schedule: this.project && !this.practice ? new Schedule(this.project).read().map(({ choices: _, ...item }) => item) : [],
      run: run && { ...(this.run.light?.() ?? run), ...(run.kind === 'swarm' && this.project && { fixes: this.fixesOf(run.id) }), gallery: await this.run.gallery?.() ?? [] },
    };
  }

  /** Earlier jobs. They change only when a job starts or ends. */
  runs(fresh) {
    if (fresh || !this.earlier) this.earlier = listRuns(this.project).slice(0, 40);
    return this.earlier.filter((item) => item.id !== this.run?.state.id && !this.jobs.has(item.id));
  }

  /** Keep, change or forget a fact about the project, or save a job for later. */
  remember(change) {
    if (!this.project) throw new Error('Choose a project first.');
    new Memory(this.project).do(change);
    this.emit('change');
  }

  /** What the person does with modules. Nothing changes while agents work. */
  async modules({ do: name = 'list', id, folder, mark }) {
    const modules = new Modules();
    if (name === 'pick') { folder = await pickFolder(); if (!folder) return { type: folder === undefined }; name = 'look'; }
    if (name === 'look') return { card: await modules.look(folder) };
    if (name === 'open') return { page: await this.openView(id) };
    if (name !== 'list') {
      this.notBusy();
      if (name === 'add') modules.add(folder, mark);
      else if (name === 'make') await this.openProject(await makeWorkshop());
      else modules.set(id, name);
      this.parts = null;
      this.emit('change');
    }
    return { list: modules.list(), offered: modules.offered() };
  }

  /** The address of a module's page. It gets nothing from here, and it ends when the module is off or changed. */
  async openView(id) {
    const module = new Modules().on().find((item) => item.id === id && item.adds.view);
    if (!module) throw new Error('That page is not here. Turn its module on first.');
    this.view_?.end();
    const { view: { title, file } } = module.adds;
    this.view_ = await share((path) => (path === file ? new Modules().page(id, module.mark) : null), { alone: true });
    return { id, title, from: module.name, address: `${this.view_.base}${file}` };
  }

  /** What the modules add to the page. */
  get added() {
    return this.parts ??= { on: new Modules().list().filter((item) => item.on && !item.builtIn).length, reviews: new Modules().on().flatMap((module) => module.adds.reviews.map((review) => ({ ...review, from: module.name }))) };
  }

  saveAgent(changes) {
    this.agent = saveAgent(changes);
    this.emit('change');
  }

  acceptAgent(seen) {
    this.agent = acceptAgent(seen);
    this.emit('change');
  }

  /** The service for the lead: the setting, then the main agent's own, then the first one found. */
  get lead() { return this.config.lead ?? [this.agent.service].find((id) => this.installed.includes(id)) ?? this.installed[0] ?? null; }

  log(id) {
    const file = join(Run.load(this.project, id, this.config).folder, 'log.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  }

  close() {
    clearInterval(this.timer);
    clearInterval(this.clock);
    for (const run of this.jobs.values()) { run.state.interrupted = true; run.stop(); }
  }
}
