// The front page quotes the programs' results. They have to be the ones the programs give.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import ballast from '../ballast/results.js';
import { makeStructure } from '../contagion/model.js';
import { crises } from '../contagion/remedies.js';
import results from '../matchbook/results.js';
import { FUNCTIONS } from '../recalc/formula.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the numbers on the program cards are the ones the programs give', () => {
  const said = [...read('index.html').matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map(([, number]) => number);
  const ends = (xs) => `${xs[0].toFixed(1)}¢ to ${xs.at(-1).toFixed(1)}¢`;
  const runs = Array.from({ length: 100 }, (_, i) => crises(makeStructure(i + 1), { capital: 0.07, interbank: 0.2 }, { fireSale: 0.1 })).flat();
  const share = (from, to) => `${Math.round((100 * runs.filter((c) => c.followers >= from && c.followers <= to).length) / runs.length)}%`;
  const made = (id) => `${(100 * ballast.methods[id].scores[ballast.costs.indexOf(ballast.cost)][0]).toFixed(1)}%`;
  const lead = (when) => (when.momentum[2] - when.equal[2]).toFixed(2);
  const [matchbook, recalc] = [read('matchbook/index.html'), read('recalc/index.html')];
  assert.deepEqual(said, [
    `${Math.round(Number(/written on: ([\d.]+) million/.exec(matchbook)[1]))} million`, ends(results.informed.spread), ends(results.buying.orders[2].impact),
    share(39, 39), share(15, 38), 'None', // the cap on loans is checked with the other remedies
    `${made('momentum')} or ${made('equal')}`, `${ballast.luck.momentum.asGood} of ${ballast.shuffles.toLocaleString('en-US')}`, `${lead(ballast.before)} to ${lead(ballast.after)}`,
    '1,189 of 1,200', /interest rate<\/th><td>1,804<\/td><td>([\d.]+ ms)/.exec(recalc)[1], String(Object.keys(FUNCTIONS).length),
  ]);
  assert.match(recalc, /same 1,200 formulas[^]*1,189 came out the same/);
});
