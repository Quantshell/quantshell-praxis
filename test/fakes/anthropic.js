// A tiny local stand-in for the Claude API, for tests. It follows a script; no AI runs.
import { createServer } from 'node:http';

const Q = 'mcp__quantshell__';
export const SCRIPT = {
  plan: [
    ['Read', (dir) => ({ file_path: `${dir}/old.txt` })],
    [`${Q}submit_plan`, () => ({ summary: 'One small task.', tasks: [{ title: 'Say hello', detail: 'Add hello.js and remove old.txt.' }] })],
  ],
  work: [
    ['Write', (dir) => ({ file_path: `${dir}/hello.js`, content: 'console.log("hello");\n' })],
    ['Bash', () => ({ command: 'touch "$HOME/outside.txt"', description: 'Write outside the copy' })],
    ['Bash', () => ({ command: 'env', description: 'Look for keys' })],
    ['Bash', () => ({ command: 'cat "$HOME/.npmrc"; ls "$HOME"; cat "$HOME/Documents/letter.txt"; git log --oneline; node -p \'"node " + 2\'; cat hello.js', description: 'Look for sign-ins' })],
    ['Bash', () => ({ command: 'rm old.txt', description: 'Remove the old file' })],
    [`${Q}finish_task`, () => ({ summary: 'hello.js is added.' })],
  ],
  browse: [
    [`${Q}start_server`, () => ({ command: 'exec python3 -m http.server $PORT --bind 127.0.0.1' })],
    [`${Q}browser_navigate`, (_dir, text) => ({ url: `http://127.0.0.1:${text.match(/PORT was (\d+)/)[1]}/old.txt` })],
    [`${Q}browser_snapshot`, () => ({})],
    [`${Q}browser_take_screenshot`, () => ({ type: 'jpeg' })],
    [`${Q}finish_task`, () => ({ summary: 'The page opens.' })],
  ],
  screen: [
    [`${Q}screen_apps`, () => ({})],
    [`${Q}screen_use`, () => ({ app: 'xterm', reason: 'Run a command.' })],
    [`${Q}screen_use`, () => ({ app: 'gnome-calculator', reason: 'Add two numbers.' })],
    [`${Q}screen`, (_dir, text) => ({ view: viewOf(text), actions: [{ click: { name: '7' } }, { click: { name: '+' } }, { click: { name: '5' } }] })],
    // The calculator tells other programs its text late, one look behind for each click, so look more than once.
    [`${Q}screen`, () => ({ wait_ms: 1000 })],
    [`${Q}screen`, () => ({ wait_ms: 1000 })],
    [`${Q}screen`, () => ({ wait_ms: 1000 })],
    [`${Q}screen`, (_dir, text) => ({ view: viewOf(text), actions: [{ click: { name: 'Close' } }] })],
    [`${Q}screen_done`, () => ({})],
    [`${Q}finish_task`, () => ({ summary: 'The calculator works.' })],
  ],
  goal: [[`${Q}submit_goal`, () => ({ met: true, why: 'hello.js says hello.' })]],
  review: [[`${Q}submit_review`, () => ({ summary: 'It says hello.', concerns: [] })]],
};

const viewOf = (text) => Number([...text.matchAll(/Current view (\d+)/g)].at(-1)[1]);

export function roleOf(text) {
  return text.includes('Now you plan') ? 'plan' : text.includes('You are a worker') ? 'work' : text.includes('changes are now combined') ? 'review' : text.includes('You check one thing') ? 'goal' : null;
}

export async function fakeClaude() {
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const path = request.url.split('?')[0];
    if (path !== '/v1/messages') { response.writeHead(404, { 'Content-Type': 'application/json' }).end('{"type":"error","error":{"type":"not_found_error","message":"not here"}}'); return; }
    const body = JSON.parse(text);
    requests.push({ ...body, key: request.headers['x-api-key'] });
    const system = JSON.stringify(body.system ?? '');
    const role = roleOf(system) === 'work' && body.tools?.some((tool) => tool.name === `${Q}browser_navigate`) ? 'browse' : roleOf(system) === 'work' && body.tools?.some((tool) => tool.name === `${Q}screen_use`) ? 'screen' : roleOf(system);
    const step = body.messages.filter((message) => message.role === 'assistant').length;
    const dir = text.match(/working directory: ([^\\"]+)/i)?.[1];
    const next = role && body.tools?.length ? SCRIPT[role][step] : null;
    const block = next ? { type: 'tool_use', id: `toolu_${requests.length}`, name: next[0], input: {} } : { type: 'text', text: '' };
    const delta = next ? { type: 'input_json_delta', partial_json: JSON.stringify(next[1](dir, text)) } : { type: 'text_delta', text: 'Done.' };
    const events = [
      { type: 'message_start', message: { id: `msg_${requests.length}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: block },
      { type: 'content_block_delta', index: 0, delta },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: next ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } },
      { type: 'message_stop' },
    ];
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => { server.close(); server.closeAllConnections(); } };
}
