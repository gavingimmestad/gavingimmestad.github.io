import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { linear, log, money, niceDomain, percent } from '../js/charts.js';

test('nice domains end on round ticks and cover the data', () => {
  assert.deepEqual(niceDomain(0.0213, 0.0671, 5), { domain: [0.02, 0.07], ticks: [0.02, 0.03, 0.04, 0.05, 0.06, 0.07] });
  assert.deepEqual(niceDomain(-0.59, 0.59, 4).domain, [-0.6, 0.6]);
  const { domain, ticks } = niceDomain(0, 87.3e6, 5);
  assert.ok(domain[0] <= 0 && domain[1] >= 87.3e6 && ticks.length <= 7);
});

test('scales and formats', () => {
  assert.equal(linear([0, 10], [100, 200])(2.5), 125);
  assert.ok(Math.abs(log([1, 10000], [0, 400])(100) - 200) < 1e-9);
  assert.equal(money(-55_812_345, true), '−55.8m');
  assert.equal(money(1_250_000, true), '+1.3m');
  assert.equal(percent(-0.413048, 1, true), '−41.3%');
  assert.equal(percent(0.04, 0), '4%');
});

test('finance.json holds together', () => {
  const { bank, credit } = JSON.parse(readFileSync(new URL('../finance.json', import.meta.url)));
  assert.equal(bank.scenarios.length, 6);
  for (const s of bank.scenarios) {
    assert.ok(Math.abs(s.share - s.delta_eve / bank.tier1) < 1e-6, s.name);
    assert.equal(s.curve.length, bank.t.length);
  }
  const rising = (xs) => xs.every((x, i) => i === 0 || x >= xs[i - 1]);
  assert.ok(rising(credit.formula.loss));
  for (const run of credit.runs) {
    assert.ok(rising(run.loss) && run.es >= run.var && run.var > run.el, `correlation ${run.corr}`);
    assert.equal(run.loss.length, credit.chance.length);
  }
  assert.ok(rising(credit.runs.map((r) => r.var)), 'more sector correlation, fatter tail');
});

test('redscan.json holds together', () => {
  const scan = JSON.parse(readFileSync(new URL('../redscan.json', import.meta.url)));
  assert.equal(scan.tactics.length, 14);
  assert.equal(Object.values(scan.severities).reduce((a, b) => a + b, 0), scan.findings);
  const after = scan.plan.map((s) => s.risk_after);
  assert.ok(after.every((r, i) => r <= (i ? after[i - 1] : scan.risk.score)), 'each fix lowers or holds the score');
  assert.equal(after.at(-1), 0);
});

test('markets.json holds together', () => {
  const { smile, backtest } = JSON.parse(readFileSync(new URL('../markets.json', import.meta.url)));
  const at = (vols, k) => vols[smile.strikes.indexOf(k)];
  const skews = smile.heston.map((h) => at(h.vols, 80) - at(h.vols, 120));
  assert.ok(skews.every((s, i) => !i || s < skews[i - 1]), 'less negative correlation, less skew');
  assert.ok(at(smile.merton, 80) > at(smile.merton, 120), 'downward jumps make puts dearer');
  assert.equal(backtest.strategies[0].name, 'buy and hold');
  for (const s of backtest.strategies) {
    assert.equal(s.equity.length, backtest.years.length);
    assert.ok(s.max_drawdown <= 0 && s.equity[0] > 0, s.name);
  }
});
