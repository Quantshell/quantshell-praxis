// The page. It draws the state that the server streams, and sends the person's answers back.
// All text from agents, files and services goes in as text, never as HTML. The one use of
// innerHTML is the bee drawing, which is made only from checked colours.

import { drawDiff, splitDiff } from './diff.js';
import { animal, LOOKS, PATTERNS, SHELLS, LIGHTS } from './animals.js';
import { makeHive } from './hive.js';
import { repository } from './repo.js';
import { drawScene } from './scene.js';
import { crew } from './crew.js';
import { crowdPage, statusOf } from './crowd.js';
import { teamsView } from './teams.js';
import { CHECKED } from './angles.js';
import { swarmPage } from './swarm.js';
import { helpPage } from './help.js';
import { modulesPage } from './modules.js';
import { marks } from './marks.js';
import { NAME, SISTER } from './name.js';

const secret = location.hash.slice(1) || sessionStorage.getItem('secret') || '';
sessionStorage.setItem('secret', secret);
history.replaceState(null, '', location.pathname);

const $ = (id) => document.getElementById(id);
let view = null;
let calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => { calm = event.matches; });

// ---- Small helpers ---------------------------------------------------------------------

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

/** Draw a part of the page again, but only when its data has changed. */
const drawn = new WeakMap();
function part(node, data, draw) {
  const key = JSON.stringify(data);
  if (drawn.get(node) === key) return;
  drawn.set(node, key);
  const low = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
  node.replaceChildren(...[draw()].flat().filter(Boolean));
  if (node.classList.contains('log') && low) {
    node.style.paddingBottom = '';
    node.scrollTop = node.scrollHeight;
    // Begin with a whole line: a little more room at the end pushes a cut one out.
    const edge = node.getBoundingClientRect().top;
    const cut = [...node.children].map((child) => child.getBoundingClientRect()).find((box) => box.top < edge && box.bottom > edge + 1);
    if (cut && cut.height < 60) { node.style.paddingBottom = `${parseFloat(getComputedStyle(node).paddingBottom) + cut.bottom - edge}px`; node.scrollTop = node.scrollHeight; }
  }
}

/** When an agent asks something that is below the edge of the window, a button at the bottom leads to it. */
let asking = null;
const below = new IntersectionObserver(([entry]) => { $('down').hidden = entry.isIntersecting || entry.boundingClientRect.top < 0; }, { rootMargin: '0px 0px -90px 0px' });
function drawDown() {
  const ask = [...document.querySelectorAll('.ask:not(.past)')].find((node) => node.offsetParent) ?? null;
  if (ask === asking) return;
  asking = ask;
  below.disconnect();
  if (!ask) { $('down').hidden = true; return; }
  $('down').textContent = `Needs you: ${ask.querySelector('h2')?.textContent ?? 'A question for you'} ↓`;
  $('down').onclick = () => ask.scrollIntoView({ block: 'start' });
  below.observe(ask);
}

/** Pages start at the top. In a narrow window the whole page scrolls, and not only its middle. */
function toTop() { $('main').scrollTop = 0; if (document.documentElement.scrollHeight > innerHeight) scrollTo(0, 0); }

async function call(path, data) {
  const response = await fetch(`api/${path}`, {
    method: data ? 'POST' : 'GET', headers: { Authorization: `Bearer ${secret}` }, body: data && JSON.stringify(data),
  });
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.error), { told: true }); // the page shows it
  return answer;
}
let quit = false; // or the last words of the page
const send = (path, data) => { banner(''); return call(path, data).catch((error) => { banner(error.message, true); throw error; }); };

function banner(text, bad) {
  $('banner').hidden = !text;
  $('banner').textContent = text ?? '';
  $('banner').className = bad === true ? 'bad' : bad ?? '';
}

