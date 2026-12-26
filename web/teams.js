// A megaswarm from above: each team is a tile with a cell for each agent. The colour of a cell is
// what the agent does now, and it changes only when that changes. Each agent that works has a small
// bee on its cell, which moves when the agent does something new. A leader's bee comes to its team when
// it puts the findings together. Press a team to see its agents in the hive.

import { beePicture } from './comb.js';

const SVG = 'http://www.w3.org/2000/svg';
const R = 9; // of a cell
const WIDE = R * Math.sqrt(3);
const CORNERS = Array.from({ length: 6 }, (_, i) => [Math.sin((i * Math.PI) / 3) * (R - 1), -Math.cos((i * Math.PI) / 3) * (R - 1)]);
const BEE = 34;
const LEGEND = [['waiting', 'Waits'], ['working', 'Works'], ['clear', 'Found nothing'], ['found', 'Found something'], ['stuck', 'Stuck or needs you'], ['stopped', 'Stopped']];

/** What a cell shows. */
export const cellOf = (row, state) => (row.status === 'done' ? (row.found ? 'found' : 'clear') : state === 'needs you' ? 'stuck' : state);

const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function teamsView(root, { h, part, look, crowd, stateOf, plural }) {
  const tiles = new Map();
  const wall = h('div', { className: 'wall' });
  const legend = h('p', { className: 'legend' }, LEGEND.map(([id, name]) => h('span', {}, h('i', { 'data-cell': id }), name)));
  root.append(wall, legend);
  let owner = null;

  function tile(id, cells, columns) {
    const picture = document.createElementNS(SVG, 'svg');
    const rows = Math.ceil(cells.length / columns);
    picture.setAttribute('viewBox', `0 0 ${(columns + 0.5) * WIDE} ${rows * R * 1.5 + R * 0.5}`);
    picture.setAttribute('aria-hidden', 'true');
    const marks = new Map(cells.map((cell, i) => {
      const row = Math.floor(i / columns);
      const [x, y] = [((i % columns) + 0.5 + (row % 2) / 2) * WIDE, row * R * 1.5 + R];
      const mark = document.createElementNS(SVG, 'polygon');
      mark.setAttribute('points', CORNERS.map(([a, b]) => `${(x + a).toFixed(1)},${(y + b).toFixed(1)}`).join(' '));
      mark.dataset.name = cell.name;
      mark.at = [x, y];
      mark.append(document.createElementNS(SVG, 'title'));
      picture.append(mark);
      return [cell.name, mark];
    }));
    const swarm = document.createElementNS(SVG, 'g');
    picture.append(swarm);
    const head = h('button', { type: 'button', className: 'head' });
    const node = h('div', { className: 'team' }, head, picture);
    head.addEventListener('click', () => (id ? crowd.openTeam(id) : document.getElementById('result').scrollIntoView({ block: 'center' })));
    picture.addEventListener('click', (event) => { const { name } = event.target.dataset ?? {}; if (/^bee-/.test(name)) crowd.choose(name === crowd.chosen ? null : name, { scroll: true }); else if (name) crowd.openTeam(Number(name.split('-')[1])); });
    wall.append(node);
    return { node, head, marks, swarm, bees: new Map() };
  }

  function paint(one, cells) {
    for (const cell of cells) {
      const mark = one.marks.get(cell.name);
      if (mark.dataset.cell !== cell.kind) mark.dataset.cell = cell.kind;
      if (mark.firstChild.textContent !== cell.words) mark.firstChild.textContent = cell.words;
      mark.classList.toggle('chosen', cell.name === crowd.chosen);
    }
  }

  /** One bee for each agent of the team that works now. */
  function settle(one, busy) {
    for (const [name, bee] of one.bees) if (!busy.has(name)) {
      one.bees.delete(name);
      if (calm.matches) bee.remove(); else bee.animate([{ opacity: 1 }, { opacity: 0, transform: `${bee.style.transform} translateY(-12px) scale(.8)` }], { duration: 350 }).onfinish = () => bee.remove();
    }
    for (const [name, now] of busy) {
      let bee = one.bees.get(name);
      if (!bee) {
        const [x, y] = one.marks.get(name).at;
        const turn = ((Number(name.split('-')[1]) * 47) % 60) - 30;
        bee = document.createElementNS(SVG, 'image');
        for (const [key, value] of Object.entries({ href: beePicture(look(name)), x: x - BEE / 2, y: y - BEE / 2, width: BEE, height: BEE })) bee.setAttribute(key, value);
        bee.style.transform = `rotate(${turn}deg)`;
        bee.now = now;
        one.swarm.append(bee);
        one.bees.set(name, bee);
        if (!calm.matches) bee.animate([{ opacity: 0, transform: `rotate(${turn + 40}deg) translateY(16px)` }, { opacity: 1, transform: bee.style.transform }], { duration: 450, easing: 'ease-out' });
      } else if (bee.now !== now) {
        bee.now = now; // the agent did something new
        if (!calm.matches) bee.animate([-14, 12, -8, 0].map((more) => ({ transform: `${bee.style.transform} rotate(${more}deg)` })), { duration: 500 });
      }
    }
  }
  const sitter = (name, queen = false) => h('img', { className: 'sitter', src: beePicture(look(name), { queen }), alt: '' });

  return function draw(run, queen) {
    if (owner !== run.id) { owner = run.id; wall.replaceChildren(); tiles.clear(); }
    const live = !run.endedAt;
    const groups = new Map(run.swarm.teams.map((team) => [team.id, []]));
    for (const row of run.rows) if (row.kind === 'look') groups.get(row.team).push(row);
    const columns = Math.ceil(Math.sqrt(Math.max(...[...groups.values()].map((list) => list.length)) * 1.5));
    for (const team of run.swarm.teams) {
      const rows = groups.get(team.id);
      const cells = rows.map((row) => { const state = live ? stateOf(row) : row.status === 'working' ? 'stopped' : row.status; return { name: row.name, kind: cellOf(row, state), words: `${row.title}${row.place ? `, ${row.place}` : ''}. ${row.status === 'working' ? row.now : row.status === 'done' ? (row.found ? plural(row.found, 'finding') : 'No findings') : row.error ?? 'Waits'}` }; });
      let one = tiles.get(team.id);
      if (!one) tiles.set(team.id, one = tile(team.id, cells, columns));
      paint(one, cells);
      settle(one, new Map(live ? rows.filter((row) => row.status === 'working').map((row) => [row.name, row.now]) : []));
      const done = rows.filter((row) => row.status === 'done').length;
      const stuck = cells.filter((cell) => cell.kind === 'stuck').length;
      const leads = live && team.status === 'working';
      one.node.classList.toggle('asks', stuck > 0);
      part(one.head, [team.title, done, stuck, leads, team.status], () => [h('strong', {}, `Team ${team.id}`), h('span', {}, stuck ? `${stuck} stuck` : `${done} of ${rows.length}`), h('small', {}, leads ? 'Leader joins it' : team.title), leads && sitter(`leader-${team.id}`)]);
      one.head.setAttribute('aria-label', `Open team ${team.id}, ${team.title}: ${done} of ${rows.length} finished${stuck ? `, ${stuck} stuck` : ''}`);
    }
    const ends = run.swarm.teams.map((team) => ({ name: `team-${team.id}`, kind: team.status === 'done' ? (team.found ? 'found' : 'clear') : team.status, words: `Team ${team.id}. ${team.status === 'done' ? plural(team.found ?? 0, 'finding') : 'Not finished'}` }));
    let last = tiles.get('report');
    if (!last) tiles.set('report', last = tile(null, ends, columns));
    paint(last, ends);
    const ready = ends.filter((item) => ['found', 'clear'].includes(item.kind)).length;
    const checks = run.rows.filter((row) => row.kind === 'check');
    part(last.head, [ready, queen, run.report?.findings.length, run.phase, checks.length], () => [h('strong', {}, 'Report'), h('span', {}, run.report ? '' : `${ready} of ${ends.length}`), h('small', {}, run.phase === 'merging' ? 'Joins the teams' : run.phase === 'checking' ? 'Gets a second look' : run.report ? `${plural(run.report.findings.length, 'finding')} below` : 'Waits for teams'), sitter('lead', true)]);
  };
}
