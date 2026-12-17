// Times the spreadsheet on this machine: opening a sheet from nothing, then changing one cell in it.
import { EXAMPLES } from './examples.js';
import { Sheet } from './sheet.js';

// In the order of the rows on the page: a sheet, then the cell to change and two values to switch between.
export const JOBS = [['Mortgage'], ['Mortgage', 4, 1, ['7%', '6.5%']], ['Valuation'], ['Valuation', 10, 1, ['10%', '9%']], ['Valuation', 13, 1, ['60', '50']],
  ['Options'], ['Options', 17, 4, ['26%', '25%']]];

/** Milliseconds a go, from the fastest of five batches. */
function time(run) {
  let best = Infinity;
  for (let batch = 0; batch < 5; batch++) {
    const start = performance.now();
    let [n, ms] = [0, 0];
    while (ms < 12) { run(n++); ms = performance.now() - start; }
    best = Math.min(best, ms / n);
  }
  return best;
}

export function measure([name, r, c, values]) {
  const { cells } = EXAMPLES.find((e) => e.name === name);
  if (!values) return { count: new Sheet(cells).formulas.size, ms: time(() => new Sheet(cells)) };
  const sheet = new Sheet(cells);
  return { count: sheet.set([[r, c, values[0]]]).length, ms: time((i) => sheet.set([[r, c, values[(i + 1) % 2]]])) };
}

export function startLab(button, table, title) {
  const rows = [...table.querySelectorAll('tbody tr')];
  button.addEventListener('click', () => {
    button.disabled = true;
    title.textContent = 'On your machine';
    for (const row of rows) for (const td of row.querySelectorAll('td')) td.textContent = '…';
    const next = (i) => {
      if (i === JOBS.length) { button.disabled = false; return; }
      const { count, ms } = measure(JOBS[i]);
      const [cells, took] = rows[i].querySelectorAll('td');
      cells.textContent = count.toLocaleString('en-US');
      took.textContent = `${ms < 0.1 ? ms.toFixed(3) : ms.toFixed(2)} ms`;
      setTimeout(() => next(i + 1), 30); // let the row show
    };
    setTimeout(() => next(0), 30);
  });
}
