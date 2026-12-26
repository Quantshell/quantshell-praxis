// Draws upright combs and the bees on them, flat, on one canvas. It knows nothing about
// jobs: hive.js says which cells there are, what state they are in and where each bee
// must be. A bee finds its own way there: it crawls on its comb and flies to another.

import { colours } from './colours.js';

const TURN = Math.PI * 2;
const HALF = Math.sqrt(3) / 2;
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const near = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const shade = (hex, by) => `rgb(${rgb(hex).map((value) => Math.round(by < 0 ? value * (1 + by) : mix(value, 255, by))).join(' ')})`;
const clear = (hex, alpha) => `rgb(${rgb(hex).join(' ')} / ${alpha})`;

const wax = (name) => colours()(name);

function hexagon(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = i * TURN / 6 - TURN / 4; // a point at the top, as in a real comb
    c.lineTo(x + r * Math.cos(angle), y + r * Math.sin(angle));
  }
  c.closePath();
}

/** The places in a comb of this size, from the middle outwards. */
function places({ w, h, apart }, r) {
  const list = [];
  const across = 2 * HALF * r;
  const rows = Math.ceil(h / 2 / (1.5 * r)) + 1;
  const columns = Math.ceil(w / 2 / across) + 1;
  for (let row = -rows; row <= rows; row += 1) {
    for (let column = -columns; column <= columns; column += 1) {
      const x = w / 2 + (column + Math.abs(row % 2) / 2) * across;
      const y = h * 0.46 + row * 1.5 * r;
      // The comb goes on behind the frame. Only a whole cell can hold something.
      const whole = (!apart || (row % 2 === 0 && (column + (row / 2 % 2 ? 1 : 0)) % 2 === 0)) && x > across / 2 && x < w - across / 2 && y > r && y < h - r * (apart ? 3.3 : 1); // under a cell of a swarm there is a bee and its name
      list.push({ x, y, whole, far: Math.hypot((x - w / 2) / w, ((y - h * 0.46) / h) * 0.9) + (row + 50) * 1e-5 + (column + 50) * 1e-6 });
    }
  }
  return list.sort((a, b) => b.whole - a.whole || a.far - b.far);
}

