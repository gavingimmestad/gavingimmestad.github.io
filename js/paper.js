// Building blocks for the memos that tenor and covenant write.

/** An element with text or other elements inside. */
export function make(tag, inside, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...[inside].flat());
  return node;
}

/** A table: the headings, then the rows. The first cell of each row is its heading. */
export function grid(headings, rows) {
  const row = (tag, cells) => make('tr', cells.map((c, i) => make(i ? tag : 'th', c)));
  return make('table', [make('thead', row('th', headings)), make('tbody', rows.map((r) => row('td', r)))]);
}
