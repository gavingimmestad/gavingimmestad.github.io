import { EXAMPLES } from './examples.js';
import { explain } from './explain.js';
import { attempt, CellError, cellName, colName, COLS, compile, Range, ROWS, shift, text as plainText, tokenize } from './formula.js';
import { GUIDE } from './guide.js';
import { startLab } from './lab.js';
import { show } from './show.js';
import { keyOf, read, Sheet } from './sheet.js';

const $ = (id) => document.getElementById(id);
const [grid, bar] = [$('grid'), $('bar')];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ---- sheets -------------------------------------------------------------------------------
const parseBlock = (block) => block.split(':').map((n) => [Number(n.slice(1)) - 1, n.charCodeAt(0) - 65]);
const books = EXAMPLES.map((example) => {
  const styles = new Map();
  for (const [block, look, format] of example.styles) {
    const [[r0, c0], [r1, c1]] = parseBlock(block);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) styles.set(keyOf(r, c), { look, format });
  }
  return { ...example, styles, sheet: null };
});
let book;
let sheet;
let at; // the selected cell, and the far corner of the selection
let corner;
let editing = null; // { r, c } while the formula bar holds an unfinished edit
let marked = [];

const scale = innerWidth < 640 ? 0.78 : 1; // asked before the table exists, or the browser lays it all out to answer

// shortcut: a plain table of every cell, fine at 5,600; draw only the rows on screen past about 10,000
const table = document.createElement('table');
table.setAttribute('role', 'presentation');
table.className = 'opening'; // only its first rows are laid out, until they've been drawn
requestAnimationFrame(() => setTimeout(() => { table.className = ''; }));
{
  const all = (n, cell) => Array.from({ length: n }, (_, i) => cell(i)).join('');
  table.innerHTML = `<colgroup>${'<col>'.repeat(COLS + 1)}</colgroup>
    <thead><tr role="row"><th></th>${all(COLS, (c) => `<th role="columnheader">${colName(c)}</th>`)}</tr></thead>
    <tbody>${all(ROWS, (r) => `<tr role="row"><th role="rowheader">${r + 1}</th>${all(COLS, (c) => `<td id="${cellName(r, c)}" role="gridcell"></td>`)}</tr>`)}</tbody>`;
  grid.append(table);
}
const widths = table.querySelector('colgroup');
const tds = [...table.querySelectorAll('td')];

const width = (c) => Math.round((book.widths[c] ?? 96) * scale);
function paint(key) {
  const td = tds[key];
  const v = sheet.values.get(key) ?? null;
  const style = book.styles.get(key);
  td.textContent = show(v, style?.format, Math.floor((width(key % COLS) - 16) / 7.1));
  td.className = `${style?.look ?? ''}${typeof v === 'number' ? ' num' : ''}${v instanceof CellError ? ' err' : ''}`;
  const hint = v instanceof CellError ? v.message : td.textContent === '####' ? show(v, style?.format) : '';
  if (hint) td.title = hint; else td.removeAttribute('title');
}

const filled = ({ sheet, styles }) => [...sheet.values.keys(), ...styles.keys()];

function open(next) {
  finish(true);
  const old = book ? filled(book) : [];
  book = next;
  book.sheet ??= new Sheet(book.cells);
  sheet = book.sheet;
  const sizes = [46, ...Array.from({ length: COLS }, (_, c) => width(c))];
  sizes.forEach((w, i) => { widths.children[i].style.width = `${w}px`; });
  table.style.width = `${sizes.reduce((a, b) => a + b)}px`;
  for (const glow of grid.getAnimations({ subtree: true })) glow.cancel();
  for (const key of new Set([...old, ...filled(book)])) paint(key); // the rest is blank and stays that way
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.textContent === book.name));
  $('about-sheet').textContent = book.about;
  $('timing').textContent = `${sheet.formulas.size.toLocaleString('en-US')} formulas`;
  grid.scrollTo(0, 0);
  select(...book.start, false, false);
  buttons();
  ripple(sheet.firstOrder);
}

// ---- selecting ----------------------------------------------------------------------------
const box = () => [Math.min(at[0], corner[0]), Math.min(at[1], corner[1]), Math.max(at[0], corner[0]), Math.max(at[1], corner[1])];

function mark(keys, name) {
  for (const key of keys) { tds[key].classList.add(name); marked.push([tds[key], name]); }
}

