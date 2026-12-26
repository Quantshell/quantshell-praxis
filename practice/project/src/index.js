export function addBook(shelf, book) {
  if (!book.title) throw new Error('A book needs a title.');
  return [...shelf, book];
}

export { toText } from './text-export.js';
