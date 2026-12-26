// Reads git's difference text and draws one file, in one column or side by side.

export function splitDiff(text) {
  return text.split(/^(?=diff --git )/m).filter(Boolean).map((chunk) => {
    const lines = chunk.trimEnd().split('\n');
    const start = lines.findIndex((line) => line.startsWith('@@'));
    const name = (lines.find((line) => line.startsWith('+++ b/')) ?? lines.find((line) => line.startsWith('--- a/')))?.slice(6) ?? lines[0].match(/^diff --git a\/(.*) b\/\1$/)?.[1]; // a picture has only the first line
    return { name: name ?? '', rows: start < 0 ? [] : readRows(lines.slice(start, start + 3000)) };
  });
}

/** Rows with old and new line numbers: { kind: ' ' | '+' | '-' | '@', old, now, text }. */
function readRows(lines) {
  let old = 0;
  let now = 0;
  return lines.flatMap((line) => {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/);
    if (hunk) { old = Number(hunk[1]); now = Number(hunk[2]); return [{ kind: '@', text: hunk[3] || `Line ${now || old}` }]; }
    const kind = line[0] ?? ' ';
    const text = line.slice(1);
    if (kind === '+') return [{ kind, now: now++, text }];
    if (kind === '-') return [{ kind, old: old++, text }];
    if (kind === ' ' || line === '') return [{ kind: ' ', old: old++, now: now++, text }];
    return []; // "\ No newline at end of file"
  });
}

const cell = (tag, className, text) => { const node = document.createElement(tag); node.className = className; node.textContent = text ?? ''; return node; };
const KIND = { '+': 'add', '-': 'cut', ' ': '', '@': 'at' };

export function drawDiff(rows, sideBySide) {
  const table = document.createElement('table');
  table.className = `diff${sideBySide ? ' two' : ''}`;
  const add = (...cells) => { const row = table.insertRow(); row.append(...cells); };
  const head = (row) => { const node = cell('td', 'at', row.text); node.colSpan = sideBySide ? 4 : 3; add(node); };
  if (!rows.length) { head({ text: 'There is no text to show for this file.' }); return table; }
  if (sideBySide) {
    const widths = table.appendChild(document.createElement('colgroup'));
    for (const name of ['num', '', 'num', '']) widths.appendChild(document.createElement('col')).className = name;
  }
  if (!sideBySide) {
    for (const row of rows) {
      if (row.kind === '@') head(row);
      else add(cell('td', 'no', row.old), cell('td', 'no', row.now), cell('td', KIND[row.kind], row.text));
    }
    return table;
  }
  // Put removed lines beside the added lines that take their place.
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind === '@') { head(rows[i]); i += 1; continue; }
    if (rows[i].kind === ' ') { add(cell('td', 'no', rows[i].old), cell('td', '', rows[i].text), cell('td', 'no', rows[i].now), cell('td', '', rows[i].text)); i += 1; continue; }
    const cut = [];
    const added = [];
    while (rows[i]?.kind === '-') { cut.push(rows[i]); i += 1; }
    while (rows[i]?.kind === '+') { added.push(rows[i]); i += 1; }
    for (let n = 0; n < Math.max(cut.length, added.length); n += 1) {
      add(cell('td', 'no', cut[n]?.old), cell('td', cut[n] ? 'cut' : 'none', cut[n]?.text), cell('td', 'no', added[n]?.now), cell('td', added[n] ? 'add' : 'none', added[n]?.text));
    }
  }
  return table;
}
