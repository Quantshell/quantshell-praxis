// The terminal view: one line for each thing that happens, and questions with answers.
// The page can answer the same questions; the first answer counts.

import { createInterface } from 'node:readline';
import { duration, oneLine, plain } from './text.js';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
export const mint = paint('38;2;147;248;213');
export const amber = paint('38;2;255;217;138');
export const red = paint('38;2;255;143;130');
export const dim = paint('38;2;138;156;158');
export const bold = paint('1');

export function printAllowance(services) {
  for (const service of services) {
    if (!service.version) { console.log(`  ${service.name.padEnd(8)}${dim(service.needsKey ? `needs a key. Save one with: quantshell-praxis key ${service.id}` : service.unfit ?? `not installed. ${service.signIn}`)}`); continue; }
    if (!service.chosen) { console.log(`  ${service.name.padEnd(8)}${dim(`installed, not in use. To use it: quantshell-praxis use ${service.id}`)}`); continue; }
    if (!service.allowance) { console.log(`  ${service.name.padEnd(8)}${dim(service.key ? 'API key, paid by use, no allowance' : 'allowance not reported')}`); continue; }
    service.allowance.forEach((row, index) => {
      const left = Math.max(0, 100 - row.used);
      const bar = '━'.repeat(Math.round(left / 5));
      const reset = row.resetsAt ? dim(`resets ${new Date(row.resetsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`) : '';
      console.log(`  ${(index ? '' : service.name).padEnd(8)}${row.name.padEnd(12)}${(left < 20 ? amber : mint)(bar)}${dim('─'.repeat(20 - bar.length))} ${String(Math.round(left)).padStart(3)}% left  ${reset}`);
    });
  }
}

export function follow(app, { yes = false, interactive = process.stdin.isTTY } = {}) {
  const line = (who, text) => console.log(`${dim(duration(Date.now() - app.run.state.startedAt).padStart(7))}  ${mint(String(who ?? '').padEnd(10))} ${text}`);
  const show = {
    phase: ({ phase }) => line('', bold(phase)),
    action: ({ agent, text }) => line(agent, oneLine(text)),
    text: ({ agent, text }) => line(agent, dim(oneLine(text, 300))),
    note: ({ agent, text }) => line(agent, amber(oneLine(text, 300))),
    error: ({ text }) => line('', red(oneLine(text, 300))),
    message: ({ from, to, text }) => line(from, `to ${to}: ${oneLine(text, 300)}`),
    conflict: ({ task, files }) => line('', amber(`"${task}" conflicts in ${files.join(', ')}. The lead settles it.`)),
    combined: ({ task }) => line('', `Combined: ${task}`),
    tests: ({ passed }) => line('', passed ? mint('Tests pass') : red('Tests fail')),
    permission: ({ agent, title, detail, byRule }) => byRule && line(agent, dim(`Approved for you: ${title}. ${oneLine(detail ?? '', 200)}`)),
    'task failed': ({ task, text }) => line('', red(`Not done: ${task}. ${oneLine(text, 300)}`)),
  };
  app.on('event', (event) => show[event.type]?.(event));

  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  rl?.on('SIGINT', () => process.emit('SIGINT'));
  let asking = null;
  const answered = new Set();
  const next = () => {
    const open = (app.run?.state.asks ?? []).filter((ask) => !answered.has(ask));
    if (asking && !open.includes(asking)) { asking = null; if (rl) console.log(dim('  Answered on the page.')); }
    if (asking || !open.length) return;
    [asking] = open;
    const ask = asking;
    const reply = (value) => { asking = null; answered.add(ask); app.run.answer(ask.id, value); };
    if (yes && ask.kind === 'plan') { printAsk(ask, app); reply({ start: true }); return; }
    if (!rl) {
      // Nobody can answer here, so take the choice that changes nothing.
      if (app.watched) return;
      printAsk(ask, app);
      reply(ask.kind === 'plan' ? null : ask.kind === 'review' ? { choice: 'keep' } : ask.kind === 'permission' ? { allow: false } : null);
      if (ask.kind === 'plan') app.run.stop('The plan needs a yes. Start with --yes to accept it.');
      return;
    }
    printAsk(ask, app);
    rl.question(amber(`  ${HINT[ask.kind]} `), (text) => {
      if (asking === ask) reply(READ[ask.kind](text.trim(), ask));
      next();
    });
  };
  app.on('ask', next);
  app.on('change', next);
  return () => rl?.close();
}

const HINT = {
  plan: 'Enter to start, or type a change:',
  permission: 'Allow? y once, a for this whole job, Enter to refuse:',
  question: 'Your answer:',
  review: 'a accept, r try missing parts again, p use only the finished parts, k keep as a branch, x discard, or type a change:',
};
const READ = {
  plan: (text) => (text ? { note: text } : { start: true }),
  permission: (text) => ({ allow: /^(y|yes|a)$/i.test(text), always: /^a$/i.test(text) }),
  question: (text, ask) => ({ text: ask.options[Number(text) - 1] ?? text }),
  review: (text) => (text === 'a' ? { choice: 'accept' } : text === 'r' ? { choice: 'finish' } : text === 'p' ? { choice: 'accept', partly: true } : text === 'x' ? { choice: 'discard' } : text === 'k' || !text ? { choice: 'keep' } : { choice: 'change', note: text }),
};

function printAsk(ask, app) {
  const agent = app.run.state.agents.find((item) => item.id === ask.agent);
  console.log(`\n${amber('●')} ${bold(`${agent ? `${agent.name}: ` : ''}${ask.title}`)}`);
  const indent = (text) => plain(text).split('\n').map((row) => `  ${row}`).join('\n');
  if (ask.reason) console.log(dim(indent(ask.reason)));
  if (ask.detail) console.log(indent(ask.detail));
  ask.options?.forEach((option, index) => console.log(`  ${index + 1}. ${option}`));
  if (ask.plan) {
    console.log(indent(ask.plan.summary));
    for (const task of ask.plan.tasks) console.log(`  ${mint(task.id)} ${bold(task.title)}${task.after.length ? dim(` after ${task.after.join(', ')}`) : ''}\n${dim(indent(task.detail).replace(/^/gm, '  '))}`);
  }
  if (ask.kind === 'review') {
    const { review, changes, tests, look } = app.run.state;
    if (look) console.log(dim(`  It needs you, because: ${look}`));
    console.log(indent(review.summary));
    for (const concern of review.concerns) console.log(amber(`  ! ${concern}`));
    if (tests) console.log(`  Tests: ${tests.passed ? mint('pass') : red('fail')} (${tests.command})`);
    for (const { file, added, removed } of changes) console.log(`  ${mint(`+${added}`.padStart(6))} ${red(`-${removed}`.padStart(6))}  ${file}`);
  }
}
