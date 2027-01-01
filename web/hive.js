// The hive: a picture of the project and the job. The project is an upright comb, and each
// worker's branch is a comb of its own. A cell is a file. A bee is at a cell when its agent
// is at that file. Each movement comes from something that the server reported, and
// everything in the picture can also be read: press it, or see the cards below.

import { Hive } from './comb.js';
// bees.js draws the same in depth. It is loaded only when it is used.

const WORDS = {
  capped: 'In your project', filled: 'Changed', planned: 'In the plan, not started', read: 'Opened, not changed', work: 'An agent is here now', gone: 'Deleted', moved: 'Moved to the result', bad: 'Not finished', empty: '',
};
const MAIN = 'main';
const RESULT = 'result';
const SWARM = 'swarm';
const SMALL = 150; // the narrowest comb, in pixels
const base = (name) => name.replace(/\/$/, '').split('/').at(-1);

/** What the hive shows: combs with their cells, and bees with their places. */
export function hiveOf(view, run, { look, shown, leadStatus, workers, team, stateOf }) {
  const bees = [];
  const lead = { id: 'lead', coat: look('lead'), queen: true, comb: MAIN, cell: null, doing: 'rest', status: leadStatus, spot: [0.5, 0.72] };
  bees.push(lead);
  const project = view.cells;
  const tree = (project?.cells ?? []).map(({ name, files }) => ({ key: name, state: 'capped', files }));
  const main = { id: MAIN, title: view.practice ? 'bookshelf' : view.project?.split('/').at(-1) ?? 'Your project', sub: run?.target ?? view.branch, cells: tree, more: project?.more ?? 0, weight: 1.15 };
  const combs = [main];
  const rest = (i) => [0.5 + (i % 2 ? 1 : -1) * ((run ? 0.33 : 0.2) + Math.floor(i / 2) * 0.13), run ? 0.84 : 0.72]; // on both sides of the queen
  if (!run) {
    lead.spot = [0.5, 0.52];
    for (let i = 0; i < workers; i += 1) bees.push({ id: `worker-${i + 1}`, coat: look(`worker-${i + 1}`), comb: MAIN, cell: null, doing: 'rest', status: 'idle', spot: [...rest(i), i % 2 ? 0.25 : -0.25] });
    return { combs, bees };
  }

  const live = !run.endedAt;
  /** The cell of a file in the project's comb: the file itself, or the folder that holds it. */
  const cellFor = (file) => (file ? tree.find((cell) => cell.key === file || (cell.key.endsWith('/') && file.startsWith(cell.key)))?.key ?? null : null);

  if (run.rows) {
    // One team of a megaswarm. teams.js shows all teams together.
    const { id, title, status } = run.swarm.teams.find((item) => item.id === team);
    const rows = run.rows.filter((row) => row.team === id && row.kind === 'look');
    const cells = rows.map((row) => ({ key: row.name, title: row.place ? `${row.title}, ${row.place}` : row.title, colour: look(row.name).eyes, state: { waiting: 'planned', working: 'work', done: 'filled', stopped: 'bad' }[row.status], asks: live && ['needs you', 'stuck'].includes(stateOf(row)) }));
    combs.splice(0, 1, { id: `team-${id}`, title: `Team ${id}, ${title}`, sub: `${rows.filter((row) => row.status === 'done').length} of ${rows.length}`, cells, apart: true, weight: 1 });
    bees.length = 0;
    if (live && status === 'working') bees.push({ id: `leader-${id}`, coat: look(`leader-${id}`), comb: `team-${id}`, cell: null, doing: 'think', status: 'working', spot: [0.12, 0.66] });
    for (const row of rows) if (live && row.status === 'working') bees.push({ id: row.name, coat: look(row.name), comb: `team-${id}`, cell: row.name, doing: 'work', status: stateOf(row) === 'stuck' ? 'needs you' : 'working', spot: [0.5, 0.9] });
    return { combs, bees };
  }

  if (run.kind === 'swarm') {
    const seats = run.swarm.seats ?? run.swarm.angles.map((angle, i) => ({ id: i + 1, title: angle.title }));
    const cells = seats.map(({ id, title }) => {
      const agent = run.agents.find((item) => item.name === `bee-${id}`);
      const found = agent?.result?.findings.length;
      return { key: String(id), title, by: `bee-${id}`, colour: look(`bee-${id}`).eyes, state: !agent ? 'planned' : agent.status === 'working' ? 'work' : agent.result ? 'filled' : 'bad', words: found === undefined ? null : `${found} finding${found === 1 ? '' : 's'}` };
    });
    combs.splice(0, 1, { id: SWARM, title: run.swarm.subject.name.replace(/^the /, 'The '), sub: `${seats.length} separate reviews`, cells, apart: true, weight: 1 });
    Object.assign(lead, { comb: SWARM, doing: live && run.phase === 'merging' ? 'think' : 'rest', spot: [0.12, 0.66] });
    // A second look goes to the cell of the agent that found it first.
    for (const agent of run.agents) if (live && agent.role === 'check' && agent.status === 'working' && bees.length < 8) bees.push({ id: agent.name, coat: look(agent.name), comb: SWARM, cell: run.report?.findings.find((item) => `check-${item.id}` === agent.name)?.by[0]?.split('-')[1] ?? null, doing: 'work', status: 'working', spot: [0.5, 0.9] });
    for (const agent of run.agents) if (agent.role === 'look' && bees.length < 32) bees.push({ id: agent.name, coat: look(agent.name), comb: SWARM, cell: agent.name.split('-')[1], doing: agent.status === 'working' ? 'work' : 'rest', status: agent.status, spot: [0.5, 0.9] });
    return { combs, bees };
  }

  const tasks = run.plan?.tasks ?? run.asks.find((ask) => ask.kind === 'plan')?.plan.tasks ?? [];
  const agreed = Boolean(run.plan);
  const runs = run.agents.filter((agent) => agent.name === 'lead');
  const now = runs.at(-1);
  const active = live && now?.status === 'working';
  const moved = new Set(run.joined ?? []);
  const over = ['accepted', 'partly', 'kept'].includes(run.phase);

  tasks.forEach((task, i) => {
    const name = `worker-${task.id}`;
    const agent = run.agents.findLast((item) => item.name === name);
    const working = live && agent && ['working', 'needs you'].includes(agent.status);
    const files = new Map();
    for (const file of task.files ?? []) files.set(file, 'planned');
    for (const file of agent?.seen ?? []) files.set(file, 'read');
    for (const { file, gone } of agent?.files ?? []) files.set(file, gone ? 'gone' : 'filled');
    const colour = look(name).eyes;
    const cells = [...files].map(([file, state]) => ({
      key: file, by: name, colour,
      state: moved.has(task.id) && ['filled', 'gone'].includes(state) ? 'moved' : working && agent.at === file && state !== 'filled' ? 'work' : agent && !working && state === 'planned' ? 'empty' : state,
      asks: agent?.status === 'needs you' && agent.at === file,
    }));
    combs.push({ id: name, title: task.title.replaceAll('`', ''), sub: agent ? shown(name) : agreed ? `Waits for ${task.after?.length ? task.after.map((n) => shown(`worker-${n}`)).join(' and ') : 'a free place'}` : 'In the plan', cells, weight: 1, wanted: agent?.status === 'needs you', failed: task.status === 'failed' });
    // A worker lives on its own branch once it has started. Before that it waits on the project's comb.
    bees.push({ id: name, coat: look(name), comb: agent ? name : MAIN, cell: working ? agent.at : null, doing: agent?.status === 'working' ? (agent.at ? 'work' : 'think') : 'rest', status: agent?.status ?? 'waiting', spot: agent ? [0.5, 0.8] : [...rest(i), 0] });
  });

  if (agreed) {
    const files = new Map();
    for (const task of tasks) if (moved.has(task.id)) for (const { file, gone } of run.agents.findLast((item) => item.name === `worker-${task.id}`)?.files ?? []) files.set(file, { state: gone ? 'gone' : 'filled', by: `worker-${task.id}` });
    if (run.changes?.length) {
      const names = new Set(run.changes.map((change) => change.file));
      for (const file of files.keys()) if (!names.has(file)) files.delete(file);
      for (const change of run.changes) files.set(change.file, { ...files.get(change.file), state: files.get(change.file)?.state ?? 'filled', added: change.added, removed: change.removed });
    }
    const conflict = active && now.role === 'review' && run.phase === 'building';
    combs.push({ id: RESULT, title: 'Result', sub: ['accepted', 'partly'].includes(run.phase) ? run.loose ? 'In your files' : `On ${run.target ?? 'your branch'}` : run.phase === 'kept' ? 'Kept as a branch' : run.tests ? (run.tests.passed ? 'Tests pass' : 'Tests fail') : run.phase === 'testing' ? 'Tests run' : 'All branches together', weight: 1, wanted: live && run.phase === 'your review',
      cells: [...files].map(([file, item]) => ({ key: file, ...item, state: over && item.state === 'filled' ? 'capped' : item.state, asks: conflict && now.at === file })) });
    if (!live || conflict || !['building'].includes(run.phase)) lead.comb = RESULT;
  }
  Object.assign(lead, { doing: active ? 'think' : 'rest', spot: lead.comb === RESULT ? [0.5, 0.8] : [0.5, 0.72] });
  if (active && now.at) {
    const cell = lead.comb === RESULT ? combs.at(-1).cells.find((item) => item.key === now.at)?.key : cellFor(now.at);
    if (cell) Object.assign(lead, { cell, doing: 'work' });
  }
  return { combs, bees };
}

