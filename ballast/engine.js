// Seven ways to split money across the same assets, and what each one would have earned.
// Returns sit in one flat array, a month at a time: returns[month * n + asset].
import { normal, random } from '../js/random.js';

/** The ways to choose. `history` is how many months each may look back over, and `usual` picks one of them. */
const YEARS = { history: [36, 60, 120, 240], usual: 2 };
export const METHODS = [
  { id: 'equal', name: 'Equal weights', history: [0], usual: 0 },
  { id: 'inverse', name: 'Inverse volatility', ...YEARS },
  { id: 'parity', name: 'Risk parity', ...YEARS },
  { id: 'hrp', name: 'Hierarchical risk parity', ...YEARS },
  { id: 'variance', name: 'Minimum variance', ...YEARS },
  { id: 'sharpe', name: 'Maximum Sharpe', ...YEARS },
  { id: 'momentum', name: 'Momentum', history: [1, 3, 6, 12], usual: 3 },
];
export const HOLD = 6; // momentum buys the top fifth of thirty
export const MONTHS = 964; // how long every method is judged for: July 1946 to October 2026
const USUAL = 120;

/**
 * How the assets moved over the months [from, to): their means, their covariances as `plain` as they come, and `cov`,
 * the same pulled towards a market where every pair is equally correlated. `shrunk` is how far, from 0 to 1, which
 * Ledoit and Wolf (2004) work out from how noisy the covariances are.
 */
export function estimate(returns, n, from, to) {
  const months = to - from;
  const mean = new Float64Array(n);
  const x = new Float64Array(n * months); // an asset at a time, less its mean
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < months; t++) mean[i] += (x[i * months + t] = returns[(from + t) * n + i]) / months;
    for (let t = 0; t < months; t++) x[i * months + t] -= mean[i];
  }
  const plain = new Float64Array(n * n);
  const noise = new Float64Array(n * n); // how uncertain each covariance is
  const cubes = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let [sum, squares, left, right] = [0, 0, 0, 0];
      for (let t = 0, a = i * months, b = j * months; t < months; t++, a++, b++) {
        const product = x[a] * x[b];
        sum += product;
        squares += product * product;
        left += x[a] * x[a] * product;
        right += x[b] * x[b] * product;
      }
      const c = sum / months;
      plain[i * n + j] = plain[j * n + i] = c;
      noise[i * n + j] = squares / months - c * c;
      cubes[i * n + j] = left / months;
      cubes[j * n + i] = right / months;
    }
  }
  const sd = Float64Array.from(mean, (_, i) => Math.sqrt(plain[i * n + i]));
  let level = 0; // the average correlation
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) level += plain[i * n + j] / (sd[i] * sd[j]) / ((n * (n - 1)) / 2);
  let [gain, gap] = [0, 0];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      const c = plain[i * n + j];
      const both = (sd[j] / sd[i]) * (cubes[i * n + j] - sd[i] ** 2 * c) + (sd[i] / sd[j]) * (cubes[j * n + i] - sd[j] ** 2 * c);
      gain += 2 * noise[i * n + j] - level * both;
      gap += 2 * (c - level * sd[i] * sd[j]) ** 2;
    }
  }
  const shrunk = gap > 0 ? Math.min(1, Math.max(0, gain / gap / months)) : 1;
  const fair = months / (months - 1); // the means were measured on the same months, so the spreads come out a touch small
  const cov = plain.map((c, k) => {
    const [i, j] = [Math.floor(k / n), k % n];
    return fair * (i === j ? c : shrunk * level * sd[i] * sd[j] + (1 - shrunk) * c);
  });
  return { mean, plain: plain.map((c) => c * fair), cov, shrunk };
}

const share = (x) => {
  const total = x.reduce((a, b) => a + b, 0);
  return total > 0 ? x.map((v) => v / total) : x.fill(0);
};

export const inverseVolatility = (cov, n) => share(Float64Array.from({ length: n }, (_, i) => 1 / Math.sqrt(cov[i * n + i])));

/**
 * The x ≥ 0 that makes ½x'Cx − b'x smallest, one weight at a time until none of them wants to move.
 * Scaled to add up to 1, that's the least risky portfolio when b is all ones, and the one with the best
 * ratio of return to risk when b is what each asset is expected to earn over cash.
 */
function settle(cov, n, b) {
  const x = new Float64Array(n);
  const slope = Float64Array.from(b, (v) => -v); // of the thing being made small: Cx − b
  const close = 1e-10 * Math.max(...b.map(Math.abs));
  for (let pass = 0; pass < 20000; pass++) {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      worst = Math.max(worst, x[i] > 0 ? Math.abs(slope[i]) : -slope[i]);
      const step = Math.max(-x[i], -slope[i] / cov[i * n + i]);
      if (!step) continue;
      x[i] += step;
      for (let j = 0; j < n; j++) slope[j] += cov[i * n + j] * step;
    }
    if (worst <= close) break;
  }
  return x;
}

export const minimumVariance = (cov, n) => settle(cov, n, new Float64Array(n).fill(1));
export const maximumSharpe = (cov, n, excess) => settle(cov, n, excess);