const time = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
};
const count = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k` : `${(n / 1e6).toFixed(1)}M`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const when = (at) => {
  const near = at - Date.now() < 20 * 3600_000;
  return new Date(at).toLocaleString([], near ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};

// What went wrong on this page, for a report that the person makes.
const pageErrors = [];
function wrong(error) {
  if (error?.told || /ResizeObserver/.test(error?.message)) return;
  console.error(error);
  pageErrors.push({ message: String(error?.message ?? error).slice(0, 500), stack: String(error?.stack ?? '').slice(0, 4000) });
  pageErrors.splice(0, pageErrors.length - 5);
  banner('Something on this page did not work. Open Help to make a report.', true);
}
addEventListener('error', (event) => { if (event.error) wrong(event.error); });
addEventListener('unhandledrejection', (event) => wrong(event.reason));

// ---- Agents ----------------------------------------------------------------------------

const beeName = (name) => view.run?.swarm?.seats?.find((seat) => `bee-${seat.id}` === name)?.title ?? name;
const isLead = (name) => name === 'lead';
const shown = (name) => (isLead(name) ? view.agent.name : name === 'the person' ? 'You' : name === 'all' ? 'everyone' : /^worker-\d+$/.test(name) ? crew(name)[0] : /^bee-\d+$/.test(name) ? beeName(name) : /^leader-\d+$/.test(name) ? `Leader of team ${name.split('-')[1]}` : /^check-\d+$/.test(name) ? `Second look ${name.split('-')[1]}` : name);
/** Use the page's names in what agents say. */
const named = (text) => String(text).replace(/\bworker-(\d+)\b/g, (name) => shown(name));
/** What an agent wrote, without its Markdown marks. What it asks permission for stays exact. */
const rich = (text) => marks(named(text)).map(([kind, piece]) => (kind ? h(kind, {}, piece) : piece));
const service = (id) => view.services.find((item) => item.id === id)?.name ?? (id === 'practice' ? 'Scripted, no AI' : id);
const look = (name) => (isLead(name) ? view.agent.look : crew(name)[1]);

const MOOD = { working: 'thinking', done: 'pleased', stopped: 'stuck' };
const STATE = { working: 'Working', done: 'Finished', stopped: 'Stopped', 'needs you': 'Needs you', idle: 'Ready', waiting: 'Waits' };

function face(name, status, size, bare = false) {
  const holder = h('span', { className: 'face', 'data-status': status });
  const paint = () => {
    // The drawing function checks every colour before it uses it. Its ring takes the page's colours here.
    holder.innerHTML = animal({ body: isLead(name) ? 'queen' : 'bee', coat: look(name), mood: MOOD[status] ?? 'waiting', time: calm ? undefined : performance.now() / 1000, ring: !bare, working: status === 'working', dull: status === 'waiting', size }).replace('fill="#1b212a"', 'fill="var(--disc)"').replace('stroke="#1f2630"', 'stroke="var(--disc-line)"');
  };
  paint();
  holder.paint = paint;
  return holder;
}
setInterval(() => { if (!calm && view) document.querySelectorAll('.face').forEach((node) => node.paint?.()); }, 125);

const state = (status) => h('span', { className: 'state', 'data-status': status }, STATE[status] ?? status);

const entries = (list) => list.map((item) => h('p', { className: item.kind }, item.kind === 'text' ? rich(item.text) : named(item.text)));

// ---- Things that open over the page --------------------------------------------------------

function toggle(pop, button) {
  const opening = pop.hidden;
  closePops();
  pop.hidden = !opening;
  button.setAttribute('aria-expanded', String(opening));
  if (!opening) return;
  const box = button.getBoundingClientRect();
  // Beside a service at the lower left, and below everything else.
  const beside = button.closest('#allowance') && innerWidth > 860;
  pop.style.top = `${Math.max(12, Math.min(beside ? box.top : box.bottom + 6, innerHeight - pop.offsetHeight - 12))}px`;
  pop.style.left = `${Math.max(12, Math.min(beside ? box.right + 14 : box.left, innerWidth - pop.offsetWidth - 12))}px`;
}
function closePops() {
  for (const pop of document.querySelectorAll('.pop')) pop.hidden = true;
  for (const button of document.querySelectorAll('[aria-controls=menu], [aria-controls=services]')) button.setAttribute('aria-expanded', 'false');
}
addEventListener('pointerdown', (event) => { if (!event.target.closest('.pop, [aria-expanded=true]')) closePops(); });
addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || [...document.querySelectorAll('.pop')].every((pop) => pop.hidden)) return;
  const opener = document.querySelector('[aria-haspopup][aria-expanded=true]');
  closePops();
  opener?.focus();
});

/** A command for the terminal, with a button that copies it. */
const command = (text) => h('span', { className: 'command' }, h('code', {}, text), h('button', {
  type: 'button', className: 'quiet', onclick: async (event) => { const button = event.target; await navigator.clipboard.writeText(text); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy'; }, 1500); },
}, 'Copy'));

// ---- Services and their allowance --------------------------------------------------------

const past = (row) => row.resetsAt && row.resetsAt < Date.now();
const left = (row) => (past(row) ? 100 : Math.round(Math.max(0, 100 - row.used)));

function drawAllowance() {
  const minute = Math.floor(Date.now() / 60_000);
  const known = view.services.filter((item) => item.version && item.chosen);
  part($('allowance'), [known, view.practice, minute], () => {
    if (!view.services.length) return view.practice ? h('p', { className: 'muted' }, 'Practice uses no AI service.') : null;
    if (!known.length) return h('button', { className: 'gauge low', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'services', onclick: openServices }, 'Connect an AI service');
    // Services that have no figure to show share one button, so that the real figures stand out.
    const silent = known.filter((item) => !item.limited && !item.key && !item.reports);
    const single = known.filter((item) => !silent.includes(item));
    const group = silent.length > 0 && h('button', { className: 'gauge', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'services', onclick: openServices }, h('strong', {}, silent.map((item) => item.name).join(', ')), h('span', {}, 'not reported'));
    return [h('h2', {}, 'Allowance left'), ...single.map((item) => {
      // The limit with the least left is the one that stops the work.
      const tight = item.allowance?.reduce((low, row) => (left(row) < left(low) ? row : low));
      const low = item.limited || item.signedIn === false || (tight && left(tight) <= 20);
      return h('button', { className: `gauge${low ? ' low' : ''}`, 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'services', onclick: openServices },
        h('strong', {}, item.name),
        h('span', {}, item.limited ? 'limit reached' : item.signedIn === false ? 'sign in' : tight ? `${left(tight)}%` : item.key ? 'API key' : item.checkedAt ? 'not reported' : 'checking'),
        tight ? h('meter', { min: 0, max: 100, value: item.limited ? 0 : left(tight), 'aria-hidden': 'true' }) : null,
        tight?.resetsAt && !past(tight) ? h('small', {}, `${tight.name}, resets ${when(tight.resetsAt)}`) : null);
    }), group];
  });
  part($('services'), [view.services, minute], () => [
    h('h2', {}, 'Your AI services'),
    ...view.services.map((item) => h('section', {},
      h('h3', {}, item.name, h('span', { className: item.signedIn === false ? 'warn' : item.version && item.chosen ? 'good' : 'muted' }, item.signedIn === false ? 'Not signed in' : item.version && !item.chosen ? 'Not in use' : item.version ? (item.key ? 'API key' : item.allowance ? 'Connected' : 'Installed') : item.missing === 'key' ? 'Needs a key' : item.unfit ? 'This version does not work here' : 'Not installed')),
      item.limited && h('p', { className: 'warn' }, item.limited.resetsAt ? `The limit is reached until ${when(item.limited.resetsAt)}.` : 'The limit is reached.'),
      ...(item.allowance ?? []).map((row) => h('div', { className: `limit${left(row) <= 20 ? ' low' : ''}` },
        h('span', {}, row.name), h('meter', { min: 0, max: 100, value: left(row), 'aria-label': `${item.name}, ${row.name}, left` }),
        h('strong', {}, `${left(row)}%`), h('small', {}, past(row) ? 'reset, checking' : row.resetsAt ? `resets ${when(row.resetsAt)}` : ''))),
      item.signedIn === false && steps(item),
      item.version && !item.chosen && useIt(item),
      item.version && item.chosen && !item.allowance && item.signedIn !== false ? h('p', { className: 'muted' }, item.id === 'nvidia' ? 'NVIDIA does not report an allowance for its keys.' : item.key ? 'A key is paid by use, so it has no allowance.' : !item.reports ? `${item.name} does not report its allowance to other programs. See it in ${item.name} itself.` : item.checkedAt ? 'It did not report an allowance now.' : 'Checking the allowance.') : null,
      item.used && h('p', { className: 'muted' }, `This job used ${count(item.used.tokens)} tokens${item.used.cost === null ? '' : `, $${item.used.cost.toFixed(2)} at API prices`}.`),
      item.unfit && h('p', { className: 'muted' }, item.unfit),
      !item.version && !item.unfit && h('details', {}, h('summary', {}, 'Connect'), steps(item)),
      item.version && item.chosen && h('button', { type: 'button', className: 'quiet', onclick: () => send('use', { id: item.id, on: false }).catch(() => {}) }, `Stop using ${item.name}`),
      item.version && item.chosen && !item.key ? h('details', {}, h('summary', {}, 'Use an API key instead'), h('p', { className: 'muted' }, 'Run this in a terminal. Your system keeps the key.'), command(`${view.command} key ${item.id}`)) : null)),
    h('button', { className: 'pill', onclick: () => send('refresh', {}) }, 'Check again'),
  ]);
}
const useIt = (item) => [
  h('p', { className: 'muted' }, `${item.name} is on this computer. ${NAME} asks it nothing until you use it. Then it reads your sign-in state, your allowance and the list of models.`),
  item.caution && h('p', { className: 'muted' }, item.caution),
  h('p', { className: 'row' }, h('button', { type: 'button', className: 'main', onclick: () => { found = null; send('use', { id: item.id }).catch(() => {}); } }, `Use ${item.name}`)),
];
const openServices = (event) => toggle($('services'), event.currentTarget);

const VIBE = 'curl -LsSf https://mistral.ai/vibe/install.sh | bash';
const INSTALL = {
  claude: ['curl -fsSL https://claude.ai/install.sh | bash', 'claude auth login'], codex: ['curl -fsSL https://chatgpt.com/codex/install.sh | sh', 'codex login'],
  grok: ['curl -fsSL https://x.ai/cli/unified/install.sh | bash', 'grok'], mistral: [VIBE, 'vibe'], nvidia: [VIBE],
};
const steps = (item) => item.unfit ? h('p', { className: 'note' }, item.unfit) : h('ol', { className: 'howto' },
  item.missing === 'program' && h('li', {}, item.id === 'nvidia' ? 'Install Mistral Vibe, which runs the models' : 'Install it in a terminal', command(INSTALL[item.id][0])),
  item.id === 'nvidia'
    ? h('li', {}, h('span', {}, 'Get a key from ', h('a', { href: 'https://build.nvidia.com', target: '_blank', rel: 'noreferrer' }, 'build.nvidia.com'), ', then save it'), command(`${view.command} key nvidia`), h('p', { className: 'muted' }, item.caution))
    : h('li', {}, item.id === 'claude' || item.id === 'codex' ? 'Sign in' : 'Open it once and sign in', command(INSTALL[item.id][1])));

const NEEDS = {
  claude: 'An Anthropic API key, which is the clearer route, or a paid Claude plan. The free plan does not include Claude Code.',
  codex: 'A paid ChatGPT plan, or an OpenAI API key.',
  grok: 'An xAI account that can use Grok Build, or an API key.',
  mistral: 'A Mistral API key. The terms of Mistral\'s personal plans do not clearly allow this.',
  nvidia: 'An NVIDIA account with a free key.',
};
let picked = null; // the service that the person chose to connect
/** The services to connect, with the one on the card first. One that only needs a sign-in comes before the others. */
const toAdd = () => [...view.services].sort((a, b) => Number(Boolean(b.version)) - Number(Boolean(a.version)));
const adding = () => toAdd().find(({ id }) => id === picked) ?? toAdd()[0];
let found = null; // { id, text }: what the last check said about a service
let checking = false;
const usable = () => view.services.filter((item) => item.version && item.chosen && item.signedIn !== false);

/** Look for the services again. `quiet` when the page does it by itself. */
async function check(quiet) {
  if (checking) return;
  checking = true;
  if (!quiet) { found = null; draw(); }
  try {
    await (quiet ? call('refresh', {}) : send('refresh', {}));
    const item = adding();
    if (!quiet && item && !usable().length) found = { id: item.id, text: item.version && !item.chosen ? '' : item.version ? `${item.name} is installed, but it is not signed in yet.` : item.missing === 'key' ? `The key for ${item.name} was not found yet.` : `${item.name} was not found yet. Look in the terminal for an error.` };
  } catch { /* the banner says why, or the next check does */ } finally { checking = false; draw(); }
}
// The person does the steps in a terminal, so look again when they come back, and now and then.
const lookFor = () => { if (view && !view.practice && !document.hidden && view.services.length && !usable().length && !view.services.some((item) => item.version && !item.chosen)) check(true); };
setInterval(lookFor, 20_000);
addEventListener('focus', lookFor);

function connectCard() {
  const item = adding();
  const said = found?.id === item.id ? found.text : null;
  return h('section', { className: 'card connect' },
    h('div', { className: 'switch', role: 'group', 'aria-label': 'AI service' }, toAdd().map(({ id, name }) => h('button', { type: 'button', 'aria-pressed': String(id === item.id), onclick: () => { picked = id; draw(); } }, name))),
    ...(item.version && !item.chosen ? useIt(item) : [h('p', {}, h('strong', {}, 'You need: '), NEEDS[item.id]),
    h('p', { className: 'muted' }, view.asApp ? 'Open Terminal for these steps. It is in your Applications folder, under Utilities.' : `Open a new Terminal window for these steps. Keep the one that ${NAME} opened, because closing it stops ${NAME}.`),
    steps(item),
    h('p', { className: 'row' }, h('button', { type: 'button', className: 'main', disabled: checking, onclick: () => check() }, checking ? 'Checking' : 'Check now'), h('span', { role: 'status', className: said ? 'warn' : 'muted' }, said ?? 'This page also checks by itself.'))]));
}

// ---- The first page: choose a project ------------------------------------------------------

let chosen = null; // what the server said about the last folder
function choose(path) {
  closePops();
  send('choose', { path }).then((answer) => { chosen = answer.type || answer.need ? answer : null; again = false; draw(); }).catch(() => {});
}

let toConnect = false; // after practice, the next step is to connect a service
function drawWelcome() {
  const known = usable();
  const ready = known.length > 0; // the filled button is the one that works now
  part($('doors'), [chosen, ready], () => {
    if (chosen?.need) {
      const name = chosen.folder.split('/').at(-1);
      return h('section', { className: 'card' }, h('h2', {}, `Set up ${name}?`),
        h('p', {}, `Agents need git, which keeps every version of your files. ${chosen.need === 'git' ? 'This folder does not have it yet.' : 'This folder has no first version yet.'}`),
        h('p', { className: 'muted' }, 'This saves a first version on this computer. Nothing is sent anywhere. Files such as .env stay out, unless your project already has its own list of files to ignore.'),
        h('p', { className: 'row' }, h('button', { className: 'main', onclick: () => send('setup', { path: chosen.folder }).then(() => { chosen = null; }).catch(() => {}) }, 'Set it up'), h('button', { onclick: () => { chosen = null; draw(); } }, 'Choose another folder')));
    }
    const path = h('input', { id: 'path', placeholder: '~/Projects/my-app', autocomplete: 'off', spellcheck: false });
    return [
      h('p', { className: 'row' }, h('button', { className: ready ? 'main large' : 'large', onclick: () => choose() }, 'Choose a project'), h('button', { className: ready ? 'large' : 'main large', onclick: () => send('practice', {}).catch(() => {}) }, 'Try practice first'), h('button', { className: 'large', onclick: () => repo.clone() }, 'Clone from GitHub')),
      h('p', { className: 'muted' }, 'Practice is free and uses no AI. Scripted agents review a small example project and fix what you choose.'),
      chosen?.type && h('form', { className: 'row', onsubmit: (event) => { event.preventDefault(); choose(path.value); } }, h('label', { htmlFor: 'path' }, 'Type the path of your project folder'), path, h('button', {}, 'Open')),
    ];
  });
  if (chosen?.type) $('path')?.focus();
  part($('connect'), [view.services.map(({ id, version, missing, signedIn, chosen: used }) => [id, version, missing, signedIn, used]), known.length, picked, found, checking && !found], () => view.services.length > 0 && !known.length && [
    h('h2', {}, 'Connect an AI service for your own code'),
    h('p', { className: 'muted' }, 'One is enough. Choose one that you already have an account for. Agents use your account, and they send the parts of your project that they read to that service.'),
    connectCard(),
  ]);
  if (toConnect && view.services.length) { toConnect = false; if (!known.length) $('connect').scrollIntoView({ block: 'center' }); }
  part($('recent'), view.recent, () => view.recent.length && [
    h('h2', {}, 'Recent projects'),
    h('ul', { className: 'list' }, view.recent.map((item) => h('li', {}, h('button', { onclick: () => choose(item.path) }, h('strong', {}, item.name), h('small', {}, item.path))))),
  ]);
}

function drawMenu() {
  $('project').hidden = !view.project;
  drawRail();
  if (!view.project) return;
  part($('project'), [view.project, view.branch, view.practice], () => [h('strong', {}, view.practice ? 'Practice' : view.project.split('/').at(-1)), h('small', {}, view.practice ? 'Scripted, no AI' : view.branch)]);
  const busy = view.jobs.length > 0;
  part($('menu'), [view.project, busy, view.practice], () => [
    h('p', { className: 'muted path' }, view.project),
    h('button', { disabled: busy, onclick: () => choose() }, 'Open another project'),
    h('button', { disabled: busy, onclick: () => { closePops(); repo.clone(); } }, 'Clone from GitHub'),
    !view.practice && h('button', { disabled: busy, onclick: () => { closePops(); again = false; send('practice', {}).catch(() => {}); } }, 'Try practice'),
    h('button', { disabled: busy, onclick: () => { closePops(); send('close', {}).catch(() => {}); } }, 'Go to the start page'),
  ]);
}
/** Quit. While a job runs, it asks once more. */
let sure = false;
function drawLeave() {
  const jobs = view.jobs.length;
  if (!jobs) sure = false;
  $('leave').textContent = !sure ? 'Quit' : jobs > 1 ? `Stop ${jobs} jobs and quit?` : 'Stop the job and quit?';
  $('leave').classList.toggle('danger', sure);
}
$('leave').addEventListener('click', () => {
  if (view.jobs.length && !sure) { sure = true; drawLeave(); return; }
  quit = true;
  send('quit', {}).catch(() => {});
});
$('leave').addEventListener('blur', () => { sure = false; drawLeave(); });
$('project').addEventListener('click', () => toggle($('menu'), $('project')));

// ---- The list at the left: places, jobs and saved jobs ---------------------------------------

const first = (text) => text.trim().split('\n')[0];
const day = (at) => new Date(at).toLocaleString([], Date.now() - at < 20 * 3600_000 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
const helpLink = (go) => h('button', { 'aria-current': place === 'help' ? 'page' : null, onclick: go('help') }, 'Help', view.version.newer?.here ? h('small', { className: 'mark' }, 'New version') : null);
function drawRail() {
  const { run, memory } = view;
  const full = view.jobs.length >= view.mostJobs; // no room for another job
  const at = place ?? (home() ? 'home' : 'job');
  const go = (name) => () => { $('rail').classList.remove('open'); showPlace(name); };
  if (!view.project) {
    part($('places'), [place, view.version.newer], () => [
      h('button', { 'aria-current': place ? null : 'page', onclick: go(null) }, 'Start'),
      h('button', { 'aria-current': place === 'modules' ? 'page' : null, onclick: go('modules') }, 'Modules'),
      helpLink(go),
    ]);
    for (const id of ['jobs', 'planned', 'later']) part($(id), null, () => null);
    return;
  }
  part($('places'), [at, full, view.uncommitted, memory?.waiting.length, view.modules.on, view.version.newer], () => [
    h('button', { className: 'new', disabled: full, title: full ? `${view.mostJobs} jobs run now, which is the most. Wait until one ends.` : null, 'aria-current': at === 'home' ? 'page' : null, onclick: () => { again = true; mode = 'swarm'; if (view.practice) $('job').value = view.job; go(null)(); } }, 'New review'),
    h('button', { 'aria-current': at === 'repo' ? 'page' : null, onclick: go('repo') }, 'Repository', view.uncommitted ? h('small', { title: 'Changed files that are not committed' }, String(view.uncommitted)) : null),
    h('button', { 'aria-current': at === 'knows' ? 'page' : null, onclick: go('knows') }, 'What agents know', memory?.waiting.length ? h('small', { className: 'mark', title: 'Suggestions that wait for you' }, String(memory.waiting.length)) : null),
    h('button', { 'aria-current': at === 'modules' ? 'page' : null, onclick: go('modules') }, 'Modules', view.modules.on ? h('small', { title: 'Modules that are on' }, String(view.modules.on)) : null),
    helpLink(go),
  ]);
  const open = (id) => () => { again = false; if (id === run?.id) go(null)(); else send('show', { id }).then(go(null)).catch(() => {}); };
  const line = (id, job, word, small = word) => h('li', {}, h('button', { 'data-state': word, 'aria-current': at === 'job' && id === run?.id ? 'page' : null, title: job, onclick: open(id) }, h('span', {}, first(job)), h('small', {}, small)));
  part($('jobs'), [at, run?.id, run?.phase, view.jobs, view.history], () => (run || view.jobs.length || view.history.length) && [
    h('h2', {}, 'Reviews and jobs'),
    h('ul', {}, view.jobs.map((item) => line(item.id, item.job, item.asks ? 'Needs you' : 'Working')),
      run?.endedAt && line(run.id, run.job, CLOSED[run.phase]),
      view.history.map((item) => line(item.id, item.job, CLOSED[item.phase], `${item.cut ? 'Not finished' : CLOSED[item.phase]}, ${day(item.startedAt)}`))),
  ]);
  part($('planned'), view.schedule, () => view.schedule.length > 0 && [
    h('h2', {}, 'Scheduled'),
    h('ul', {}, view.schedule.map((item) => h('li', {}, h('p', { title: item.job }, h('span', {}, first(item.job)), h('small', {}, item.next ? (item.when.repeat === 'once' ? moment(item.next) : often(item.when)) : 'Did not run')),
      h('button', { className: 'quiet', 'aria-label': `Remove ${first(item.job)} from the schedule`, onclick: () => send('schedule', { do: 'remove', id: item.id }).catch(() => {}) }, '×')))),
  ]);
  part($('later'), [memory?.later, full], () => memory?.later.length > 0 && [
    h('h2', {}, 'For later'),
    h('ul', {}, memory.later.map((item) => h('li', {},
      h('button', { disabled: full, title: item.text, onclick: () => { $('rail').classList.remove('open'); taken = item.id; giveJob(item.text); } }, h('span', {}, first(item.text))),
      h('button', { className: 'quiet', 'aria-label': `Remove ${first(item.text)}`, onclick: () => send('memory', { do: 'done', id: item.id }).catch(() => {}) }, '×')))),
  ]);
}
$('more-rail').addEventListener('click', () => $('more-rail').setAttribute('aria-expanded', String($('rail').classList.toggle('open'))));
let taken = null; // the saved job that is in the form now
$('keep').addEventListener('click', () => send('memory', { do: 'later', text: $('job').value }).then(() => { if (!view.practice) $('job').value = ''; }).catch(() => {}));

// ---- What the agents know --------------------------------------------------------------------

let changing = null; // the fact that the person changes now
function drawKnows() {
  const { facts, waiting } = view.memory;
  const save = (change) => send('memory', change).then(() => { changing = null; draw(); }).catch(() => {});
  part($('knows'), [facts, waiting, changing, view.agent.name], () => {
    const line = (item, buttons) => {
      if (changing !== item.id) return h('li', {}, h('p', {}, named(item.text), h('small', {}, `${item.by === 'you' ? 'You wrote this' : `From ${shown(item.by)}`}, ${day(item.at)}`)), ...buttons);
      const text = h('input', { value: item.text, maxLength: 400, 'aria-label': 'The fact' });
      return h('li', {}, h('form', { className: 'row', onsubmit: (event) => { event.preventDefault(); save({ do: waiting.includes(item) ? 'keep' : 'change', id: item.id, text: text.value }); } }, text, h('button', { className: 'main' }, waiting.includes(item) ? 'Keep' : 'Save'), h('button', { type: 'button', className: 'quiet', onclick: () => { changing = null; draw(); } }, 'Cancel')));
    };
    const edit = (item) => h('button', { className: 'quiet', onclick: () => { changing = item.id; draw(); $('knows').querySelector('li input')?.focus(); } }, 'Change');
    const own = h('input', { placeholder: 'Write a fact or a rule of your own', 'aria-label': 'Your own fact', maxLength: 400 });
    return [
      h('p', { className: 'lede' }, 'Every agent reads these facts before it starts. Agents can suggest one, and it counts only after you keep it.'),
      waiting.length > 0 && h('section', { className: 'box asks' }, h('h2', {}, 'Suggested'), h('ul', {}, waiting.map((item) => line(item, [h('button', { className: 'main', onclick: () => save({ do: 'keep', id: item.id }) }, 'Keep'), edit(item), h('button', { className: 'quiet danger', onclick: () => save({ do: 'forget', id: item.id }) }, 'No')])))),
      h('section', { className: 'box' }, h('h2', {}, 'Kept'),
        facts.length ? h('ul', {}, facts.map((item) => line(item, [edit(item), h('button', { className: 'quiet danger', onclick: () => save({ do: 'forget', id: item.id }) }, 'Remove')]))) : h('p', { className: 'muted' }, 'Nothing yet. For example: how to run the tests, a name to use, or a decision that is settled.'),
        h('form', { className: 'row', onsubmit: (event) => { event.preventDefault(); save({ do: 'add', text: own.value }); } }, own, h('button', {}, 'Add'))),
    ];
  });
}

// ---- Before a job ----------------------------------------------------------------------

// Starting points: a name, what it is for, and the text that it puts in the form.
const IDEAS = [
  ['Add something new', 'A feature, a page or a command', 'Add this: \n\nIt works when: '],
  ['Fix a problem', 'Say what happens and what should happen', 'Fix this problem: \n\nTo see it: \n\nIt should: '],
  ['Improve what exists', 'Make a part clearer, faster or simpler', 'Improve this part: \n\nWhat is wrong with it now: \n\nKeep everything else as it is.'],
  ['Add tests', 'Cover the parts that have none', 'Add tests for the parts of this project that have none. Do not change how the project works.'],
  ['Explain it', 'Write or repair the README', 'Read this project, then improve its README so that a new person can install and use it.'],
];
$('ideas').append(h('h2', {}, 'Or start from'), h('ul', {}, IDEAS.map(([name, what, text]) => h('li', {}, h('button', {
  type: 'button', onclick: () => {
    if ($('job').value.trim() && !IDEAS.some((idea) => idea[2] === $('job').value)) { $('job').focus(); return; }
    $('job').value = text;
    $('job').focus();
    const end = text.indexOf('\n') < 0 ? text.length : text.indexOf('\n');
    $('job').setSelectionRange(end, end);
  },
}, h('strong', {}, name), h('small', {}, what))))));

const SMALL_JOB = IDEAS.find(([name]) => name === 'Explain it')[2];
let filled = null; // the project that the form was filled for
const team = { lead: null, workers: [], thinking: { lead: null, workers: {} } };
let follows = null; // { id, job }: the job that the new one follows
/** No service can work yet: which one to sign in to, or how to connect the first. */
function connectFirst(out, words) {
  if (out.length) return [h('p', { className: 'warn' }, `${out.map((item) => item.name).join(' and ')} ${out.length === 1 ? 'needs' : 'need'} you to sign in. Run this in a terminal, then check again.`), ...out.map((item) => command(INSTALL[item.id][1])), h('button', { type: 'button', onclick: () => check() }, 'Check again')];
  return view.services.length ? [h('p', { className: 'warn' }, words), connectCard()] : null;
}
let mode = 'swarm'; // a review comes first; 'build' gives a whole job to a team of agents
function drawHome() {
  const cut = view.history.filter((item) => item.cut && Date.now() - item.startedAt < 7 * 86_400_000).slice(0, 3);
  part($('unfinished'), cut, () => cut.length && h('section', { className: 'box asks' }, h('h2', {}, 'Not finished'), h('p', { className: 'muted' }, `${NAME} closed while agents were at work. What they did is safe, and they can go on from there.`),
    h('ul', {}, cut.map((item) => h('li', {}, h('p', {}, first(item.job), h('small', {}, day(item.startedAt))), h('button', { className: 'main', onclick: () => send('resume', { id: item.id }).then(() => { again = false; draw(); }).catch(() => {}) }, 'Continue'))))));
  const missed = view.schedule.filter((item) => item.missed);
  part($('missed'), missed, () => missed.length > 0 && h('section', { className: 'box asks' }, h('h2', {}, 'Did not run on time'), h('ul', {}, missed.map((item) => h('li', {}, h('p', {}, first(item.job), h('small', {}, `${moment(item.missed)}. ${item.last?.problem ?? `${NAME} was closed, or the computer was asleep.`}`)),
    h('button', { className: 'main', onclick: () => send('schedule', { do: 'now', id: item.id }).then(() => { again = false; draw(); }).catch(() => {}) }, 'Run it now'), h('button', { className: 'quiet', onclick: () => send('schedule', { do: 'skip', id: item.id }).catch(() => {}) }, 'Skip'))))));
  const starts = mode === 'build' && !view.practice && !view.run && !view.history.length && usable().length > 0;
  part($('firstjob'), [starts, view.settings.minutesPerJob, view.settings.costLimit, view.settings.lead], () => starts && h('section', { className: 'box' }, h('h2', {}, 'Your first job in this project'),
    h('p', {}, `Begin with something small, to see how ${NAME} works. Your project does not change until you accept the result.`),
    h('p', { className: 'muted' }, `It uses your ${service(view.settings.lead) ?? 'own'} account. It ends by itself after ${view.settings.minutesPerJob} minutes${view.settings.costLimit ? `, or at $${view.settings.costLimit} if the service reports a cost` : ''}.`),
    h('p', { className: 'row' }, h('button', { type: 'button', onclick: () => giveJob(SMALL_JOB) }, 'Improve the README'))));
  $('ask').textContent = mode === 'build' ? 'What should the agents do?' : 'What should the swarm review?';
  part($('mode'), [mode, view.agent.name], () => {
    const turn = (to) => () => { mode = to; draw(); toTop(); };
    return mode === 'build' ? h('button', { type: 'button', className: 'quiet', onclick: turn('swarm') }, 'Back to reviewing')
      : [h('span', {}, `Something else to do? ${view.agent.name} can also plan a job and share it among workers.`), h('button', { type: 'button', className: 'quiet', onclick: turn('build') }, 'Give agents a job')];
  });
  $('start').hidden = mode !== 'build';
  $('swarm').hidden = mode === 'build';
  if (mode === 'swarm') swarm.drawForm($('swarm'), draw);
  const installed = view.services.filter((item) => item.version && item.chosen && item.signedIn !== false);
  const key = `${view.project} ${installed.map((item) => item.id)}`;
  const options = view.practice ? [{ id: 'practice', name: 'Scripted' }] : installed;
  if (filled !== key) {
    if (filled?.split(' ')[0] !== view.project) $('job').value = view.job ?? '';
    filled = key;
    $('job').readOnly = view.practice;
    $('agents').value = String(view.settings.agents);
    $('minutes').value = view.settings.minutesPerJob;
    $('cost').value = view.settings.costLimit;
    $('test').value = view.settings.test ?? '';
    team.lead = view.practice ? 'practice' : view.settings.lead;
    team.workers = view.practice ? ['practice'] : view.settings.workers ?? options.filter((item) => !item.caution || options.length === 1).map((item) => item.id);
    $('inherit').checked = view.settings.inherit;
    team.thinking = { lead: null, workers: {}, ...structuredClone(view.settings.thinking) };
    follows = null;
    team.screen = view.settings.screen && view.settings.screenInstalled;
    team.browser = view.settings.browser && view.settings.browserInstalled;
  }
  $('ideas').hidden = view.practice;
  $('keep').hidden = view.practice;
  $('add').hidden = view.practice;
  $('timed').hidden = view.practice;
  if (view.practice) $('when').hidden = true;
  part($('follows'), [follows], () => follows && h('p', { className: 'follows' }, h('span', {}, `Goes on from: ${first(follows.job)}`), h('button', { type: 'button', className: 'quiet', onclick: () => { follows = null; draw(); } }, 'Start fresh')));
  drawModels(options);
  $('more').hidden = view.practice;
  $('start').querySelector('.main').disabled = !options.length;
  part($('team'), [options.map((item) => item.id), team, view.agent], () => !view.practice && options.length > 1 && [
    h('fieldset', {}, h('legend', {}, `${view.agent.name} plans with`), ...options.map((item) => h('label', { className: 'pick' }, h('input', { type: 'radio', name: 'lead', checked: team.lead === item.id, onchange: () => { team.lead = item.id; draw(); } }), item.name))),
    h('fieldset', {}, h('legend', {}, 'Workers build with'), ...options.map((item) => h('label', { className: 'pick' }, h('input', {
      type: 'checkbox', checked: team.workers.includes(item.id), onchange: (event) => { team.workers = options.map((one) => one.id).filter((id) => (id === item.id ? event.target.checked : team.workers.includes(id))); draw(); },
    }), item.name))),
    ...options.filter((item) => item.caution && [team.lead, ...team.workers].includes(item.id)).map((item) => h('p', { className: 'warn' }, item.caution)),
  ]);
  part($('browses'), [view.settings.browserInstalled, view.settings.addingBrowser], () => (view.settings.browserInstalled
    ? h('label', { className: 'pick' }, h('input', { type: 'checkbox', checked: team.browser, onchange: (event) => { team.browser = event.target.checked; } }), 'Use a browser', h('small', {}, 'Separate and empty. It asks before each site.'))
    : [h('button', { type: 'button', disabled: view.settings.addingBrowser, onclick: () => send('browser', {}).catch(() => {}) }, view.settings.addingBrowser ? 'Adding the browser tool' : 'Add the browser tool'), h('small', {}, 'Downloads Playwright by Microsoft from npm. It needs Google Chrome.')]));
  part($('screens'), [view.settings.screenInstalled, view.settings.addingScreen], () => (view.settings.screenInstalled
    ? h('label', { className: 'pick' }, h('input', { type: 'checkbox', checked: team.screen, onchange: (event) => { team.screen = event.target.checked; } }), 'Use apps on my screen', h('small', {}, 'You allow each app. An agent sees only that app.'))
    : [h('button', { type: 'button', disabled: view.settings.addingScreen, onclick: () => send('screen', {}).catch(() => {}) }, view.settings.addingScreen ? 'Adding screen control' : 'Add screen control'), h('small', {}, 'Downloads Cua Driver from GitHub. It stays off until you choose it for a job.')]));
  const out = installed.length ? [] : view.services.filter((item) => item.version && item.chosen); // chosen, but not signed in
  part($('needs'), [mode, installed.length, view.practice, out.map((item) => item.id), view.services.map((item) => [item.missing, item.chosen]), !installed.length && [picked, found, checking]], () => mode === 'swarm' && !view.practice && !installed.length && connectFirst(out, 'Connect an AI service before you start a review.'));
  part($('notes'), [view.uncommitted, installed.length, view.practice, out.map((item) => item.id), view.services.map((item) => [item.missing, item.chosen]), !installed.length && [picked, found, checking]], () => {
    if (view.practice) return 'This is practice. The agents follow a script and use no AI, but the copies, the tests and your decisions are real.';
    if (!installed.length) return connectFirst(out, 'Connect an AI service before you make a plan.');
    return view.uncommitted ? `${plural(view.uncommitted, 'file')} ${view.uncommitted === 1 ? 'has' : 'have'} changes that you have not committed. Agents start from your last commit, so they will not see them.` : '';
  });
}

// Pictures and other files for the job: chosen, dropped on the form, or pasted.
let given = [];
function drawGiven() {
  $('given').replaceChildren(...given.map((file) => h('li', {}, file.picture && h('img', { src: file.picture, alt: '' }), h('span', {}, file.name),
    h('button', { type: 'button', className: 'quiet', 'aria-label': `Remove ${file.name}`, onclick: () => { given = given.filter((item) => item !== file); if (file.picture) URL.revokeObjectURL(file.picture); drawGiven(); } }, 'Remove'))));
}
async function take(files) {
  banner('');
  for (const file of files) {
    if (given.length >= 10) { banner('A job can have 10 files at most.', true); break; }
    if (given.reduce((sum, item) => sum + item.size, file.size) > 11_000_000) { banner(`${file.name} is too large. The most for all files together is 11 MB.`, true); continue; }
    try {
      const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1] ?? ''); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
      given.push({ name: file.name || 'picture.png', size: file.size, data, picture: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
    } catch { banner(`${file.name} could not be read. A folder cannot be added.`, true); }
  }
  drawGiven();
}
$('add').addEventListener('click', () => $('files').click());
$('files').addEventListener('change', () => { take([...$('files').files]).catch(() => {}); $('files').value = ''; });
$('start').addEventListener('dragover', (event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
$('start').addEventListener('drop', (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); if (!view.practice) take([...event.dataTransfer.files]).catch(() => {}); });
$('job').addEventListener('paste', (event) => { if (!event.clipboardData.files.length || view.practice) return; event.preventDefault(); take([...event.clipboardData.files]).catch(() => {}); });

/** The model and the effort for the main agent, and for each service that builds. */
const EFFORTS = { low: 'Low effort', medium: 'Medium effort', high: 'High effort', xhigh: 'Very high effort', max: 'Highest effort' };
function drawModels(options) {
  const asked = JSON.stringify(team.thinking);
  part($('models'), [options.map((item) => [item.id, item.models]), team.lead, team.workers, view.agent.name, asked], () => !view.practice && options.length > 0 && [
    ...[[`${view.agent.name} plans and checks`, options.find((item) => item.id === team.lead), 'lead'], ...team.workers.map((id) => ['Workers', options.find((item) => item.id === id), id])]
      .filter(([, item]) => item).map(([who, item, id]) => {
        const saved = id === 'lead' ? (team.thinking.lead?.service === item.id ? team.thinking.lead : null) : team.thinking.workers[id];
        const now = { model: saved?.model ?? null, effort: saved?.effort ?? null };
        const set = (change) => {
          const next = { ...now, ...change };
          if (id === 'lead') team.thinking.lead = { service: item.id, ...next }; else team.thinking.workers[id] = next;
          draw();
        };
        const label = `${who}, ${item.name}`;
        const chosen = item.models.find((one) => one.id === now.model);
        const efforts = chosen?.efforts ?? item.efforts;
        const extra = now.model && !chosen ? [{ id: now.model, name: now.model }] : []; // a name from before that is not in the list
        return h('div', { className: 'model' }, h('span', {}, who, h('small', {}, item.name)),
          item.models.length
            ? h('select', { 'aria-label': `Model: ${label}`, title: chosen?.about ?? '', onchange: (event) => { const model = event.target.value || null; const can = item.models.find((one) => one.id === model)?.efforts ?? item.efforts; set({ model, effort: can.includes(now.effort) ? now.effort : null }); } },
              h('option', { value: '', selected: !now.model }, 'Its usual model'), ...[...item.models, ...extra].map((one) => h('option', { value: one.id, selected: one.id === now.model }, one.name)))
            : h('input', { 'aria-label': `Model: ${label}`, placeholder: 'Its usual model, or a name', value: now.model ?? '', autocomplete: 'off', spellcheck: false, maxLength: 100, onchange: (event) => set({ model: event.target.value.trim() || null }) }),
          efforts.length > 0 && h('select', { 'aria-label': `Effort: ${label}`, onchange: (event) => set({ effort: event.target.value || null }) }, h('option', { value: '', selected: !now.effort }, 'Its usual effort'), ...efforts.map((name) => h('option', { value: name, selected: name === now.effort }, EFFORTS[name] ?? name))));
      }),
    h('p', { className: 'muted' }, 'A larger model or more effort uses more of your allowance.'),
  ]);
}

const choices = () => ({
  inherit: $('inherit').checked, lead: team.lead, workers: team.workers, agents: Number($('agents').value), browser: Boolean(team.browser), screen: Boolean(team.screen),
  minutesPerJob: Number($('minutes').value), costLimit: Number($('cost').value), test: $('test').value, goal: $('goal').value, thinking: team.thinking,
});

// ---- Jobs at a time --------------------------------------------------------------------------

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const often = ({ repeat, time, day: weekday }) => ({ once: 'Once', daily: `Every day, ${time}`, weekdays: `Monday to Friday, ${time}`, weekly: `Every ${DAYS[weekday]}, ${time}` })[repeat];
const moment = (at) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
$('timed').addEventListener('click', () => {
  const shown = $('when').hidden;
  $('when').hidden = !shown;
  $('timed').setAttribute('aria-expanded', String(shown));
  const now = new Date();
  $('date').min = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  $('date').value ||= $('date').min;
});
$('repeat').addEventListener('change', () => { $('ondate').hidden = $('repeat').value !== 'once'; $('onday').hidden = $('repeat').value !== 'weekly'; });
$('plan-it').addEventListener('click', () => {
  if (given.length) { banner('A scheduled job cannot hold files yet. Remove them, or start the job now.', true); return; }
  if (follows) { banner('A scheduled job cannot follow another job. Choose Start fresh first.', true); return; }
  send('schedule', { do: 'add', job: $('job').value, auto: $('auto').checked, choices: choices(), when: { repeat: $('repeat').value, time: $('time').value, date: $('date').value, day: Number($('day').value) } })
    .then(() => { $('job').value = ''; $('goal').value = ''; $('auto').checked = false; $('timed').click(); banner('The job is in the schedule.'); }).catch(() => {});
});
/** Go on from a job that ended: the new one gets to know what was done. */
function follow(run) {
  again = true;
  mode = 'build';
  follows = { id: run.id, job: run.job };
  $('job').value = '';
  draw();
  toTop();
  $('job').focus();
}

$('start').addEventListener('submit', (event) => {
  event.preventDefault();
  send('start', view.practice ? { job: view.job } : { ...choices(), job: $('job').value, files: given.map(({ name, data }) => ({ name, data })), after: follows?.id })
    .then(() => { given = []; follows = null; $('goal').value = ''; drawGiven(); again = false; draw(); $('job').value = view.practice ? view.job : ''; if (taken) send('memory', { do: 'done', id: taken }).catch(() => {}); taken = null; }).catch(() => {});
});
$('job').addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) $('start').requestSubmit(); });
$('agents').addEventListener('change', () => draw());

// ---- The floor -----------------------------------------------------------------------------

const TILES = { working: 'busy', 'needs you': 'asks', done: 'done', stopped: 'asks', waiting: 'place', idle: 'place' };

// 'deep' is the hive with the bees in depth, 'flat' the hive with flat bees, and 'plain' the simple floor.
let viewed = ['flat', 'plain'].includes(localStorage.getItem('view')) ? localStorage.getItem('view') : 'deep';
let hive = null;
let teams = null;
function drawFloor(run) {
  const above = Boolean(run?.rows && !crowd.team);
  $('teams').hidden = !above;
  $('viewas').hidden = above || Boolean(place);
  if (above) {
    $('hive').hidden = $('scene').hidden = true;
    teams ??= teamsView($('teams'), { h, part, look, crowd, plural, stateOf: (row) => statusOf(row, view.practice) });
    teams(run, run.phase === 'reviewed' ? 'done' : leadNow(run));
    return;
  }
  const plain = viewed === 'plain';
  $('viewas').lastElementChild.value = viewed;
  $('scene').hidden = !plain || run?.kind === 'swarm'; // the cards already show each agent of a swarm
  $('hive').hidden = plain;
  if (plain) { if (!$('scene').hidden) drawPlain(run); return; }
  try {
    hive ??= makeHive($('hive'), {
      h, part, face, state, named, shown, calm: () => calm, run: () => (home() ? null : view.run), stateWord: (status) => STATE[status] ?? status,
      flat: () => viewed === 'flat', wasSlow: () => { viewed = 'flat'; notice = 'The bees are flat now, because the detailed ones were slow. You can change this under View.'; draw(); setTimeout(() => { notice = ''; draw(); }, 20_000); },
      openAgent, crowd, stateOf: (row) => statusOf(row, view.practice), canShow: () => Boolean(view.run?.asks.some((ask) => ask.kind === 'review')),
      openFile: (name) => {
        const index = view.run.changes.findIndex((change) => change.file === name);
        if (index < 0 || !leaveEditor()) return;
        shownFile = index;
        drawn.delete($('result'));
        drawResult(view.run);
        $('result').querySelector('.files')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
      },
    });
  } catch (error) { console.error(error); viewed = 'plain'; drawFloor(run); return; }
  hive.show(view, run, { look, shown, leadStatus: run && ['accepted', 'partly', 'kept', 'reviewed'].includes(run.phase) ? 'done' : leadNow(run), workers: !view.project ? 3 : view.practice ? 2 : Number($('agents').value) || 2 });
}
function openAgent(name) {
  if (view.run?.rows && !isLead(name)) { crowd.choose(name, { scroll: true }); return; }
  if (isLead(name)) { open = true; draw(); $('talk').focus(); return; }
  $('grid').querySelector(`[data-name="${name}"]`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
}
let notice = ''; // something to know that is not a fault
function setView(name) { viewed = name; notice = ''; localStorage.setItem('view', name); }
$('viewas').addEventListener('change', (event) => {
  const kind = hive?.kind();
  setView(event.target.value);
  if (viewed !== 'plain' && kind && kind !== viewed) { hive.remove(); hive = null; }
  draw();
});

const APPROVAL = {
  ask: 'Praxis asks you about every plan, permission and result.',
  safe: 'Praxis now starts plans, lets agents delete files in their own copies and searches the web without asking. You still decide on everything else, and on each result.',
  good: 'Praxis now also merges a result into your branch without asking, if the tests pass, nobody has a concern, and it is small and touches no settings, packages or secrets. It never pushes.',
};
$('approves').addEventListener('change', (event) => {
  const level = event.target.value;
  send('approve', { level }).then(() => { notice = APPROVAL[level]; draw(); setTimeout(() => { if (notice === APPROVAL[level]) { notice = ''; draw(); } }, 15_000); }).catch(() => { event.target.value = view.settings.approve; });
});

const page = document.documentElement.dataset;
$('lookas').lastElementChild.value = page.look;
$('lookas').addEventListener('change', (event) => {
  page.look = event.target.value;
  localStorage.setItem('look', page.look);
  if (hive) { hive.remove(); hive = null; } // it is drawn, so it takes the new colours only when it is made again
  if (view) draw();
});

function drawPlain(run) {
  const person = (id, spot, status, pick) => ({ id, spot, status, name: shown(id), onpick: pick, look: JSON.stringify([shown(id), look(id), status]), face: () => face(id, status, 74, true) });
  const openLead = () => { open = true; draw(); $('talk').focus(); };
  if (!run) {
    const many = !view.project ? 3 : view.practice ? 2 : Number($('agents').value) || 2;
    const names = Array.from({ length: many }, (_, i) => `worker-${i + 1}`);
    drawScene($('scene'), { workers: Math.max(1, many - 1), tiles: { plan: 'place', review: 'place', workers: many > 1 ? [] : ['floor'] }, people: [person('lead', 'plan', 'idle', openLead), ...names.map((name, i) => person(name, i === many - 1 ? 'review' : i, 'idle', null))] });
    return;
  }
  const tasks = run.plan?.tasks ?? run.asks.find((ask) => ask.kind === 'plan')?.plan.tasks ?? [];
  const status = tasks.map((task) => (run.agents.findLast((agent) => agent.name === `worker-${task.id}`)?.status ?? 'waiting'));
  const lead = leadNow(run);
  const early = ['starting', 'planning', 'plan ready'].includes(run.phase);
  const joining = run.phase === 'building' && lead === 'working';
  const over = ['accepted', 'partly', 'kept'].includes(run.phase);
  drawScene($('scene'), {
    workers: tasks.length || 1,
    tiles: {
      plan: early ? TILES[lead] : 'done', workers: tasks.length ? status.map((item) => TILES[item]) : ['floor'],
      review: over ? 'done' : early || (run.phase === 'building' && !joining) ? 'place' : run.phase === 'testing' ? 'busy' : TILES[lead],
    },
    people: [person('lead', early || (run.phase === 'building' && !joining) ? 'plan' : 'review', over ? 'done' : lead, openLead),
      ...tasks.map((task, i) => person(`worker-${task.id}`, i, status[i], () => openAgent(`worker-${task.id}`)))],
  });
}

/** What the main agent does now, from all its parts in the job. */
function leadNow(run) {
  const runs = run?.agents.filter((agent) => isLead(agent.name)) ?? [];
  const active = run && !run.endedAt;
  if (active && run.asks.some((ask) => !ask.agent || runs.some((agent) => agent.id === ask.agent))) return 'needs you';
  const last = runs.at(-1);
  return active && last && last.status !== 'done' ? last.status : 'idle';
}

// ---- A job -----------------------------------------------------------------------------

let again = false; // the person wants to start another job
const STEPS = [['Plan', ['starting', 'planning', 'plan ready']], ['Build', ['building']], ['Test', ['testing']], ['Review', ['reviewing', 'checking the goal', 'your review']]];
const DOING = {
  starting: 'Getting ready', planning: 'NAME reads your project and makes a plan', 'plan ready': 'The plan is ready', building: 'The workers build', testing: 'Your tests run on the combined work',
  reviewing: 'NAME checks the combined work', 'checking the goal': 'An agent checks your goal', 'your review': 'The result is ready',
};
const CLOSED = { accepted: 'Accepted', partly: 'Used in part', kept: 'Kept as a branch', discarded: 'Discarded', reviewed: 'Reviewed', stopped: 'Stopped', failed: 'Failed' };

/** How many parts of the plan are not finished. */
const leftOf = (run) => (run.plan?.tasks ?? []).filter((task) => task.status !== 'done').length;

const newReview = () => { mode = 'swarm'; again = true; draw(); toTop(); };
const ownProject = (className = 'main') => h('button', { className, onclick: () => { again = false; toConnect = true; send('close', {}).catch(() => {}); } }, 'Now use my own project');
/** What happens now, in the words for a job or for a fix. */
const doing = (run) => ((run.fix && { planning: 'NAME opens each place and plans the repairs', building: 'The workers repair what you chose', testing: 'Your tests run on the repairs', reviewing: 'NAME checks each finding again', 'your review': 'The fix is ready' }[run.phase]) || DOING[run.phase]).replace('NAME', view.agent.name);

function drawWork(run) {
  if (run.kind === 'swarm') {
    swarm.drawTitle($('title'), $('after'), run, () => h('p', { className: 'row' }, h('button', { onclick: newReview }, view.practice ? 'Practise again' : 'Start another review'), view.practice && ownProject('')));
    swarm.drawTrial($('asks'), run, answer);
    swarm.drawReport($('result'), run);
    drawWorkers(run);
    crowd.draw($('crowd'), run);
    part($('lists'), null, () => null);
    part($('now'), null, () => null);
    return;
  }
  crowd.draw($('crowd'), null);
  const step = STEPS.findIndex(([, phases]) => phases.includes(run.phase));
  part($('title'), [run.job, run.phase, run.endedAt, view.agent.name], () => [
    h('h1', { className: 'job', title: run.job }, run.job.split('\n')[0]),
    h('div', { className: 'progress' }, h('ol', { className: 'steps' }, STEPS.map(([title], index) => [run.fix && title === 'Build' ? 'Fix' : title]).map(([name], index) => h('li', { className: run.endedAt ? (['accepted', 'partly', 'kept'].includes(run.phase) ? 'past' : '') : index === step ? 'now' : index < step ? 'past' : '', 'aria-current': !run.endedAt && index === step ? 'step' : null }, name))),
      h('span', {}, run.endedAt ? CLOSED[run.phase] : doing(run))),
  ]);
  part($('after'), [run.phase, run.note, run.unsaved, run.endedAt, Object.keys(run.copies).length], () => [
    run.unsaved && h('p', { className: 'note bad' }, `This job could not be saved (${run.unsaved}). The agents go on, and Praxis tries again. Is the disk full?`),
    run.note && h('p', { className: run.phase === 'failed' ? 'note bad' : run.phase === 'accepted' || (run.phase === 'kept' && !leftOf(run)) ? 'good' : 'note' }, run.note),
    run.endedAt && h('p', { className: 'row' },
      view.practice && ownProject(),
      run.fix && h('button', { className: view.practice ? '' : 'main', onclick: () => send('show', { id: run.fix.review }).catch(() => {}) }, 'Back to the report'),
      run.fix && h('button', { onclick: newReview }, view.practice ? 'Practise again' : 'Review again'),
      !run.fix && h('button', { className: view.practice ? '' : 'main', onclick: () => { mode = 'build'; again = true; $('job').value = view.job; draw(); toTop(); } }, view.practice ? 'Practice again' : 'Start another job'),
      !view.practice && h('button', { onclick: () => follow(run) }, 'Go on from this job'),
      ['accepted', 'partly', 'kept'].includes(run.phase) && h('button', { onclick: () => showPlace('repo') }, run.loose && run.phase !== 'kept' ? 'See the changes' : 'See the commits'),
      ['stopped', 'failed', 'kept'].includes(run.phase) && Object.keys(run.copies).length ? h('button', { onclick: () => send('resume', { id: run.id }).catch(() => {}) }, run.phase === 'kept' ? 'Review it again' : 'Continue this job') : null,
      run.phase === 'failed' && h('button', { onclick: () => { showPlace('help'); help.make(); } }, 'Report this problem')),
  ]);
  drawNow(run);
  drawAsks(run);
  drawResult(run);
  drawWorkers(run);
  part($('lists'), [run.todos, run.messages, run.approved, view.agent.name], () => [
    run.approved?.length ? h('section', {}, h('h2', {}, 'Approved for you'), h('ul', { className: 'approved' }, run.approved.map((step) => h('li', {}, h('strong', {}, step.title), step.detail && step.title !== 'Start the plan' && h('code', {}, step.detail), h('small', {}, step.agent ? shown(step.agent) : shown('lead')))))) : null,
    run.todos.length ? h('section', {}, h('h2', {}, 'To do'), h('ul', { className: 'todos' }, run.todos.map((todo) => h('li', { className: todo.status }, named(todo.text), h('small', {}, shown(todo.by)))))) : null,
    run.messages.length ? h('section', {}, h('h2', {}, 'Messages'), run.messages.slice(-30).map((message) => h('p', {}, h('small', {}, `${shown(message.from)} to ${shown(message.to)}`), rich(message.text)))) : null,
  ]);
}

/** What the main agent or the tests do now, and what comes next. The workers have their own cards. */
function drawNow(run) {
  const NEXT = {
    starting: 'Next, you see the plan. Nothing is built before you start it.', planning: 'Next, you see the plan. Nothing is built before you start it.',
    building: 'Next, the tests run on the combined work.', testing: `Next, ${view.agent.name} checks the result, and then you decide.`,
    reviewing: 'Next, you see the result and decide. Your project has not changed.', 'checking the goal': 'Next, you see the result and decide. Your project has not changed.',
  };
  if (run.fix) NEXT.starting = NEXT.planning = 'Next, the workers repair what you chose, in their own copies.';
  const lead = run.agents.findLast((agent) => isLead(agent.name));
  const busy = lead?.status === 'working';
  const on = !run.endedAt && !run.asks.length && NEXT[run.phase] && (run.phase !== 'building' || busy);
  part($('now'), on ? [run.phase, busy && lead.now, view.agent] : null, () => on && h('div', { className: 'going' }, face('lead', busy ? 'working' : 'idle', 48),
    h('div', {}, h('h2', {}, run.phase === 'building' ? `${view.agent.name} puts the work together` : doing(run)), busy && lead.now ? h('p', {}, named(lead.now)) : null, h('p', { className: 'muted' }, NEXT[run.phase]))));
}

/** What the colours of the cells mean: only those that are in the picture. */
function drawKey(run) {
  const states = run && !run.kind?.includes('swarm') && viewed !== 'plain' ? hive?.states() ?? [] : [];
  const words = [['planned', 'In the plan'], ['read', 'Opened'], ['filled', 'Changed, in the colour of its agent'], ['capped', 'In your project']].filter(([id]) => states.includes(id));
  $('key').hidden = !words.length;
  part($('key'), words, () => [...words.map(([id, text]) => h('span', {}, h('i', { 'data-state': id }), text)), h('span', {}, 'Each cell is a file. Press one to see its name.')]);
}

function drawWorkers(run) {
  // One column for each worker. A worker that ran twice shows its latest run.
  const latest = new Map(run.agents.filter((agent) => !isLead(agent.name)).map((agent) => [agent.name, agent]));
  const grid = $('grid');
  const cards = new Map([...grid.children].map((node) => [node.dataset.name, node]));
  for (const [name, node] of cards) if (!latest.has(name) || node.dataset.run !== run.id) { node.remove(); cards.delete(name); }
  for (const [name, agent] of latest) {
    let card = cards.get(name);
    if (!card) {
      card = h('article', { 'data-name': name, 'data-run': run.id }, h('header'), h('p', { className: 'task' }), h('figure', { hidden: true }), h('div', { className: 'log', tabIndex: 0, 'aria-label': `What ${shown(name)} did` }), h('footer'));
      // Keep the columns in the order of the workers.
      const place = (id) => Number(id.split('-')[1]) + (id.startsWith('check-') ? 1000 : 0);
      grid.insertBefore(card, [...grid.children].find((node) => place(node.dataset.name) > place(name)) ?? null);
    }
    card.dataset.status = agent.status;
    const [top, task, page, log, foot] = card.children;
    drawPage(page, agent);
    part(top, [name, agent.status], () => [face(name, agent.status, 48), h('h3', {}, shown(name)), state(agent.status)]);
    const verdict = agent.result?.verdict;
    part(task, [agent.task, verdict], () => (run.kind === 'swarm' && agent.role !== 'check' ? verdict ? `${verdict[0].toUpperCase()}${verdict.slice(1)}` : '' : rich(agent.task ?? '')));
    part(log, [agent.activity, agent.error, agent.result], () => [...entries(agent.activity), (agent.result?.summary ?? agent.result?.reason) && h('p', { className: 'done' }, rich(agent.result.summary ?? `${CHECKED[agent.result.verdict]}. ${agent.result.reason}`)), agent.error && h('p', { className: 'bad' }, named(agent.error))]);
    part(foot, [agent.model, agent.program, agent.tokens, agent.cost, agent.activeMs], () => [
      h('span', {}, agent.model && agent.program !== 'practice' ? `${service(agent.program)}, ${agent.model}` : service(agent.program)),
      h('span', {}, `${agent.tokens ? `${count(agent.tokens)} tokens, ` : ''}${time(agent.activeMs)}`)]);
  }
}

/** The latest picture from an agent's browser. */
function drawPage(figure, agent) {
  figure.hidden = !agent.page;
  part(figure, agent.page ?? null, () => {
    if (!agent.page) return null;
    const image = h('img', { alt: agent.page.app ? `${agent.page.app}, as ${shown(agent.name)} sees it` : `The page in ${shown(agent.name)}'s browser`, src: figure.dataset.src });
    fetch(`api/page/${agent.id}`, { headers: { Authorization: `Bearer ${secret}` } }).then((response) => (response.ok ? response.blob() : null)).then((blob) => {
      if (!blob) return;
      if (figure.dataset.src) URL.revokeObjectURL(figure.dataset.src);
      figure.dataset.src = URL.createObjectURL(blob);
      image.src = figure.dataset.src;
    }).catch(() => {});
    return [h('figcaption', { className: 'label' }, agent.page.address), image];
  });
}

