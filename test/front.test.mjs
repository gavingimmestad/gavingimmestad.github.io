// The front page quotes the programs' results. They have to be the ones the programs give.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import ballast from '../ballast/results.js';
import { makeStructure } from '../contagion/model.js';
import { crises } from '../contagion/remedies.js';
import { ASKED, COMPANY, price, simulate, year } from '../covenant/engine.js';
import { BRANDS, SECRETS } from '../lookout/rules.js';
import results from '../matchbook/results.js';
import { FUNCTIONS } from '../recalc/formula.js';
import { after, judge, plans, START } from '../tenor/bank.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the numbers on the program cards are the ones the programs give', () => {
  const said = [...read('index.html').matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map(([, number]) => number);
  const ends = (xs) => `${xs[0].toFixed(1)}¢ to ${xs.at(-1).toFixed(1)}¢`;
  const runs = Array.from({ length: 100 }, (_, i) => crises(makeStructure(i + 1), { capital: 0.07, interbank: 0.2 }, { fireSale: 0.1 })).flat();
  const share = (from, to) => `${Math.round((100 * runs.filter((c) => c.followers >= from && c.followers <= to).length) / runs.length)}%`;
  const made = (id) => `${(100 * ballast.methods[id].scores[ballast.costs.indexOf(ballast.cost)][0]).toFixed(1)}%`;
  const lead = (when) => (when.momentum[2] - when.equal[2]).toFixed(2);
  const [matchbook, recalc, joinery] = ['matchbook', 'recalc', 'joinery'].map((name) => read(`${name}/index.html`));
  const all = [...plans()].map((plan) => judge(after(plan)).ok);
  const python = 11 * JSON.parse(read('test/tenor.json')).plans.length; // six shocks, a year's income and four moves in it
  const opsec = Object.values(JSON.parse(read('test/lookout.json'))).flat().length;
  const [asked, better] = [ASKED, { ...ASKED, years: 10, keep: 1900 }].map((loan) => ({ loan, risk: simulate(COMPANY, loan) }));
  const profit = (sales) => year(COMPANY, ASKED, sales * COMPANY.sales.at(-1)).ebitda;
  assert.deepEqual(said, [
    `${Math.round(Number(/written on: ([\d.]+) million/.exec(matchbook)[1]))} million`, ends(results.informed.spread), ends(results.buying.orders[2].impact),
    share(39, 39), share(15, 38), 'None', // the cap on loans is checked with the other remedies
    `${(-100 * judge(after(START)).worst).toFixed(0)}%`, `${all.filter((ok) => ok.value && ok.income).length} of ${all.length.toLocaleString('en-US')}`, `${python} of ${python}`,
    `${(100 * asked.risk.ever).toFixed(0)}% to ${(100 * better.risk.ever).toFixed(0)}%`, `${(100 * (1 - profit(0.9) / profit(1))).toFixed(0)}%`, `${(100 * price(better.loan, better.risk).needed).toFixed(2)}%`,
    `${made('momentum')} or ${made('equal')}`, `${ballast.luck.momentum.asGood} of ${ballast.shuffles.toLocaleString('en-US')}`, `${lead(ballast.before)} to ${lead(ballast.after)}`,
    '1,189 of 1,200', /interest rate<\/th><td>1,804<\/td><td>([\d.]+ ms)/.exec(recalc)[1], String(Object.keys(FUNCTIONS).length),
    /After ([\d,]+) of them, every answer matches/.exec(joinery)[1], /Everything<\/th><td>[\d,]+<\/td><td>([\d.]+ ms)/.exec(joinery)[1], '44 of 48',
    `${opsec} of ${opsec}`, String(Object.keys(BRANDS).length), String(SECRETS.length),
  ]);
  assert.match(recalc, /same 1,200 formulas[^]*1,189 came out the same/);
  assert.match(joinery, /in 48 places[^]*They caught 44/);
  assert.ok(read('index.html').includes(`or ${/None of the three<\/th><td>[\d,]+<\/td><td>([\d.]+ ms)/.exec(joinery)[1]} with every shortcut switched off`));
});

test('the tour gives the same numbers', () => {
  const [tour, note] = ['work/tour/index.html', 'work/momentum/index.html'].map((path) => read(path).replace(/<[^>]+>/g, ''));
  const said = [...read('index.html').matchAll(/<dt>([^<]+)<\/dt>/g)].map(([, number]) => number);
  for (const [stop, number] of [['17 million', '17 million'], ['57%', '57%'], ['41%', '41%'], ['9 plans in 2,013', '9 of 2,013'], ['18%', '18% to 9%'], ['it\'s 9%', '18% to 9%'], ['1,189 of 1,200', '1,189 of 1,200']]) {
    assert.ok(tour.includes(stop) && said.includes(number), stop);
  }
  for (const money of ['$67,000', '$5,900']) assert.ok(tour.includes(money) && note.includes(money), money);
});
