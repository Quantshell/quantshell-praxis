// Modules add to this tool without changing it. A module is a folder with a module.json
// and, if it needs one, a small program that speaks MCP. The program runs behind a wall
// that gives it only what module.json asks for and the person has allowed.
// docs/modules.md describes the format. MODULES_VERSION changes when that format does.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stateRoot } from './config.js';
import { setUpGit } from './projects.js';
import { checkSandbox, killGroup, startModule } from './sandbox.js';
import { clip, oneLine, plain } from './text.js';

export const MODULES_VERSION = 1;
const FILES = ['none', 'read', 'write'];
const REVIEWS = ['code', 'document', 'design'];
const LEVELS = ['high', 'medium', 'low'];
const MOST_FILES = 300;
const MOST_BYTES = 10_000_000;
const MOST_VIEW = 6_000_000;
const ID = /^[a-z][a-z0-9-]{1,23}$/;
const VIEW = /^[a-zA-Z0-9][\w-]{0,59}\.html$/;
const TOOL = /^[a-z][a-z0-9_]{0,23}$/;
const EXAMPLE = fileURLToPath(new URL('../modules/', import.meta.url));
// Parts of this tool that are modules too. They come with it and are on at the start. A person can
// turn one off, or use another version of it, which has the same id.
const BUILT_IN = join(EXAMPLE, 'built-in');
const SKIP = new Set(['.git', 'node_modules', '.DS_Store']);

const store = () => join(stateRoot(), 'modules');
export const workshop = () => join(stateRoot(), 'workshop');

// ---- Reading a module --------------------------------------------------------------

/** The files of a module and one mark for all of them. Any change to a file changes the mark. */
function contents(folder) {
  const files = [];
  let bytes = 0;
  const hash = createHash('sha256');
  const walk = (at) => {
    for (const name of readdirSync(at).sort()) {
      if (SKIP.has(name)) continue;
      const path = join(at, name);
      const info = lstatSync(path);
      if (info.isDirectory()) { walk(path); continue; }
      if (!info.isFile()) throw new Error(`${relative(folder, path)} is a link. A module may only have files of its own.`);
      bytes += info.size;
      files.push(relative(folder, path));
      if (files.length > MOST_FILES || bytes > MOST_BYTES) throw new Error(`A module may have at most ${MOST_FILES} files and ${MOST_BYTES / 1e6} MB.`);
      const data = readFileSync(path);
      hash.update(`${files.at(-1)}\0${data.length}\0${info.mode & 0o100 ? 'x' : '-'}\0`).update(data);
    }
  };
  walk(folder);
  return { files, mark: hash.digest('hex') };
}