// ---- Questions for the person ----------------------------------------------------------

const answer = (ask, value) => (event) => {
  event?.preventDefault?.();
  event?.target?.closest('.ask')?.classList.add('sent');
  call('answer', { id: ask.id, value }).catch((error) => banner(error.message, true));
};

function drawAsks(run) {
  part($('asks'), [run.id, run.asks.filter((ask) => ask.kind !== 'review').map((ask) => ask.id), view.agent.name], () => run.asks.filter((ask) => ask.kind !== 'review').map((ask) => {
    const agent = run.agents.find((item) => item.id === ask.agent);
    const who = agent?.name ?? 'lead';
    const head = h('div', { className: 'asker' }, face(who, 'needs you', 52), h('div', {}, h('p', { className: 'warn' }, ask.kind === 'plan' ? `${shown(who)} made a plan` : ask.kind === 'question' ? `${shown(who)} asks` : `${shown(who)} asks for permission`), h('h2', {}, ask.kind === 'question' ? named(ask.title) : ask.title)));
    if (ask.kind === 'plan') return planCard(ask, head);
    if (ask.kind === 'permission') {
      return h('section', { className: 'ask' }, head, ask.reason && h('p', {}, named(ask.reason)), ask.detail && !ask.app && h('pre', {}, ask.detail),
        h('p', { className: 'row' },
          h('button', { className: 'main', onclick: answer(ask, { allow: true }) }, ask.app ? 'Allow, and check each step' : ask.step ? 'Allow' : 'Allow once'),
          ask.ordinary && h('button', { onclick: answer(ask, { allow: true, ordinary: true }) }, 'Allow, and check only serious steps'),
          !ask.once && h('button', { onclick: answer(ask, { allow: true, always: true }) }, 'Always allow this in this job'),
          h('button', { className: 'danger', onclick: answer(ask, { allow: false }) }, 'Refuse')),
        ask.app && h('p', { className: 'muted' }, ask.ordinary ? 'Serious steps can pay, send, change, delete or agree. They are found by the English names of buttons, so one can be missed.' : 'You check each step, because the names of buttons are only understood in English.'));
    }
    const input = h('input', { 'aria-label': 'Your answer', placeholder: 'Your answer' });
    return h('form', { className: 'ask', onsubmit: (event) => { event.preventDefault(); if (input.value.trim()) answer(ask, { text: input.value })(event); } }, head,
      ask.options.length ? h('p', { className: 'row' }, ask.options.map((option) => h('button', { type: 'button', onclick: answer(ask, { text: option }) }, option))) : null,
      h('p', { className: 'row' }, input, h('button', { className: 'main' }, 'Answer')));
  }));
}

