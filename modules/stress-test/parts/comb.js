// Draws a honeycomb of up to tens of thousands of cells. The whole comb is one rectangle: for each
// pixel the shader finds the cell that a line of sight goes into, and where in it that line ends.
// So the cost is the same for 100 cells and for 10,000. A cell is 1 wide and has a point at the top.

const ROW = Math.sqrt(3) / 2;
export const NORMAL = 85; export const RED = 170; export const CHOSEN = 255;

/** The places of `count` cells: a rounded comb with these proportions, filled from the middle outwards. */
export function layout(count, aspect) {
  const high = Math.sqrt(count / (ROW * aspect)) * 1.25 + 4;
  const wide = high * aspect;
  const list = [];
  const rows = Math.ceil(high * 0.75 / ROW); const columns = Math.ceil(wide * 0.75);
  for (let row = -rows; row <= rows; row += 1) for (let column = -columns; column <= columns; column += 1) {
    const x = column + (row & 1 ? 0.5 : 0); const y = -row * ROW;
    list.push({ column, row, x, y, far: Math.abs(x / aspect) ** 3.2 + Math.abs(y) ** 3.2 + Math.atan2(y, x) * 1e-7 });
  }
  const places = list.sort((a, b) => a.far - b.far).slice(0, count);
  const most = (get) => places.reduce((big, place) => Math.max(big, Math.abs(get(place))), 0);
  return { places, halfWide: most((place) => place.x) + 0.5, halfHigh: most((place) => place.y) + 0.58 };
}

const VERTEX = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D cells; uniform ivec2 half_; uniform vec2 size; uniform vec3 eye, right, up, ahead; uniform float lens; uniform int many;
uniform vec3 ground, wax, floor_, honey, deep, thin, red, edge;
out vec4 color;
const float ROW = .8660254, WALL = .05, DEEP = 1.0;
const vec2 W[6] = vec2[6](vec2(1., 0.), vec2(.5, ROW), vec2(-.5, ROW), vec2(-1., 0.), vec2(-.5, -ROW), vec2(.5, -ROW));

vec4 cell(ivec2 at) { ivec2 p = at + half_; if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, half_ * 2 + 1))) return vec4(0.); return texelFetch(cells, p, 0); }
ivec2 near(vec2 p, out vec2 m) {
  float best = 1e9; ivec2 found = ivec2(0); int r = int(round(-p.y / ROW));
  for (int i = -1; i <= 1; i++) { int row = r + i; float odd = (row & 1) == 1 ? .5 : 0.; float c = round(p.x - odd); vec2 q = vec2(c + odd, -float(row) * ROW); float d = dot(q - p, q - p); if (d < best) { best = d; found = ivec2(int(c), row); m = q; } }
  return found;
}
float inside(vec2 p) { float e = -1.; for (int i = 0; i < 6; i++) e = max(e, dot(p, W[i])); return .5 - e; }