/** Read and check module.json. Unknown words are an error, so that nobody misses a permission. */
export function readModule(folder) {
  const file = join(folder, 'module.json');
  if (!existsSync(file)) throw new Error('This folder has no module.json.');
  const { files, mark } = contents(folder);
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { throw new Error(`module.json is not valid JSON: ${error.message}`); }
  const only = (object, names, where) => {
    if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error(`${where} must be an object.`);
    const strange = Object.keys(object).find((name) => !names.includes(name));
    if (strange) throw new Error(`${where} has "${oneLine(strange, 40)}", which this version does not know.`);
  };
  only(data, ['praxis', 'id', 'name', 'version', 'description', 'author', 'license', 'run', 'uses', 'adds'], 'module.json');
  if (data.praxis !== MODULES_VERSION) throw new Error(`This module is made for version ${oneLine(String(data.praxis), 20)} of the module format. This tool has version ${MODULES_VERSION}.`);
  if (!ID.test(data.id ?? '')) throw new Error('The id must be 2 to 24 small letters, digits or hyphens, and start with a letter.');
  for (const [name, most] of [['name', 40], ['version', 20], ['description', 300]]) {
    if (typeof data[name] !== 'string' || !data[name].trim() || data[name].length > most) throw new Error(`module.json needs a ${name} of at most ${most} characters.`);
  }
  const uses = data.uses ?? {};
  only(uses, ['files'], 'uses');
  const access = uses.files ?? 'none';
  if (!FILES.includes(access)) throw new Error('uses.files must be "none", "read" or "write".');
  const adds = data.adds ?? {};
  only(adds, ['tools', 'check', 'reviews', 'view'], 'adds');
  const tools = adds.tools ?? [];
  if (!Array.isArray(tools) || tools.length > 12 || tools.some((name) => !TOOL.test(name))) throw new Error('adds.tools must list at most 12 tool names.');
  if (adds.check !== undefined && !TOOL.test(adds.check)) throw new Error('adds.check must be the name of one tool.');
  const reviews = adds.reviews ?? [];
  if (!Array.isArray(reviews) || REVIEWS.some((kind) => reviews.filter((review) => review?.for === kind).length > 12)) throw new Error('adds.reviews must be a list, with at most 12 for each kind.');
  for (const review of reviews) {
    only(review, ['for', 'title', 'ask'], 'A review');
    if (!REVIEWS.includes(review.for) || typeof review.title !== 'string' || typeof review.ask !== 'string' || !review.title.trim()) throw new Error('A review needs for (code, document or design), title and ask.');
  }
  const { view } = adds;
  if (view !== undefined) {
    only(view, ['title', 'file'], 'adds.view');
    if (typeof view.title !== 'string' || !view.title.trim() || view.title.length > 40) throw new Error('adds.view needs a title of at most 40 characters.');
    if (typeof view.file !== 'string' || !VIEW.test(view.file)) throw new Error('adds.view.file must be the plain name of an .html file.');
    if (!files.includes(view.file)) throw new Error(`adds.view names ${view.file}, which is not in the module.`);
    if (lstatSync(join(folder, view.file)).size > MOST_VIEW) throw new Error(`The page of a module may have at most ${MOST_VIEW / 1e6} MB.`);
  }
  const { run } = data;
  const needsProgram = tools.length > 0 || adds.check !== undefined;
  if (run !== undefined && (!Array.isArray(run) || !run.length || run.length > 10 || run.some((word) => typeof word !== 'string' || !word || word.startsWith('/') || word.split(/[\\/]/).includes('..')))) throw new Error('run must be a list, such as ["node", "main.js"], with paths inside the module.');
  if (run !== undefined && (run[0] !== 'node' || !run[1])) throw new Error('A module\'s program must be for Node: ["node", "main.js"].');
  if (run && !files.includes(run[1])) throw new Error(`run names ${oneLine(run[1], 60)}, which is not in the module.`);
  if (needsProgram && !run) throw new Error('Tools and checks need run, the program that gives them.');
  if (!needsProgram && !reviews.length && !view) throw new Error('This module adds nothing.');
  return {
    id: data.id, name: oneLine(data.name, 40), version: oneLine(data.version, 20), description: oneLine(data.description, 300),
    author: data.author ? oneLine(String(data.author), 80) : null, license: data.license ? oneLine(String(data.license), 40) : null,
    run: run ?? null, uses: { files: access }, files, mark, folder,
    adds: { tools, check: adds.check ?? null, view: view ? { title: oneLine(view.title, 40), file: view.file } : null, reviews: reviews.map((review) => ({ for: review.for, title: oneLine(review.title, 60), ask: plain(review.ask).slice(0, 1000) })) },
  };
}

// ---- A running module --------------------------------------------------------------

export class Running {
  /** `copy` is the one folder of the project that the module may see, if it may see any. */
  constructor(module, copy) { Object.assign(this, { module, copy, waiting: new Map(), next: 1, errors: '' }); }

