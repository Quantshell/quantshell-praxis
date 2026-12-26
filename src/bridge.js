#!/usr/bin/env node
// A small MCP server that Claude or Codex starts beside each agent. It holds no
// logic: it passes each call to this tool over a private local socket.

import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { VERSION } from './version.js';

const [socketPath, tokenFile] = process.argv.slice(2);
const token = readFileSync(tokenFile, 'utf8').trim();
const socket = connect(socketPath);
const waiting = new Map();
let next = 1;

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const call = (method, params) => new Promise((resolve) => {
  waiting.set(next, resolve);
  socket.write(`${JSON.stringify({ id: next++, token, method, params })}\n`);
});

createInterface({ input: socket }).on('line', (line) => {
  const { id, result } = JSON.parse(line);
  waiting.get(id)?.(result);
  waiting.delete(id);
});
socket.on('error', () => process.exit(1));
socket.on('close', () => process.exit(0));

createInterface({ input: process.stdin }).on('line', async (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const { id, method, params } = message;
  if (id === undefined) return;
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'quantshell', version: VERSION } } });
  } else if (method === 'ping') {
    send({ id, result: {} });
  } else if (method === 'tools/list') {
    send({ id, result: { tools: await call('list') } });
  } else if (method === 'tools/call') {
    const { text, image, error } = await call('call', { name: params.name, args: params.arguments ?? {} });
    send({ id, result: { content: [{ type: 'text', text }, ...(image ? [{ type: 'image', data: image.data, mimeType: image.type }] : [])], isError: Boolean(error) } });
  } else {
    send({ id, error: { code: -32601, message: `Unknown method: ${method}` } });
  }
}).on('close', () => process.exit(0));
