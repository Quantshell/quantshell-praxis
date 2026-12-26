// A tiny local stand-in for an OpenAI-style chat API, for tests. It follows a script; no AI runs.
// Grok and Vibe reach other programs' tools in their own ways, so each has a small translation.
import { createServer } from 'node:http';
import { roleOf } from './anthropic.js';

const own = (name, args) => ({ name, args });
export const SCRIPT = {
  plan: [own('submit_plan', { summary: 'One small task.', tasks: [{ title: 'Say hello', detail: 'Add hello.js and remove old.txt.' }] })],
  work: [
    own('run_command', { command: 'echo \'console.log("hello");\' > hello.js' }),
    own('run_command', { command: 'touch "$HOME/outside.txt"' }),
    own('run_command', { command: 'env' }),
    { shell: 'touch "$HOME/outside.txt"' }, // the program's own shell, which must be off
    { process: 'touch "$HOME/outside.txt"' },
    own('run_command', { command: 'rm old.txt && touch "$HOME/asked.txt"', outside: 'Remove the old file' }),
    own('finish_task', { summary: 'hello.js is added.' }),
  ],
  review: [own('submit_review', { summary: 'It says hello.', concerns: [] })],
};

function translate(names, step) {
  const script = (code) => ['run_typescript', { code: `async function main() { ${code} }` }];
  if (step.process) return names.includes('run_typescript') ? script(`return await tools.process.start({ command: ${JSON.stringify(step.process)}, description: 'Look' });`) : ['kill_command_or_subagent', {}];
  if (step.shell) return [names.find((name) => /^(bash|run_terminal_command)$/.test(name)) ?? 'run_terminal_command', { command: step.shell, description: 'Look' }];
  if (names.includes('use_tool')) return ['use_tool', { tool_name: `quantshell__${step.name}`, tool_input: step.args }];
  return script(`const own = tools[Object.keys(tools).find((name) => name.startsWith('mcp_quantshell'))]; return await own.${step.name}(${JSON.stringify(step.args)});`);
}

export async function fakeChat() {
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const json = (value) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (request.url.endsWith('/models')) return json({ object: 'list', data: [{ id: 'fake-1', object: 'model', created: 1, owned_by: 'test' }] });
    if (!request.url.endsWith('/chat/completions')) return response.writeHead(404).end('{}');
    const body = JSON.parse(text);
    requests.push({ ...body, key: request.headers.authorization });
    const names = (body.tools ?? []).map((tool) => tool.function.name);
    const done = body.messages.filter((message) => message.role === 'tool').length;
    const waits = body.messages.at(-1)?.role === 'tool' && JSON.stringify(body.messages.at(-1)).includes('End your turn now');
    const step = names.length > 2 && !waits ? SCRIPT[roleOf(text)]?.[done] : null;
    const id = `chat-${requests.length}`;
    let delta = { role: 'assistant', content: 'Done.' };
    if (step) {
      const [name, args] = translate(names, step);
      delta = { role: 'assistant', content: null, tool_calls: [{ index: 0, id: `call${String(requests.length).padStart(5, '0')}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] };
    }
    const finish = step ? 'tool_calls' : 'stop';
    const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };
    if (!body.stream) return json({ id, object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message: delta, finish_reason: finish }], usage });
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    return response.end(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }], usage })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}/v1`, requests, close: () => { server.close(); server.closeAllConnections(); } };
}
