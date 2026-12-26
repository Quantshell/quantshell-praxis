// Try the bee by eye on a Mac, without screen control and without any other app:
//   node test/overlay-try.mjs
// It opens one empty window of its own, and the bee sits on it, flies to four places in it, and goes.
import { spawn } from 'node:child_process';
import { crew } from '../art/bees/crew.js';
import { Overlay } from '../src/overlay.js';

const WINDOW = `ObjC.import('Cocoa'); function run() { const app = $.NSApplication.sharedApplication; app.setActivationPolicy(1); app.finishLaunching;
  const w = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(300, 300, 640, 420), 1, 2, false); w.title = 'Bee test'; w.orderFrontRegardless; console.log(w.windowNumber);
  for (let i = 0; i < 200; i += 1) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1)); }`;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', WINDOW], { stdio: ['ignore', 'inherit', 'pipe'] });
const number = await new Promise((resolve, reject) => { child.stderr.on('data', (text) => { const found = /\d+/.exec(text); if (found) resolve(Number(found[0])); else reject(new Error(String(text))); }); });
const bee = Overlay.open(crew('worker-2')[1], 'inherit');
if (!bee) throw new Error('The bee is for macOS only.');
let error = '';
bee.child.on('close', (code) => { error = `The overlay ended early (${code}).`; });
bee.over(number);
await wait(2500);
for (const at of [[0.25, 0.3], [0.75, 0.3], [0.75, 0.8], [0.25, 0.8]]) { await bee.fly(at); console.log(`The point of the bee is now at ${at.map((part) => `${part * 100}%`).join(', ')} of the window.`); await wait(1500); }
await bee.fly(null);
await wait(1000);
if (error) { console.error(error); process.exitCode = 1; } else console.log('The bee started and flew. Say if it looked right.');
bee.close();
child.kill();
