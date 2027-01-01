// The local page. It listens on this computer only, and every request needs a secret
// that is new each time. The secret stops other web pages and other users on this
// computer from reading the project or answering permission requests.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { openedPage } from './instance.js';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { githubState, myRepositories } from './github.js';
import { checkThinking } from './config.js';
import { openLooks } from './looks.js';
import { NAME, WHAT } from '../web/name.js';
import { VERSION } from './version.js';

const FILES = Object.fromEntries([
  ...['index.html', 'name.js', 'marks.js', 'app.js', 'scene.js', 'hive.js', 'comb.js', 'bees.js', 'diff.js', 'repo.js', 'swarm.js', 'crowd.js', 'teams.js', 'modules.js', 'help.js', 'theme.css', 'font.css', 'style.css', 'look.js', 'colours.js', 'plex-sans.woff2', 'plex-mono-regular.woff2', 'plex-mono-semibold.woff2'].map((name) => [name, `../web/${name}`]),
  ['animals.js', '../art/bees/animals.js'], ['crew.js', '../art/bees/crew.js'],
  ...['hive', 'comb', 'model', 'move', 'cats', 'vec'].map((name) => [`3d/${name}.js`, `../art/bees/3d/${name}.js`]),
  ['angles.js', '../src/angles.js'], ['logo.svg', '../art/logo/praxis-dark-32.svg'], ['logo-large.svg', '../art/logo/praxis-dark.svg'], ['logo-light-large.svg', '../art/logo/praxis-light.svg'], ['logo-light.svg', '../art/logo/praxis-light-32.svg'], ['icon.svg', '../art/logo/praxis-icon-16.svg'],
]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

/** The choices of the form, and nothing else that a request could hold. */
const settle = ({ agents, lead, workers, browser, screen, inherit, costLimit, minutesPerJob, test, goal, thinking }) => ({
  agents, lead, workers, costLimit, minutesPerJob, browser: browser === true, screen: screen === true, inherit: inherit === true,
  test: test?.trim() || undefined, goal: goal?.trim() || undefined, thinking: thinking && checkThinking(thinking),
});

async function body(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 16_000_000) throw new Error('The request is too large.');
  }
  return text ? JSON.parse(text) : {};
}