function planCard(ask, head) {
  const note = h('input', { 'aria-label': 'Change to the plan', placeholder: 'Ask for a change' });
  return h('form', { className: 'ask', onsubmit: (event) => { event.preventDefault(); if (note.value.trim()) answer(ask, { note: note.value })(event); } }, head,
    h('p', {}, rich(ask.plan.summary)),
    h('ul', { className: 'plan' }, ask.plan.tasks.map((task) => h('li', {}, face(`worker-${task.id}`, 'idle', 40), h('div', {}, h('strong', {}, rich(task.title)), h('small', {}, `${shown(`worker-${task.id}`)}${task.after.length ? `, after ${task.after.map((n) => shown(`worker-${n}`)).join(' and ')}` : ''}`), h('p', {}, rich(task.detail)))))),
    h('p', { className: 'row' }, h('button', { type: 'button', className: 'main', onclick: answer(ask, { start: true }) }, 'Start building'), note, h('button', {}, 'Change the plan')));
}

// ---- The result ------------------------------------------------------------------------

let diff = { key: null, files: [] };
function drawResult(run) {
  const ask = run.asks.find((item) => item.kind === 'review');
  const key = `${run.id} ${ask?.id}`;
  if (ask && diff.key !== key) {
    if (diff.key?.split(' ')[0] !== run.id) shownFile = 0;
    diff = { key, files: [] };
    editing = null;
    call('diff').then(({ diff: text }) => { diff = { key, files: splitDiff(text) }; draw(); }).catch((error) => banner(error.message, true));
  }
  const show = run.review && (ask || run.endedAt);
  part($('result'), show ? [key, run.review, run.tests, run.checks, run.changes, run.phase, run.look, ask && diff.files.length, run.gallery] : null, () => show && resultCard(run, ask));
}

