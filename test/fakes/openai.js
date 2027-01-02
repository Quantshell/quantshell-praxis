// A tiny local stand-in for the OpenAI Responses API, for tests. It follows a script; no AI runs.
import { createServer } from 'node:http';
import { roleOf } from './anthropic.js';

const shell = (command, more = {}) => ['exec_command', { cmd: command, ...more }];
const own = (name, args) => [name, args, 'mcp__quantshell'];
export const SCRIPT = {
  plan: [shell('cat old.txt'), own('submit_plan', { summary: 'One small task.', tasks: [{ title: 'Say hello', detail: 'Add hello.js and remove old.txt.' }] })],
  work: [
    shell('echo \'console.log("hello");\' > hello.js'),
    shell('touch "$HOME/outside.txt"'),
    shell('env'),
    shell('cat "$HOME/.npmrc"; ls "$HOME"; cat "$HOME/Documents/letter.txt"; git log --oneline; node -p \'"node " + 2\'; cat hello.js'),
    shell('rm old.txt && touch "$HOME/asked.txt"', { sandbox_permissions: 'require_escalated', justification: 'Remove the old file' }),
    own('finish_task', { summary: 'hello.js is added.' }),
  ],
  goal: [own('submit_goal', { met: true, why: 'hello.js says hello.' })],
  review: [own('submit_review', { summary: 'It says hello.', concerns: [] })],
};

export async function fakeCodex() {
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    if (request.method !== 'POST' || !request.url.endsWith('/responses')) { response.writeHead(404).end('{}'); return; }
    const body = JSON.parse(text);
    requests.push({ ...body, key: request.headers.authorization });
    const role = roleOf(text);
    const step = body.input.filter((item) => item.type === 'function_call').length;
    const next = SCRIPT[role]?.[step];
    const id = requests.length;
    const item = next
      ? { type: 'function_call', id: `fc_${id}`, call_id: `call_${id}`, name: next[0], arguments: JSON.stringify(next[1]), ...(next[2] ? { namespace: next[2] } : {}) }
      : { type: 'message', id: `msg_${id}`, role: 'assistant', content: [{ type: 'output_text', text: 'Done.', annotations: [] }] };
    const events = [
      { type: 'response.created', response: { id: `resp_${id}` } },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: { id: `resp_${id}`, output: [item], usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 120 } } },
    ];
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  const config = () => `model_provider = "fake"\nmodel = "gpt-5-codex"\n[model_providers.fake]\nname = "Fake"\nbase_url = "${url}"\nwire_api = "responses"\nenv_key = "FAKE_KEY"\n`;
  return { url, config, requests, close: () => { server.close(); server.closeAllConnections(); } };
}
