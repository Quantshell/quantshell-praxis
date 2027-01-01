import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { App } from './app.js';
import { installBrowser } from './browser.js';
import { keySource, removeKey, saveKey, VARIABLES } from './keys.js';
import { changes, git, removeCopy } from './git.js';
import { isChosen, loadConfig, moveOldFolder, saveSetting, stateRoot } from './config.js';
import { closeInstance, endInstance, openInstance, rememberInstance } from './instance.js';
import { keepCrash } from './report.js';
import { keepSettings } from './update.js';
import { Memory } from './memory.js';
import { Modules } from './modules.js';
import { missing } from './projects.js';
import { Run, listRuns } from './run.js';
import { checkSandbox } from './sandbox.js';
import { installScreen } from './screen.js';
import { serve } from './server.js';
import { bold, dim, follow, mint, printAllowance, red } from './terminal.js';
import { oneLine } from './text.js';
import { JOB } from '../practice/steps.js';
import { NAME } from '../web/name.js';
import { compareVersions, VERSION } from './version.js';

const HELP = `${bold(NAME)}
Many small agents review your code. You choose what they fix, and you approve each fix.

  quantshell-praxis                 open the page, with the project in this folder
  quantshell-praxis "the job"       give agents a job in the terminal; reviews are on the page
  quantshell-praxis practice        try it with scripted agents (no AI, no cost)
  quantshell-praxis use SERVICE     use an AI service that is on this computer (see --remove)
  quantshell-praxis allowance       show what is left on each AI service that you use
  quantshell-praxis key SERVICE     use your own API key for a service: claude, codex, grok, mistral or nvidia (see --env, --remove)
  quantshell-praxis browser         install the browser tool (Playwright, from npm)
  quantshell-praxis screen          install screen control (Cua Driver, from GitHub)
  quantshell-praxis modules         list your modules; add FOLDER, or on, off, back or remove with an id
  quantshell-praxis knows           list what agents know and suggest about this project; add keep ID or forget ID
  quantshell-praxis check           check the programs and the sandbox
  quantshell-praxis report          print a report of a problem, for you to read and send
  quantshell-praxis jobs            list the jobs of this project
  quantshell-praxis resume JOB      continue a stopped job, or review a kept one
  quantshell-praxis log JOB         print the log of a job
  quantshell-praxis clean JOB       delete a job's copies and its extra branches

  --lead claude            program for the lead agent
  --workers claude,codex   programs for the workers, used in turn
  --model codex=NAME       model for a service; give it again for another service
  --agents 2               workers at the same time (1 to 6)
  --minutes 90             working time for the whole job
  --cost 5                 cost limit in US dollars, where the program reports a cost
  --tokens 2000000         token limit for a job, where no cost is reported
  --env                    with key: take the key from the environment, for example OPENAI_API_KEY
  --remove                 with use: stop using the service; with key: delete the key and use your signed-in account
  --test "npm test"        test command
  --goal "TEXT"            when the job is done; another agent checks it at the end
  --browser                let agents use a separate, empty browser
  --screen                 let agents ask to use apps on your own screen
  --inherit                let agents use your own settings, skills, hooks and connectors
  --approve safe           what Praxis approves for you: ask (nothing), safe (the plan and steps that stay inside an agent's copy) or good (also results that pass every rule)
  --yes                    start the plan without asking
  --terminal               stay in the terminal (practice)
  --choose                 choose the project on the page
  --no-browser             print the page's address, but don't open it
  --app                    run in the background, for an app without a terminal: errors open a window
`;

const OPTIONS = {
  lead: { type: 'string' }, workers: { type: 'string' }, model: { type: 'string', multiple: true }, agents: { type: 'string' }, minutes: { type: 'string' }, cost: { type: 'string' }, tokens: { type: 'string' }, env: { type: 'boolean' }, remove: { type: 'boolean' }, browser: { type: 'boolean' }, screen: { type: 'boolean' },
  test: { type: 'string' }, inherit: { type: 'boolean' }, goal: { type: 'string' }, yes: { type: 'boolean' }, approve: { type: 'string' }, terminal: { type: 'boolean' },
  'no-browser': { type: 'boolean' }, choose: { type: 'boolean' }, app: { type: 'boolean' }, port: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean' },
};

