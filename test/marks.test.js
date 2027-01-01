// The marks that agents write in their text, as the page shows them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marks } from '../web/marks.js';

test('code, bold, headings and lists lose their marks', () => {
  assert.deepEqual(marks('Nothing checks `toText`: add a **test**.'), [['', 'Nothing checks '], ['code', 'toText'], ['', ': add a '], ['strong', 'test'], ['', '.']]);
  assert.deepEqual(marks('## Minor\n- **One.** a\n* two'), [['strong', 'Minor'], ['', '\n• '], ['strong', 'One.'], ['', ' a\n• two']]);
  assert.deepEqual(marks('See:\n```js\nconst a = `b`;\n```\nDone'), [['', 'See:\n'], ['code', 'const a = `b`;'], ['', '\nDone']]);
  assert.deepEqual(marks('A title of `\'  \'` and ``a`b``'), [['', 'A title of '], ['code', "'  '"], ['', ' and '], ['code', 'a`b']]);
});

test('text that only looks like a mark stays as it is', () => {
  for (const text of ['2 ** 3 ** 4', 'a * b', 'one ` tick', '-5 degrees', '#12 is open', 'src/**/*.js', 'src/**/*.js and lib/**/*.js', '<b>x</b>', 'x\n\ny', '']) assert.equal(marks(text).map(([, piece]) => piece).join(''), text);
  assert.deepEqual(marks('<img onerror=x>'), [['', '<img onerror=x>']]);
  assert.deepEqual(marks('```\nnot closed'), [['code', 'not closed']]);
});

test('a very long text is read at once', () => {
  const start = Date.now();
  for (const piece of ['`', '**a', '**', '` a', '# ']) marks(piece.repeat(20_000));
  assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`);
});
