import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  byYear, choose, estimate, growth, grouping, hierarchical, inverseVolatility, learn, madeUp, makeMarket, maximumSharpe, METHODS,
  minimumVariance, momentum, MONTHS, riskParity, score, trueSharpe, truth, walk,
} from '../ballast/engine.js';
import { realityCheck, shuffled } from '../ballast/luck.js';
import market from '../ballast/market.js';
import results from '../ballast/results.js';

const cases = JSON.parse(readFileSync(new URL('ballast.json', import.meta.url), 'utf8'));
const real = truth(market);
const sum = (x) => x.reduce((a, b) => a + b, 0);
const share = (x) => Array.from(x, (v) => v / sum(x));
const near = (got, want, slack, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= slack, `${what}, number ${i}: ${v} against ${want[i]}`));

test('every way of splitting agrees with scipy, and the shrinkage with its definition', () => {
  for (const { returns, shrunk, cov, order, ...want } of cases) {
    const [months, n] = [returns.length, returns[0].length];
    const what = `${n} assets, ${months} months`;
    const flat = Float64Array.from(returns.flat());
    const seen = estimate(flat, n, 0, months);
    near([seen.shrunk], [shrunk], 1e-8, `${what}: shrinkage`);
    near(Array.from({ length: n }, (_, i) => Array.from(seen.cov.subarray(i * n, i * n + i + 1))).flat(), cov, 1e-10, `${what}: covariances`);
    assert.deepEqual(grouping(seen.plain, n), order, `${what}: grouping`);
    near(hierarchical(seen.plain, n), want.hrp, 1e-8, `${what}: hierarchical risk parity`);
    near(share(riskParity(seen.cov, n)), want.parity, 1e-8, `${what}: risk parity`);
    near(share(minimumVariance(seen.cov, n)), want.variance, 1e-7, `${what}: minimum variance`);
    near(share(maximumSharpe(seen.cov, n, seen.mean)), want.sharpe, 1e-7, `${what}: maximum Sharpe`);
    near(share(minimumVariance(seen.plain, n)), want.raw, 1e-6, `${what}: minimum variance, not shrunk`);
  }
});

test('each method does what it says', () => {
  const n = real.mean.length;
  const risk = (w) => w.map((wi, i) => wi * sum(w.map((wj, j) => real.cov[i * n + j] * wj)));
  const parity = share(riskParity(real.cov, n));
  near(share(risk(parity)), Array(n).fill(1 / n), 1e-10, 'share of the risk');
  const calm = share(minimumVariance(real.cov, n));
  const best = share(maximumSharpe(real.cov, n, real.mean));
  const others = [parity, Array.from(inverseVolatility(real.cov, n)), Array.from(hierarchical(real.cov, n)), Array(n).fill(1 / n)];
  for (const from of [calm, best]) for (let i = 0; i < n; i++) others.push(from.map((v, j) => v * 0.99 + (i === j ? 0.01 : 0))); // a nudge towards each asset
  for (const w of others) {
    near([sum(w)], [1], 1e-12, 'adds up to 1');
    assert.ok(sum(risk(w)) >= sum(risk(calm)) - 1e-15, 'nothing is calmer than minimum variance');
    assert.ok(trueSharpe(w, real) <= trueSharpe(best, real) + 1e-12, 'nothing beats maximum Sharpe when the averages are known');
  }
  assert.deepEqual(Array.from(momentum(Float64Array.from([0.1, 0.2, 0, 0.1, -0.5, 0.3]), 3, 0, 2, 2)), [0.5, 0, 0.5]);
  const falling = { n: 2, returns: Float64Array.from({ length: 20 }, (_, k) => -0.01 - 0.001 * (k % 3)), cash: new Float64Array(10), start: 9 };
  assert.deepEqual(Array.from(choose(falling, 9, { method: 'sharpe', history: 9 })), [0, 0], 'when nothing beats cash, it holds cash');
});

test('nothing sees the future, and the money adds up', () => {
  const made = madeUp(real, 5);
  const cut = 700;
  const changed = { ...made, seen: undefined, returns: made.returns.map((r, k) => (k >= cut * 30 ? -r : r)) };
  for (const { id: method, history, usual } of METHODS) {
    const options = { method, history: history[usual] };
    assert.deepEqual(choose(changed, cut, options), choose(made, cut, options), method);
    if (method !== 'equal') assert.notDeepEqual(choose(changed, cut + 1, options), choose(made, cut + 1, options), `${method}, a month later`);
  }
  // one asset that doubles and one that halves, held evenly: up 25% a month, and 60% of the money traded to get back to even
  const two = { n: 2, returns: Float64Array.from({ length: 8 }, (_, k) => (k % 2 ? -0.5 : 1)), cash: new Float64Array(4), start: 1 };
  const steps = [...walk(two, { method: 'equal' })];
  near(steps.map((s) => s.growth), [1.25, 1.25, 1.25], 1e-15, 'growth');
  near(steps.map((s) => s.traded), [1, 0.6, 0.6], 1e-15, 'traded');
  near([(1 + score(steps, two.cash, 0.01).annual) ** (3 / 12)], [1.25 ** 3 * 0.99 * 0.994 ** 2], 1e-12, 'after costs');
  const years = [...byYear(made, { method: 'momentum', history: 12 })];
  assert.deepEqual([years.length, ...new Set(years.map((y) => y.steps.length))], [81, 6, 12, 10], 'July 1946 to October 2026');
  assert.equal(years.flatMap((y) => y.steps).length, MONTHS);
  years.forEach(({ held }) => near([sum(held)], [1], 1e-12, 'held'));
  near([growth(years, 0.0025).at(-1) ** (12 / MONTHS) - 1], [score(years.flatMap((y) => y.steps), made.cash, 0.0025).annual], 1e-12, 'growth and score agree');
  const falls = [1.2, 0.5, 1.5, 0.9].map((growth, t) => ({ t, growth, traded: 0 }));
  near([score(falls, new Float64Array(4)).worst], [-0.5], 1e-15, 'worst fall');
  // returns of 1%, 3% and 2% with cash at 1%: 1% better on average, give or take 1%
  near([score([1.01, 1.03, 1.02].map((growth, t) => ({ t, growth, traded: 0 })), new Float64Array(3).fill(0.01)).sharpe], [Math.sqrt(12)], 1e-9, 'Sharpe ratio');
});