export async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(VERSION);
  const config = {
    lead: values.lead, workers: values.workers?.split(',').map((name) => name.trim()).filter(Boolean), agents: values.agents,
    minutesPerJob: values.minutes, costLimit: values.cost, tokenLimit: values.tokens, test: values.test, inherit: values.inherit, approve: values.approve, browser: values.browser, screen: values.screen,
    models: values.model && Object.fromEntries(values.model.map((text) => { const at = text.indexOf('='); if (at < 1) throw new Error('Give a model as SERVICE=NAME, for example --model codex=NAME.'); return [text.slice(0, at), text.slice(at + 1)]; })),
  };
  if (!process.env.QUANTSHELL_PRAXIS_HOME) moveOldFolder();
  try { keepSettings(); } catch (error) { console.error(`The settings could not be copied before this version starts: ${error.message}`); }
  if (values.app) {
    values.choose = true;
    if (!process.env.QUANTSHELL_PRAXIS_ALONE) return goOn(argv);
    delete process.env.QUANTSHELL_PRAXIS_ALONE;
  }
  const [command, argument, choice] = positionals;
  const practice = command === 'practice';
  const app = new App({ config, practice });

  if (command === 'browser') return console.log(`Installed ${await installBrowser()}. It needs Google Chrome. Use it with --browser, or choose it on the page.`);
  if (command === 'screen') return console.log(`Installed ${await installScreen()}. Use it with --screen, or choose it on the page.${process.platform === 'darwin' ? ` The first time, macOS asks you to allow Accessibility and Screen Recording for the app that runs ${NAME}, for example Terminal. You can turn both off again in System Settings, Privacy & Security.` : ''}`);
  if (command === 'key') return key(argument, values);
  if (command === 'use') return use(argument, values);
  if (command === 'check' || command === 'allowance') return command === 'check' ? check(app) : allowance(app);
  if (command === 'report') {
    await app.open((await isProject(process.cwd())) ? process.cwd() : null);
    if (argument) app.show(argument);
    console.log(await app.report());
    return app.close();
  }
  // Without a command, a folder that is not a project opens the start page, where the person chooses one.
  const chosen = !command && (values.choose || !(await isProject(process.cwd()))) ? null : process.cwd();
  await app.open(chosen);
  if (command === 'jobs') return jobs(app);
  if (command === 'modules') return manageModules(argument, choice);
  if (command === 'knows') return knows(app, argument, choice);
  if (command === 'log') return app.log(needed(argument)).forEach(({ time, type, ...data }) => console.log(`${dim(time.slice(11, 19))}  ${type.padEnd(14)} ${oneLine(Object.values(data).filter((value) => typeof value !== 'object').join('  '), 220)}`));
  if (command === 'clean') return clean(app, needed(argument));

  let leaving = false;
  const quit = () => { if (leaving) return; leaving = true; closeInstance(); app.close(); setTimeout(() => process.exit(values.app ? 0 : 130), 2500).unref(); };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit); // the terminal window was closed
  // Agents run in their own process groups, so they must end with us in every case.
  process.on('exit', () => { closeInstance(); app.close(); });
  process.on('uncaughtException', (error) => { keepCrash(error); if (values.app) showError(`${error.message}\n\nAll agents have stopped. Open ${NAME} again, and it offers to make a report.`); console.error(error); console.error(`\n${NAME} ended with an error. Open it again, and it offers to make a report.`); process.exit(1); });

  if (command === 'resume' || (command && !practice) || (practice && values.terminal)) {
    if (practice) console.log(`${bold('Practice.')} These agents are scripted. No AI runs.\nProject: ${app.project}\n`);
    const done = follow(app, { yes: values.yes });
    if (command === 'resume') app.resume(needed(argument));
    else await app.start(practice ? JOB : positionals.join(' '), practice ? {} : { goal: values.goal });
    const phase = await app.finished;
    done();
    clearInterval(app.timer);
    const { note, id } = app.run.state;
    console.log(`\n${phase === 'failed' ? red(note) : note}${phase === 'stopped' ? `\nContinue with: quantshell-praxis resume ${id}` : ''}`);
    process.exitCode = phase === 'failed' ? 1 : 0;
    return undefined;
  }

  // One page for all projects: a second start shows the page that is already open.
  if (values.choose) {
    const open = await openInstance();
    // This copy can be a newer version than the one that is open. It takes over when no agent works.
    const takesOver = open && (!open.version || compareVersions(VERSION, open.version) > 0) && open.jobs === 0 && await endInstance(open.url);
    if (open && !takesOver) {
      const older = !open.version || compareVersions(VERSION, open.version) > 0;
      const said = `${NAME} is already open${open.version === VERSION ? '' : `, in ${older ? 'an older' : 'a newer'} version${open.version ? ` (${open.version})` : ''}`}.${older && open.jobs ? ` ${open.jobs === 1 ? 'A job runs' : `${open.jobs} jobs run`} there. When it is finished, close it and open version ${VERSION} again.` : ''}`;
      console.log(values.app ? said : `${said}\n${mint(open.url)}\n`);
      if (values.app && older && open.jobs) showError(said);
      if (!values['no-browser']) openBrowser(open.url);
      process.exit();
    }
    if (takesOver) console.log(`Version ${open.version ?? 'before this one'} is closed. This is version ${VERSION}. Your jobs and settings are here.`);
  }
  // The same address each time keeps the page's own settings. If it is taken, any free one will do.
  const page = values.port ? await serve(app, Number(values.port)) : await serve(app, 47218).catch(() => serve(app, 0));
  app.watched = true;
  if (values.app) { app.asApp = true; endWhenIdle(app, quit); }
  if (values.choose) rememberInstance(page.url);
  // The log of an app does not get the address, because it holds the page's secret.
  console.log(values.app ? `${NAME} ${VERSION} runs.` : `${bold(NAME)}  ${app.project ?? ''}\n${mint(page.url)}\n${dim('Press Ctrl+C to stop all agents and close.')}\n`);
  if (!values['no-browser']) openBrowser(page.url);
  process.on('SIGINT', () => page.close());
  return undefined;
}