export class Hive {
  constructor(canvas, { calm = () => false, moved = () => {} } = {}) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    if (!this.c) throw new Error('This browser cannot draw the hive.');
    this.calm = calm;
    this.moved = moved; // called after the bees or combs changed place
    this.combs = new Map();
    this.bees = new Map();
    this.wax = document.createElement('canvas'); // the combs, which seldom change
    this.time = 0;
    this.last = null;
    this.frame = (now) => {
      this.asked = 0;
      // The hive keeps real time. After a slow picture it moves on in small steps, and draws once.
      // When bees only work in their cells, half of the pictures are enough.
      if (this.small && this.last !== null && now - this.last < 30) { this.ask(); return; }
      let late = Math.min(3000, now - (this.last ?? now));
      this.last = now;
      while (late > 50) { this.pass(0.05); late -= 50; }
      const busy = this.step(late);
      this.small = busy === 'small';
      if (busy) this.ask(); else this.last = null;
    };
    document.addEventListener('visibilitychange', () => this.ask());
  }

  ask() { if (!this.asked && !document.hidden) this.asked = requestAnimationFrame(this.frame); }

  size(width, height) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (this.width === width && this.height === height && this.dpr === dpr) return;
    Object.assign(this, { width, height, dpr, stale: true });
    for (const canvas of [this.canvas, this.wax]) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
    this.ask();
  }

  /** `list` is [{ id, x, y, w, h, apart, cells: [{ key, state, colour, asks, by }] }] in pixels. */
  setCombs(list) {
    const ids = new Set(list.map((comb) => comb.id));
    for (const id of this.combs.keys()) if (!ids.has(id)) { this.combs.delete(id); this.stale = true; }
    for (const next of list) {
      const old = this.combs.get(next.id);
      const comb = old ?? { cells: new Map(), changed: new Set() };
      const { id, x, y, w, h, apart } = next;
      if (comb.x !== x || comb.y !== y || comb.w !== w || comb.h !== h || comb.wanted < next.cells.length) {
        // The bees on a comb go with it when the page makes place for another comb.
        if (old) for (const bee of this.bees.values()) if (bee.on === id && !bee.trip) {
          const along = (px, py) => [x + ((px - comb.x) / comb.w) * w, y + ((py - comb.y) / comb.h) * h];
          [bee.x, bee.y] = along(bee.x, bee.y);
          if (bee.acts[0]?.at) bee.acts[0].at = along(...bee.acts[0].at);
        }
        Object.assign(comb, { id, x, y, w, h, apart });
        // Cells are as large as they can be, with room for the content and some empty comb around it.
        const room = apart ? next.cells.length : Math.max(12, next.cells.length * 1.35);
        let r = Math.min(30, h / 5);
        while (r > 9 && places(comb, r).filter((place) => place.whole).length < room) r -= 1;
        comb.r = r;
        comb.places = places(comb, r);
        comb.whole = comb.places.filter((place) => place.whole).length;
        comb.wanted = Math.floor(comb.whole / (apart ? 1 : 1.35));
        this.stale = true;
      }
      const keys = new Set(next.cells.map((cell) => cell.key));
      for (const [key] of comb.cells) if (!keys.has(key)) { comb.cells.delete(key); comb.stale = true; }
      const taken = new Set([...comb.cells.values()].map((cell) => cell.place));
      for (const item of next.cells) {
        let cell = comb.cells.get(item.key);
        if (!cell) {
          let place = 0;
          while (taken.has(place)) place += 1;
          if (place >= comb.whole) continue; // the words on the page still name it
          taken.add(place);
          cell = { key: item.key, place, from: item.state, since: old ? this.time : -9 };
          comb.cells.set(item.key, cell);
          comb.stale = true;
          if (old && item.state !== 'planned') cell.from = 'empty';
          // Work that a bee brings from another comb shows when the bee arrives.
          if (this.bees.get(item.by)?.acts.some((step) => step.kind === 'drop' && step.comb === id)) Object.assign(cell, { since: Infinity, held: item.by });
        } else if (cell.state !== item.state) {
          cell.from = cell.state;
          if (!cell.held) cell.since = this.time;
        }
        if (cell.state !== item.state || cell.colour !== item.colour || cell.asks !== item.asks) comb.changed.add(cell);
        Object.assign(cell, { state: item.state, colour: item.colour, asks: item.asks });
      }
      this.combs.set(id, comb);
    }
    this.ask();
  }

  /** `list` is [{ id, coat, queen, comb, cell, doing, spot }]. Without a cell, a bee waits at its spot below the content. */
  setBees(list) {
    const ids = new Set(list.map((bee) => bee.id));
    for (const id of this.bees.keys()) if (!ids.has(id)) this.bees.delete(id);
    for (const next of list) {
      let bee = this.bees.get(next.id);
      const isNew = !bee;
      if (isNew) this.bees.set(next.id, bee = { gait: Math.random() * 6, phase: Math.random() * 9, lift: 0, deep: 0, wag: 0, acts: [] });
      Object.assign(bee, next);
      if (isNew || this.calm()) this.put(bee);
    }
    this.ask();
  }

  /** Dance for a while, pointing at another comb: this bee has told the others something. */
  dance(id, toward, seconds = 6) {
    const bee = this.bees.get(id);
    if (bee && !this.calm()) { bee.acts.push({ kind: 'dance', toward, left: seconds, long: seconds }); this.ask(); }
  }

  /** Take what is in one comb to another comb. */
  carry(id, from, to, cell) {
    const bee = this.bees.get(id);
    if (bee && !this.calm()) { bee.acts.push({ kind: 'pick', comb: from }, { kind: 'drop', comb: to, cell }); this.ask(); }
  }

  put(bee) {
    const goal = this.goal(bee);
    if (!goal) return;
    Object.assign(bee, { x: goal.x, y: goal.y, turn: goal.turn, deep: goal.deep, on: goal.comb, lift: 0, acts: [], trip: null });
  }

  cellAt(comb, key) {
    const cell = comb?.cells.get(key);
    const place = cell && comb.places[cell.place];
    return place ? { x: comb.x + place.x, y: comb.y + place.y, cell } : null;
  }

  /** Where a bee must be now. */
  goal(bee) {
    const act = bee.acts[0];
    const comb = this.combs.get(act?.comb ?? bee.comb) ?? this.combs.values().next().value;
    if (!comb) return null;
    if (act?.kind === 'dance') return { x: bee.x, y: bee.y, turn: bee.turn, deep: 0, comb: bee.on };
    const at = this.cellAt(comb, act ? act.cell : bee.cell);
    if (at) {
      const { r } = comb;
      // Bees at the same cell come to it from different sides.
      const others = [...this.bees.values()].filter((item) => !act && item.comb === bee.comb && item.cell === bee.cell);
      const side = (others.indexOf(bee) - (others.length - 1) / 2) * 0.8;
      const inside = !act && bee.doing === 'work';
      const reach = inside ? r * 0.95 : r * 1.35;
      return { x: at.x - Math.sin(side) * reach, y: at.y + Math.cos(side) * reach, turn: side, deep: inside ? 1 : 0, comb: comb.id };
    }
    if (act) return { x: comb.x + comb.w / 2, y: comb.y + comb.h * 0.55, turn: 0, deep: 0, comb: comb.id };
    const [sx, sy, turn = 0] = bee.spot ?? [0.5, 0.8];
    return { x: comb.x + comb.w * sx, y: comb.y + comb.h * sy, turn, deep: 0, comb: comb.id };
  }

  /** Move everything on by some time and draw it. Returns true while something moves. */
  step(ms) {
    if (!this.width) return false;
    const busy = this.pass(ms / 1000);
    this.draw();
    this.moved();
    return !this.calm() && busy;
  }

  /** Show what is true now, without waiting for bees that still carry something. */
  settle() {
    for (const bee of this.bees.values()) { bee.acts = bee.acts.filter((act) => act.kind === 'dance'); bee.load = false; }
    this.ask();
  }

  pass(dt) {
    this.time += dt;
    let busy = false;
    for (const bee of this.bees.values()) { const now = this.move(bee, dt); if (now && busy !== true) busy = now; }
    for (const comb of this.combs.values()) for (const cell of comb.cells.values()) {
      if (cell.held && !this.bees.get(cell.held)?.acts.some((act) => act.kind === 'drop')) Object.assign(cell, { since: this.time, held: null });
      if (this.time - cell.since < 1.1 && cell.from !== cell.state) { busy = true; comb.changed.add(cell); }
    }
    return busy;
  }

  move(bee, dt) {
    if (this.calm()) { this.put(bee); return false; }
    const act = bee.acts[0];
    if (act?.kind === 'dance') return this.dancing(bee, act, dt);
    const goal = this.goal(bee);
    if (!goal) return false;
    const [dx, dy] = [goal.x - bee.x, goal.y - bee.y];
    const far = Math.hypot(dx, dy);
    if (bee.on !== goal.comb || bee.trip) {
      if (bee.deep > 0.05) { bee.deep = Math.max(0, bee.deep - dt * 3); return true; }
      // Fly, in an arc.
      if (!bee.trip || bee.trip.to !== goal.comb) bee.trip = { x: bee.x, y: bee.y, to: goal.comb, done: 0, long: Math.max(0.7, far / (bee.acts.length > 2 ? 700 : 380)) };
      const { trip } = bee;
      trip.done = Math.min(1, trip.done + dt / trip.long);
      const t = ease(trip.done);
      const before = [bee.x, bee.y];
      bee.x = mix(trip.x, goal.x, t);
      bee.y = mix(trip.y, goal.y, t) - Math.sin(t * Math.PI) * 26;
      bee.lift = Math.sin(Math.min(1, trip.done * 1.02) * Math.PI) ** 0.5;
      const way = Math.atan2(bee.x - before[0], before[1] - bee.y);
      bee.turn += near((trip.done > 0.85 ? goal.turn : way) - bee.turn) * Math.min(1, dt * 7);
      if (trip.done >= 1) { bee.trip = null; bee.on = goal.comb; bee.lift = 0; }
      return true;
    }
    if (far > 1.5) {
      if (bee.deep > 0.02 && far > 4) { bee.deep = Math.max(0, bee.deep - dt * 2.6); return true; }
      // Crawl. A bee that is far behind hurries. It turns first and then walks.
      const way = Math.atan2(dx, -dy);
      const off = far > 10 ? near(way - bee.turn) : near(goal.turn - bee.turn);
      bee.turn += off * Math.min(1, dt * 8);
      const speed = Math.min(190, 46 + far * 0.7) * (far > 10 ? Math.max(0.12, Math.cos(off)) : 1);
      const go = Math.min(far, speed * dt);
      bee.x += (dx / far) * go;
      bee.y += (dy / far) * go;
      bee.gait += go * 0.42;
      return true;
    }
    if (act) {
      bee.load = act.kind === 'pick';
      bee.acts.shift();
      return true;
    }
    const off = near(goal.turn - bee.turn);
    if (Math.abs(off) > 0.02) { bee.turn += off * Math.min(1, dt * 7); bee.gait += dt * 6; return true; }
    if (Math.abs(goal.deep - bee.deep) > 0.01) { bee.deep += Math.sign(goal.deep - bee.deep) * Math.min(Math.abs(goal.deep - bee.deep), dt * 1.8); return true; }
    return bee.doing === 'work' || bee.doing === 'think' ? 'small' : false;
  }

  // The waggle dance: a run straight ahead while the body shakes, then a turn back, left and right in turn.
  dancing(bee, act, dt) {
    if (bee.deep > 0.02) { bee.deep = Math.max(0, bee.deep - dt * 2.6); return true; }
    if (!act.at) {
      const to = this.combs.get(act.toward);
      const aim = to && to.id !== bee.on ? Math.atan2(to.x + to.w / 2 - bee.x, bee.y - (to.y + to.h / 2)) : 0;
      Object.assign(act, { at: [bee.x, bee.y], aim, clock: 0 });
    }
    act.left -= dt;
    act.clock += dt;
    const ROUND = 2;
    const n = Math.floor(act.clock / ROUND);
    const t = (act.clock % ROUND) / ROUND;
    const R = 15;
    const side = n % 2 ? 1 : -1;
    let along; let across; let turn;
    if (t < 0.45) {
      along = mix(-R, R, t / 0.45);
      across = 0;
      turn = Math.sin(act.clock * 62) * 0.2;
      bee.wag = 1;
    } else {
      const a = ((t - 0.45) / 0.55) * Math.PI;
      along = Math.cos(a) * R;
      across = Math.sin(a) * R * 1.1 * side;
      turn = side * (Math.PI / 2 + a) - (side * Math.PI) / 2;
      bee.wag = 0;
    }
    const [sin, cos] = [Math.sin(act.aim), Math.cos(act.aim)];
    const x = act.at[0] + along * sin + across * cos;
    const y = act.at[1] - along * cos + across * sin;
    const soft = Math.min(1, act.clock * 3);
    bee.x = mix(bee.x, x, soft);
    bee.y = mix(bee.y, y, soft);
    bee.turn += near(act.aim + turn - bee.turn) * Math.min(1, dt * 30);
    bee.gait += dt * 22;
    if (act.left <= 0 && t < 0.1) { bee.wag = 0; bee.acts.shift(); }
    return true;
  }

  // ---- Drawing ---------------------------------------------------------------------------

  draw() {
    const { c, dpr } = this;
    if (this.stale || [...this.combs.values()].some((comb) => comb.stale || comb.changed.size)) this.drawWax();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.wax, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bees = [...this.bees.values()].filter((bee) => bee.x !== undefined);
    for (const bee of bees) this.drawGlow(c, bee);
    for (const bee of bees.sort((a, b) => a.lift - b.lift || a.y - b.y)) this.drawBee(c, bee);
  }

  drawWax() {
    const all = this.stale;
    this.stale = false;
    const c = this.wax.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (all) c.clearRect(0, 0, this.width, this.height);
    for (const comb of this.combs.values()) {
      const { x, y, w, h, r } = comb;
      const light = c.createLinearGradient(0, y, 0, y + h); // from above
      light.addColorStop(0, wax('light-top')); light.addColorStop(0.5, 'rgb(0 0 0 / 0)'); light.addColorStop(1, wax('light-low'));
      if (!all && !comb.stale) {
        // Only cells that changed are drawn again, because a large comb takes too long.
        for (const cell of comb.changed) {
          const place = comb.places[cell.place];
          c.save();
          hexagon(c, x + place.x, y + place.y, r * 1.005); c.clip();
          this.drawCell(c, x + place.x, y + place.y, r, cell);
          c.fillStyle = light; c.fillRect(x, y, w, h);
          c.restore();
        }
        comb.changed.clear();
        continue;
      }
      comb.stale = false;
      comb.changed.clear();
      // The frame that holds the comb.
      c.fillStyle = wax('frame');
      c.beginPath(); c.roundRect(x - 6, y - 6, w + 12, h + 12, 12); c.fill();
      c.strokeStyle = wax('frame-line'); c.lineWidth = 1.5; c.stroke();
      c.save();
      c.beginPath(); c.roundRect(x - 4, y - 4, w + 8, h + 8, 10); c.clip();
      const used = new Map([...comb.cells.values()].map((cell) => [cell.place, cell]));
      comb.places.forEach((place, i) => this.drawCell(c, x + place.x, y + place.y, r, used.get(i)));
      c.fillStyle = light; c.fillRect(x - 6, y - 6, w + 12, h + 12);
      c.restore();
    }
  }

  drawCell(c, x, y, r, cell) {
    const empty = !cell;
    const walls = c.createLinearGradient(x - r, y - r, x + r, y + r);
    walls.addColorStop(0, empty ? wax('wall-empty') : wax('wall-light')); walls.addColorStop(1, empty ? wax('wall-empty-deep') : wax('wall'));
    hexagon(c, x, y, r * 1.005); c.fillStyle = walls; c.fill();
    const inner = r * 0.86;
    hexagon(c, x, y, inner);
    const deep = c.createRadialGradient(x, y + r * 0.2, r * 0.1, x, y, r);
    deep.addColorStop(0, wax('cell')); deep.addColorStop(1, wax('cell-deep'));
    c.fillStyle = deep; c.fill();
    // The three faces at the end of a real cell.
    c.strokeStyle = wax('seam'); c.lineWidth = 1;
    c.beginPath();
    for (const angle of [Math.PI / 2, Math.PI * 7 / 6, -Math.PI / 6]) { c.moveTo(x, y); c.lineTo(x + inner * 0.8 * Math.cos(angle), y + inner * 0.8 * Math.sin(angle)); }
    c.stroke();
    if (empty) return;
    const LEVEL = { empty: 0, planned: 0, read: 0, work: 0.3, filled: 1, capped: 1, gone: 0, moved: 0, bad: 0 };
    const t = this.calm() && !cell.held ? 1 : ease(Math.min(1, Math.max(0, this.time - cell.since)));
    const level = mix(LEVEL[cell.from] ?? 0, LEVEL[cell.state] ?? 0, t);
    const lid = mix(cell.from === 'capped' ? 1 : 0, cell.state === 'capped' ? 1 : 0, t);
    const colour = cell.colour ?? wax('work');
    if (level > 0.01) {
      c.save();
      hexagon(c, x, y, inner); c.clip();
      const top = y + inner - level * inner * 2;
      const honey = c.createLinearGradient(0, top, 0, y + inner);
      honey.addColorStop(0, shade(colour, 0.1)); honey.addColorStop(1, shade(colour, -0.55));
      c.fillStyle = honey; c.fillRect(x - r, top, r * 2, r * 2.2);
      c.fillStyle = 'rgb(255 255 255 / .28)';
      if (level < 0.98) c.fillRect(x - r, top, r * 2, 1.5);
      c.beginPath(); c.ellipse(x - r * 0.3, y - r * 0.34, r * 0.2, r * 0.09, -0.6, 0, TURN);
      if (level > 0.8) c.fill();
      c.restore();
    }
    if (lid > 0.01) {
      c.globalAlpha = lid;
      hexagon(c, x, y, inner * 0.98);
      const lidLight = c.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
      lidLight.addColorStop(0, wax('lid')); lidLight.addColorStop(0.65, wax('lid-mid')); lidLight.addColorStop(1, wax('lid-deep'));
      c.fillStyle = lidLight; c.fill();
      c.globalAlpha = 1;
    }
    const line = cell.asks ? wax('asks') : cell.state === 'bad' ? wax('bad') : cell.state === 'work' ? colour : cell.state === 'planned' ? wax('planned') : cell.state === 'read' || cell.state === 'moved' || cell.state === 'gone' ? wax('quiet') : null;
    if (!line) return;
    hexagon(c, x, y, inner * 0.93);
    c.strokeStyle = line; c.lineWidth = cell.asks || cell.state === 'work' ? 2.5 : 1.3;
    c.setLineDash(cell.state === 'planned' ? [4, 4] : cell.state === 'gone' ? [2, 4] : []);
    c.stroke(); c.setLineDash([]);
  }

  /** Light in the cell where a bee works. */
  drawGlow(c, bee) {
    const at = bee.deep > 0.05 && this.cellAt(this.combs.get(bee.on), bee.cell);
    if (!at) return;
    const { r } = this.combs.get(bee.on);
    const strong = bee.deep * (this.calm() ? 0.4 : 0.34 + 0.12 * Math.sin(this.time * 3 + bee.phase));
    const glow = c.createRadialGradient(at.x, at.y, 0, at.x, at.y, r * 1.9);
    glow.addColorStop(0, clear(bee.coat.eyes, strong)); glow.addColorStop(1, clear(bee.coat.eyes, 0));
    c.fillStyle = glow; c.fillRect(at.x - r * 2, at.y - r * 2, r * 4, r * 4);
  }

  /** A bee from behind, head up at turn 0. All sizes are parts of its length. */
  drawBee(c, bee) {
    const { coat, queen, lift, deep, load } = bee;
    const comb = this.combs.get(bee.on);
    const size = Math.min(31, Math.max(17, (comb?.r ?? 24) * 1.04)) * (queen ? 1.22 : 1) * (1 + lift * 0.28);
    const t = this.calm() ? 0 : this.time + bee.phase;
    const busy = bee.doing === 'work' && deep > 0.9;
    const push = busy ? Math.sin(t * 2.4) * 0.05 : 0;
    const edge = '#0a1216';
    const long = queen ? 1.32 : 1;

    c.save();
    c.translate(bee.x + lift * 5, bee.y + 3 + lift * 26); // its shadow on the comb
    c.rotate(bee.turn);
    c.fillStyle = `rgb(0 0 0 / ${0.42 - lift * 0.22})`;
    c.beginPath(); c.ellipse(0, size * 0.18, size * 0.5, size * 0.92, 0, 0, TURN); c.fill();
    c.restore();

    c.save();
    c.translate(bee.x, bee.y);
    c.rotate(bee.turn);
    c.scale(size, size * (1 - deep * 0.16));
    c.translate(0, push);
    c.lineJoin = 'round'; c.lineCap = 'round';

    // Legs move in two groups of three, as real ones do.
    c.strokeStyle = '#26343b'; c.lineWidth = 0.085;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const swing = lift > 0.2 ? 0.25 : Math.sin(bee.gait + ((i + (side > 0 ? 1 : 0)) % 2) * Math.PI) * 0.13;
        const y = -0.34 + i * 0.17;
        const out = [0.62, 0.72, 0.68][i] * (1 - lift * 0.35);
        const back = [-0.36, 0.06, 0.46][i] + swing;
        c.beginPath(); c.moveTo(side * 0.2, y); c.lineTo(side * out * 0.72, y + back * 0.45 - 0.07); c.lineTo(side * out, y + back); c.stroke();
      }
    }

    // Abdomen
    const wag = bee.wag ? Math.sin(this.time * 62) * 0.22 : Math.sin(t * 1.7) * 0.012;
    c.save();
    c.translate(0, 0.02); c.rotate(wag);
    const tail = () => { c.beginPath(); c.moveTo(-0.2, 0.02); c.bezierCurveTo(-0.52, 0.22, -0.44, 0.78 * long, 0, 1.02 * long); c.bezierCurveTo(0.44, 0.78 * long, 0.52, 0.22, 0.2, 0.02); c.closePath(); };
    tail(); c.fillStyle = coat.fur; c.fill();
    c.save(); tail(); c.clip();
    c.fillStyle = coat.markings;
    if (coat.pattern !== 'Plain' && coat.pattern !== 'Solid') for (let i = 0; i < (queen ? 5 : 4); i += 1) { c.beginPath(); c.ellipse(0, 0.2 + i * 0.235, 0.6, 0.055 + 0.01 * i, 0, 0, TURN); c.fill(); }
    const round = c.createRadialGradient(-0.14, 0.3, 0.04, 0, 0.45, 0.72 * long);
    round.addColorStop(0, 'rgb(255 255 255 / .38)'); round.addColorStop(0.4, 'rgb(255 255 255 / 0)'); round.addColorStop(1, 'rgb(5 12 18 / .62)');
    c.fillStyle = round; c.fillRect(-1, -0.2, 2, 2);
    c.restore();
    tail(); c.strokeStyle = edge; c.lineWidth = 0.055; c.stroke();
    c.restore();

    // Wings: folded over the back, or open in flight
    const beat = lift > 0.05 ? Math.sin(this.time * 90 + bee.phase) * 0.3 : 0;
    for (const side of [-1, 1]) {
      for (const [w, l, open] of [[0.17, 0.6, 1.35], [0.2, 0.8, 1.05]]) {
        c.save();
        c.translate(side * 0.16, -0.16);
        c.rotate(-side * (mix(0.28, open, Math.min(1, lift * 1.4)) + beat));
        c.beginPath(); c.ellipse(0, l * 0.52, w, l * 0.55, 0, 0, TURN);
        c.fillStyle = clear(coat.eyes, 0.24); c.fill();
        c.strokeStyle = clear(coat.eyes, 0.75); c.lineWidth = 0.032; c.stroke();
        c.beginPath(); c.moveTo(0, 0.06); c.lineTo(0, l * 0.9); c.lineWidth = 0.018; c.stroke();
        c.restore();
      }
    }

    // Thorax, with short fur
    c.beginPath();
    for (let i = 0; i <= 44; i += 1) { const a = (i / 44) * TURN; const f = 0.33 + (i % 2) * 0.03; c.lineTo(Math.cos(a) * f, -0.2 + Math.sin(a) * f * 0.92); }
    c.fillStyle = coat.markings; c.fill(); c.strokeStyle = edge; c.lineWidth = 0.045; c.stroke();
    const chest = c.createRadialGradient(-0.1, -0.32, 0.02, 0, -0.2, 0.36);
    chest.addColorStop(0, 'rgb(255 255 255 / .4)'); chest.addColorStop(0.5, 'rgb(255 255 255 / 0)'); chest.addColorStop(1, 'rgb(5 12 18 / .5)');
    c.fillStyle = chest; c.beginPath(); c.arc(0, -0.2, 0.32, 0, TURN); c.fill();

    // Head and antennae
    c.save();
    c.translate(0, -0.52);
    c.rotate(bee.doing === 'think' && !deep ? Math.sin(t * 0.9) * 0.16 : 0);
    const feel = Math.sin(t * (busy ? 6 : 1.6)) * 0.06;
    for (const side of [-1, 1]) {
      c.strokeStyle = '#3a4c54'; c.lineWidth = 0.06;
      c.beginPath(); c.moveTo(side * 0.09, -0.14); c.quadraticCurveTo(side * 0.13, -0.36, side * (0.31 + feel), -0.44 - feel); c.stroke();
      c.fillStyle = coat.eyes; c.beginPath(); c.arc(side * (0.31 + feel), -0.44 - feel, 0.062, 0, TURN); c.fill();
    }
    c.beginPath(); c.ellipse(0, 0, 0.27, 0.22, 0, 0, TURN); c.fillStyle = coat.fur; c.fill(); c.strokeStyle = edge; c.lineWidth = 0.05; c.stroke();
    // The lights of its face, seen from above
    c.fillStyle = '#0b151b'; c.beginPath(); c.ellipse(0, -0.11, 0.21, 0.085, 0, 0, TURN); c.fill();
    c.fillStyle = coat.eyes;
    for (const side of [-1, 1]) { c.beginPath(); c.ellipse(side * 0.1, -0.12, 0.05, 0.038, 0, 0, TURN); c.fill(); }
    if (queen) {
      c.strokeStyle = '#5b4313'; c.fillStyle = '#ffd071';
      for (const [px, py, l] of [[-0.15, 0.03, 0.17], [0, 0.01, 0.24], [0.15, 0.03, 0.17]]) { c.beginPath(); c.roundRect(px - 0.035, py - l * 0.55, 0.07, l, 0.03); c.lineWidth = 0.025; c.fill(); c.stroke(); }
      c.beginPath(); c.roundRect(-0.22, 0.07, 0.44, 0.065, 0.03); c.fill(); c.stroke();
    }
    c.restore();
    if (load) { hexagon(c, 0, 0.2, 0.3); c.fillStyle = wax('work'); c.fill(); c.strokeStyle = '#d6fff0'; c.lineWidth = 0.05; c.stroke(); }
    c.restore();

    // Its head is inside the cell: the wall throws a shadow on it, and the near wall is in front.
    const at = deep > 0.02 && this.cellAt(comb, bee.cell);
    if (at) {
      c.save();
      hexagon(c, at.x, at.y, comb.r * 0.86); c.clip();
      const dark = c.createLinearGradient(at.x, at.y - comb.r, at.x, at.y + comb.r * 0.9);
      dark.addColorStop(0, `rgb(5 12 16 / ${0.95 * deep})`); dark.addColorStop(0.55, `rgb(5 12 16 / ${0.66 * deep})`); dark.addColorStop(1, 'rgb(5 12 16 / 0)');
      c.fillStyle = dark; c.fillRect(at.x - comb.r, at.y - comb.r, comb.r * 2, comb.r * 2);
      const glow = c.createRadialGradient(at.x, at.y - comb.r * 0.35, 0, at.x, at.y - comb.r * 0.35, comb.r * 0.8);
      glow.addColorStop(0, clear(coat.eyes, 0.55 * deep)); glow.addColorStop(1, clear(coat.eyes, 0));
      c.fillStyle = glow; c.fillRect(at.x - comb.r, at.y - comb.r, comb.r * 2, comb.r * 2);
      c.restore();
    }
  }

  // ---- Places on the page --------------------------------------------------------------------

  beeBox(id) {
    const bee = this.bees.get(id);
    return bee?.x === undefined ? null : { x: bee.x, y: bee.y - bee.lift * 4, r: (this.combs.get(bee.on)?.r ?? 24) * 1.1 };
  }

  /** What is under this point: { comb, cell } or null. */
  cellBox(id, key) {
    const comb = this.combs.get(id);
    const place = comb?.places[comb.cells.get(key)?.place];
    return place ? { x: comb.x + place.x, y: comb.y + place.y, r: comb.r * 1.05 } : null;
  }

  hit(x, y) {
    for (const comb of this.combs.values()) {
      if (x < comb.x || y < comb.y || x > comb.x + comb.w || y > comb.y + comb.h) continue;
      for (const cell of comb.cells.values()) {
        const place = comb.places[cell.place];
        if (Math.hypot(comb.x + place.x - x, comb.y + place.y - y) < comb.r * 0.9) return { comb: comb.id, cell: cell.key };
      }
    }
    return null;
  }
}

/** One flat bee as a picture, for places without a comb. The same coat is drawn once. */
const pictures = new Map();
export function beePicture(coat, { queen = false } = {}) {
  const key = JSON.stringify([coat, queen]);
  if (!pictures.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 120;
    const c = canvas.getContext('2d');
    c.scale(1.5, 1.5); // 80 points wide
    const still = { combs: new Map(), time: 0, calm: () => true };
    Hive.prototype.drawBee.call(still, c, { coat, queen, x: 40, y: queen ? 32 : 36, turn: 0, lift: 0, deep: 0, phase: 0, gait: 0, doing: 'rest' });
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), (char) => char.charCodeAt(0));
    pictures.set(key, URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))); // the page allows no data: pictures
  }
  return pictures.get(key);
}
