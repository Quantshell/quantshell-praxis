// Agents write Markdown. This finds the few marks that make plain text hard to read: code, bold,
// headings and lists. It returns pieces of text, and the page puts each one in as text, never as HTML.

const INLINE = /(`+)(?!`)(.+?)(?<!`)\1(?!`)|(?<![\w/*])\*\*(?=[^\s*/])(.+?)(?<=[^\s/])\*\*(?![\w/*])/g;

/** @returns {['' | 'code' | 'strong', string][]} */
export function marks(text) {
  const out = [];
  const add = (kind, piece) => {
    if (!piece) return;
    if (!kind && out.at(-1)?.[0] === '') out.at(-1)[1] += piece;
    else out.push([kind, piece]);
  };
  const inline = (line) => {
    let at = 0;
    for (const found of line.matchAll(INLINE)) {
      add('', line.slice(at, found.index));
      if (found[2] !== undefined) add('code', found[2].trim() ? found[2].replace(/^ (.*) $/, '$1') : found[2]);
      else add('strong', found[3].replaceAll('`', ''));
      at = found.index + found[0].length;
    }
    add('', line.slice(at));
  };
  let fence = null; // the lines of a block of code
  const lines = String(text).split('\n');
  lines.forEach((line, index) => {
    const end = index < lines.length - 1 ? '\n' : '';
    if (/^\s*```/.test(line)) {
      if (fence) { add('code', fence.join('\n')); add('', end); fence = null; } else fence = [];
      return;
    }
    if (fence) { fence.push(line); return; }
    const heading = /^#{1,6} +(.+?)\s*#*$/.exec(line);
    if (heading) add('strong', heading[1].replace(/\*\*|`/g, ''));
    else inline(line.replace(/^(\s*)[-*] +/, '$1• '));
    add('', end);
  });
  if (fence) add('code', fence.join('\n'));
  return out;
}