test('made-up markets have the statistics they were given', () => {
  const months = 40000;
  const { mean, plain: cov } = estimate(makeMarket(real, months, 0, 1).returns, 30, 0, months);
  for (let i = 0; i < 30; i++) {
    assert.ok(Math.abs(mean[i] - real.mean[i] - real.cash) < 5 * Math.sqrt(real.cov[i * 31] / months), `average ${i}`);
    for (let j = 0; j < 30; j++) assert.ok(Math.abs(cov[i * 30 + j] - real.cov[i * 30 + j]) < 0.04 * Math.sqrt(real.cov[i * 31] * real.cov[j * 31]), `covariance ${i}, ${j}`);
  }
});

test('the reality check calls luck luck', () => {
  const one = Float64Array.from({ length: 144 }, (_, k) => (k % 13 ? 0 : 0.0016));
  const noise = makeMarket({ mean: new Float64Array(12), cov: one, cash: 0 }, 600, 0, 9).returns;
  const [base, ...flips] = Array.from({ length: 12 }, (_, i) => Float64Array.from({ length: 600 }, (_, t) => noise[t * 12 + i]));
  const best = realityCheck(flips, base, { draws: 500 }).reduce((a, b) => (b.edge > a.edge ? b : a));
  assert.ok(best.edge > 0 && best.among > best.alone && best.among > 0.1, `the best of eleven sets of coin flips: ${JSON.stringify(best)}`);
  const good = realityCheck([...flips, base.map((r) => r + 0.01)], base, { draws: 500 }).at(-1);
  assert.ok(good.among < 0.01, `a method that is truly better: ${JSON.stringify(good)}`);
});

test('a shuffle only moves months about', () => {
  const made = madeUp(real, 2);
  const dealt = shuffled({ ...made, cash: made.cash.map((_, t) => t) }, 3); // the cash says which month each one was
  assert.deepEqual([...dealt.cash].sort((a, b) => a - b), Array.from(made.cash, (_, t) => t));
  assert.notDeepEqual([...dealt.cash], Array.from(made.cash, (_, t) => t));
  dealt.cash.forEach((t, k) => assert.deepEqual(dealt.returns.slice(k * 30, k * 30 + 30), made.returns.slice(t * 30, t * 30 + 30)));
});

test('the page quotes what the results say', () => {
  const page = readFileSync(new URL('../ballast/index.html', import.meta.url), 'utf8');
  const says = (text) => assert.ok(page.includes(text), `the page should say "${text}"`);
  const { after, before, best, cost, costs, flipped, luck, methods, months, shuffles, tried } = results;
  const [usual, dear] = [cost, 0.01].map((c) => (id) => methods[id].scores[costs.indexOf(c)]);
  const lead = (when) => (when.momentum[2] - when.equal[2]).toFixed(2);

  assert.deepEqual(months, [194607, 202610]);
  says('since July 1946');
  says('July 1946 to October 2026');
  says(`Everything bought or sold costs ${100 * cost}%`);
  const ranked = Object.keys(methods).sort((a, b) => usual(a)[2] - usual(b)[2]);
  assert.deepEqual([ranked[0], ranked.at(-1)], ['sharpe', 'momentum']);
  assert.ok(ranked.slice(1, -1).every((id) => Math.abs(usual(id)[2] - usual('equal')[2]) <= 0.04), 'four within 0.04');
  assert.ok(dear('momentum')[0] < dear('equal')[0] && Math.round(methods.momentum.traded) === 5, 'at 1% a trade momentum falls behind');
  assert.deepEqual([usual('variance')[1], flipped.variance[1]].map((v) => (100 * v).toFixed(1)), ['11.8', '11.8']);
  says('a volatility of 11.8% with it or without');

  says(`in a random order, ${shuffles.toLocaleString('en-US')} times`);
  assert.ok(luck.momentum.asGood === 0 && luck.momentum.most < luck.momentum.edge / 3 && luck.momentum.high < 0, 'no shuffle came close, and nearly all of them lost');
  says(`I ran ${tried} versions of these methods`);
  says(`the best of ${tried} would still look this good about 1 time in ${Math.round(1 / best.among)}`);
  assert.equal(best.method, 'momentum');
  says(`looks like a 1 in ${Math.round(1 / luck.hrp.alone)} fluke, but as one of ${tried} tries it's nothing special`);
  assert.ok(luck.hrp.among > 0.5);
  says(`beaten an even split's by ${lead(before)}. Since then it's been ${lead(after)}.`);

  let seed = 0; // the same tries as the page's
  const [three, , , , forty] = [3, 5, 10, 20, 40].map((years) => Array.from({ length: 40 }, () => learn(real, years, seed++)));
  const average = (tries, key) => sum(tries.map((t) => t[key])) / tries.length;
  assert.ok(average(three, 'guessed') < trueSharpe(Array(30).fill(1 / 30), real), 'three years is no better than an even split');
  assert.ok(average(three, 'told') > average(forty, 'guessed'), 'being told the averages beats forty years of looking');
});