/** Put the combs next to each other, in as many rows as they need. */
function arrange(combs, width, height) {
  const TOP = 50;
  const GAP = 26;
  const edge = 20;
  const boxes = [];
  const put = (list, x, y, w, h) => {
    const room = w - GAP * (list.length - 1);
    const all = list.reduce((sum, comb) => sum + comb.weight, 0);
    let at = x;
    for (const comb of list) { const mine = (room * comb.weight) / all; boxes.push({ ...comb, x: at, y: y + TOP, w: mine, h: h - TOP - 12 }); at += mine + GAP; }
  };
  const full = width - edge * 2;
  if (combs.length === 1) { const w = Math.min(full, 760); put(combs, (width - w) / 2, 0, w, height); return boxes; }
  const middle = combs.filter((comb) => ![MAIN, RESULT].includes(comb.id));
  const ends = combs.filter((comb) => [MAIN, RESULT].includes(comb.id));
  const across = Math.max(1, Math.floor((full + GAP) / (SMALL + GAP)));
  if (combs.length <= across && combs.length <= 5) { put(combs, edge, 0, full, height); return boxes; }
  const inRow = Math.min(across, middle.length <= 4 ? 4 : Math.ceil(middle.length / 2));
  const rows = [];
  for (let i = 0; i < middle.length; i += inRow) rows.push(middle.slice(i, i + inRow));
  if (ends.length) rows.unshift(ends);
  rows.forEach((row, i) => put(row, edge, (height / rows.length) * i, full, height / rows.length));
  return boxes;
}

