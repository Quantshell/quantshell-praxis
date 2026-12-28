// The page of the stress test: the honeycomb, the numbers and the controls.
import { CHOSEN, Comb, NORMAL, RED } from './comb.js';
import { clock, Playback, readRecording, STATES } from './recording.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const many = (value) => value.toLocaleString('en-GB');
const LEVEL = [0, 0.02, 0.45, 1, 0.8, 0.8]; // how full a cell is in each state
const WORDS = [['In a block', '--bar', [3]], ['In the queue', '--queue', [2]], ['Sent, waits for the queue', '--empty', [1]], ['Refused, tries again', '--red', [4]], ['Gave up', '--red', [5]], ['Not sent yet', '--empty', [0]]];
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** Praxis puts the person's look in the address. Classic is dark too. */
function setLook() {
  const look = ['dark', 'classic'].includes(new URLSearchParams(location.hash.slice(1)).get('look')) ? 'dark' : 'light';
  document.documentElement.dataset.look = look;
  comb?.look(look);
  ask();
}

let comb; let recording; let playback; let shown; // shown: what each cell looks like now
let at = 0; let playing = false; let last = null; let chosen = -1; let asked = 0;

function problem(text) { $('problem').textContent = text ?? ''; $('problem').hidden = !text; }

function open(next) {
  recording = next;
  playback = new Playback(recording);
  const { wallets, blocks, about, length } = recording;
  shown = { level: new Float32Array(wallets.length), ripe: new Float32Array(wallets.length), flash: new Float32Array(wallets.length) };
  chosen = -1;
  $('title').textContent = about.title ?? `${many(wallets.length)} wallets${recording.together ? ' at once' : ''}`;
  $('about').textContent = [about.what, about.network, about.note].filter(Boolean).map((text) => text[0].toUpperCase() + text.slice(1)).join('. ');
  $('one').hidden = true;
  const most = Math.max(1, ...blocks.map((block) => block.count));
  $('bars').setAttribute('viewBox', `0 0 1000 ${44}`);
  const wide = Math.min(8, Math.max(1.5, 700 / Math.max(1, blocks.length)));
  $('bars').replaceChildren(...blocks.map((block) => {
    const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const high = block.count ? Math.max(2, block.count / most * 44) : 1;
    for (const [key, value] of Object.entries({ x: block.at / length * 1000 - wide / 2, y: 44 - high, width: wide, height: high })) bar.setAttribute(key, value);
    return bar;
  }));
  resize();
  go(0);
}

function resize() {
  const box = $('stage').getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (!comb || !box.width || !box.height) return;
  comb.canvas.width = Math.round(box.width * dpr); comb.canvas.height = Math.round(box.height * dpr);
  if (!recording) return;
  comb.place(recording.wallets.length, Math.min(2.4, Math.max(0.6, box.width / box.height)));
  comb.fit();
  ask();
}

/** Go to a moment. `pass` is how long the picture has to follow, in seconds; without it, it is there at once. */
function go(to, pass = null) {
  at = Math.min(recording.length, Math.max(0, to));
  const news = playback.to(at);
  const now = pass === null || news === null || still.matches;
  if (!now) for (const step of news) if (step.state === 3) shown.flash[step.cell] = 1;
  const { state } = playback;
  let moves = false;
  for (let i = 0; i < state.length; i += 1) {
    const level = LEVEL[state[i]]; const ripe = state[i] === 3 ? 1 : 0;
    if (now) { shown.level[i] = level; shown.ripe[i] = ripe; shown.flash[i] = 0; } else {
      const by = 1 - Math.exp(-pass * 9);
      shown.level[i] += (level - shown.level[i]) * by;
      shown.ripe[i] += (ripe - shown.ripe[i]) * by;
      shown.flash[i] = Math.max(0, shown.flash[i] - pass * 2.2);
      if (shown.flash[i] > 0 || Math.abs(level - shown.level[i]) > 0.004) moves = true;
    }
    comb.set(i, shown.level[i], shown.ripe[i], shown.flash[i], i === chosen ? CHOSEN : state[i] >= 4 ? RED : NORMAL);
  }
  words();
  return moves;
}

