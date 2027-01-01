// The list of a megaswarm: one line for each agent, those that need the person first, and
// everything about the one that is chosen. Only the lines that can be seen are in the page,
// so the list stays quick with hundreds of agents.

import { CHECKED } from './angles.js';

const HIGH = 36; // of one line, in pixels
const ORDER = { 'needs you': 0, stuck: 1, working: 2, stopped: 3, waiting: 4, done: 5 };
const WORD = { 'needs you': 'Needs you', stuck: 'Stuck', working: 'Working', stopped: 'Stopped', waiting: 'Waiting', done: 'Finished' };
const FILTERS = ['needs you', 'stuck', 'working', 'waiting', 'done', 'stopped'];
const VERDICT = { ready: 'Ready', 'needs work': 'Needs work', unsure: 'Unsure' };
const SORTS = [['need', 'Those that need you first'], ['team', 'By team'], ['name', 'By name'], ['time', 'Longest time'], ['used', 'Most tokens']];

/** An agent that works, but from which nothing came for a while. */
export const QUIET = { practice: 12_000, real: 120_000 };
export function statusOf(row, practice, now = Date.now()) {
  return row.status === 'working' && row.heardAt && now - row.heardAt > (practice ? QUIET.practice : QUIET.real) ? 'stuck' : row.status;
}

/** The lines to show, in order. With sorting by team, each team has a line of its own first. */
export function linesOf(rows, { find = '', only = null, sort = 'need', team = null }, teams = []) {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (row) => `${row.title} ${row.place ?? ''} ${row.now ?? ''} ${row.name}`.toLowerCase();
  const list = rows.filter((row) => (!only || row.state === only) && (!team || row.team === team) && words.every((word) => text(row).includes(word)));
  const start = (row) => row.agent ?? Infinity; // the longest at work first, and nothing jumps while they work
  const by = {
    need: (a, b) => ORDER[a.state] - ORDER[b.state] || (start(a) === start(b) ? (a.kind === 'leader') - (b.kind === 'leader') : start(a) - start(b)),
    team: (a, b) => a.team - b.team || (a.kind === 'leader' ? 0 : 1) - (b.kind === 'leader' ? 0 : 1),
    name: (a, b) => a.title.localeCompare(b.title) || (a.place ?? '').localeCompare(b.place ?? ''),
    time: (a, b) => (b.ms ?? 0) - (a.ms ?? 0), used: (a, b) => (b.tokens ?? 0) - (a.tokens ?? 0),
  }[sort];
  list.sort((a, b) => by(a, b) || 0);
  if (sort !== 'team') return list;
  let last = null;
  return list.flatMap((row) => { if (row.team === last) return [row]; last = row.team; return [{ head: true, team: last, title: teams.find((item) => item.id === last)?.title ?? '' }, row]; });
}

const TITLE = (row) => (row.team ? `Team ${row.team}, ${row.title}` : 'Second looks');

