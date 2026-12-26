// Speaks MCP over standard input and output, one JSON message on each line. Copy this
// file into a new module as it is. Never write anything else to standard output.

import { createInterface } from 'node:readline';

/** tools: { name: { description, inputSchema, run(args) } }. run returns text, or an object for a check. */
export function serve(name, tools) {
  const answer = (id, body) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`);
  const lines = createInterface({ input: process.stdin });
  lines.on('close', () => process.exit(0));
  lines.on('line', async (line) => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return; // a notice, which needs no answer
    if (method === 'initialize') answer(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' } } });
    else if (method === 'tools/list') answer(id, { result: { tools: Object.entries(tools).map(([tool, { description, inputSchema }]) => ({ name: tool, description, inputSchema })) } });
    else if (method === 'tools/call' && Object.hasOwn(tools, params.name)) {
      try {
        const result = await tools[params.name].run(params.arguments ?? {});
        const text = typeof result === 'string' ? result : JSON.stringify(result);
        answer(id, { result: { content: [{ type: 'text', text }], ...(typeof result === 'string' ? {} : { structuredContent: result }) } });
      } catch (error) { answer(id, { result: { content: [{ type: 'text', text: error.message }], isError: true } }); }
    } else answer(id, { error: { code: -32601, message: 'Not found' } });
  });
}