  async start(seconds = 15) {
    const { works, why } = await checkSandbox();
    if (!works) throw new Error(`modules with a program need the sandbox, and ${why}`);
    const { module } = this;
    const { files } = module.uses;
    this.child = startModule(module.run, { home: module.folder, copy: files === 'none' ? null : this.copy, write: files === 'write' && !this.readOnly });
    const closed = (code, signal) => {
      if (signal && !this.over && !this.errors) this.errors = `the system ended it with ${signal}`;
      this.over = true;
      for (const { reject } of this.waiting.values()) reject(new Error(`the module stopped${this.errors ? `: ${oneLine(this.errors, 300)}` : ''}`));
      this.waiting.clear();
    };
    this.child.on('error', closed).on('close', closed);
    this.child.stdin.on('error', () => {});
    this.child.stderr.setEncoding('utf8').on('data', (text) => { this.errors = (this.errors + text).slice(-2000); });
    let size = 0;
    this.child.stdout.on('data', (data) => { size += data.length; if (size > 20_000_000) this.stop(); }); // a program that never stops writing
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const call = this.waiting.get(message?.id);
      if (!call) return;
      this.waiting.delete(message.id);
      if (message.error) call.reject(new Error(oneLine(String(message.error.message ?? 'it failed'), 300))); else call.resolve(message.result);
    });
    await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'quantshell-praxis', version: String(MODULES_VERSION) } }, seconds);
    this.child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const listed = (await this.request('tools/list', {}, seconds))?.tools ?? [];
    const { tools, check } = module.adds;
    const find = (name) => {
      const tool = listed.find((item) => item?.name === name);
      if (!tool) throw new Error(`the module says that it has the tool ${name}, but its program does not give it`);
      return tool;
    };
    if (check) find(check);
    // A tool that module.json does not name stays hidden, so that the person has seen every name.
    this.tools = tools.map(find).map((tool) => ({
      own: tool.name, name: toolName(module.id, tool.name),
      description: `From the module ${module.name}. ${plain(String(tool.description ?? '')).slice(0, 1000)}`,
      inputSchema: tool.inputSchema?.type === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
      annotations: { readOnlyHint: module.uses.files !== 'write' },
    }));
    return this;
  }

  request(method, params, seconds) {
    return new Promise((resolve, reject) => {
      if (this.over) { reject(new Error('the module has stopped')); return; }
      const id = this.next++;
      const timer = setTimeout(() => { this.waiting.delete(id); this.stop(); reject(new Error(`the module gave no answer in ${seconds} seconds`)); }, seconds * 1000);
      const done = (settle) => (value) => { clearTimeout(timer); settle(value); };
      this.waiting.set(id, { resolve: done(resolve), reject: done(reject) });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  async call(name, args = {}, seconds = 60) {
    const result = await this.request('tools/call', { name, arguments: args }, seconds);
    const text = (Array.isArray(result?.content) ? result.content : []).filter((item) => item?.type === 'text').map((item) => String(item.text)).join('\n');
    if (result?.isError) throw new Error(oneLine(text || 'it failed', 300));
    return { text: clip(plain(text), 20_000), data: result?.structuredContent };
  }

  stop() { this.over = true; if (this.child) killGroup(this.child); }
}

export const toolName = (id, name) => `mod_${id.replaceAll('-', '_')}_${name}`;

/** Run a module's check on the combined result. It only informs: a failure here never blocks the job. */
export async function runCheck(module, copy, files, base) {
  const checked = { id: module.id, name: module.name, ok: null, summary: '', items: [] };
  const running = Object.assign(new Running(module, copy), { readOnly: true }); // the tests have passed on exactly these files
  try {
    await running.start();
    const { data, text } = await running.call(module.adds.check, { files, base }, 120);
    const items = Array.isArray(data?.items) ? data.items : [];
    return {
      ...checked, ok: typeof data?.ok === 'boolean' ? data.ok : null, summary: oneLine(String(data?.summary ?? text), 300), more: Math.max(0, items.length - 50),
      items: items.slice(0, 50).map((item) => ({ title: oneLine(String(item?.title ?? ''), 200), where: item?.where ? oneLine(String(item.where), 200) : null, level: LEVELS.includes(item?.level) ? item.level : 'medium' })),
    };
  } catch (error) {
    return { ...checked, summary: `This check did not finish: ${error.message}.`, failed: true };
  } finally { running.stop(); }
}

// ---- The modules of this computer -----------------------------------------------------

export class Modules {
  read() {
    const file = join(store(), 'modules.json');
    if (!existsSync(file)) return {};
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      return data && typeof data === 'object' ? data : {};
    } catch { return {}; } // a broken list means no modules, never a tool that does not start
  }

  write(data) {
    mkdirSync(store(), { recursive: true, mode: 0o700 });
    const file = join(store(), 'modules.json');
    writeFileSync(`${file}.new`, JSON.stringify(data, null, 1), { mode: 0o600 });
    renameSync(`${file}.new`, file);
  }

  /** One module as it is kept. The mark must still fit, so nothing can change it after the person's yes. */
  load(id, mark) {
    const module = readModule(join(store(), id, mark));
    if (module.id !== id || module.mark !== mark) throw new Error('Its files have changed since you turned it on. Remove it and add it again.');
    return module;
  }

  /** The built-in modules that no version of the person replaces. */
  builtIn() {
    const data = this.read();
    return readdirSync(BUILT_IN).sort().filter((id) => !data[id]?.current).flatMap((id) => {
      try { return [{ module: readModule(join(BUILT_IN, id)), on: !data[id]?.off }]; } catch { return []; }
    });
  }

  /** The modules that the person added. */
  own() { return Object.entries(this.read()).filter(([id, entry]) => ID.test(id) && entry?.current); }

  list() {
    return [...this.builtIn().map(({ module, on }) => ({ ...show(module), on, back: null, builtIn: true })), ...this.own().map(([id, entry]) => {      const back = entry.previous ? this.versionOf(id, entry.previous) : null;
      try { return { ...show(this.load(id, entry.current)), on: Boolean(entry.on), back }; }
      catch (error) { return { id, name: id, on: false, problem: oneLine(error.message, 300), back }; }
    })];
  }

  versionOf(id, mark) { try { return this.load(id, mark).version; } catch { return null; } }

  /** The modules that are on and whole. A broken one is left out. */
  on() {
    return [
      ...this.builtIn().filter((item) => item.on).map((item) => item.module),
      ...this.own().filter(([, entry]) => entry.on).flatMap(([id, entry]) => { try { return [this.load(id, entry.current)]; } catch { return []; } }),
    ];
  }

  /** The page of a module, or null. Only the files that the person turned on count, so a change or Off ends it. */
  page(id, mark) {
    const module = this.on().find((item) => item.id === id && item.mark === mark);
    return module?.adds.view ? readFileSync(join(module.folder, module.adds.view.file)) : null;
  }

  /** Try a module apart from the running tool, and say what it is, before the person decides. */
  async look(folder) {
    const module = readModule(resolve(folder));
    const entry = this.read()[module.id];
    const now = this.list().find((item) => item.id === module.id);
    const card = { ...show(module), folder: module.folder, same: entry?.current === module.mark, replaces: now && !now.problem ? { version: now.version, uses: now.uses } : null };
    if (!module.run) return card;
    const empty = join(stateRoot(), 'tmp', `try-${process.pid}-${Date.now()}`);
    mkdirSync(empty, { recursive: true, mode: 0o700 });
    const running = new Running(module, empty);
    try {
      await running.start();
      return { ...card, tools: running.tools.map((tool) => ({ name: tool.own, description: oneLine(tool.description.slice(`From the module ${module.name}. `.length), 200) })) };
    } catch (error) { return { ...card, problem: oneLine(error.message, 300) }; }
    finally { running.stop(); rmSync(empty, { recursive: true, force: true }); }
  }

  /** Keep a copy of the module that the person has just seen, and turn it on. */
  add(folder, mark) {
    const module = readModule(resolve(folder));
    if (module.mark !== mark) throw new Error('The module has changed since you looked at it. Look at it again.');
    const to = join(store(), module.id, module.mark);
    if (!existsSync(to)) {
      const half = `${to}.new`;
      rmSync(half, { recursive: true, force: true });
      for (const file of module.files) { mkdirSync(dirname(join(half, file)), { recursive: true, mode: 0o700 }); cpSync(join(module.folder, file), join(half, file)); }
      renameSync(half, to);
    }
    this.load(module.id, module.mark);
    const data = this.read();
    const old = data[module.id];
    data[module.id] = { on: true, current: module.mark, previous: old?.current && old.current !== module.mark ? old.current : old?.previous ?? null };
    this.write(data);
    return module.name;
  }

  set(id, name) {
    const data = this.read();
    if (this.builtIn().some(({ module }) => module.id === id)) {
      if (!['on', 'off'].includes(name)) throw new Error('This module comes with this tool. You can turn it off.');
      data[id] = { off: name === 'off' };
      this.write(data);
      return;
    }
    const entry = Object.hasOwn(data, id) ? data[id] : null;
    if (!entry) throw new Error('That module is not here.');
    if (name === 'on') { this.load(id, entry.current); entry.on = true; }
    else if (name === 'off') entry.on = false;
    else if (name === 'back') {
      if (!entry.previous) throw new Error('There is no earlier version.');
      this.load(id, entry.previous);
      Object.assign(entry, { current: entry.previous, previous: entry.current });
    } else if (name === 'remove') { delete data[id]; }
    else throw new Error('Not found.');
    this.write(data);
    if (name === 'remove') rmSync(join(store(), id), { recursive: true, force: true });
  }

  /** Modules that are ready to be looked at: those made in the workshop, and the example. */
  offered() {
    const have = this.read();
    return [workshop(), EXAMPLE].flatMap((root) => (existsSync(root) ? readdirSync(root).filter((name) => existsSync(join(root, name, 'module.json'))).map((name) => join(root, name)) : []))
      .flatMap((folder) => {
        try {
          const module = readModule(folder);
          if (have[module.id]?.current === module.mark || (folder.startsWith(EXAMPLE) && (have[module.id] || existsSync(join(workshop(), module.id))))) return [];
          return [{ ...show(module), folder, update: Boolean(have[module.id]) }];
        } catch (error) { return [{ id: null, name: relative(dirname(folder), folder), folder, problem: oneLine(error.message, 300) }]; }
      });
  }
}

const show = ({ id, name, version, description, author, license, run, uses, adds, mark, files }) => ({ id, name, version, description, author, license, program: Boolean(run), uses, adds, mark, files: files.length });

/** A project of its own in which agents make modules, with the guide and a working example to copy. */
export async function makeWorkshop() {
  const folder = workshop();
  if (!existsSync(join(folder, 'package.json'))) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const guide = readFileSync(new URL('../docs/modules.md', import.meta.url), 'utf8');
    writeFileSync(join(folder, 'AGENTS.md'), `# Making a module\n\nEach folder here is one module. Copy \`example/\`, and change the copy. Do not change \`example/\` or this file. Every module has tests in a file that ends in \`.test.js\`. Run all of them with \`npm test\`. Use no packages.\n\n${guide.replace(/^# .*\n/, '')}`);
    writeFileSync(join(folder, 'CLAUDE.md'), '@AGENTS.md\n');
    writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: 'my-modules', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`);
    cpSync(join(EXAMPLE, 'loose-ends'), join(folder, 'example'), { recursive: true });
    renameSync(join(folder, 'example', 'module.json'), join(folder, 'example', 'module.example.json')); // so that it is not offered twice
  }
  await setUpGit(folder);
  return folder;
}