const narrow = matchMedia('(max-width: 860px)');
let shownFile = 0;
let editing = null; // the file in the editor, with the person's text
let sideBySide = localStorage.getItem('diff') === 'two';
function resultCard(run, ask) {
  const note = h('input', { 'aria-label': 'Change to the result', placeholder: 'Ask for a change' });
  const { tests, review, changes } = run;
  const left = leftOf(run);
  return h('form', { className: ask ? 'ask' : 'ask past', onsubmit: (event) => { event.preventDefault(); if (note.value.trim()) answer(ask, { choice: 'change', note: note.value })(event); } },
    h('div', { className: 'asker' }, face('lead', ask ? 'needs you' : 'done', 52), h('div', {}, h('p', { className: ask ? 'warn' : 'muted' }, ask ? `${view.agent.name} checked the work` : 'The result'), h('h2', {}, ask ? run.fix ? 'Use this fix?' : ask.title : CLOSED[run.phase]))),
    ask && run.look && h('p', { className: 'note' }, `Praxis did not accept this by itself. ${run.look}`),
    h('p', {}, rich(review.summary)),
    run.goal && h('p', { className: run.goal.met ? 'good' : 'note' }, h('strong', {}, run.goal.met ? 'Your goal is reached. ' : run.goal.met === false ? 'Your goal is not reached. ' : 'Your goal was not checked. '), ...rich(run.goal.why ?? ''), h('small', {}, ` It is done when: ${run.goal.text}`)),
    run.fix && h('details', { className: 'chosen' }, h('summary', {}, `You chose ${plural(run.fix.items.length, 'finding')}`), h('ul', {}, run.fix.items.map((item) => h('li', {}, ...rich(item.title), item.where && h('code', {}, item.where))))),
    review.concerns.length ? h('ul', { className: 'concerns' }, review.concerns.map((text) => h('li', {}, rich(text)))) : null,
    h('ul', { className: 'facts' },
      h('li', { className: tests ? (tests.passed ? 'good' : 'bad') : '' }, tests ? (tests.passed ? 'Tests pass' : 'Tests fail') : 'No tests ran'),
      h('li', {}, plural(changes.length, 'changed file')),
      h('li', { className: 'good' }, `+${changes.reduce((sum, item) => sum + item.added, 0)}`), h('li', { className: 'bad' }, `-${changes.reduce((sum, item) => sum + item.removed, 0)}`)),
    (run.checks ?? []).map((check) => h('details', { className: 'check', open: check.items.some((item) => item.level === 'high') },
      h('summary', { className: check.failed ? 'warn' : '' }, h('b', {}, check.name), ` ${check.summary}`),
      check.items.length > 0 && h('ul', {}, check.items.map((item) => h('li', { className: item.level }, item.title, item.where && h('code', {}, item.where)))),
      check.more > 0 && h('p', { className: 'muted' }, `And ${check.more} more.`),
      h('small', {}, 'From a module. It informs you and does not stop the result.'))),
    ask && left > 0 && h('p', { className: 'warn' }, `${left === 1 ? 'One part' : `${left} parts`} of the plan ${left === 1 ? 'is' : 'are'} not finished. If you use only what is finished, the work on the rest is removed.`),
    ask && h('p', { className: 'row' },
      left > 0 && h('button', { type: 'button', className: 'main', onclick: answer(ask, { choice: 'finish' }) }, left === 1 ? 'Try the missing part again' : 'Try the missing parts again'),
      left > 0 ? h('button', { type: 'button', onclick: answer(ask, { choice: 'accept', partly: true }) }, 'Use only what is finished')
        : h('button', { type: 'button', className: 'main', onclick: answer(ask, { choice: 'accept' }) }, run.loose ? 'Put it in my files' : `Merge into ${run.target ?? 'your branch'}`),
      h('button', { type: 'button', onclick: answer(ask, { choice: 'keep' }) }, 'Keep as a branch'),
      h('button', { type: 'button', className: 'danger', onclick: (event) => confirmDiscard(event, ask) }, 'Discard')),
    ask && run.loose && h('p', { className: 'muted' }, `The fix goes into your files, next to your own changes that you have not committed. ${NAME} commits nothing.`),
    gallery(run.gallery, ask, note),
    ask && h('p', { className: 'row' }, note, h('button', {}, 'Change the result')),
    tests && h('details', {}, h('summary', {}, `Output of ${tests.command}`), h('pre', {}, tests.output)),
    changes.length ? files(changes, ask) : null);
}

