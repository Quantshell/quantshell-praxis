// The private socket between the agents' bridges and this tool. Each agent has
// its own token, so a call always belongs to a known agent.

import { randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export class Hub {
  constructor() {
    this.agents = new Map();
    this.count = 0; // a file name is never used again, or two agents could share a token
    // Socket paths must be short on macOS, so this is /tmp and not the long per-user folder.
    this.dir = mkdtempSync('/tmp/qsb-');
    chmodSync(this.dir, 0o700);
    this.path = join(this.dir, 's');
  }

  listen() {
    this.server = createServer((socket) => this.serve(socket));
    return new Promise((resolve, reject) => this.server.once('error', reject).listen(this.path, resolve));
  }

  /** `handler` has list() and call(name, args). Returns the arguments that start its bridge. */
  register(handler) {
    const token = randomBytes(24).toString('hex');
    const file = join(this.dir, `${this.count += 1}.token`);
    writeFileSync(file, token, { mode: 0o600 });
    this.agents.set(token, handler);
    return { args: [this.path, file], remove: () => this.agents.delete(token) };
  }

  serve(socket) {
    socket.on('error', () => {});
    createInterface({ input: socket }).on('line', async (line) => {
      let request;
      try { request = JSON.parse(line); } catch { return socket.destroy(); }
      const agent = this.agents.get(request.token);
      if (!agent) return socket.destroy();
      let result;
      try {
        result = request.method === 'list' ? agent.list() : await agent.call(request.params.name, request.params.args);
      } catch (error) {
        result = { text: error.message, error: true };
      }
      if (!socket.destroyed) socket.write(`${JSON.stringify({ id: request.id, result })}\n`);
    }).on('error', () => {});
  }

  close() {
    this.server?.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}
