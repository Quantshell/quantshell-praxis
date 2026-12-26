// The floor: hexagon tiles where the agents stand, for the plain view. It shows who works on what and how far
// the job is. It is a picture of the state below it, so every fact is also there as text.

import { colours } from './colours.js';

const NS = 'http://www.w3.org/2000/svg';
const FLAT = 0.5; // how much the floor is tilted
const DEEP = 9;

function shape(points, fill, stroke) {
  const node = document.createElementNS(NS, 'path');
  node.setAttribute('d', `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`);
  node.setAttribute('fill', fill);
  if (stroke) node.setAttribute('stroke', stroke);
  return node;
}

const corners = (x, y, r) => Array.from({ length: 6 }, (_, i) => [x + r * Math.cos(i * Math.PI / 3), y + r * Math.sin(i * Math.PI / 3) * FLAT]);

const TILE = (kind) => ['', '-side', '-in'].map((part) => colours()(`t-${kind}${part}`)); // top, side, inner

function tile(group, x, y, r, kind) {
  const [top, side, inner] = TILE(kind);
  const edge = corners(x, y, r - 2);
  const under = [edge[0], edge[1], edge[2], edge[3]];
  group.append(shape([...under, ...under.map(([a, b]) => [a, b + DEEP]).reverse()], side));
  group.append(shape(edge, top));
  if (kind === 'floor') return;
  const middle = corners(x, y, r * 0.5);
  corners(x, y, r - 9).forEach((point, i, all) => {
    const next = (i + 1) % 6;
    group.append(shape([point, all[next], middle[next], middle[i]], inner, top));
  });
  group.append(shape(corners(x, y, r * 0.46), inner));
}

/** Where things stand, for a given width. */
function plan(width, height, count) {
  const r = Math.min(78, (width - 16) / 6.5);
  const step = r * 1.5;
  const rise = Math.sqrt(3) * r * FLAT;
  const columns = Math.max(4, Math.floor((width - r) / step) + 1);
  const left = (width - (columns - 1) * step) / 2;
  const base = height * 0.62;
  const at = (q, row) => ({ x: left + q * step, y: base + (row + (Math.abs(q) % 2) / 2) * rise });
  const lead = Math.min(1, columns - 4);
  const last = columns - 1 - lead;
  // Workers take every tile between the two ends, in as few rows as they need.
  const free = last - lead - 1;
  const rows = Math.ceil(count / free);
  const inRow = Math.ceil(count / rows);
  const workers = Array.from({ length: count }, (_, i) => {
    const mine = Math.min(inRow, count - Math.floor(i / inRow) * inRow);
    const gap = Math.max(1, Math.floor(free / mine));
    const first = lead + 1 + Math.floor((free - 1 - (mine - 1) * gap) / 2);
    return at(first + (i % inRow) * gap, Math.floor(i / inRow) - Math.floor((rows - 1) / 2));
  });
  return { r, step, rise, columns, left, base, at, lead: at(lead, 0), end: at(last, 0), workers };
}

/**
 * Draw the floor. `people` is [{ id, name, status, look, face, onpick, spot }]: `face` makes an element,
 * and `spot` is 'plan', 'review' or the number of a worker's tile.
 */
export function drawScene(root, { people, workers, tiles }) {
  const width = root.clientWidth;
  const height = root.clientHeight;
  if (!width || !height) return;
  const place = plan(width, height, workers);
  const key = JSON.stringify([document.documentElement.dataset.look, width, height, workers, tiles]);
  if (root.dataset.key !== key) {
    root.dataset.key = key;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('aria-hidden', 'true');
    const marked = new Map();
    const mark = ({ x, y }, kind) => marked.set(`${Math.round(x)} ${Math.round(y)}`, kind);
    place.workers.forEach((spot, i) => mark(spot, tiles.workers[i] ?? 'place'));
    mark(place.lead, tiles.plan);
    mark(place.end, tiles.review);
    for (let row = -Math.ceil(place.base / place.rise) - 1; place.base + row * place.rise < height + place.r; row += 1) {
      for (const odd of [0, 1]) {
        for (let q = -2; q < place.columns + 2; q += 1) {
          if (Math.abs(q) % 2 !== odd) continue;
          const { x, y } = place.at(q, row);
          tile(svg, x, y, place.r, marked.get(`${Math.round(x)} ${Math.round(y)}`) ?? 'floor');
        }
      }
    }
    root.querySelector('svg.floor')?.remove();
    svg.classList.add('floor');
    root.prepend(svg);
  }

  const seen = new Set();
  for (const person of people) {
    seen.add(person.id);
    let node = [...root.querySelectorAll('.stand')].find((item) => item.dataset.id === person.id);
    if (!node) {
      node = document.createElement('button');
      node.type = 'button';
      node.className = 'stand';
      node.dataset.id = person.id;
      root.append(node);
    }
    const { x, y } = person.spot === 'plan' ? place.lead : person.spot === 'review' ? place.end : place.workers[person.spot] ?? place.lead;
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    node.style.zIndex = Math.round(y);
    node.dataset.status = person.status;
    node.onclick = person.onpick;
    if (node.dataset.look !== person.look) {
      node.dataset.look = person.look;
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = person.name;
      node.replaceChildren(name, person.face());
    }
  }
  for (const node of root.querySelectorAll('.stand')) if (!seen.has(node.dataset.id)) node.remove();
}