/** Weights that each bring the same share of the risk: the cyclical descent of Griveau-Billion, Richard and Roncalli (2013). */
export function riskParity(cov, n) {
  const x = Float64Array.from({ length: n }, (_, i) => 1 / Math.sqrt(cov[i * n + i] * n));
  for (let pass = 0; pass < 1000; pass++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const own = cov[i * n + i];
      let rest = -own * x[i];
      for (let j = 0; j < n; j++) rest += cov[i * n + j] * x[j];
      const next = (Math.sqrt(rest * rest + (4 * own) / n) - rest) / (2 * own);
      moved = Math.max(moved, Math.abs(next - x[i]) / next);
      x[i] = next;
    }
    if (moved < 1e-12) break;
  }
  return x;
}

/** The assets in an order that puts what moves together side by side: single linkage on how alike their correlations are. */
export function grouping(cov, n) {
  const distance = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) distance[i * n + j] = Math.sqrt(Math.max(0, 1 - cov[i * n + j] / Math.sqrt(cov[i * n + i] * cov[j * n + j])) / 2);
  const groups = Array.from({ length: n }, (_, i) => [i]);
  const gaps = groups.map((_, i) => groups.map((_, j) => {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += (distance[i * n + k] - distance[j * n + k]) ** 2;
    return Math.sqrt(sum);
  }));
  const live = groups.map((_, i) => i);
  while (live.length > 1) {
    let [a, b] = [live[0], live[1]];
    for (const i of live) for (const j of live) if (i < j && gaps[i][j] < gaps[a][b]) [a, b] = [i, j];
    const joined = groups.push([...groups[a], ...groups[b]]) - 1;
    live.splice(live.indexOf(a), 1);
    live.splice(live.indexOf(b), 1);
    gaps.push([]);
    for (const i of live) gaps[i][joined] = gaps[joined][i] = Math.min(gaps[i][a], gaps[i][b]);
    live.push(joined);
  }
  return groups.at(-1);
}

/** López de Prado's hierarchical risk parity (2016): line the assets up in groups, then keep halving the line, giving the calmer half more. */
export function hierarchical(cov, n, order = grouping(cov, n)) {
  const weights = new Float64Array(n);
  const variance = (from, to) => { // of that stretch of the line, held in proportion to 1 / variance
    let [total, sum] = [0, 0];
    for (let a = from; a < to; a++) {
      total += 1 / cov[order[a] * (n + 1)];
      for (let b = from; b < to; b++) sum += cov[order[a] * n + order[b]] / (cov[order[a] * (n + 1)] * cov[order[b] * (n + 1)]);
    }
    return sum / total ** 2;
  };
  const halve = (from, to, money) => {
    if (to - from === 1) { weights[order[from]] = money; return; }
    const middle = from + ((to - from) >> 1);
    const [left, right] = [variance(from, middle), variance(middle, to)];
    halve(from, middle, (money * right) / (left + right));
    halve(middle, to, (money * left) / (left + right));
  };
  halve(0, n, 1);
  return weights;
}

/** The same amount in each of the `hold` assets that grew the most over the months [from, to). */
export function momentum(returns, n, from, to, hold = HOLD) {
  const growth = Array.from({ length: n }, () => 1);
  for (let t = from; t < to; t++) for (let i = 0; i < n; i++) growth[i] *= 1 + returns[t * n + i];
  const weights = new Float64Array(n);
  for (const i of growth.map((_, i) => i).sort((a, b) => growth[b] - growth[a] || a - b).slice(0, hold)) weights[i] = 1 / hold;
  return weights;
}

/** What the months before t looked like. Every method that asks about the same stretch shares one answer. */
function lookBack(market, t, history) {
  const seen = (market.seen ??= new Map());
  const key = `${t} ${history}`;
  if (!seen.has(key)) seen.set(key, estimate(market.returns, market.n, t - history, t));
  return seen.get(key);
}

/** What a method would hold in month t, going only by the months before it. Hierarchical risk parity was made to work without shrinking. */
export function choose(market, t, { method, history, shrink = method !== 'hrp', hold = HOLD }) {
  const { returns, n, cash } = market;
  if (method === 'equal') return new Float64Array(n).fill(1 / n);
  if (method === 'momentum') return momentum(returns, n, t - history, t, hold);
  const seen = lookBack(market, t, history);
  const cov = shrink ? seen.cov : seen.plain;
  if (method === 'inverse') return inverseVolatility(cov, n);
  if (method === 'hrp') return hierarchical(cov, n);
  if (method === 'parity') return share(riskParity(cov, n));
  if (method === 'variance') return share(minimumVariance(cov, n));
  const safe = cash.subarray(t - history, t).reduce((a, b) => a + b, 0) / history;
  return share(maximumSharpe(cov, n, seen.mean.map((m) => m - safe)));
}

/**
 * Runs a method month by month, buying at the start of each month and trading back to its new weights at the
 * start of the next. `traded` is everything bought and sold, as a share of the money, and `growth` is before costs.
 */
