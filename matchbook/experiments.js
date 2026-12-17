// The experiments behind the charts on the page. Each one runs the market many times over, from
// different seeds. tools/market.mjs saves the answers in results.js, and the tests run some again.
import { BUY, SELL } from './engine.js';
import { INFORMED, MAKER, Market, NOISE, YOU } from './market.js';

const WARM = 20; // seconds for a new market to settle
const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const deviation = (xs) => { const m = average(xs); return Math.sqrt(average(xs.map((x) => (x - m) ** 2))); };
const spread = ({ book }) => book.best[SELL] - book.best[BUY];
function repeat(runs, options, run) {
  return Array.from({ length: runs }, (_, i) => {
    const market = new Market(i + 1, options);
    market.run(WARM);
    return run(market, i + 1);
  });
}

/** News of `cents` breaks, good or bad in turn. What each kind of trader makes in the next five seconds, in dollars. */
export function news(cents, runs = 1000) {
  const all = repeat(runs, {}, (market, seed) => {
    const who = [MAKER, NOISE, INFORMED];
    const before = who.map((w) => market.profit(w));
    market.news(seed % 2 ? cents : -cents);
    let widest = 0;
    for (let i = 0; i < 50; i++) { market.run(0.1); widest = Math.max(widest, spread(market)); }
    return [...who.map((w, i) => market.profit(w) - before[i]), widest];
  });
  const column = (i) => all.map((r) => r[i]);
  return { maker: average(column(0)), error: deviation(column(0)) / Math.sqrt(runs), loses: average(column(0).map((x) => Number(x < 0))),
    noise: average(column(1)), informed: average(column(2)), widest: average(column(3)) };
}

/** A minute with informed traders looking `rate` times a second: the spread, and how far the price is from the stock's worth, in cents. */
export function informed(rate, runs = 100) {
  const all = repeat(runs, { informed: rate }, (market) => {
    let [gap, off] = [0, 0];
    for (let i = 0; i < 600; i++) { market.run(0.1); gap += spread(market) / 600; off += Math.abs(market.mid - market.value) / 600; }
    return [gap, off];
  });
  return { spread: average(all.map((r) => r[0])), error: deviation(all.map((r) => r[0])) / Math.sqrt(runs), off: average(all.map((r) => r[1])) };
}

/**
 * Buying `qty` shares in equal pieces, one a second. `impact` is how many cents a share the buying itself adds,
 * measured against a twin market with the same seed where nobody buys. `luck` is how far, typically, the
 * price wanders by itself while you wait.
 */
export function buying(qty, pieces, runs = 300) {
  const all = repeat(runs, {}, (market, seed) => {
    const twin = new Market(seed);
    twin.run(WARM);
    const start = twin.mid;
    let [bought, fair] = [0, 0];
    for (let i = 1; i <= pieces; i++) {
      const got = market.send(BUY, Math.round((qty * i) / pieces) - bought);
      bought += got;
      fair += got * twin.mid;
      market.run(1);
      twin.run(1);
    }
    return [(-market.accounts[YOU].cash - fair) / bought, fair / bought - start];
  });
  return { impact: average(all.map((r) => r[0])), error: deviation(all.map((r) => r[0])) / Math.sqrt(runs), luck: deviation(all.map((r) => r[1])) };
}
