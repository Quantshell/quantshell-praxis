import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looseEnds } from './find.js';

const titles = (name, text) => looseEnds(name, text).map((item) => item.title);

test('finds what was left behind, with its line', () => {
  assert.deepEqual(looseEnds('src/a.js', 'ok();\n  debugger;\n'), [{ title: 'Debugger stop', level: 'high', where: 'src/a.js:2' }]);
  assert.deepEqual(titles('a.test.js', "test.only('x', () => {});"), ['Test that runs alone, so the others are skipped']);
  assert.deepEqual(titles('notes.md', '<<<<<<< HEAD'), ['Unfinished merge']);
});

test('leaves ordinary lines and command line output alone', () => {
  assert.deepEqual(titles('src/cli.js', 'console.log(answer);'), []);
  assert.deepEqual(titles('page.html', 'a debugger is a tool'), []);
});