/** Pictures, pages and recordings, with the options for one choice side by side. */
function gallery(items, ask, note) {
  if (!items?.length) return null;
  const sets = new Map();
  for (const item of items) { const name = item.group ?? (item.caption ? 'Shown by the agents' : 'Changed pictures and pages'); sets.set(name, [...(sets.get(name) ?? []), item]); }
  const say = (text) => { note.value = text; note.focus(); note.scrollIntoView({ block: 'center' }); };
  return h('div', { className: 'gallery' }, [...sets].map(([name, set]) => h('section', {}, h('h3', {}, name),
    h('div', { className: 'shots' }, set.map((item) => {
      const title = item.caption ?? item.file;
      const pair = item.old && item.now;
      return h('figure', { className: pair ? 'both' : '' },
        h('div', { className: 'views' }, item.old && sight(item, item.old, pair ? 'Before' : 'Before. It is removed now', title), item.now && sight(item, item.now, pair ? 'Now' : null, title)),
        h('figcaption', {}, item.caption ? h('b', {}, title) : h('code', {}, title), item.by && h('small', {}, `From ${shown(item.by)}`),
          ask && item.now && h('span', { className: 'row' },
            item.group && set.length > 1 && h('button', { type: 'button', onclick: () => say(`${item.group}: use “${title}”. `) }, 'Choose this'),
            h('button', { type: 'button', className: 'quiet', onclick: () => say(`About “${title}”: `) }, 'Comment'))));
    })))));
}

