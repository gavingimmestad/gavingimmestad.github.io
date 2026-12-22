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
import { comparePlans } from '../payoff/loan.js';
import { Chain } from '../chain/engine.js';
import { METHODS } from '../darts/engine.js';
import { FUNCTIONS } from '../recalc/formula.js';
import { fits, flags, rank, unpack } from '../sieve/engine.js';
import { hedge, spread } from '../strike/engine.js';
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
  const companies = unpack(JSON.parse(read('sieve/companies.json')));
  const map = new Chain(JSON.parse(read('chain/links.json')));
  const rules = [{}, { capital: { least: 0.15 } }, { margin: { least: 0.08 } }, { owes: { most: 0.6 } }, { profits: { least: 5 } }, { size: { least: 300 } }]; // sieve's "Good businesses", a rule at a time
  let left = rank(companies, []);
  const counts = rules.map((rule, i) => { left = left.filter((r) => fits(r.m, rule) && (i < rules.length - 1 || !flags(r.company).length)); return left.length; });
  assert.deepEqual([.../const LEFT = ([^;]+);/.exec(read('js/apps.js'))[1].matchAll(/, (\d+)\]/g)].map(([, n]) => Number(n)), counts);
  const option = { kind: 'call', spot: 100, strike: 100, t: 0.5, rate: 0.04, vol: 0.2 };
  const [never, daily, calm] = [{ times: 0 }, { times: 126 }, { real: 0.15, times: 26 }].map((how) => spread(hedge(option, how)));
  const loan = comparePlans({ amount: 350000, ratePct: 6.5, years: 30, extraMonthly: 200 });
  const matched = ['strike', 'darts'].map((name) => JSON.parse(read(`test/${name}.json`)));
  assert.equal(loan.monthsSaved, 74); // six years and two months
  assert.deepEqual(said, [
    `${Math.round(Number(/written on: ([\d.]+) million/.exec(matchbook)[1]))} million`, ends(results.informed.spread), ends(results.buying.orders[2].impact),
    companies.length.toLocaleString('en-US'), String(counts.at(-1)), `80 of ${Object.keys(JSON.parse(read('test/sieve.json'))).length}`,
    map.links.length.toLocaleString('en-US'), String(map.company('WMT').suppliers.length), String(map.product('Amazon Web Services').users.length),
    share(39, 39), share(15, 38), 'None', // the cap on loans is checked with the other remedies
    `200 of ${matched[0].length}`, `$${never.deviation.toFixed(2)} to $${daily.deviation.toFixed(2)}`, `$${calm.average.toFixed(2)}`,
    `${(-100 * judge(after(START)).worst).toFixed(0)}%`, `${all.filter((ok) => ok.value && ok.income).length} of ${all.length.toLocaleString('en-US')}`, `${python} of ${python}`,
    `${(100 * asked.risk.ever).toFixed(0)}% to ${(100 * better.risk.ever).toFixed(0)}%`, `${(100 * (1 - profit(0.9) / profit(1))).toFixed(0)}%`, `${(100 * price(better.loan, better.risk).needed).toFixed(2)}%`,
    `$${Math.round(loan.interestSaved).toLocaleString('en-US')}`, '6 years', '13, not 12',
    `${made('momentum')} or ${made('equal')}`, `${ballast.luck.momentum.asGood} of ${ballast.shuffles.toLocaleString('en-US')}`, `${lead(ballast.before)} to ${lead(ballast.after)}`,
    '1,189 of 1,200', /interest rate<\/th><td>1,804<\/td><td>([\d.]+ ms)/.exec(recalc)[1], String(Object.keys(FUNCTIONS).length),
    /After ([\d,]+) of them, every answer matches/.exec(joinery)[1], /Everything<\/th><td>[\d,]+<\/td><td>([\d.]+ ms)/.exec(joinery)[1], '44 of 48',
    '100 times', `28 of ${matched[1].length}`, String(METHODS.length),
    `${opsec} of ${opsec}`, String(Object.keys(BRANDS).length), String(SECRETS.length),
  ]);
  assert.match(recalc, /same 1,200 formulas[^]*1,189 came out the same/);
  assert.match(joinery, /in 48 places[^]*They caught 44/);
  assert.ok(read('index.html').includes(`or ${/None of the three<\/th><td>[\d,]+<\/td><td>([\d.]+ ms)/.exec(joinery)[1]} with every shortcut switched off`));
});