const startLog = () => join(stateRoot(), 'start.log');

/** An app has no terminal that shows an error, so macOS shows it in a window. */
export function showError(text, { platform = process.platform, run = spawnSync } = {}) {
  if (platform !== 'darwin') return;
  const done = run('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display alert (item 1 of argv) message (item 2 of argv) as critical', '-e', 'end run', `${NAME} cannot continue`, text], { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: 120_000 });
  // The log gets what macOS said about the window, not the text of the error.
  if (done?.status !== 0) try { appendFileSync(startLog(), `The window for an error did not open or was not closed. ${(done?.stderr || done?.error?.message || '').trim()}\n`, { mode: 0o600 }); } catch { /* the folder cannot be written */ }
}

/** Leave the app that started this program, and go on without it. The next double-click then starts the app again, which shows the page. */
function goOn(argv) {
  mkdirSync(stateRoot(), { recursive: true, mode: 0o700 });
  writeFileSync(startLog(), '', { mode: 0o600 }); // each start has a new log
  const log = openSync(startLog(), 'a');
  spawn(process.execPath, [process.argv[1], ...argv], { stdio: ['ignore', log, log], detached: true, env: { ...process.env, QUANTSHELL_PRAXIS_ALONE: '1' } }).unref();
}

/** Without a window of its own, Praxis ends when nobody needs it: no page is open, and no job runs or is to come. */
function endWhenIdle(app, quit) {
  const idle = (Number(process.env.QUANTSHELL_PRAXIS_IDLE_SECONDS) || 120) * 1000;
  let needed = Date.now();
  setInterval(() => {
    if (app.pages || app.busy()) needed = Date.now();
    if (Date.now() - needed > idle) { quit(); process.emit('SIGINT'); }
  }, 1000).unref();
}

const isProject = async (folder) => (await missing(folder)) === null;

function needed(id) {
  if (!id) throw new Error('Give the job\'s name. See them with: quantshell-praxis jobs');
  return id;
}

