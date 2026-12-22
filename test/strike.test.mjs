// strike has to give options-pricer's answers: test/strike.json holds them, from tools/lab_check.py.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { early, greeks, hedge, price, spread, tree } from '../strike/engine.js';

const theirs = JSON.parse(readFileSync(new URL('strike.json', import.meta.url), 'utf8'));
const near = (mine, wanted, within, what) => assert.ok(Math.abs(mine - wanted) <= within, `${what}: ${mine}, not ${wanted}`);
const deal = { kind: 'call', spot: 100, strike: 100, t: 0.5, rate: 0.04, vol: 0.2 };

test('200 options cost what options-pricer says, with the same sensitivities', () => {
  assert.equal(theirs.length, 200);
  for (const row of theirs) {
    near(price(row), row.price, 1e-9, 'price');
    const mine = greeks(row);
    for (const [name, wanted] of Object.entries(row.greeks)) near(mine[name], wanted, 1e-8, name);
    near(tree(row, row.steps), row.european, 1e-8, 'tree');
    near(tree(row, row.steps, true), row.american, 1e-8, 'tree, used early');
  }
});

test('it matches the example in Hull', () => {
  const hull = { spot: 42, strike: 40, rate: 0.1, vol: 0.2, t: 0.5 };
  assert.equal(price({ ...hull, kind: 'call' }).toFixed(2), '4.76');
  assert.equal(price({ ...hull, kind: 'put' }).toFixed(2), '0.81');
});

test('at the end it is worth what it pays, and nothing in between breaks', () => {
  for (const spot of [50, 100, 150]) {
    assert.equal(price({ ...deal, spot, t: 0 }), Math.max(0, spot - 100));
    assert.equal(price({ ...deal, kind: 'put', spot, t: 0 }), Math.max(0, 100 - spot));
    assert.equal(greeks({ ...deal, spot, t: 0 }).gamma, 0);
  }
});

test('using it early is worth something only when it is', () => {
  const deal = { spot: 120, strike: 140, t: 0.75, vol: 0.8 };
  assert.equal(early({ ...deal, kind: 'put', rate: 0 }), 0); // nothing to gain by getting the money sooner
  for (const rate of [0, 0.05, 0.1]) assert.ok(early({ ...deal, kind: 'call', rate }) < 1e-9);
  const put = { kind: 'put', spot: 36, strike: 40, t: 1, rate: 0.06, vol: 0.2 }; // Longstaff and Schwartz, 2001: 4.478 against 3.844
  assert.ok(Math.abs(early(put) - 0.634) < 0.02, early(put));
});

test('hedging does not change the average, only how far lives stray from it', () => {
  // Risk-neutral, no trading rule can win or lose on average: it is the price at the volatility it was sold at, less the price at the real one.
  for (const real of [0.12, 0.2, 0.3]) {
    for (const times of [0, 6, 26]) {
      const { average, error } = spread(hedge(deal, { real, times, runs: 20000 }));
      const fair = (price(deal) - price({ ...deal, vol: real })) * Math.exp(deal.rate * deal.t);
      near(average, fair, 4 * error, `sold at 20%, really ${real}, hedged ${times} times`);
    }
  }
});

test('the spread shrinks as fast as Derman and Kamal say', () => {
  for (const times of [26, 126]) {
    const { deviation } = spread(hedge(deal, { times, runs: 20000 }));
    const theory = Math.sqrt(Math.PI / 4) * greeks(deal).vega * deal.vol / Math.sqrt(times);
    near(deviation / theory, 1, 0.08, `${times} hedges`);
  }
});