/** One picture. Press it to see it large. Pages run apart from this page and cannot load anything from the internet. */
function sight(item, address, label, title) {
  const make = (large) => {
    if (item.kind === 'video') return h('video', { src: address, controls: true, preload: 'metadata' });
    if (item.kind === 'image') return h('img', { src: address, alt: title, loading: large ? 'eager' : 'lazy' });
    const frame = h('iframe', { title, tabIndex: large ? 0 : -1 });
    frame.setAttribute('sandbox', 'allow-scripts'); // before the address, so that it holds from the start
    frame.src = address;
    return frame;
  };
  const open = () => {
    const box = h('dialog', { className: 'large', ariaLabel: title, onclose: () => box.remove(), onclick: (event) => { if (event.target === box) box.close(); } },
      h('p', { className: 'bar' }, h('b', {}, label ? `${title}. ${label}` : title), h('button', { type: 'button', onclick: () => box.close() }, 'Close')), make(true));
    document.body.append(box);
    box.showModal();
  };
  return h('div', { className: `sight ${item.kind}` }, label && h('small', {}, label), make(false), item.kind !== 'video' && h('button', { type: 'button', className: 'open', 'aria-label': `See ${title} large`, onclick: open }));
}

/** The changed files, and the lines of the one that the person chose. */
function files(changes, ask) {
  const box = h('div', { className: `files${ask && diff.files.length ? '' : ' closed'}` });
  const paint = () => {
    const current = changes[Math.min(shownFile, changes.length - 1)];
    const rows = ask && diff.files.find((file) => file.name === current.file)?.rows;
    box.replaceChildren(
      h('ul', {}, changes.map((change, index) => h('li', {}, h('button', { type: 'button', disabled: !rows, 'aria-pressed': rows ? String(change === current) : null, onclick: () => { if (!leaveEditor()) return; shownFile = index; paint(); } },
        h('code', {}, change.file), h('span', { className: 'good' }, `+${change.added}`), h('span', { className: 'bad' }, `-${change.removed}`)))),
        ask && h('li', {}, otherFile(paint))),
      ...(editing ? [editor(paint)] : rows ? [h('div', { className: 'pane' }, h('div', { className: 'bar' }, h('code', {}, current.file), h('button', { type: 'button', className: 'quiet', onclick: () => openFile(current.file, paint) }, 'Edit'), !narrow.matches && h('button', { type: 'button', className: 'quiet', onclick: () => { sideBySide = !sideBySide; localStorage.setItem('diff', sideBySide ? 'two' : 'one'); paint(); } }, sideBySide ? 'One column' : 'Side by side')), h('div', { className: 'code', tabIndex: 0 }, drawDiff(rows, sideBySide && !narrow.matches)))] : []));
  };
  paint();
  return box;
}

// The editor: the file before the job on the left, and the text that the person can change on the right.
function openFile(name, paint) {
  if (!leaveEditor()) return;
  call(`file/${encodeURIComponent(name)}`).then((file) => { banner(''); editing = { ...file, text: file.now }; paint(); $('editor')?.focus(); }).catch((error) => banner(error.message, true));
}
function leaveEditor() {
  if (editing && editing.text !== editing.now) { banner('Save or cancel your edit first.', true); $('editor')?.focus(); return false; }
  editing = null;
  return true;
}
function editor(paint) {
  const file = editing;
  const save = h('button', { type: 'button', className: 'main', disabled: file.text === file.now, onclick: () => {
    save.disabled = true;
    call('edit', { job: view.run.id, file: file.file, text: file.text, mark: file.mark }).then(() => { banner(''); editing = null; }).catch((error) => { save.disabled = false; banner(error.message, true); });
  } }, 'Save');
  const before = h('pre', { tabIndex: 0, 'aria-label': 'Before the job' }, file.before);
  const now = h('textarea', { id: 'editor', spellcheck: false, 'aria-label': `The text of ${file.file}`, value: file.text, oninput: () => { file.text = now.value; save.disabled = file.text === file.now; },
    onkeydown: (event) => { if (event.key === 's' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (!save.disabled) save.click(); } },
    onscroll: () => { before.scrollTop = now.scrollTop; } });
  return h('div', { className: 'pane' }, h('div', { className: 'bar' }, h('code', {}, file.file), h('button', { type: 'button', className: 'quiet', onclick: () => { banner(''); editing = null; paint(); } }, 'Cancel'), save),
    h('div', { className: file.before ? 'edit' : 'edit new' }, file.before && h('div', {}, h('small', {}, 'Before'), before), h('div', {}, h('small', {}, 'Now'), now)),
    h('p', { className: 'muted' }, 'Save changes the result, not your project. The tests run again.'));
}
function otherFile(paint) {
  const names = h('datalist', { id: 'names' });
  const open = () => { if (name.value.trim()) openFile(name.value.trim(), paint); };
  const name = h('input', { placeholder: 'Open another file', 'aria-label': 'Open another file', autocomplete: 'off', spellcheck: false,
    onfocus: () => { if (!names.children.length) call('files').then(({ files: all }) => names.replaceChildren(...all.map((file) => h('option', { value: file })))).catch(() => {}); },
    onchange: open, onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); open(); } } });
  name.setAttribute('list', 'names');
  return [name, names];
}

/** Discarding deletes the work, so it needs a second press. */
function confirmDiscard(event, ask) {
  const button = event.target;
  if (button.dataset.sure) { answer(ask, { choice: 'discard' })(event); return; }
  button.dataset.sure = 'yes';
  button.textContent = 'Press again to delete this result';
  setTimeout(() => { delete button.dataset.sure; button.textContent = 'Discard'; }, 4000);
}

// ---- The main agent, on the right ------------------------------------------------------

let open = localStorage.getItem('helper') !== 'closed';
function drawHelper(run) {
  const runs = run?.agents.filter((agent) => isLead(agent.name)) ?? [];
  const last = runs.at(-1);
  const active = run && !run.endedAt;
  const status = leadNow(run);
  $('helper').hidden = !open;
  $('helper').dataset.status = status;
  $('toggle').setAttribute('aria-expanded', String(open));
  part($('toggle'), [open, status, view.agent], () => [face('lead', status, 28), h('span', {}, open ? ['Hide', h('span', { className: 'who' }, ` ${view.agent.name}`)] : view.agent.name)]);
  const model = last?.model && last.program !== 'practice' ? `${service(last.program)}, ${last.model}` : view.practice ? 'Scripted, no AI' : service(run?.lead ?? view.settings.lead) ?? (view.services.length ? 'Connect a service first' : 'Looking for AI services');
  const idle = !run && !view.practice && !usable().length; // nothing to be ready with
  part($('who'), [status, view.agent, model, idle], () => [
    face('lead', status, 80),
    h('div', {}, h('h2', {}, view.agent.name), h('p', { className: 'muted' }, model), idle ? null : state(status)),
    !view.agent.offered && !view.agent.problem && h('button', { className: 'pill', onclick: () => { $('look').hidden = !$('look').hidden; drawLook(); } }, 'Edit'),
  ]);
  part($('offer'), [view.agent.offered, view.agent.problem], () => {
    const { offered, problem } = view.agent;
    if (problem) return h('p', { className: 'bad' }, problem);
    if (!offered) return null;
    const picture = h('span', { className: 'face' });
    picture.innerHTML = animal({ body: 'queen', coat: offered.look, ring: true, size: 44 });
    return [
      h('p', { className: 'row' }, picture, h('strong', {}, `Use ${offered.name} here?`)),
      h('p', { className: 'muted' }, 'This agent comes from another Quantshell app, or its text has changed. Read what it brings first.'),
      h('pre', {}, [offered.instructions || 'No instructions.', ...offered.notes.map((note) => `Note: ${note}`)].join('\n')),
      h('button', { className: 'main', onclick: () => send('accept', { mark: offered.mark }).catch(() => {}) }, `Use ${offered.name}`),
    ];
  });
  $('offer').hidden = !view.agent.offered && !view.agent.problem;
  const said = runs.flatMap((agent) => [...agent.activity, ...(agent.error ? [{ kind: 'bad', text: agent.error }] : [])]).slice(-150);
  part($('talk'), [said, view.agent.name, Boolean(active)], () => (said.length ? entries(said) : h('p', { className: 'muted' }, `${view.agent.name} puts the findings of a review together, and checks every fix before you see it.`)));
  const working = run?.agents.filter((agent) => ['working', 'needs you'].includes(agent.status)).map((agent) => agent.name) ?? [];
  $('message').hidden = !active || !working.length || view.practice;
  part($('to'), [working, view.agent.name], () => [...working, ...(working.length > 1 ? ['all'] : [])].map((name) => h('option', { value: name }, shown(name))));
}