export async function serve(app, port = 0) {
  // Only the server for pictures and pages from jobs can be shown inside this page.
  const looks = await openLooks();
  const headers = { ...HEADERS, 'Content-Security-Policy': `${HEADERS['Content-Security-Policy'].replace("img-src 'self'", `img-src 'self' ${looks}`)}; frame-src ${looks}; media-src ${looks}` };
  const secret = randomBytes(24).toString('hex');
  const expected = Buffer.from(`Bearer ${secret}`);
  const known = (request) => {
    const given = Buffer.from(request.headers.authorization ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const actions = {
    start: async (choices) => {
      const chosen = settle(choices);
      if (chosen.thinking) app.keepThinking(chosen.thinking);
      await app.start(choices.job, { ...chosen, files: choices.files, after: choices.after });
    },
    schedule: ({ job, when, auto, choices, ...change }) => app.schedule({ ...change, job, when, auto, ...(choices ? { choices: settle(choices) } : {}) }),
    swarm: async (choices) => { await app.freshPractice(); if (choices.subject?.kind === 'sources') throw new Error('Research is only in practice for now.'); app.swarm(choices); },
    fix: (choices) => { app.fix(choices); },
    approve: ({ level }) => { app.approve(level); },
    here: ({ here }) => { app.here = here === true; },
    halt: ({ id, agent }) => ({ ok: app.job(id).stopAgent(agent) }),
    parts: () => app.suggest(),
    wrap: ({ id }) => { app.job(id).wrapUp?.(); },
    show: ({ id }) => { app.show(id); },
    modules: (change) => app.modules(change),
    memory: (change) => { app.remember(change); },
    resume: ({ id }) => { app.resume(id); },
    answer: ({ id, value }) => ({ ok: app.answer(id, value) }),
    message: ({ job, to, text }) => { if (String(text).trim()) app.job(job).message('the person', to, text); },
    edit: ({ job, ...change }) => app.job(job).edit(change),
    stop: ({ id }) => { app.stop(id); },
    refresh: () => app.lookAgain(),
    use: ({ id, on }) => app.use(id, on !== false),
    choose: ({ path }) => app.choose(path),
    setup: ({ path }) => app.setUp(path),
    practice: () => app.openPractice(),
    crowd: ({ kind }) => (kind === 'research' ? app.practiseResearch() : app.practiseLarge()),
    close: () => app.closeProject(),
    repo: (choices) => app.repoDo(choices),
    clone: (choices) => app.cloneProject(choices),
    repositories: async () => ({ github: await githubState(true), list: await myRepositories().catch(() => []) }),
    browser: () => app.addBrowser(),
    screen: () => app.addScreen(),
    screenoff: () => { app.stopScreen(); },
    report: async (page) => ({ text: await app.report(page) }),
    crash: () => { app.forgetCrash(); },
    version: async ({ do: way }) => { const version = await app.change(way); setTimeout(() => process.emit('SIGINT'), 400); return { version }; },
    quit: () => { setTimeout(() => process.emit('SIGINT'), 200); },
    agent: (changes) => { app.saveAgent(changes); },
    accept: ({ mark }) => { app.acceptAgent(mark); },
  };

  const server = createServer(async (request, response) => {
    const send = (status, content, type = 'application/json') => {
      response.writeHead(status, { ...headers, 'Content-Type': type });
      response.end(typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
    };
    try {
      const address = `127.0.0.1:${server.address().port}`;
      if (request.headers.host !== address) return send(403, { error: 'Wrong address.' });
      const { pathname } = new URL(request.url, `http://${address}`);
      if (request.method === 'GET' && !pathname.startsWith('/api/')) {
        const name = pathname === '/' ? 'index.html' : pathname.slice(1);
        if (!Object.hasOwn(FILES, name)) return send(404, { error: 'Not found.' });
        const file = await readFile(new URL(FILES[name], import.meta.url));
        return send(200, name === 'index.html' ? String(file).replaceAll('{{name}}', NAME).replaceAll('{{short}}', NAME.split(' ').at(-1)).replaceAll('{{what}}', WHAT[0].toUpperCase() + WHAT.slice(1)) : file, TYPES[extname(name)]);
      }
      if (!known(request)) return send(401, { error: `This page is from an earlier start. Open ${NAME} again.` });
      if (request.method === 'GET' && pathname === '/api/ping') return send(200, { name: 'quantshell-praxis', version: VERSION, jobs: app.jobs.size });
      if (request.method === 'GET' && pathname === '/api/events') return stream(app, request, response);
      if (request.method === 'GET' && pathname === '/api/diff') return send(200, { diff: await app.run?.fullDiff() ?? '' });
      if (request.method === 'GET' && pathname.startsWith('/api/agent/')) return send(200, app.run?.whole?.(decodeURIComponent(pathname.slice('/api/agent/'.length))) ?? {});
      if (request.method === 'GET' && pathname === '/api/repo') return send(200, await app.repo());
      if (request.method === 'GET' && pathname === '/api/files') return send(200, { files: await app.run?.files() ?? [] });
      if (request.method === 'GET' && pathname.startsWith('/api/file/')) return send(200, await app.run?.file(decodeURIComponent(pathname.slice('/api/file/'.length))) ?? {});
      if (request.method === 'GET' && pathname.startsWith('/api/page/')) {
        const picture = app.run?.picture(pathname.split('/').at(-1));
        return picture ? send(200, picture, 'image/jpeg') : send(404, { error: 'No picture.' });
      }
      const action = actions[pathname.replace('/api/', '')];
      if (request.method !== 'POST' || !action) return send(404, { error: 'Not found.' });
      return send(200, (await action(await body(request))) ?? { ok: true });
    } catch (error) {
      app.problem(error);
      return response.headersSent ? response.end() : send(400, { error: error.message });
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
  const closed = openedPage(server.address().port);
  return { url: `http://127.0.0.1:${server.address().port}/#${secret}`, close: () => { closed(); server.close(); server.closeAllConnections(); } };
}

/** Send the whole state, at most ten times a second, whenever it changes. */
function stream(app, request, response) {
  response.writeHead(200, { ...HEADERS, 'Content-Type': 'application/x-ndjson' });
  let timer = null;
  let last = '';
  const push = async () => {
    timer = null;
    const next = JSON.stringify(await app.view());
    if (next !== last && !response.destroyed) response.write(`${next}\n`);
    last = next;
  };
  const soon = () => { timer ??= setTimeout(push, 100); };
  app.on('change', soon);
  app.pages = (app.pages ?? 0) + 1;
  request.on('close', () => { app.pages -= 1; app.here = false; app.off('change', soon); clearTimeout(timer); });
  push();
}
