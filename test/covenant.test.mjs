// The loan's sums against answers worked out another way, and the numbers its page quotes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ASKED, balances, BANK, capital, COMPANY, cushion, payment, price, rules, simulate, year } from '../covenant/engine.js';
import { normalCdf } from '../recalc/formula.js';

const page = readFileSync(new URL('../covenant/index.html', import.meta.url), 'utf8').replace(/<[^>]+>/g, '');
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not ${b}`);
const keeps = (loan) => rules(COMPANY, loan, simulate(COMPANY, loan)).every((r) => r.ok);

test('the last payment clears the loan', () => {
  for (const loan of [ASKED, { ...ASKED, years: 10, rate: 0.065 }, { ...ASKED, rate: 0 }]) near(balances(loan).at(-1) * (1 + loan.rate), payment(loan), 1e-6, 'last payment');
});

test("capital matches the examples in Basel's own table", () => {
  const table = [[0.001, 29.65], [0.0025, 49.47], [0.005, 69.61], [0.01, 92.32], [0.1, 193.09], [0.2, 238.23]]; // chance of default, risk weight in %
  for (const [pd, weight] of table) near(100 * 12.5 * capital(pd, 0.45), weight, 0.005, `default chance ${pd}`);
});

test('the simulation agrees with the answer you can work out for one year', () => {
  // it fails in year one if sales fall below the level where a year's cash and its savings no longer cover what it owes
  const [swing, now] = [0.2, COMPANY.sales.at(-1)];
  let [low, high] = [0, now];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    const { free, payments } = year(COMPANY, ASKED, middle);
    if (COMPANY.cash + free < payments) low = middle; else high = middle;
  }
  const exact = normalCdf((Math.log(low / now) + swing ** 2 / 2) / swing);
  const { byYear } = simulate(COMPANY, ASKED, { swing, runs: 200000 });
  near(byYear[0], exact, 4 * Math.sqrt((exact * (1 - exact)) / 200000), 'chance it fails in year one');
});

test('what the page says about the loan as asked', () => {
  const [now, risk] = [year(COMPANY, ASKED), simulate(COMPANY, ASKED)];
  assert.match(page, new RegExp(`${now.cover.toFixed(2)} times what it would owe`));
  assert.match(page, new RegExp(`only asks for ${BANK.cover}`));
  assert.match(page, new RegExp(`a ${(100 * cushion(COMPANY, ASKED)).toFixed(1)}% fall is enough`));
  assert.match(page, new RegExp(`fall in sales takes ${(100 * (1 - year(COMPANY, ASKED, COMPANY.sales.at(-1) * 0.9).ebitda / now.ebitda)).toFixed(0)}% off its profit`));
  assert.equal(risk.ever.toFixed(2), '0.18'); // "nearly one in five"
  assert.ok(!keeps(ASKED));
});

test('what the page says about ten years', () => {
  const ten = { ...ASKED, years: 10 };
  const [risk, asked] = [simulate(COMPANY, ten), simulate(COMPANY, ASKED)];
  assert.ok(keeps(ten));
  assert.match(page, new RegExp(`loses ${(100 * risk.lost).toFixed(0)}% of what it's owed instead of ${(100 * asked.lost).toFixed(0)}%`));
  // holding $2.5m of cash cuts the chance of failing by a third
  near(simulate(COMPANY, { ...ten, keep: 2500 }).chance / risk.chance, 2 / 3, 0.02, 'the covenant');
  // charging 6.5% takes the room for a bad year under 10%
  assert.ok(cushion(COMPANY, { ...ten, rate: 0.065 }) < BANK.cushion && !keeps({ ...ten, rate: 0.065 }));
  // a flat 8% of capital would make it dearer
  assert.ok(price(ten, risk).held < 0.08);
});

test('nine years is never enough for the whole $6m', () => {
  // holding the most cash is the easiest case, and a shorter loan only has bigger payments
  for (let rate = 0.045; rate <= 0.08001; rate += 0.0025) assert.ok(!keeps({ ...ASKED, years: 9, keep: 2500, rate }), `at ${rate}`);
});