export function crowdPage({ h, rich, part, call, send, face, time, count, plural, service, view, redraw }) {
  const look = { find: '', only: null, sort: 'need', team: null };
  let chosen = null;
  let owner = null;
  let whole = null; // everything about the chosen agent
  let asked = '';
  let lines = [];
  const state = (status) => h('span', { className: 'state', 'data-status': status === 'stuck' ? 'needs you' : status }, WORD[status]);
  const nameOf = (row) => (row.kind === 'leader' ? row.title : row.place ? `${row.title}, ${row.place}` : row.title);

  // These stay in the page, so typing and scrolling are never disturbed.
  const find = h('input', { type: 'search', placeholder: 'Search agents, files or activity', 'aria-label': 'Search agents', oninput: () => { look.find = find.value; box.scrollTop = 0; redraw(); } });
  const sort = h('select', { 'aria-label': 'Order', onchange: () => { look.sort = sort.value; redraw(); } }, SORTS.map(([id, name]) => h('option', { value: id }, name)));
  const filters = h('div', { className: 'filters', role: 'group', 'aria-label': 'Show only' });
  const tall = h('div', { className: 'tall' });
  const box = h('div', { className: 'lines', tabIndex: 0, role: 'listbox', 'aria-label': 'Agents', onscroll: () => paint(), onkeydown: (event) => move(event) }, tall);
  const one = h('aside', { className: 'one', hidden: true });
  const root = h('section', { className: 'crowd' }, h('div', { className: 'head' }, h('h2', {}, 'Agents'), find, sort), filters, h('div', { className: 'both' }, box, one));
  const nodes = [];

  function choose(name, { scroll = false } = {}) {
    if (chosen !== name) { whole = null; asked = ''; }
    chosen = name;
    if (scroll && name) {
      if (!lines.some((row) => row.name === name)) { Object.assign(look, { find: '', only: null }); find.value = ''; update(); }
      const at = lines.findIndex((row) => row.name === name) * HIGH;
      if (at < box.scrollTop || at > box.scrollTop + box.clientHeight - HIGH) box.scrollTop = Math.max(0, at - box.clientHeight / 2);
    }
    redraw();
  }

  function move(event) {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (event.key === 'Escape' && chosen) { choose(null); return; }
    if (!step) return;
    event.preventDefault();
    const list = lines.filter((row) => !row.head);
    const at = list.findIndex((row) => row.name === chosen);
    const next = list[Math.max(0, Math.min(list.length - 1, at < 0 ? 0 : at + step))];
    if (next) choose(next.name, { scroll: true });
  }

  function paint() {
    const first = Math.max(0, Math.floor(box.scrollTop / HIGH) - 3);
    const many = Math.ceil((box.clientHeight || 460) / HIGH) + 6;
    tall.style.height = `${lines.length * HIGH}px`;
    const narrow = !one.hidden;
    for (let i = 0; i < many; i += 1) {
      const row = lines[first + i];
      let node = nodes[i];
      if (!node) { node = nodes[i] = h('div', { className: 'line', onclick: () => { if (node.dataset.name) choose(node.dataset.name === chosen ? null : node.dataset.name); } }); tall.append(node); }
      node.hidden = !row;
      if (!row) continue;
      node.style.transform = `translateY(${(first + i) * HIGH}px)`;
      node.dataset.name = row.name ?? '';
      node.classList.toggle('head', Boolean(row.head));
      node.setAttribute('role', row.head ? 'presentation' : 'option');
      node.setAttribute('aria-selected', String(row.name === chosen && !row.head));
      part(node, row.head ? [row.title, row.team] : [row.title, row.place, row.now, row.state, row.ms, row.tokens, row.verdict, row.found, row.error, narrow], () => (row.head ? h('strong', {}, TITLE(row)) : [
        h('span', { className: 'who' }, h('strong', {}, row.title), row.place && h('small', {}, row.place)),
        !narrow && h('span', { className: 'doing' }, doing(row)),
        h('span', { className: 'num' }, row.ms || row.state === 'working' ? time(row.ms ?? 0) : ''),
        !narrow && h('span', { className: 'num' }, row.tokens ? count(row.tokens) : ''),
        state(row.state)]));
    }
    for (const node of nodes.slice(many)) node.hidden = true;
  }

  function doing(row) {
    if (row.state === 'stuck') return `${row.now ?? 'Working'}. Nothing new for ${time(Date.now() - row.heardAt)}`;
    if (row.status === 'working') return row.now ?? 'Starting';
    if (row.status === 'done') return row.kind === 'check' ? CHECKED[row.verdict] : row.kind === 'leader' ? 'Put its team together' : `${VERDICT[row.verdict] ?? ''}. ${row.found ? plural(row.found, 'finding') : 'No findings'}`;
    if (row.status === 'waiting') return row.kind === 'leader' ? 'Starts when its team is finished' : row.tries ? 'Waits to try again' : 'Waits for a free place';
    return row.error ?? 'Did not start';
  }

  function update() {
    const { run, practice } = view();
    const now = Date.now();
    const rows = run.rows.map((row) => ({ ...row, state: run.endedAt && row.status === 'working' ? 'stopped' : statusOf(row, practice, now) }));
    lines = linesOf(rows, look, run.swarm.teams);
    const sums = Object.fromEntries(FILTERS.map((id) => [id, 0]));
    for (const row of rows) if (!look.team || row.team === look.team) sums[row.state] += 1;
    if (look.only && !sums[look.only] && !['working', 'waiting'].includes(look.only)) look.only = null;
    const team = run.swarm.teams.find((item) => item.id === look.team);
    part(filters, [sums, look.only, look.team], () => [
      h('button', { type: 'button', 'aria-pressed': String(!look.only), onclick: () => { look.only = null; redraw(); } }, `All ${Object.values(sums).reduce((a, b) => a + b, 0)}`),
      ...FILTERS.filter((id) => sums[id] || ['needs you', 'stuck', 'working'].includes(id)).map((id) => h('button', { type: 'button', disabled: !sums[id] && look.only !== id, 'aria-pressed': String(look.only === id), 'data-status': id, onclick: () => { look.only = look.only === id ? null : id; box.scrollTop = 0; redraw(); } }, `${WORD[id]} ${sums[id]}`)),
      team && h('button', { type: 'button', className: 'team', onclick: () => openTeam(null) }, `Only team ${team.id}. Show all`)]);
    return rows;
  }

  function openTeam(id) { look.team = id; box.scrollTop = 0; if (id && chosen && view().run.rows.find((row) => row.name === chosen)?.team !== id) chosen = null; redraw(); }

  function drawOne(run, rows) {
    const row = rows.find((item) => item.name === chosen);
    one.hidden = !row;
    if (!row) { part(one, null, () => null); return; }
    // Ask again only when something happened, and never twice at once.
    const key = JSON.stringify([chosen, row.agent, row.heardAt, row.status]);
    if (row.agent && asked !== key) {
      asked = key;
      const name = chosen;
      call(`agent/${name}`).then((answer) => { if (name === chosen) { whole = answer; redraw(); } }).catch(() => {});
    }
    if (one.dataset.name !== chosen) {
      one.dataset.name = chosen;
      const text = h('input', { placeholder: 'Write to this agent', 'aria-label': 'Write to this agent' });
      one.replaceChildren(h('header'), h('div', { className: 'log', tabIndex: 0, 'aria-label': 'What this agent did' }), h('form', { className: 'row', onsubmit: (event) => { event.preventDefault(); if (!text.value.trim()) return; const words = text.value; send('message', { job: view().run.id, to: one.dataset.name, text: words }).then(() => { text.value = ''; }).catch(() => {}); } }, text, h('button', {}, 'Send')));
    }
    const [top, log, form] = one.children;
    const working = row.status === 'working' && !run.endedAt;
    form.hidden = !working || run.practice; // a script does not listen
    part(top, [chosen, row.state, row.ms, row.tokens, row.model, row.tries, working], () => [
      h('div', { className: 'row' }, face(chosen, row.state === 'stuck' ? 'needs you' : row.status, 44), h('div', {}, h('h3', {}, row.title), row.place && h('small', {}, row.place)), h('button', { type: 'button', className: 'quiet shut', 'aria-label': 'Close', onclick: () => choose(null) }, '×')),
      h('p', { className: 'row' }, state(row.state), h('small', {}, [row.team ? `Team ${row.team}` : null, row.agent && (run.practice ? 'scripted, no AI' : [service(row.program), row.model].filter(Boolean).join(', ')), row.ms ? time(row.ms) : null, row.tokens ? `${count(row.tokens)} tokens` : null, row.tries > 1 ? `try ${row.tries}` : null].filter(Boolean).join(', ')),
        working && h('button', { type: 'button', className: 'danger', onclick: () => send('halt', { id: run.id, agent: row.agent }).catch(() => {}) }, 'Stop this agent'))]);
    part(log, [chosen, whole?.id, whole?.activity, whole?.result, whole?.error, row.agent], () => {
      if (!row.agent) return h('p', { className: 'muted' }, doing(row));
      if (!whole) return h('p', { className: 'muted' }, 'Loading');
      const { result } = whole;
      return [
        ...whole.activity.map((item) => h('p', { className: item.kind }, item.kind === 'text' ? rich(item.text) : item.text)),
        whole.error && h('p', { className: 'bad' }, whole.error),
        result && row.kind === 'look' && [h('p', { className: 'done' }, rich(`${VERDICT[result.verdict]}. ${result.summary}`)), ...result.findings.map((item) => h('div', { className: 'found' }, h('strong', {}, rich(item.title)), h('p', {}, rich(item.detail)), item.where && h('code', {}, item.where)))],
        result && row.kind === 'check' && h('p', { className: 'done' }, rich(`${CHECKED[result.verdict]}. ${result.reason}`)),
        result && row.kind === 'leader' && h('p', { className: 'done' }, `Made ${plural(result.findings.length, 'entry').replace('entrys', 'entries')} for the main agent.`)].flat();
    });
  }

  function draw(place, run) {
    if (!run?.rows) { if (root.isConnected) root.remove(); return; }
    if (!root.isConnected) place.append(root);
    if (owner !== run.id) { owner = run.id; chosen = null; whole = null; Object.assign(look, { find: '', only: null, team: null }); find.value = ''; box.scrollTop = 0; }
    const rows = update();
    drawOne(run, rows);
    root.classList.toggle('open', !one.hidden);
    paint();
  }

  return { draw, choose, openTeam, get chosen() { return chosen; }, get team() { return look.team; } };
}
