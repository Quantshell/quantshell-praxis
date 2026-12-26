import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers.js';
import { beeSvg } from '../art/bees/pointer.js';
import { crew } from '../art/bees/crew.js';
import { Overlay, sizeOf } from '../src/overlay.js';
import { readRows, Screen } from '../src/screen.js';

const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc000110800c8019003012200021101031101', 'hex'); // 400 wide, 200 high
const answer = (view, rows, window = 7) => ({ text: `Current view ${view} · window ${window}\n${rows}`, image: { data: JPEG.toString('base64'), mimeType: 'image/jpeg' } });

/** A screen whose driver gives these answers, with an overlay that only writes down where the bee went. */
async function screen(...answers) {
  const calls = [];
  const places = [];
  const it = new Screen({ ask: async () => ({ allow: true }), show() {}, take: () => true, leave() {} });
  it.app = 'Notes';
  it.driver = { call: async (_, input) => { calls.push(structuredClone(input)); return answers.shift(); }, stop() {} };
  it.overlay = { over() {}, fly: async (at) => { places.push(at); }, close() {} };
  await it.look({});
  calls.length = 0;
  return { it, calls, places };
}

test('the size of a picture, and the place of a control', () => {
  assert.deepEqual(sizeOf(JPEG), [400, 200]);
  assert.equal(sizeOf(Buffer.from('nothing to see here at all')), null);
  assert.deepEqual(readRows('- [1] button "Save" @(100,50) 20x10').get(1), { line: 'button "Save"', at: [100, 50], name: 'Save' });
  assert.match(beeSvg(crew('worker-1')[1]), /#aeb9c4/);
});

test('the bee flies to a point, and to a control with a place, without another question to the driver', async () => {
  const { it, calls, places } = await screen(answer(1, '- [4] button "" @(100,50) 20x10'), answer(2, ''), answer(3, ''));
  await it.act({ view: 1, actions: [{ click: { row: 4 } }] });
  await it.act({ view: 2, actions: [{ click: { point: [200, 100] } }] });
  assert.deepEqual(places, [[0.25, 0.25], [0.5, 0.5]]);
  assert.deepEqual(calls.map((call) => call.view), [1, 2]);
});

test('for a control with a name it asks for the place, and stops if the window or the control is not the same', async () => {
  const same = await screen(answer(1, '- [4] button "Save"'), answer(2, '- [4] button "Save" @(300,150) 20x10'), answer(3, ''));
  await same.it.act({ view: 1, actions: [{ click: { row: 4 } }] });
  assert.deepEqual([same.calls[0].query, same.calls[1].view, same.places], ['"Save"', 2, [[0.75, 0.75]]]);
  for (const other of [answer(2, '- [4] button "Send" @(1,1) 2x2'), answer(2, '- [4] button "Save" @(1,1) 2x2', 8), answer(2, '')]) {
    const { it, calls } = await screen(answer(1, '- [4] button "Save"'), other);
    await assert.rejects(it.act({ view: 1, actions: [{ click: { row: 4 } }] }), /has changed/);
    assert.equal(calls.length, 1); // the step was not sent
  }
  // With more controls, the steps go exactly as the agent gave them.
  const two = await screen(answer(1, '- [4] button "Save"\n- [5] button "Send"'), answer(2, ''));
  await two.it.act({ view: 1, actions: [{ click: { row: 4 } }, { click: { row: 5 } }] });
  assert.deepEqual([two.calls.length, two.calls[0].view, two.places], [1, 1, [null]]);
});

test('no overlay without the colours of an agent', () => { assert.equal(Overlay.open({ fur: 'red' }), null); });