function select(r, c, extend = false, scroll = true) {
  corner = [clamp(r, 0, ROWS - 1), clamp(c, 0, COLS - 1)];
  if (!extend) at = corner;
  for (const [td, name] of marked) td.classList.remove(name);
  marked = [];
  const [r0, c0, r1, c1] = box();
  const inside = [];
  for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) inside.push(keyOf(i, j));
  const uses = sheet.uses(...at);
  const readers = sheet.readers(...at);
  if (inside.length === 1) { mark(uses, 'uses'); mark(readers, 'readers'); } else mark(inside, 'picked');
  mark([keyOf(...at)], 'at');
  grid.setAttribute('aria-activedescendant', cellName(...at));
  $('where').textContent = inside.length === 1 ? cellName(...at) : `${cellName(r0, c0)}:${cellName(r1, c1)}`;
  if (!editing) bar.value = sheet.text(...at);
  if (!extend) working();
  if (scroll) intoView(tds[keyOf(...corner)]);

  const found = inside.map((k) => sheet.values.get(k)).filter((v) => typeof v === 'number');
  const total = found.reduce((a, b) => a + b, 0);
  const short = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const count = (n, what) => `${what} ${n.toLocaleString('en-US')} cell${n === 1 ? '' : 's'}`;
  $('stats').textContent = inside.length > 1
    ? (found.length ? `sum ${short(total)} · average ${short(total / found.length)} · count ${found.length}` : '')
    : [uses.length && count(uses.length, 'reads'), readers.length && count(readers.length, 'read by')].filter(Boolean).join(' · ');
}

// ---- how the selected cell is worked out ----------------------------------------------------
const SIGNS = { '*': '×', '/': '÷', '-': '−' };
const element = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

/** What a cell is called: the nearest short label typed to its left, or else above it. */
function nameOf(r, c) {
  const label = (i, j) => {
    const v = sheet.value(i, j);
    return typeof v === 'string' && v.length < 40 && !/^=/.test(v) && !/^=/.test(sheet.text(i, j)) ? v : '';
  };
  for (let j = c - 1; j >= 0; j--) if (label(r, j)) return label(r, j);
  for (let i = r - 1; i >= 0; i--) if (label(i, c)) return label(i, c);
  return '';
}

