// Two ways to ask whether a method was just lucky.
import { random } from '../js/random.js';

/**
 * White's reality check (2000): how often luck alone would put a method this far ahead of the benchmark, if none of them were truly better.
 * Each draw replays history in blocks of months picked at random, a year long on average (the stationary bootstrap
 * of Politis and Romano, 1994), and every method lives through the same replay. `alone` is the answer for a method
 * nobody else was tried beside. `among` asks how often the best of all of them would get that far ahead.
 * `runs` and `benchmark` are monthly returns over cash, and an edge is a difference in Sharpe ratio.
 */
export function realityCheck(runs, benchmark, { draws = 2000, block = 12, seed = 1 } = {}) {
  const months = benchmark.length;
  const rand = random(seed);
  const replay = new Uint32Array(months);
  const sharpe = (xs) => {
    let [sum, squares] = [0, 0];
    for (const t of replay) { sum += xs[t]; squares += xs[t] * xs[t]; }
    const mean = sum / months;
    return (mean / Math.sqrt((squares - months * mean * mean) / (months - 1))) * Math.sqrt(12);
  };
  for (let t = 0; t < months; t++) replay[t] = t;
  const edges = runs.map((xs) => sharpe(xs) - sharpe(benchmark));
  const alone = runs.map(() => 0);
  const among = runs.map(() => 0);
  for (let d = 0; d < draws; d++) {
    for (let t = 0; t < months; t++) replay[t] = t && rand() >= 1 / block ? (replay[t - 1] + 1) % months : Math.floor(rand() * months);
    const base = sharpe(benchmark);
    const lucky = runs.map((xs, i) => sharpe(xs) - base - edges[i]); // how far off the replay is, which is all luck
    const most = Math.max(...lucky);
    edges.forEach((edge, i) => {
      if (lucky[i] >= edge) alone[i]++;
      if (most >= edge) among[i]++;
    });
  }
  return edges.map((edge, i) => ({ edge, alone: alone[i] / draws, among: among[i] / draws }));
}

/** The same months in a random order. Every crash and boom is still there, and only what one month says about the next is gone. */
export function shuffled({ returns, n, cash, start }, seed) {
  const rand = random(seed);
  const order = cash.map((_, t) => t);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const dealt = new Float64Array(returns.length);
  order.forEach((t, k) => dealt.set(returns.subarray(t * n, (t + 1) * n), k * n));
  return { returns: dealt, n, start, cash: cash.map((_, k) => cash[order[k]]) };
}
