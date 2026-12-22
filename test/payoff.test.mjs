// payoff's sums against recalc's PMT and NPER, which give Microsoft Excel's answers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { comparePlans as study, housingCosts } from '../payoff/loan.js';
import { Sheet } from '../recalc/sheet.js';

const excel = (formula) => new Sheet([['A1', formula]].map(([, text]) => [0, 0, text])).value(0, 0);
const original = new URL('../../loan-calculator/amortization.js', import.meta.url); // not public, so only there on my computer
const loan = { amount: 350000, ratePct: 6.5, years: 30, start: '2027-01' };

test('the payment is the one a spreadsheet gives', () => {
  for (const [amount, ratePct, years] of [[350000, 6.5, 30], [28000, 7.9, 5], [12000, 0, 2], [500000, 3.125, 15]]) {
    const wanted = ratePct ? excel(`=PMT(${ratePct}%/12,${years * 12},-${amount})`) : amount / (years * 12);
    assert.ok(Math.abs(study({ amount, ratePct, years }).payment - wanted) <= 0.005 + 1e-9, `${amount} at ${ratePct}%`);
  }
});

test('paying extra finishes when a spreadsheet says it does', () => {
  for (const extraMonthly of [100, 200, 500, 1000]) {
    const { payment, planSummary } = study({ ...loan, extraMonthly });
    assert.equal(planSummary.months, Math.ceil(excel(`=NPER(6.5%/12,-${payment + extraMonthly},350000)`)));
  }
});

test('every payment adds up to the loan and its interest', () => {
  for (const extras of [{}, { extraMonthly: 200 }, { biweekly: true }, { lumpSum: 20000, lumpSumMonth: 24 }]) {
    const { plan, planSummary } = study({ ...loan, ...extras });
    assert.equal(plan.rows.at(-1).balance, 0);
    assert.ok(Math.abs(planSummary.totalPaid - planSummary.totalInterest - loan.amount) < 0.01);
  }
});

test('paying extra does not bring forward the end of the mortgage insurance', () => {
  const home = { amount: 350000, homeValue: 400000, pmiRatePct: 0.5 };
  const [plain, extra] = [study(loan), study({ ...loan, extraMonthly: 500 })];
  assert.equal(housingCosts(extra.plan.rows, home, extra.base.rows).pmiMonths, housingCosts(plain.plan.rows, home).pmiMonths);
});

test("the sums are the loan calculator's own", { skip: !existsSync(original) }, () => {
  const sums = (url) => readFileSync(url, 'utf8').replaceAll('\r', '').replace(/^(\/\/.*\n)+/, '');
  assert.equal(sums(new URL('../payoff/loan.js', import.meta.url)), sums(original));
});
