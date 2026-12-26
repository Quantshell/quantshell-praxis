import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addBook } from '../src/index.js';

test('a book is added to the shelf', () => {
  assert.equal(addBook([], { title: 'Emma', author: 'Jane Austen' }).length, 1);
});

test('a book needs a title', () => {
  assert.throws(() => addBook([], {}), /title/);
});