vec3 look(vec2 pixel) {
  vec3 ray = normalize(ahead * lens + right * pixel.x + up * pixel.y);
  float t = -eye.z / ray.z; vec2 p = (eye + ray * t).xy;
  float px = t / lens / size.y * 2.; // how wide one pixel is on the comb
  vec2 m; ivec2 at = near(p, m); vec4 c = cell(at); vec2 q = p - m;
  if (c.a == 0.) {
    // Beside the comb: the ground, and a thin line where the comb ends.
    float d = 9.;
    for (int i = 0; i < 6; i++) { vec2 n; vec2 to = m + W[i]; ivec2 k = near(to, n); if (cell(k).a > 0.) d = min(d, .5 - dot(q, W[i])); }
    return mix(edge, ground, smoothstep(.07, .07 + px * 1.5, d));
  }
  float e = inside(q), rim = smoothstep(WALL - px * .5, WALL + px * .5, e);
  float level = c.r, ripe = c.g, flash = c.b; int kind = int(round(c.a * 3.));
  vec3 fill = kind == 2 ? red : mix(thin, honey, ripe);
  // Into the cell: a wall or what is at the bottom, whichever the line of sight meets first.
  float bottom = mix(DEEP, .10, smoothstep(0., 1., level)), s = bottom / -ray.z; int wall = -1;
  for (int i = 0; i < 6; i++) { float into = dot(ray.xy, W[i]); if (into > 0.) { float k = (.5 - WALL - dot(q, W[i])) / into; if (k < s) { s = max(k, 0.); wall = i; } } }
  vec3 h = vec3(q, 0.) + ray * s; float down = clamp(-h.z / DEEP, 0., 1.);
  vec3 body;
  if (wall >= 0) {
    float light = .90 + .10 * dot(W[wall], normalize(vec2(.55, -.85)));
    body = wax * light * mix(1., .84, down);
    body = mix(body, fill * (.75 + .25 * light), level * .75);
  } else {
    float near_ = smoothstep(0., .22, inside(h.xy) - WALL);
    vec3 empty = floor_ * mix(.90, 1., near_) * (1. + .05 * dot(h.xy, vec2(-.5, .8)));
    float slope = dot(h.xy, normalize(vec2(-.45, .9)));
    vec3 full = mix(deep, fill, smoothstep(-.52, .12, slope)); if (kind == 2) full = fill * (1. + slope * .3); else full = mix(fill, full, ripe);
    full *= mix(.86, 1., near_);
    float shine = smoothstep(.16, .22, slope) * (1. - smoothstep(.25, .33, slope)) * smoothstep(.0, .1, inside(h.xy) - .13);
    full += vec3(1., .93, .75) * shine * .34 * ripe;
    body = mix(empty, full, smoothstep(.02, .3, level));
  }
  body = mix(body, vec3(1., .96, .80), flash * .8);
  vec3 top = mix(wax, vec3(1., .86, .55), flash * .6);
  if (kind == 3) top = deep * .45;
  vec3 out_ = mix(top, body, rim);
  // The line around the comb.
  for (int i = 0; i < 6; i++) { float d = .5 - dot(q, W[i]); if (d < .07) { vec2 n; ivec2 k = near(m + W[i], n); if (cell(k).a == 0.) out_ = mix(edge, out_, smoothstep(0., px * 1.5, d)); } }
  return out_;
}
void main() {
  vec3 sum = vec3(0.);
  for (int i = 0; i < many * many; i++) { vec2 o = (vec2(i % many, i / many) + .5) / float(many); vec2 p = (floor(gl_FragCoord.xy) + o) * 2. / size - 1.; p.x *= size.x / size.y; sum += look(p); }
  color = vec4(sum / float(many * many), 1.);
}`;

const LOOKS = {
  light: { ground: '#ffffff', wax: '#ffffff', floor_: '#e3e5e5', honey: '#f2a31b', deep: '#c26d05', thin: '#f6cf7c', red: '#d8493d', edge: '#bdbbb5' },
  dark: { ground: '#161615', wax: '#77756d', floor_: '#2b2b28', honey: '#f3ad2e', deep: '#b96f0c', thin: '#7a6236', red: '#e0695c', edge: '#484743' },
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class Comb {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This browser cannot draw the honeycomb, because it has no WebGL 2.');
    const program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    this.at = new Proxy({}, { get: (known, name) => (known[name] ??= gl.getUniformLocation(program, name)) });
    this.camera = { x: 0, y: 0, high: 10, turn: 0, tilt: 0.16 };
    this.look('light');
  }

  look(name) { for (const [key, hex] of Object.entries(LOOKS[name] ?? LOOKS.light)) this.gl.uniform3fv(this.at[key], rgb(hex)); }

  /** Make place for this many cells, in the proportions of the canvas. */
  place(count, aspect) {
    Object.assign(this, layout(count, aspect));
    const most = (key) => this.places.reduce((big, place) => Math.max(big, Math.abs(place[key])), 0) + 1;
    this.half = [most('column'), most('row')];
    this.wide = this.half[0] * 2 + 1;
    this.data = new Uint8Array(this.wide * (this.half[1] * 2 + 1) * 4);
    this.index = this.places.map((place) => ((place.row + this.half[1]) * this.wide + place.column + this.half[0]) * 4);
    this.under = new Map(this.places.map((place, i) => [`${place.column},${place.row}`, i]));
    this.gl.uniform2i(this.at.half_, ...this.half);
  }

  /** level: how full, ripe: from pale to amber, flash: just now. All from 0 to 1. */
  set(i, level, ripe, flash, kind = NORMAL) {
    const at = this.index[i];
    this.data[at] = level * 255; this.data[at + 1] = ripe * 255; this.data[at + 2] = flash * 255; this.data[at + 3] = kind;
  }

  /** Show the whole comb, with some space around it. */
  fit(space = 1.06) {
    const aspect = this.canvas.width / this.canvas.height;
    Object.assign(this.camera, { x: 0, y: 0, high: 2 * Math.max(this.halfHigh, this.halfWide / aspect) * space });
  }

  view() {
    const { x, y, high, turn, tilt } = this.camera;
    const lens = 3.2; const far = (high / 2) * lens;
    const ahead = [-Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), -Math.cos(turn) * Math.cos(tilt)];
    const right = [Math.cos(turn), 0, -Math.sin(turn)];
    const up = [right[1] * ahead[2] - right[2] * ahead[1], right[2] * ahead[0] - right[0] * ahead[2], right[0] * ahead[1] - right[1] * ahead[0]];
    return { eye: [x - ahead[0] * far, y - ahead[1] * far, -ahead[2] * far], right, up, ahead, lens };
  }

  draw(many = 1) {
    const { gl, at, canvas } = this;
    const view = this.view();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.wide, this.half[1] * 2 + 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.data);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    for (const name of ['eye', 'right', 'up', 'ahead']) gl.uniform3fv(at[name], view[name]);
    gl.uniform1f(at.lens, view.lens); gl.uniform1i(at.many, many);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The cell under a point of the page, or -1. */
  pick(clientX, clientY) {
    const box = this.canvas.getBoundingClientRect();
    const { eye, right, up, ahead, lens } = this.view();
    const px = ((clientX - box.left) / box.width * 2 - 1) * box.width / box.height;
    const py = 1 - (clientY - box.top) / box.height * 2;
    const ray = [0, 1, 2].map((i) => ahead[i] * lens + right[i] * px + up[i] * py);
    const t = -eye[2] / ray[2]; const x = eye[0] + ray[0] * t; const y = eye[1] + ray[1] * t;
    let best = null; let far = 1e9;
    for (const row of [-1, 0, 1].map((i) => Math.round(-y / ROW) + i)) {
      const odd = row & 1 ? 0.5 : 0; const column = Math.round(x - odd);
      const d = (column + odd - x) ** 2 + (-row * ROW - y) ** 2;
      if (d < far) { far = d; best = `${column},${row}`; }
    }
    return this.under.get(best) ?? -1;
  }
}
