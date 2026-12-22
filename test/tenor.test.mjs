// The bank's sums against bank-alm's, which tools/tenor_check.py wrote down, and what the pages say about them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { after, CURVE, judge, PAR, plans, POSITIONS, START, TENORS, TIER1 } from '../tenor/bank.js';
import { discount, equityChanges, income, incomeChange } from '../tenor/engine.js';
import * as svb from '../work/svb/filed.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const python = JSON.parse(read('test/tenor.json'));
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);

test('every par bond on the curve is worth exactly its price', () => {
  TENORS.forEach((years, i) => {
    if (years <= 0.5) return near(1 / (1 + PAR[i] * years), discount(CURVE, years), `${years} years`);
    const coupons = Array.from({ length: years * 2 }, (_, k) => discount(CURVE, (k + 1) / 2)).reduce((a, b) => a + b);
    near((PAR[i] / 2) * coupons + discount(CURVE, years), 1, `${years} years`);
  });
});

test('the bank comes to the same money as bank-alm, whatever is done to it', () => {
  for (const { plan, value, income: earned, earnings } of python.plans) {
    const bank = after(plan);
    const mine = equityChanges(bank, CURVE);
    for (const [shock, change] of Object.entries(value)) near(mine[shock], change, `${shock}, ${JSON.stringify(plan)}`);
    near(income(bank), earned, 'income');
    for (const [bp, change] of Object.entries(earnings)) near(incomeChange(bank, bp / 1e4), change, `${bp}bp`);
  }
});

test("the front page's bank is this one", () => {
  const { bank } = JSON.parse(read('finance.json'));
  assert.equal(bank.tier1, TIER1);
  const mine = equityChanges(POSITIONS, CURVE);
  for (const s of bank.scenarios) assert.equal(Math.round(mine[s.name]), s.delta_eve, s.name);
});

test('few plans keep both limits, and those are all long', () => {
  const all = [...plans()];
  const good = all.filter((plan) => { const { ok } = judge(after(plan)); return ok.value && ok.income; });
  assert.deepEqual([all.length, good.length], [2013, 9]);
  assert.ok(good.every((plan) => plan.borrow === 10 && plan.length === 10));
  assert.ok(!judge(after(START)).ok.value && judge(after(START)).ok.income);
});

test("Silicon Valley Bank's sums match bank-alm's", () => {
  python.svb.pool.forEach((worth, i) => near(svb.replay()[i], worth / svb.QUARTERS[0].held - 1, svb.QUARTERS[i].end));
  near(svb.shock(3), python.svb.shock, 'two points on every rate');
});