function piece({ label, box, value, parts, skipped }, format) {
  const li = document.createElement('li');
  const row = element('span', `piece${skipped ? ' skipped' : ''}${value instanceof CellError ? ' failed' : ''}`);
  const one = box && box.r0 === box.r1 && box.c0 === box.c1;
  if (box) {
    const go = element('button', '', label);
    go.type = 'button';
    go.addEventListener('click', () => { select(box.r0, box.c0); if (!one) select(box.r1, box.c1, true); });
    row.append(go, element('small', '', nameOf(box.r0, box.c0)));
  } else row.append(element('b', '', SIGNS[label] ?? label));
  if (skipped) row.append(element('em', '', 'not needed'));
  else if (box || parts.length || !/^["\d.]|^(blank|TRUE|FALSE)$/.test(label)) { // a number or text in the formula speaks for itself
    const look = one ? book.styles.get(keyOf(box.r0, box.c0))?.format : format;
    row.append(element('em', '', value instanceof Range ? `${value.rows * value.cols} cells` : value === null ? 'blank' : typeof value === 'string' ? `"${value}"` : show(value, look, look ? Infinity : 14)));
  }
  li.append(row);
  if (parts.length && !skipped) {
    const list = document.createElement('ul');
    list.append(...parts.map((part) => piece(part)));
    li.append(list);
  }
  return li;
}

function working() {
  const [r, c] = at;
  const source = sheet.text(r, c);
  const name = nameOf(r, c);
  const title = `${cellName(r, c)}${name && ` (${name})`}`;
  const after = sheet.downstream(r, c).length;
  const follow = after ? `Change it and ${after.toLocaleString('en-US')} cell${after === 1 ? ' is' : 's are'} worked out again.` : 'Nothing depends on it.';
  $('tokens').replaceChildren();
  $('tree').replaceChildren();
  if (!source.startsWith('=') || source === '=') {
    $('working-title').textContent = source ? `${title} is typed in, not worked out. ${follow}` : `${cellName(r, c)} is empty. ${after ? follow : ''}`;
    return;
  }
  const compiled = attempt(() => compile(source.slice(1)));
  if (compiled instanceof CellError) { $('working-title').textContent = `${cellName(r, c)} can't be read: ${compiled.message}.`; return; }
  $('working-title').textContent = `How ${title} is worked out, from the inside out. ${follow}`;
  $('tokens').append(...tokenize(source.slice(1)).map(({ kind, text }) => element('span', kind, text)));
  $('tree').append(piece(explain(compiled.tree, sheet), book.styles.get(keyOf(r, c))?.format));
}

/** Scrolls the grid, never the page, and keeps clear of the headings. */
function intoView(td) {
  const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = td;
  if (y - 28 < grid.scrollTop) grid.scrollTop = y - 28;
  else if (y + h > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + h - grid.clientHeight;
  if (x - 46 < grid.scrollLeft) grid.scrollLeft = x - 46;
  else if (x + w > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = x + w - grid.clientWidth;
}

// ---- changing -----------------------------------------------------------------------------
function change(run, keys) {
  const start = performance.now();
  const order = run();
  const ms = performance.now() - start;
  for (const key of new Set([...keys, ...order])) paint(key);
  ripple(order);
  $('timing').textContent = order.length
    ? `Recalculated ${order.length.toLocaleString('en-US')} cell${order.length === 1 ? '' : 's'} in ${ms < 0.1 ? 'under 0.1' : ms.toFixed(1)} ms`
    : 'Nothing depended on that';
  select(...at, false, false);
  buttons();
}

function type(changes) {
  for (const [r, c, source] of changes) {
    const { format } = read(source);
    if (!format) continue;
    const key = keyOf(r, c);
    book.styles.set(key, { ...book.styles.get(key), format: format === 'money' && source.includes('.') ? 'cents' : format });
  }
  change(() => sheet.set(changes), changes.map(([r, c]) => keyOf(r, c)));
}

function travel(way) {
  finish(false);
  const step = (way === 'undo' ? sheet.past : sheet.future).at(-1);
  if (step) change(() => sheet[way](), step.after.map(([key]) => key));
}

function buttons() {
  $('undo').disabled = !sheet.past.length;
  $('redo').disabled = !sheet.future.length;
}

/** Lights up the cells on screen in the order they were worked out. */
function ripple(order) {
  if (reduceMotion) return;
  const first = Math.floor(grid.scrollTop / 27) - 1;
  const last = first + Math.ceil(grid.clientHeight / 27) + 2;
  const seen = order.filter((key) => key / COLS >= first && key / COLS <= last);
  seen.forEach((key, i) => tds[key].animate(
    [{ backgroundColor: 'rgba(155, 123, 255, 0.75)' }, { backgroundColor: 'rgba(155, 123, 255, 0)' }],
    { duration: 800, delay: (i / seen.length) * 600, easing: 'ease-out' },
  ));
}

// ---- editing: the formula bar is the one editor, and the cell mirrors it ---------------------
function edit(text) {
  if (!editing) { editing = { r: at[0], c: at[1] }; tds[keyOf(...at)].classList.add('editing'); }
  if (text !== undefined) bar.value = text;
  if (document.activeElement !== bar) bar.focus({ preventScroll: true });
  mirror();
}
function mirror() { tds[keyOf(editing.r, editing.c)].textContent = bar.value; }

function finish(keep) {
  if (!editing) return;
  const { r, c } = editing;
  editing = null;
  if (keep && bar.value !== sheet.text(r, c)) type([[r, c, bar.value]]);
  else { paint(keyOf(r, c)); select(...at, false, false); }
}

function done(keep, dr = 0, dc = 0) {
  finish(keep);
  grid.focus({ preventScroll: true });
  if (dr || dc) select(at[0] + dr, at[1] + dc);
}

bar.addEventListener('focus', () => edit());
bar.addEventListener('input', () => { edit(); });
bar.addEventListener('blur', () => finish(true));
bar.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); done(true, e.shiftKey ? -1 : 1); }
  if (e.key === 'Tab') { e.preventDefault(); done(true, 0, e.shiftKey ? -1 : 1); }
  if (e.key === 'Escape') { e.preventDefault(); done(false); }
});