function drawLook() {
  const form = $('look');
  if (form.hidden) return;
  // The first change makes the file that all Quantshell apps share; the note beside Save says so.
  const save = (changes) => send('agent', changes).then(() => { view.agent = { ...view.agent, ...changes }; draw(); drawLook(); }).catch(() => {});
  const now = view.agent.look;
  const row = (name, key, colours) => h('fieldset', {}, h('legend', {}, name),
    ...colours.map((colour) => {
      const dot = h('button', { type: 'button', className: 'dot', title: colour, 'aria-label': `${name} ${colour}`, 'aria-pressed': String(now[key] === colour), onclick: () => save({ look: { ...now, [key]: colour } }) });
      dot.style.background = colour;
      return dot;
    }),
    h('input', { type: 'color', value: now[key], 'aria-label': `${name}, any colour`, onchange: (event) => save({ look: { ...now, [key]: event.target.value } }) }));
  const name = h('input', { value: view.agent.name, maxLength: 40 });
  const text = h('textarea', { rows: 4, value: view.agent.instructions, placeholder: 'For example: prefer small changes, and write a test for each one.' });
  form.onsubmit = (event) => { event.preventDefault(); form.hidden = true; save({ name: name.value.trim() || view.agent.name, instructions: text.value }); };
  form.replaceChildren(
    h('small', {}, 'Each change is kept on this computer in ~/.quantshell, where your other Quantshell apps can use it too.'),
    h('label', {}, 'Name', name),
    h('fieldset', {}, h('legend', {}, 'Looks'), ...Object.entries(LOOKS).map(([title, coat]) => {
      const button = h('button', { type: 'button', className: 'pick', title, 'aria-label': title, 'aria-pressed': String(JSON.stringify(coat) === JSON.stringify(now)), onclick: () => save({ look: coat }) });
      button.innerHTML = animal({ body: 'queen', coat, size: 34 });
      return button;
    })),
    row('Body', 'fur', SHELLS), row('Markings', 'markings', SHELLS), row('Eyes and wings', 'eyes', LIGHTS), row(`Ears, as a cat in ${SISTER}`, 'ears', SHELLS),
    h('label', {}, 'Pattern', h('select', { onchange: (event) => save({ look: { ...now, pattern: event.target.value } }) }, PATTERNS.map((pattern) => h('option', { selected: pattern === now.pattern }, pattern)))),
    h('label', {}, 'Standing instructions', text),
    h('p', { className: 'row' }, h('button', { className: 'main' }, 'Save')));
}

$('toggle').addEventListener('click', () => { open = !open; localStorage.setItem('helper', open ? 'open' : 'closed'); draw(); });
$('message').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (text) send('message', { job: view.run.id, to: $('to').value, text }).then(() => { $('text').value = ''; }).catch(() => {});
});

// ---- Everything together ---------------------------------------------------------------

const stop = () => { if (view?.jobs.length) send('stop', {}).catch(() => {}); };
$('stop').addEventListener('click', stop);
$('stopone').addEventListener('click', () => send('stop', { id: view.run.id }).catch(() => {}));
addEventListener('keydown', (event) => { if (event.key === '.' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); stop(); } });
// In the next picture, because drawing can change the size of the floor again.
new ResizeObserver(() => requestAnimationFrame(() => { if (view) drawFloor(home() ? null : view.run); })).observe($('floor'));

const swarm = swarmPage({ h, rich, part, call, send, banner, plural, face, shown, left, when, time, view: () => view, giveJob: (text) => giveJob(text), openJob: (id) => send('show', { id }).catch(() => {}), begun: () => { again = false; draw(); } });
const crowd = crowdPage({ h, rich, part, call, send, face, time, count, plural, service, view: () => view, redraw: () => { if (view) draw(); } });
const home = () => !view.run || again;

let lastStep = null;
let place = null; // 'repo' or 'knows' when the person looks at that page, and not at the agents
function giveJob(text) {
  place = null;
  mode = 'build';
  again = true;
  draw();
  if ($('job').readOnly || $('home').hidden) return;
  $('job').value = text;
  $('job').focus();
  $('job').setSelectionRange(0, 0);
  $('job').scrollTop = 0;
}
const FIRST_MODULE = `Make a module named "Plain words" that checks the wording of text for people.

- The check looks at changed Markdown, text and HTML files. It points out sentences of more than 25 words, and words on a list with a simpler word to use instead, such as "utilize" (use) and "in order to" (to).
- The list is a small JSON file in the module, so that I can change it.
- Agents also get the same check as a tool.
- It only reads files. Leave out code, links and quotations.
- Add tests with short example texts.
- This is small, so one worker is enough.

It works when "npm test" passes and the folder has a module.json that follows the guide.`;
const modules = modulesPage({ h, part, send, plural, view: () => view, draw: () => draw(), makeModule: () => { makes = true; draw(); } });
let makes = false; // the workshop is opening, and the job for it comes next
const help = helpPage({ h, part, call, send, banner, view: () => view, name: NAME, draw: () => draw(), pageErrors, closed: (text) => { quit = text; } });
const repo = repository({ $, h, part, call, banner, command, plural, giveJob, review: () => { place = null; mode = 'swarm'; again = true; swarm.choose('branch'); draw(); toTop(); } });
function showPlace(name) {
  place = name;
  banner('');
  draw();
  toTop();
}

function draw() {
  const { run } = view;
  if (!view.project && !['modules', 'help'].includes(place)) place = null;
  if (makes && !view.practice && view.project?.endsWith('/workshop')) { makes = false; giveJob(FIRST_MODULE); return; }
  const inRepo = place === 'repo';
  const working = run && !run.endedAt;
  // A new step starts at the top of the page.
  const step = place ? place : run && !home() ? `${run.id} ${run.endedAt ? 'over' : run.phase === 'your review' ? 'review' : 'work'}` : 'home';
  if (step !== lastStep) { lastStep = step; toTop(); }
  const before = home();
  $('stop').hidden = !view.jobs.length;
  $('stopone').hidden = view.jobs.length < 2 || !working || before || Boolean(place);
  $('welcome').hidden = Boolean(view.project || place);
  $('home').hidden = !view.project || !before || Boolean(place);
  $('work').hidden = before || Boolean(place);
  $('knows').hidden = place !== 'knows';
  $('ended').hidden = !view.version.ended || Boolean(place);
  part($('ended'), view.version.ended, () => view.version.ended && h('section', { className: 'box asks' }, h('h2', {}, `${NAME} ended with an error the last time`), h('p', {}, 'Your jobs and settings are safe. A report helps to repair it. You read it first, and nothing is sent.'),
    h('p', { className: 'row' }, h('button', { className: 'main', onclick: () => { showPlace('help'); help.make(); } }, 'Make a report'), h('button', { className: 'quiet', onclick: () => send('crash', {}).catch(() => {}) }, 'Dismiss'))));
  $('repo').hidden = !inRepo;
  $('floor').hidden = Boolean(place);
  $('viewas').hidden = Boolean(place);
  $('approves').hidden = !view.project || Boolean(place);
  $('approves').dataset.level = view.settings.approve;
  if (document.activeElement !== $('approves').lastElementChild) $('approves').lastElementChild.value = view.settings.approve;
  document.body.toggleAttribute('data-practice', view.practice);
  document.body.toggleAttribute('data-swarm', run?.kind === 'swarm' && !before);
  document.body.dataset.page = place ?? (!view.project ? 'welcome' : before ? 'home' : 'work');
  const user = view.jobs.find((item) => item.screen)?.screen; // whichever job it is
  $('using').hidden = !user;
  part($('using'), [user ?? null, view.agent.name], () => user && [
    h('i', { className: 'live' }), h('span', {}, h('strong', {}, shown(user.name)), ` uses ${user.app} on your screen`),
    h('button', { className: 'danger', onclick: () => call('screenoff', {}).catch((error) => banner(error.message, true)) }, 'End screen use')]);
  document.title = `${user ? '◉ Uses your screen, ' : ''}${view.jobs.some((item) => item.asks) ? '● Needs you, ' : ''}${NAME}`;
  drawAllowance();
  drawMenu();
  drawLeave();
  if (!inRepo && !$('banner').classList.contains('bad')) banner((view.practice || !view.project ? '' : view.warnings.join(' ')) || notice);
  if (!view.project) drawWelcome(); else if (before) drawHome(); else drawWork(run);
  if (place === 'knows') drawKnows();
  modules.draw($('modules'), place === 'modules');
  help.draw($('help'), place === 'help');
  if (place || before) part($('title'), [place, view.project, mode], () => h('h1', { className: 'job' }, place === 'repo' ? 'Repository' : place === 'knows' ? 'What agents know' : place === 'modules' ? 'Modules' : place === 'help' ? 'Help' : view.project ? (mode === 'build' ? 'New job' : 'New review') : ''));
  drawFloor(before ? null : run);
  drawKey(before || place ? null : run);
  drawHelper(before ? null : run);
  if (inRepo) { $('helper').hidden = true; $('toggle').hidden = true; } else $('toggle').hidden = false;
  repo.show(inRepo, view);
  drawDown();
}

async function listen() {
  let troubled = false;
  for (;;) {
    try {
      const response = await fetch('api/events', { headers: { Authorization: `Bearer ${secret}` } });
      if (!response.ok) {
        const { error } = await response.json().catch(() => ({}));
        banner(error ?? `${NAME} could not answer. This page tries again.`, true);
        if (response.status === 401) return; // another start has another address, so this page cannot go on
        await new Promise((resolve) => { setTimeout(resolve, 2000); });
        troubled = true;
        continue;
      }
      if (troubled) { troubled = false; banner(''); }
      if ($('banner').textContent.startsWith(`${NAME} is not`)) banner('');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split('\n');
        rest = lines.pop();
        const last = lines.filter(Boolean).at(-1);
        if (last) { view = JSON.parse(last); try { draw(); } catch (error) { wrong(error); } }
      }
    } catch (error) { if (!(error instanceof TypeError)) wrong(error); }
    if (quit) { document.body.replaceChildren(h('p', { className: 'bye' }, typeof quit === 'string' ? quit : `${NAME} is closed. You can close this tab.`)); return; }
    banner(`${NAME} is not running, and all agents have stopped. Start it again to continue.`, true);
    await new Promise((resolve) => { setTimeout(resolve, 2000); });
  }
}

// So that the system's notices come only when the person is somewhere else.
const here = () => { call('here', { here: document.hasFocus() }).catch(() => {}); };
addEventListener('focus', here);
addEventListener('blur', here);
listen();
here();
