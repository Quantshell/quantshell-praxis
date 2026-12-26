// Shows the little bee over an app that an agent uses, on macOS. It is apart from screen
// control: it can only draw. Its window lets every click through, it reads no other window's
// contents, and nothing depends on it. If it does not start, screen control works as before.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beeSvg, TIP } from '../art/bees/pointer.js';
import { stateRoot } from './config.js';

const SCRIPT = fileURLToPath(new URL('overlay-mac.js', import.meta.url));
const FLIGHT = 450; // ms, so that the bee is at the place before the agent acts there

/** Width and height of a JPEG or PNG picture, or null. Exported for the tests. */
export function sizeOf(bytes) {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (bytes.readUInt16BE(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const kind = bytes[at + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

export class Overlay {
  /** Returns null where there is no overlay. */
  static open(coat, errors = 'ignore') {
    if (process.platform !== 'darwin' || !['fur', 'markings', 'eyes'].every((key) => /^#[0-9a-f]{6}$/i.test(coat?.[key] ?? ''))) return null;
    return new Overlay(coat, errors);
  }

  constructor(coat, errors) {
    const root = join(stateRoot(), 'tmp');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.folder = mkdtempSync(join(root, 'bee-'));
    this.state = { window: 0, at: null, step: 0 };
    writeFileSync(join(this.folder, 'bee.svg'), beeSvg(coat));
    this.write();
    this.child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', SCRIPT, this.folder, String(process.pid), String(TIP)], { stdio: ['ignore', 'ignore', errors], env: { PATH: '/usr/bin:/bin' } });
    this.child.on('error', () => { this.gone = true; }).on('close', () => { this.gone = true; });
  }

  write() {
    const file = join(this.folder, 'state.json');
    writeFileSync(`${file}.new`, JSON.stringify(this.state));
    renameSync(`${file}.new`, file); // so that the script never reads half a file
  }

  /** The window that the agent sees now, by the system's number. */
  over(window) { if (!this.gone && window && window !== this.state.window) { this.state = { ...this.state, window, at: null }; this.write(); } }

  /** Fly to a place, as parts of the window's width and height. Settles when the bee is there. Without a place it goes to the top edge. */
  async fly(at) {
    if (this.gone) return;
    const known = at?.every((part) => part >= 0 && part <= 1) ?? false;
    if (!known && !this.state.at) return;
    this.state = { ...this.state, at: known ? at : null, step: this.state.step + 1 };
    this.write();
    await new Promise((resolve) => { setTimeout(resolve, FLIGHT); });
  }

  close() {
    this.gone = true;
    this.child?.kill();
    rmSync(this.folder, { recursive: true, force: true });
  }
}