// ---- mouse and touch ------------------------------------------------------------------------
const cellAt = (e) => {
  const td = e.target.closest?.('td');
  const key = td ? tds.indexOf(td) : -1;
  return key < 0 ? null : [Math.floor(key / COLS), key % COLS];
};
let dragging = false;
grid.addEventListener('pointerdown', (e) => {
  const cell = cellAt(e);
  if (!cell || e.button) return;
  const before = bar.value.slice(0, bar.selectionStart);
  if (editing && bar.value.startsWith('=') && /[=(,:+\-*/^&<>]\s*$/.test(before)) { // point at a cell to put it in
    e.preventDefault();
    bar.setRangeText(cellName(...cell), bar.selectionStart, bar.selectionEnd, 'end');
    mirror();
    return;
  }
  finish(true);
  select(...cell, e.shiftKey, false);
  dragging = e.pointerType === 'mouse';
});
grid.addEventListener('pointerover', (e) => { const cell = dragging && cellAt(e); if (cell) select(...cell, true, false); });
addEventListener('pointerup', () => { dragging = false; });
grid.addEventListener('dblclick', (e) => { if (cellAt(e)) edit(); });

// ---- keyboard -------------------------------------------------------------------------------
const MOVES = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-15, 0], PageDown: [15, 0] };
const picked = () => { const [r0, c0, r1, c1] = box(); const out = []; for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([r, c]); return out; };
const clear = () => type(picked().filter(([r, c]) => sheet.text(r, c)).map(([r, c]) => [r, c, '']));
grid.addEventListener('keydown', (e) => {
  if (e.target !== grid) return;
  const move = MOVES[e.key];
  if (move) {
    e.preventDefault();
    const from = e.shiftKey ? corner : at;
    select(from[0] + move[0], from[1] + move[1], e.shiftKey);
  } else if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
    e.preventDefault();
    travel(e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo');
  } else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); edit(); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear(); } else if (e.key === 'Home') { e.preventDefault(); select(at[0], 0); } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); edit(e.key); }
});

let copied = null; // what was copied here, so formulas can move with it
function copy(e) {
  if (document.activeElement !== grid) return;
  e.preventDefault();
  const [r0, c0, r1, c1] = box();
  const rows = [];
  const sources = [];
  for (let r = r0; r <= r1; r++) {
    rows.push(Array.from({ length: c1 - c0 + 1 }, (_, i) => { const v = sheet.value(r, c0 + i); return v instanceof CellError ? v.code : plainText(v); }).join('\t'));
    sources.push(Array.from({ length: c1 - c0 + 1 }, (_, i) => sheet.text(r, c0 + i)));
  }
  copied = { text: rows.join('\n'), r: r0, c: c0, sources };
  e.clipboardData.setData('text/plain', copied.text);
}
document.addEventListener('copy', copy);
document.addEventListener('cut', (e) => { if (document.activeElement === grid) { copy(e); clear(); } });
document.addEventListener('paste', (e) => {
  if (document.activeElement !== grid) return;
  e.preventDefault();
  const pasted = e.clipboardData.getData('text/plain').replaceAll('\r\n', '\n').replace(/\n$/, '');
  if (!pasted) return;
  const [r0, c0] = box();
  const rows = pasted === copied?.text ? copied.sources.map((row) => row.map((source) => shift(source, r0 - copied.r, c0 - copied.c)))
    : pasted.split('\n').map((line) => line.split('\t'));
  const changes = rows.flatMap((row, i) => row.map((source, j) => [r0 + i, c0 + j, source])).filter(([r, c]) => r < ROWS && c < COLS);
  type(changes);
  corner = [Math.min(ROWS - 1, r0 + rows.length - 1), Math.min(COLS - 1, c0 + rows[0].length - 1)];
  at = [r0, c0];
  select(...corner, true, false);
});

// ---- start ----------------------------------------------------------------------------------
$('tabs').append(...books.map((b) => {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.textContent = b.name;
  chip.addEventListener('click', () => open(b));
  return chip;
}));
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
$('functions').append(...GUIDE.map(([group, functions]) => {
  const div = document.createElement('div');
  div.append(element('h3', '', group), ...functions.map(([fn]) => {
    const chip = element('button', 'chip', fn);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      const sheets = books.find((b) => b.name === 'Functions');
      open(sheets);
      select(sheets.rows[fn] - 1, 3);
      $('program').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    return chip;
  }));
  return div;
}));
startLab($('time'), $('times'), $('times-title'));
open(books[0]);