function openBrowser(url) {
  spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function key(id, { env, remove }) {
  const { programs } = await import('./programs/index.js');
  if (id && remove) await removeKey(id);
  else if (id) {
    await saveKey(id, { env });
    if (programs[id].caution) console.log(`${programs[id].caution}\n`);
  }
  const from = { keychain: 'your API key, from the keychain', env: 'your API key, from the environment' };
  for (const name of Object.keys(VARIABLES)) console.log(`  ${name.padEnd(8)}${from[keySource(name)] ?? (programs[name].keyOnly ? 'no key yet' : 'your signed-in account')}`);
}

async function use(id, { remove }) {
  const { programs } = await import('./programs/index.js');
  if (!Object.hasOwn(programs, id ?? '')) throw new Error(`Give a service: ${Object.keys(programs).join(', ')}.`);
  saveSetting('services', { [id]: !remove });
  console.log(remove ? `${NAME} does not use ${programs[id].name} now.` : `${NAME} uses ${programs[id].name} now. It asks the program for your sign-in state and your allowance.`);
}

async function services() {
  const { programs } = await import('./programs/index.js');
  const config = loadConfig();
  return Promise.all(Object.values(programs).map(async (program) => {
    const { version, unfit = null } = await program.find() ?? {};
    const key = keySource(program.id);
    if (unfit) return { ...program, unfit, version: null, key: null, allowance: null };
    const chosen = isChosen(program.id, config);
    return { ...program, version: program.keyOnly && !key ? null : version, needsKey: Boolean(version && program.keyOnly && !key), key, chosen, allowance: version && chosen && !key && program.allowance ? await program.allowance() : null };
  }));
}

async function allowance() {
  printAllowance(await services());
}

async function check() {
  const { out } = await git(process.cwd(), ['--version']);
  console.log(`  Node      ${process.versions.node}\n  git       ${out.trim().replace('git version ', '')}`);
  const sandbox = await checkSandbox();
  console.log(`  Sandbox   ${sandbox.works ? mint('works: writing outside and the network are blocked') : red(`off: ${sandbox.why}. Tests will ask first.`)}\n`);
  printAllowance(await services());
}

function jobs(app) {
  const runs = listRuns(app.project);
  if (!runs.length) console.log('This project has no jobs yet.');
  for (const run of runs) console.log(`  ${mint(run.id)}  ${run.phase.padEnd(12)} ${oneLine(run.job, 80)}`);
}

async function manageModules(change, value) {
  const modules = new Modules();
  if (change === 'add') {
    const card = await modules.look(value ?? '.');
    if (card.problem) throw new Error(`${card.name}: ${card.problem}`);
    const files = { none: 'It cannot see your files.', read: 'It can read the copy of a project that an agent works in.', write: 'It can read and CHANGE the copy of a project that an agent works in.' };
    console.log(`${mint(card.name)} ${card.version}\n${card.description}\n${files[card.uses.files]} It cannot use the network.`);
    for (const tool of card.tools ?? []) console.log(`  Tool for agents: ${tool.name}. ${tool.description}`);
    if (card.adds.check) console.log('  A check of each result.');
    for (const review of card.adds.reviews) console.log(`  Angle for a swarm review: ${review.title}`);
    if (!process.stdin.isTTY) throw new Error('Run this in a terminal, so that you can answer.');
    const lines = createInterface({ input: process.stdin, output: process.stdout });
    const yes = /^y(es)?$/i.test((await lines.question('Turn it on? (y/n) ')).trim());
    lines.close();
    if (yes) console.log(`${modules.add(value ?? '.', card.mark)} is on.`);
    return;
  }
  if (['on', 'off', 'back', 'remove'].includes(change)) modules.set(value, change);
  else if (change) throw new Error('Use: modules, modules add FOLDER, or modules on, off, back or remove with the id.');
  const list = modules.list();
  if (!list.length) console.log('No modules yet. Add one with: modules add FOLDER');
  for (const item of list) console.log(`  ${mint(item.id)}  ${item.problem ? `does not work: ${item.problem}` : `${item.on ? 'on ' : 'off'}  ${item.version}  ${item.description}`}`);
}

function knows(app, change, id) {
  const memory = new Memory(app.project);
  if (change === 'keep' || change === 'forget') memory.do({ do: change, id });
  else if (change) throw new Error('Use: knows, knows keep ID, or knows forget ID.');
  const { facts, waiting } = memory.read();
  if (!facts.length && !waiting.length) console.log('Nothing yet. Agents can suggest facts while they work.');
  for (const item of facts) console.log(`  ${mint(item.id)}  ${item.text}`);
  if (waiting.length) console.log('\nSuggested, not used yet:');
  for (const item of waiting) console.log(`  ${mint(item.id)}  ${item.text} ${dim(`(${item.by})`)}`);
}

async function clean(app, id) {
  const run = Run.load(app.project, id, app.config);
  const { copies, branch, base } = run.state;
  if (copies.combined) {
    const kept = await changes(copies.combined, base);
    console.log(`The result (${kept.length} changed files) stays on the branch ${branch}.`);
  }
  for (const [name, copy] of Object.entries(copies)) await removeCopy(app.project, copy, { branch: name !== 'combined' });
  run.state.copies = {};
  run.state.endedAt ??= Date.now();
  run.save();
  console.log('Copies deleted.');
}
