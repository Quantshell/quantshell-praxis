// Pictures, pages and recordings from a job, for the person's page and for an agent that wants
// to look at its own drawing. Agents write them, so they come from a server of their own, with
// a secret in each address: a page can run its scripts, but it can load nothing except the files
// beside it, and it can reach neither the internet nor the page where the person gives answers.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const KINDS = {
  image: { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif' },
  page: { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8' },
  video: { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' },
};
const TYPES = {
  ...Object.assign({}, ...Object.values(KINDS)),
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};
/** 'image', 'page' or 'video', or null for a file that is not for looking at. */
export const kindOf = (file) => Object.keys(KINDS).find((kind) => Object.hasOwn(KINDS[kind], extname(file).toLowerCase())) ?? null;

const shares = new Map();
let origin = null;
let opening = null;

/** Start the server once. Gives its address. */
export function openLooks() {
  opening ??= new Promise((resolve, reject) => {
    const server = createServer(answer);
    server.once('error', reject).listen(0, '127.0.0.1', () => { origin = `http://127.0.0.1:${server.address().port}`; resolve(origin); });
    server.unref();
  });
  return opening;
}

// The page of a module is one file and may load nothing at all, not even from this server.
// Browsers do not follow the last word, webrtc, yet. docs/modules.md says what that means.
const ALONE = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; webrtc 'block'";

/** Give an address under which `read(path)` answers with a file's bytes, or null. With `alone`, a page can load nothing. */
export async function share(read, { alone = false } = {}) {
  await openLooks();
  const key = randomBytes(18).toString('hex');
  shares.set(key, { read, alone });
  return { base: `${origin}/${key}/`, end: () => shares.delete(key) };
}

async function answer(request, response) {
  const refuse = (status) => { response.writeHead(status).end(); };
  try {
    if (`http://${request.headers.host}` !== origin || !['GET', 'HEAD'].includes(request.method)) return refuse(403);
    const [, key, ...rest] = new URL(request.url, origin).pathname.split('/');
    const { read, alone } = shares.get(key) ?? {};
    const path = rest.map(decodeURIComponent).join('/');
    const bytes = read && path ? await read(path) : null;
    if (!bytes) return refuse(404);
    const base = `${origin}/${key}/`;
    const headers = {
      'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*', // a page without an origin of its own needs it for its modules and fonts
      'Content-Security-Policy': alone ? ALONE : `sandbox allow-scripts; default-src ${base} 'unsafe-inline' data: blob:; script-src ${base} 'unsafe-inline' 'unsafe-eval'; form-action 'none'; base-uri 'none'; webrtc 'block'`,
    };
    // Safari asks for a recording in parts.
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
    const from = range ? Number(range[1]) : 0;
    const to = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (range && from > to) { response.writeHead(416, { 'Content-Range': `bytes */${bytes.length}` }).end(); return undefined; }
    if (range) headers['Content-Range'] = `bytes ${from}-${to}/${bytes.length}`;
    response.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': to - from + 1 });
    return response.end(request.method === 'HEAD' ? undefined : bytes.subarray(from, to + 1));
  } catch { return response.headersSent ? response.end() : refuse(404); }
}

/** A file as it is in one commit, or null. The copy names its repository, as in git.js. */
export function fromCommit(copy, commit, path) {
  return new Promise((resolve) => {
    execFile('git', ['cat-file', 'blob', `${commit}:${path}`], { cwd: copy.path, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, env: { PATH: process.env.PATH, LC_ALL: 'C', GIT_DIR: copy.gitDir } }, (error, out) => resolve(error ? null : out));
  });
}
