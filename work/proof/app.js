// Runs the nine checks when the page opens, and again with a mistake added when the slider moves.
import { grid, make } from '../../js/paper.js';
import { CHECKS, mark, runAll } from './checks.js';

const $ = (id) => document.getElementById(id);
const MISTAKES = [0, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2];
const ROWS = 12; // shown under each check; the exchange alone has thousands
const COUNT = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const whole = (n) => n.toLocaleString('en-US');
const done = [];
let ms = 0;

/** The numbers behind a check, with any that differ first. */
function numbers(check, rows) {
  const differ = (row) => (mark(check, [row]).agree ? 1 : 0);
  const shown = [...rows].sort((a, b) => differ(a) - differ(b)).slice(0, ROWS);
  const table = make('div', grid(['', 'This site', 'The answer'], shown.map(([what, mine, theirs]) => [what, check.show(mine), check.show(theirs)])), 'fin-table');
  return rows.length > ROWS ? [table, make('p', `Showing ${ROWS} of ${whole(rows.length)}.`)] : [table];
}

function draw() {
  const mistake = MISTAKES[$('mistake').value];
  const size = `${Number((100 * mistake).toPrecision(1))}%`;
  $('mistake-out').textContent = mistake ? size : 'nothing';
  const marked = done.map((d) => ({ ...d, ...mark(d.check, d.rows, mistake) }));
  for (const { box, rows, agree, ok } of marked) {
    box.classList.toggle('fail', !ok);
    box.querySelector('.mark').textContent = ok ? '✓' : '✗';
    box.querySelector('output').textContent = `${whole(agree)} of ${whole(rows.length)}`;
  }
  if (done.length < CHECKS.length) return;
  const passed = marked.filter((m) => m.ok);
  const answers = done.reduce((sum, { rows }) => sum + rows.length, 0);
  const names = passed.map(({ box }) => box.querySelector('b').textContent).map((name) => (name.startsWith('What') ? `w${name.slice(1)}` : name));
  $('story').replaceChildren(...(mistake
    ? [`With every answer of mine ${size} too big, `, make('strong', passed.length ? `${COUNT[CHECKS.length - passed.length]} of the nine notice.` : 'all nine notice.'),
      passed.length ? ` ${passed.length > 1 ? 'These don’t' : 'This one doesn’t'}: ${names.join('; ')}.` : '']
    : [make('strong', passed.length === CHECKS.length ? 'All nine pass.' : `${COUNT[passed.length]} of the nine pass.`), ` That's ${whole(answers)} answers, checked on this device in ${(ms / 1000).toFixed(2)} seconds.`]));
}

$('mistake').addEventListener('input', draw);
try {
  for await (const { check, rows, ms: took } of runAll()) {
    const box = document.querySelector(`[data-check="${check.id}"]`);
    ms += took;
    done.push({ check, box, rows });
    box.append(...numbers(check, rows));
    draw();
  }
} catch (error) {
  $('story').textContent = `The checks stopped before the end: ${error.message}`;
}
