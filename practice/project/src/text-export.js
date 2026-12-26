export function toText(shelf) {
  return shelf.map((book) => `${book.title} (${book.author})`).join('\n');
}