export function* walk(market, options) {
  const { returns, n, cash, start } = market;
  const held = new Float64Array(n);
  for (let t = start; t < cash.length; t++) {
    const weights = choose(market, t, options);
    let [traded, growth, invested] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      traded += Math.abs(weights[i] - held[i]);
      invested += weights[i];
      held[i] = weights[i] * (1 + returns[t * n + i]);
      growth += held[i];
    }
    growth += (1 - invested) * (1 + cash[t]);
    for (let i = 0; i < n; i++) held[i] /= growth;
    yield { t, weights, traded, growth };
  }
}

/** The same run a calendar year at a time: the year's steps, and what was held in it on average. It starts in a July. */
export function* byYear(market, options) {
  let steps = [];
  for (const step of walk(market, options)) {
    steps.push(step);
    const left = market.cash.length - 1 - step.t;
    if ((step.t - market.start + 7) % 12 && left) continue;
    yield { steps, held: step.weights.map((_, i) => steps.reduce((sum, s) => sum + s.weights[i], 0) / steps.length) };
    steps = [];
  }
}

/** What $1 has come to by the end of each year, with `cost` paid on everything bought and sold. */
export function growth(years, cost = 0) {
  let money = 1;
  return years.map(({ steps }) => (money = steps.reduce((m, s) => m * s.growth * (1 - cost * s.traded), money)));
}

/** How a run did, after costs. The Sharpe ratio is the return over cash for each unit of volatility. */
export function score(steps, cash, cost = 0) {
  const months = steps.length;
  const net = steps.map(({ growth, traded }) => growth * (1 - cost * traded));
  const over = net.map((g, i) => g - 1 - cash[steps[i].t]);
  const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const spread = (xs, m = average(xs)) => Math.sqrt(xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1));
  let [money, peak, worst] = [1, 1, 0];
  for (const g of net) {
    money *= g;
    peak = Math.max(peak, money);
    worst = Math.min(worst, money / peak - 1);
  }
  return {
    annual: money ** (12 / months) - 1,
    volatility: spread(net) * Math.sqrt(12),
    sharpe: (average(over) / spread(over)) * Math.sqrt(12),
    worst,
    traded: average(steps.map((s) => s.traded)) * 12,
  };
}

/** The lower triangle L with LL' = C, which turns independent draws into ones that move together. */
export function cholesky(cov, n) {
  const root = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = cov[i * n + j];
      for (let k = 0; k < j; k++) sum -= root[i * n + k] * root[j * n + k];
      root[i * n + j] = i === j ? Math.sqrt(sum) : sum / root[j * n + j];
    }
  }
  return root;
}

/** Made-up months with a given market's averages, volatilities and correlations, and no memory: each month is a fresh draw. */
export function makeMarket({ mean, cov, cash }, months, start, seed) {
  const n = mean.length;
  const rand = random(seed);
  const root = cholesky(cov, n);
  const returns = new Float64Array(months * n);
  const draw = new Float64Array(n);
  for (let t = 0; t < months; t++) {
    for (let i = 0; i < n; i++) {
      draw[i] = normal(rand);
      let r = cash + mean[i];
      for (let j = 0; j <= i; j++) r += root[i * n + j] * draw[j];
      returns[t * n + i] = r;
    }
  }
  return { returns, n, start, cash: new Float64Array(months).fill(cash) };
}

/** The Sharpe ratio weights really have, when the market's true averages and covariances are known. */
export function trueSharpe(weights, { mean, cov }) {
  const n = mean.length;
  let [gain, risk] = [0, 0];
  for (let i = 0; i < n; i++) {
    gain += weights[i] * mean[i];
    for (let j = 0; j < n; j++) risk += weights[i] * weights[j] * cov[i * n + j];
  }
  return risk > 0 ? (gain / Math.sqrt(risk)) * Math.sqrt(12) : 0;
}

/** A market's statistics, from market.js, in the shape the engine works with. */
export function truth({ mean, volatility, correlation, cash }) {
  const n = mean.length;
  const cov = new Float64Array(n * n);
  let k = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) cov[i * n + j] = cov[j * n + i] = volatility[i] * volatility[j] * (i === j ? 1 : correlation[k++]);
  return { mean: Float64Array.from(mean), cov, cash };
}

/** Eighty years of months nobody has lived through, with ten more before them to learn from. */
export const madeUp = (real, seed) => makeMarket(real, USUAL + MONTHS, USUAL, seed);

/**
 * How good the maximum Sharpe portfolio really is once it has seen `years` years of a made-up market: `guessed` goes by
 * the average returns it saw, and `told` is given the true ones and only has to learn how things move together.
 */
export function learn(real, years, seed) {
  const n = real.mean.length;
  const { returns } = makeMarket({ ...real, cash: 0 }, years * 12, 0, seed);
  const { mean, cov } = estimate(returns, n, 0, years * 12);
  return { guessed: trueSharpe(maximumSharpe(cov, n, mean), real), told: trueSharpe(maximumSharpe(cov, n, real.mean), real) };
}
