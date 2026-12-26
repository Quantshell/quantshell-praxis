// Draws the hive in depth, with the bees of art/bees/3d. It has the same calls as the flat
// drawing in comb.js, so hive.js does not know which one it uses.

import { colours } from './colours.js';
import { hive, middle } from './3d/hive.js';

const SLOW = 90; // milliseconds for one picture
const STALLED = 600; // longer means that the browser holds the page back, not that drawing is slow
/** How a cell looks in each state: how full, how closed and how much light. */
const LOOK = {
  empty: [0, 0, 0], planned: [0, 0, 0.38], read: [0, 0, 0.2], work: [0.3, 0, 0.6], filled: [1, 0, 0.1], capped: [1, 1, 0], gone: [0, 0, 0.12], moved: [0, 0, 0.12], bad: [0, 0, 0.5],
};
const COLOUR = { capped: 'capped', planned: 'planned', read: 'seen', moved: 'seen', gone: 'seen', bad: 'bad' };

const three = (name) => colours()(name).split(' ').map(Number);

/** The light that the 3D drawing needs to show exactly this colour behind the comb. It undoes film() in 3d/hive.js. */
const lightOf = (hex) => [1, 3, 5].map((at) => {
  const want = (parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2;
  let [low, high] = [0, 40];
  for (let i = 0; i < 40; i += 1) { const x = (low + high) / 2 * 1.05; if ((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14) < want) low = (low + high) / 2; else high = (low + high) / 2; }
  return low;
});
// How a bee sits while it waits.
const POSE = { done: 'finished', 'needs you': 'waiting', failed: 'stuck', stopped: 'stuck' };

export class DeepHive {
  static async open(canvas, options) {
    const world = await hive(canvas, { sky: colours()('sky') ? three('sky') : lightOf(colours()('bg')), wax: three('wax'), edge: colours()('rim') ? three('rim') : null, call: colours()('call') ? three('call') : lightOf(colours()('asks')).map((x) => x / 1.55), map: 1536, calm: options.calm?.() ?? false });
    return new DeepHive(canvas, world, options);
  }

  constructor(canvas, world, { calm = () => false, moved = () => {}, slow = () => {} }) {
    Object.assign(this, { canvas, world, calm, moved, slow, combs: new Map(), bees: new Map(), loads: [], last: null, time: 0, late: 0 });
    Object.assign(world.look, { turn: 0, lift: 0 }); // straight on, so that a pixel and a cell always agree
    this.frame = (now) => {
      this.asked = 0;
      if (document.hidden || !canvas.offsetParent) { this.last = null; return; } // nobody sees it; the next change starts it again
      const gap = now - (this.last ?? now);
      // While all bees wait, a few pictures each second are enough.
      if (this.last !== null && !this.busy && gap < 60) { this.ask(); return; }
      this.last = now;
      // Several slow pictures one after the other mean that this computer needs the flat drawing.
      this.late = gap > SLOW && gap < STALLED ? this.late + 1 : Math.max(0, this.late - 0.5);
      if (this.late > 25) { this.slow(); return; }
      this.step(Math.min(1000, gap));
      if (!this.calm()) this.ask(); else this.last = null;
    };
    document.addEventListener('visibilitychange', () => this.ask());
  }

  ask() { if (!this.asked && !this.gone && !document.hidden) this.asked = requestAnimationFrame(this.frame); }
  destroy() { this.gone = true; cancelAnimationFrame(this.asked); this.world.destroy(); }
  size(width, height) { Object.assign(this, { width, height }); this.ask(); }

  /** The cells of a comb that fills a box, from the middle outwards. */
  places({ w, h, apart }, unit) {
    const list = [];
    const rows = Math.ceil(h / unit);
    const columns = Math.ceil(w / unit);
    for (let row = -rows; row <= rows; row += 1) {
      for (let col = -columns; col <= columns; col += 1) {
        const [x, y] = middle(col, row).map((value) => value * unit);
        if (Math.abs(x) > w / 2 - unit * 0.3 || Math.abs(y) > h / 2 - unit * 0.5) continue;
        // Only a cell that is well inside holds something, so that its bee is on the comb too.
        const holds = Math.abs(x) < w / 2 - unit * 0.48 && y < h / 2 - unit * (apart ? 1.4 : 0.5) && y > unit * (apart ? 1.9 : 0.5) - h / 2 && (!apart || (row % 2 === 0 && (col + (row / 2) % 2) % 2 === 0));
        list.push({ col, row, x, y, holds, far: Math.hypot(x / w, (y - h * 0.06) / h) + (row + 50) * 1e-5 + (col + 50) * 1e-6 });
      }
    }
    return list.sort((a, b) => b.holds - a.holds || a.far - b.far);
  }

  setCombs(list) {
    const { world } = this;
    // All cells have one size: the largest that gives each comb enough room.
    const low = Math.min(...list.map((comb) => comb.h));
    let rows = 3;
    while (low / ((rows - 1) * 0.866 + 1.1) > 52) rows += 2;
    let unit = low / ((rows - 1) * 0.866 + 1.1); // full rows from top to bottom
    const enough = (comb) => this.places(comb, unit).filter((place) => place.holds).length >= Math.min(60, comb.apart ? comb.cells.length : Math.max(12, comb.cells.length * 1.35));
    while (unit > 17 && !list.every(enough)) unit -= 1;
    const resized = this.unit !== unit;
    this.unit = unit;
    world.look.high = this.height / unit;
    world.look.to = [this.width / 2 / unit, -this.height / 2 / unit, 0];

    for (const next of list) {
      let comb = this.combs.get(next.id);
      const fresh = !comb;
      if (fresh) this.combs.set(next.id, comb = { id: next.id, cells: new Map() });
      const { x, y, w, h, apart } = next;
      if (fresh || resized || comb.x !== x || comb.y !== y || comb.w !== w || comb.h !== h) {
        Object.assign(comb, { x, y, w, h, apart });
        world.comb(next.id, [(x + w / 2) / unit, -(y + h / 2) / unit]);
        comb.places = this.places(comb, unit);
        comb.holds = comb.places.filter((place) => place.holds).length;
        const there = new Set(comb.places.map(({ col, row }) => `${col},${row}`));
        for (const cell of [...world.cells.values()]) if (cell.comb === next.id) { if (there.has(`${cell.col},${cell.row}`)) Object.assign(cell, { fill: 0, cap: 0, glow: 0 }); else world.remove(cell); }
        for (const { col, row } of comb.places) world.cell(col, row, {}, next.id);
        let place = 0;
        for (const cell of comb.cells.values()) { cell.place = place; place += 1; cell.drawn = false; }
      }
      const keys = new Set(next.cells.map((cell) => cell.key));
      for (const [key, cell] of comb.cells) if (!keys.has(key)) { this.paint(comb, cell, [0, 0, 0]); comb.cells.delete(key); }
      const taken = new Set([...comb.cells.values()].map((cell) => cell.place));
      for (const item of next.cells) {
        let cell = comb.cells.get(item.key);
        if (!cell) {
          let place = 0;
          while (taken.has(place)) place += 1;
          taken.add(place);
          comb.cells.set(item.key, cell = { key: item.key, place, now: fresh || this.calm() ? null : [0, 0, 0], held: this.loads.some((load) => load.to === next.id && load.id === item.by) ? item.by : null });
        }
        Object.assign(cell, { state: item.state, asks: item.asks, colour: item.asks || COLOUR[item.state] || !item.colour ? colours()(item.asks ? 'asks' : COLOUR[item.state] ?? 'work') : item.colour, drawn: false });
      }
    }
    for (const id of [...this.combs.keys()]) {
      if (list.some((comb) => comb.id === id)) continue;
      this.combs.delete(id);
      this.away = [...(this.away ?? []), id]; // it goes after the bees have left it
    }
    this.ask();
  }

  paint(comb, cell, [fill, cap, glow]) {
    const place = comb.places[cell.place];
    if (place) this.world.cell(place.col, place.row, { fill, cap, glow, asks: Boolean(cell.asks), colour: cell.colour ?? '#ffffff' }, comb.id);
  }

  setBees(list) {
    const ids = new Set(list.map((bee) => bee.id));
    for (const [id, bee] of this.bees) if (!ids.has(id)) { this.world.remove(bee.body); this.bees.delete(id); }
    for (const next of list) {
      const comb = this.combs.get(next.comb) ?? this.combs.values().next().value;
      if (!comb) continue;
      const mates = list.filter((bee) => next.cell && bee.comb === next.comb && bee.cell === next.cell);
      const place = comb.places[comb.cells.get(next.cell)?.place];
      const turn = mates.findIndex((bee) => bee.id === next.id);
      const at = [((next.spot?.[0] ?? 0.5) - 0.5) * (comb.w / this.unit), (0.5 - (next.spot?.[1] ?? 0.8)) * (comb.h / this.unit)];
      const inside = Boolean(place) && next.doing === 'work' && turn === 0;
      const goal = place ? { cell: [place.col, place.row], comb: comb.id, ...(inside ? { inside } : { side: 1 + turn % 6 }) } : { at, comb: comb.id, facing: 90 - ((next.spot?.[2] ?? 0) * 180) / Math.PI };
      let bee = this.bees.get(next.id);
      const key = JSON.stringify([goal, this.unit]);
      const isNew = !bee;
      if (isNew) {
        const body = this.world.bee({ name: next.id, coat: next.coat, queen: next.queen, comb: comb.id, cell: [0, 0], facing: 90, size: next.queen ? 1.45 : 1.2 });
        this.bees.set(next.id, bee = { body });
      }
      // Its comb is no longer on the page, so there is no way to walk or fly from it.
      const lost = !isNew && !this.combs.has(bee.body.comb);
      if (isNew || lost || (bee.key !== key && this.calm())) {
        // At once, with no way in between. Beside a cell means just below it.
        const below = place && [place.x / this.unit, place.y / this.unit - 0.85];
        bee.body.place(inside ? goal : { at: below ?? at, comb: comb.id, facing: goal.facing ?? 90 });
      }
      if (lost) bee.body.stop();
      if ((lost || bee.key !== key) && !this.calm()) bee.body.go({ ...goal, within: 1.2, after: this.loads.some((load) => load.id === next.id) || Boolean(bee.dances) });
      bee.key = key;
      bee.body.coat = next.coat;
      bee.body.doing = next.doing === 'work' ? 'work' : 'rest';
      bee.body.show = POSE[next.status] ?? null;
    }
    for (const id of this.away ?? []) if (this.world.combs.has(id)) this.world.remove(id);
    this.away = null;
    this.haul();
    this.ask();
  }

  dance(id, toward) {
    const bee = this.bees.get(id);
    const [from, to] = [this.combs.get(bee?.body.comb), this.combs.get(toward)];
    if (!bee || this.calm()) return;
    const angle = from && to && from !== to ? (Math.atan2(to.x + to.w / 2 - from.x - from.w / 2, from.y - to.y) * 180) / Math.PI : 0;
    if (bee.body.in) bee.body.do('leave');
    bee.dances = (bee.dances ?? 0) + 1;
    bee.body.do('dance', { angle, runs: 3 }).then(() => { bee.dances -= 1; bee.key = null; });
  }

  carry(id, from, to) { if (this.bees.has(id) && !this.calm()) this.loads.push({ id, from, to, since: performance.now() }); }

  /** Start the flights whose cells are on the page now. */
  haul() {
    for (const load of this.loads) {
      if (load.started) continue;
      const bee = this.bees.get(load.id);
      const [from, to] = [this.combs.get(load.from), this.combs.get(load.to)];
      const take = from && [...from.cells.values()].find((cell) => cell.state === 'moved');
      const give = to && [...to.cells.values()].find((cell) => cell.held === load.id);
      const spot = (comb, cell) => ({ comb: comb.id, cell: [comb.places[cell.place].col, comb.places[cell.place].row] });
      load.started = true;
      const over = () => { this.loads = this.loads.filter((item) => item !== load); if (bee) bee.key = null; this.ask(); };
      if (!bee || !take || !give) { over(); continue; }
      bee.body.do('carry', { from: spot(from, take), to: spot(to, give), hurry: 2, ongive: over }).then(over);
      bee.key = null;
    }
  }

  settle() {
    for (const load of this.loads) this.bees.get(load.id)?.body.stop();
    this.loads = [];
    this.ask();
  }

  step(ms) {
    if (!this.width) return;
    let rest = ms / 1000;
    this.time += rest;
    let changing = false;
    for (const comb of this.combs.values()) {
      for (const cell of comb.cells.values()) {
        if (cell.held && !this.loads.some((load) => load.id === cell.held && performance.now() - load.since < 6000)) cell.held = null;
        const want = cell.held ? [0, 0, 0.12] : cell.asks ? [LOOK[cell.state][0], 0, 0.7] : LOOK[cell.state] ?? LOOK.empty;
        const speed = this.calm() || !cell.now ? 1 : 1 - Math.exp(-rest * 5);
        const next = want.map((value, i) => { const was = cell.now?.[i] ?? 0; return Math.abs(value - was) < 0.004 ? value : was + (value - was) * speed; });
        if (cell.drawn && next.every((value, i) => value === cell.now[i])) continue;
        cell.now = next;
        cell.drawn = true;
        changing ||= next.some((value, i) => value !== want[i]);
        this.paint(comb, cell, next);
      }
    }
    if (!this.calm()) for (; rest > 0; rest -= 0.05) this.world.step(Math.min(0.05, rest));
    this.busy = changing || [...this.bees.values()].some(({ body }) => !body.still);
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.world.draw(Math.round(this.width * dpr), Math.round(this.height * dpr));
    this.moved();
  }

  beeBox(id) {
    const bee = this.bees.get(id);
    if (!bee || !this.drawnOnce()) return null;
    const { x, y, w, h } = this.world.box(bee.body);
    return { x: x + w / 2, y: y + h / 2, r: this.unit * 0.58 * bee.body.size };
  }

  drawnOnce() { try { this.world.pixel([0, 0, 0]); return true; } catch { return false; } }

  cellBox(id, key) {
    const comb = this.combs.get(id);
    const place = comb?.places[comb.cells.get(key)?.place];
    return place ? { x: comb.x + comb.w / 2 + place.x, y: comb.y + comb.h / 2 - place.y, r: this.unit * 0.58 } : null;
  }

  hit(x, y) {
    for (const comb of this.combs.values()) {
      for (const cell of comb.cells.values()) {
        const place = comb.places[cell.place];
        if (place && Math.hypot(comb.x + comb.w / 2 + place.x - x, comb.y + comb.h / 2 - place.y - y) < this.unit * 0.52) return { comb: comb.id, cell: cell.key };
      }
    }
    return null;
  }
}