const rowsFor = (combs, width) => {
  if (combs.length <= 5 && width - 14 >= combs.length * (SMALL + 26)) return 1;
  const across = Math.max(1, Math.floor((width - 14) / (SMALL + 26)));
  const middle = combs.filter((comb) => ![MAIN, RESULT].includes(comb.id)).length;
  return 1 + Math.ceil(middle / Math.min(across, middle <= 4 ? 4 : Math.ceil(middle / 2)));
};

/** Make the hive in `root`. `tools` are the small helpers of the page. */
export function makeHive(root, tools) {
  const { h, part, face, state, named, calm } = tools;
  let canvas = h('canvas', { 'aria-hidden': 'true' });
  const words = h('div', { className: 'words' });
  const peek = h('div', { className: 'peek', hidden: true, role: 'dialog', 'aria-label': 'Details' });
  root.append(canvas, words, peek);
  const tags = new Map();
  let scene = { combs: [], bees: [] };
  let boxes = [];
  let known = null; // what was already told, so that each event moves a bee once
  let looking = null; // what the person pressed

  let stage = null;
  let again = null; // draws the last state, when the drawing is ready
  const moved = () => {
    if (!stage) return;
    const names = [];
    for (const bee of scene.bees) {
      const tag = tags.get(bee.id);
      const box = stage.beeBox(bee.id);
      if (!tag || !box) continue;
      tag.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px)`;
      // A name stays in its own row of combs, so it covers no title below it and is not cut off.
      const row = root.clientHeight / (Number(root.style.getPropertyValue('--rows')) || 1);
      const below = (Math.floor(box.y / row) + 1) * row - box.y;
      const span = tag.lastChild;
      if (tag.text !== span.textContent) { tag.text = span.textContent; tag.wide = 0; }
      const shows = !tag.classList.contains('small') || bee.status === 'needs you';
      if (shows) tag.wide ||= span.offsetWidth;
      names.push({ span, shows, first: bee.status === 'needs you' ? 0 : bee.queen ? 1 : 2, x: box.x, y: box.y, wide: tag.wide, low: below - 24, top: Math.min((box.r ?? 24) * (bee.queen ? 1.5 : 1.15), below - 24) });
    }
    // A name never covers another one: it goes up or down by a line until it is free.
    const placed = [];
    for (const name of names.sort((a, b) => a.first - b.first)) {
      const free = (top) => placed.every((other) => Math.abs(other.x - name.x) >= (other.wide + name.wide) / 2 + 2 || Math.abs(other.at - name.y - top) >= 22);
      const top = name.shows ? [0, 23, -23, 46, -46, -69].map((by) => name.top + by).find((at) => at <= name.low && free(at)) ?? name.top : name.top;
      if (name.shows) placed.push({ x: name.x, wide: name.wide, at: name.y + top });
      name.span.style.top = `${Math.round(top)}px`;
    }
  };
  const painted = () => { root.classList.add('painted'); moved(); }; // until then the canvas is black and the names have no place
  const flat = () => {
    root.classList.remove('painted');
    stage?.destroy?.();
    const fresh = h('canvas', { 'aria-hidden': 'true' }); // a canvas cannot change from one kind of drawing to the other
    canvas.replaceWith(fresh);
    canvas = fresh;
    stage = new Hive(canvas, { calm, moved: painted });
    listen();
    known = null;
    again?.();
  };
  const begin = async () => {
    try {
      if (tools.flat()) throw new Error('The person chose the flat bees.');
      const { DeepHive } = await import('./bees.js');
      stage = await DeepHive.open(canvas, { calm, moved: painted, slow: () => { tools.wasSlow(); flat(); } });
      listen();
      again?.();
    } catch (error) { console.info(`The hive is drawn flat. ${error.message}`); flat(); }
  };

  const open = (what, near) => {
    const { crowd } = tools;
    if (tools.run()?.rows && what) {
      // In a megaswarm the list has everything, and the hive and the list always have the same agent.
      if (what.bee ?? what.cell) crowd.choose(what.bee ?? what.cell, { scroll: true }); else crowd.openTeam(null);
      return;
    }
    looking = what && JSON.stringify(what) !== JSON.stringify(looking) ? what : null;
    paintPeek();
    if (!looking || !near) return;
    peek.querySelector('.shut')?.focus({ preventScroll: true });
    peek.style.left = `${Math.max(10, Math.min(near.x + 18, root.clientWidth - peek.offsetWidth - 10))}px`;
    peek.style.top = `${Math.max(8, Math.min(near.y - 24, root.clientHeight - peek.offsetHeight - 8))}px`;
  };
  const close = () => { const { back } = looking ?? {}; looking = null; paintPeek(); if (back) [...tags.values()].find((tag) => tag.dataset.id === back)?.focus(); };

  function paintPeek() {
    peek.hidden = !looking;
    if (!looking) return;
    const shut = h('button', { type: 'button', className: 'quiet shut', 'aria-label': 'Close', onclick: close }, '×');
    const comb = scene.combs.find((item) => item.id === looking.comb);
    if (looking.bee) {
      const bee = scene.bees.find((item) => item.id === looking.bee);
      const agent = tools.run()?.agents.findLast((item) => item.name === looking.bee);
      if (!bee) { close(); return; }
      part(peek, [looking, bee.status, agent?.now, agent?.activity.length, agent?.at], () => [shut,
        h('div', { className: 'row' }, face(bee.id, bee.status, 44), h('div', {}, h('h3', {}, tools.shown(bee.id)), state(bee.status))),
        agent?.task && h('p', {}, agent.task), agent?.now && h('p', { className: 'muted' }, named(agent.now)),
        agent?.activity.length ? h('ul', { className: 'past' }, agent.activity.slice(-4).map((item) => h('li', {}, named(item.text)))) : null,
        agent && h('button', { type: 'button', onclick: () => { close(); tools.openAgent(bee.id); } }, 'See everything it did')]);
      return;
    }
    if (!comb) { close(); return; }
    const cell = looking.cell && comb.cells.find((item) => item.key === looking.cell);
    const line = (item) => [item.title ?? item.key, [item.words ?? WORDS[item.state], item.files > 1 && `${item.files} files`, item.added !== undefined && `+${item.added} -${item.removed}`].filter(Boolean).join(', ')];
    if (cell) {
      const [name, text] = line(cell);
      part(peek, [looking, cell], () => [shut, h('h3', {}, cell.title ?? h('code', {}, name)), h('p', { className: 'muted' }, text), cell.by && h('p', {}, `By ${tools.shown(cell.by)}`),
        comb.id === RESULT && tools.canShow() ? h('button', { type: 'button', onclick: () => { close(); tools.openFile(cell.key); } }, 'See the change') : cell.by && h('button', { type: 'button', onclick: () => { close(); tools.openAgent(cell.by); } }, `See what ${tools.shown(cell.by)} did`)]);
      return;
    }
    part(peek, [looking, comb.cells, comb.title, comb.sub], () => [shut, h('h3', {}, comb.title), h('p', { className: 'muted' }, comb.sub ?? ''),
      comb.cells.length ? h('ul', { className: 'cells' }, comb.cells.map((item) => { const [name, text] = line(item); return h('li', {}, item.title ? h('span', {}, name) : h('code', {}, name), h('small', {}, text)); })) : h('p', {}, 'No files yet.'),
      comb.more ? h('p', { className: 'muted' }, `and ${comb.more} more`) : null]);
  }

  const point = (event) => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  const over = h('span', { className: 'over', hidden: true });
  const ring = h('span', { className: 'ring', hidden: true }); // round the cell of the chosen agent
  root.append(over, ring);
  function listen() {
    canvas.addEventListener('pointermove', (event) => {
      const at = point(event);
      const hit = stage.hit(at.x, at.y);
      const cell = hit && scene.combs.find((comb) => comb.id === hit.comb)?.cells.find((item) => item.key === hit.cell);
      canvas.style.cursor = cell ? 'pointer' : '';
      over.hidden = !cell;
      if (!cell) return;
      over.textContent = cell.title ?? base(cell.key) + (cell.key.endsWith('/') ? '/' : '');
      over.style.transform = `translate(${Math.min(at.x + 12, root.clientWidth - over.offsetWidth - 6)}px, ${Math.max(4, at.y - 34)}px)`;
    });
    canvas.addEventListener('pointerleave', () => { over.hidden = true; });
    canvas.addEventListener('click', (event) => { const at = point(event); const hit = stage.hit(at.x, at.y); over.hidden = true; if (hit) open(hit, at); else close(); });
  }
  const onkey = (event) => { if (event.key === 'Escape' && looking) close(); };
  const onpress = (event) => { if (looking && !root.contains(event.target)) { looking = null; paintPeek(); } };
  addEventListener('keydown', onkey);
  addEventListener('pointerdown', onpress);

  function show(view, run, more) {
    again = () => show(view, run, more);
    if (!stage) return;
    const { crowd } = tools;
    scene = hiveOf(view, run, { ...more, team: run?.rows ? crowd.team : null, stateOf: tools.stateOf });
    const width = root.clientWidth;
    if (!width) return;
    const rows = rowsFor(scene.combs, width);
    root.style.setProperty('--rows', rows);
    stage.size(width, root.clientHeight);
    boxes = arrange(scene.combs, width, root.clientHeight);

    // Things that happened since the last time. A page that opens in the middle of a job does not play them again.
    const id = run?.id ?? null;
    const messages = run?.messages.length ?? 0;
    const joined = run?.joined ?? [];
    const results = run?.kind === 'swarm' ? run.agents.filter((agent) => agent.role === 'look' && agent.result).map((agent) => agent.name) : [];
    if (known?.id === id && run) {
      for (const message of run.messages.slice(known.messages)) stage.dance(message.from, message.to === 'all' ? run.plan?.tasks.map((task) => `worker-${task.id}`).find((name) => name !== message.from) : message.to === 'lead' ? MAIN : message.to);
      for (const task of joined.slice(known.joined)) stage.carry(`worker-${task}`, `worker-${task}`, RESULT);
      for (const name of results.slice(known.results)) stage.dance(name, null, 4);
    }
    stage.setCombs(boxes);
    stage.setBees(scene.bees);
    // The person decides now, or the job is over: the picture must not be behind.
    if (run && (run.endedAt || run.asks.some((ask) => ask.kind === 'review'))) stage.settle();
    const picked = run?.rows && scene.combs.map((comb) => stage.cellBox(comb.id, crowd.chosen)).find(Boolean);
    ring.hidden = !picked;
    if (picked) { ring.style.transform = `translate(${picked.x}px, ${picked.y}px)`; ring.style.width = ring.style.height = `${picked.r * 2}px`; }
    known = { id, messages, joined: joined.length, results: results.length };

    part(words, [boxes.map(({ id: key, title, sub, x, y, w, wanted, failed, cells, more: extra }) => [key, title, sub, x, y, w, wanted, failed, cells.length, extra])], () => boxes.map((comb) => {
      const node = h('button', { type: 'button', className: `plate${comb.wanted ? ' asks' : ''}${comb.failed ? ' failed' : ''}`, title: comb.title, onclick: () => open({ comb: comb.id }, { x: comb.x, y: comb.y + 24 }) }, h('strong', {}, comb.title), h('small', {}, comb.sub ?? ''));
      Object.assign(node.style, { left: `${comb.x - 6}px`, top: `${comb.y - 50}px`, width: `${comb.w + 12}px` });
      return node;
    }));

    const many = scene.bees.length > 9;
    for (const [key, tag] of tags) if (!scene.bees.some((bee) => bee.id === key)) { tag.remove(); tags.delete(key); }
    for (const bee of scene.bees) {
      let tag = tags.get(bee.id);
      if (!tag) {
        tag = h('button', { type: 'button', className: 'tag', 'data-id': bee.id, onclick: () => open({ bee: bee.id, back: bee.id }, stage.beeBox(bee.id)) }, h('i'), h('span'));
        tags.set(bee.id, tag);
        root.append(tag);
      }
      tag.dataset.status = bee.status;
      tag.classList.toggle('small', many && !bee.queen);
      tag.lastChild.textContent = tools.shown(bee.id);
      tag.setAttribute('aria-label', `${tools.shown(bee.id)}, ${tools.stateWord(bee.status)}`);
    }
    moved();
    paintPeek();
  }

  begin();
  return {
    show,
    states: () => [...new Set(scene.combs.flatMap((comb) => comb.cells.map((cell) => cell.state)))],
    kind: () => (stage instanceof Hive ? 'flat' : 'deep'),
    remove: () => { stage?.destroy?.(); removeEventListener('keydown', onkey); removeEventListener('pointerdown', onpress); root.replaceChildren(); root.classList.remove('painted'); },
  };
}