function words() {
  const { counts } = playback;
  const total = recording.wallets.length;
  $('done').firstChild.textContent = many(counts[3]);
  $('done').lastChild.textContent = `of ${many(total)} wallets in a block`;
  $('counts').replaceChildren(...WORDS.slice(1).filter(([, , states]) => states.some((state) => counts[state] || (recording.used ??= new Set(recording.steps.map((step) => step.state))).has(state))).map(([name, colour, states]) => {
    const row = document.createElement('div'); const mark = make('i', '');
    mark.style.setProperty('--c', `var(${colour})`);
    row.append(mark, make('dt', name), make('dd', many(states.reduce((sum, state) => sum + counts[state], 0))));
    return row;
  }));
  $('clock').textContent = `${clock(at)} of ${clock(recording.length)}`;
  $('seek').value = at / recording.length * 1000;
  $('play').textContent = playing ? 'Pause' : at >= recording.length ? 'Play again' : 'Play';
  const past = recording.blocks.filter((block) => block.at <= at);
  [...$('bars').children].forEach((bar, i) => bar.classList.toggle('on', i < past.length));
  const block = past.at(-1);
  const [full] = block?.used ?? [];
  $('block').textContent = block ? `Block ${many(past.length)}: ${many(block.count)} transactions${full ? `, ${Math.floor(full.share * 100)}% of the limit for ${full.name}` : ''}` : 'No block yet';
  if (chosen >= 0) {
    const list = document.createElement('ol');
    const story = playback.story(chosen);
    list.append(...story.slice(-7).map((step) => make('li', `${step.at < 0 ? 'before' : clock(step.at)}  ${STATES[step.state]}${step.block === null ? '' : ` ${step.block}`}${step.why ? `: ${step.why}` : ''}`)));
    $('one').replaceChildren(make('strong', `Wallet ${recording.wallets[chosen]}`), list);
  }
}

function frame(now) {
  asked = 0;
  const pass = Math.min(0.1, (now - (last ?? now)) / 1000);
  last = now;
  if (playing) {
    const whole = Number($('speed').value);
    at += pass * (whole ? recording.length / whole : 1);
    if (at >= recording.length) playing = false;
  }
  const moves = go(at, pass);
  comb.draw(devicePixelRatio > 1.4 ? 1 : 2);
  if (playing || moves) ask(); else last = null;
}
function ask() { if (!asked && recording) asked = requestAnimationFrame(frame); }

$('play').onclick = () => { if (!recording) return; if (!playing && at >= recording.length) go(0); playing = !playing; words(); ask(); };
$('seek').oninput = () => { if (!recording) return; playing = false; go($('seek').value / 1000 * recording.length); ask(); };
$('comb').onclick = (event) => { if (!recording) return; const cell = comb.pick(event.clientX, event.clientY); chosen = cell === chosen ? -1 : cell; $('one').hidden = chosen < 0; go(at); ask(); };
$('files').onchange = async () => {
  try {
    const texts = {};
    for (const file of $('files').files) {
      const name = file.name.toLowerCase();
      const kind = name.endsWith('.jsonl') ? 'events' : name.endsWith('.csv') && name.includes('block') ? 'blocks' : name.endsWith('.json') ? 'run' : null;
      if (kind) texts[kind] = await file.text();
    }
    if (!texts.events) throw new Error('Choose events.jsonl, and blocks.csv and run.json from the same folder.');
    open(readRecording(texts));
    problem();
  } catch (error) { problem(error.message); }
  $('files').value = '';
};

try {
  comb = new Comb($('comb'));
  addEventListener('resize', resize);
  addEventListener('hashchange', setLook);
  open(readRecording(JSON.parse($('example').textContent)));
  setLook();
} catch (error) { problem(error.message); }

// For filming: one picture at a time.
window.stress = { open: (texts) => open(readRecording(texts)), go, get comb() { return comb; }, get playback() { return playback; }, get recording() { return recording; }, resize };
