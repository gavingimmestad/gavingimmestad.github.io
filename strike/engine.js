// What an option is worth, how that moves, and what happens to someone who sells one and hedges it. No page in here,
// so node can test it. A deal is { kind: 'call' or 'put', spot, strike, t: years, rate, vol }.
import { normal, random } from '../js/random.js';
import { normalCdf } from '../recalc/formula.js';

const density = (x) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
export const payoff = ({ kind, strike }, spot) => Math.max(0, kind === 'call' ? spot - strike : strike - spot);

function scores({ spot, strike, t, rate, vol }) {
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * t) / (vol * Math.sqrt(t));
  return [d1, d1 - vol * Math.sqrt(t)];
}

/** Black and Scholes, 1973: the price of an option that can only be used on its last day. */
export function price(deal) {
  const { kind, spot, strike, t, rate } = deal;
  if (t <= 0) return payoff(deal, spot);
  const [d1, d2] = scores(deal);
  const later = strike * Math.exp(-rate * t);
  return kind === 'call' ? spot * normalCdf(d1) - later * normalCdf(d2) : later * normalCdf(-d2) - spot * normalCdf(-d1);
}

/** How far the price moves with the stock, that again, and with volatility, time and the interest rate. All per 1.00 and per year. */
export function greeks(deal) {
  const { kind, spot, strike, t, rate, vol } = deal;
  if (t <= 0) return { delta: payoff(deal, spot) > 0 ? (kind === 'call' ? 1 : -1) : 0, gamma: 0, vega: 0, theta: 0, rho: 0 };
  const [d1, d2] = scores(deal);
  const side = kind === 'call' ? 1 : -1;
  const later = side * strike * Math.exp(-rate * t) * normalCdf(side * d2);
  return {
    delta: side * normalCdf(side * d1),
    gamma: density(d1) / (spot * vol * Math.sqrt(t)),
    vega: spot * density(d1) * Math.sqrt(t),
    theta: (-spot * density(d1) * vol) / (2 * Math.sqrt(t)) - rate * later,
    rho: t * later,
  };
}

/** Cox, Ross and Rubinstein, 1979: the stock goes up or down a little at each step. `early` lets the owner use it on any of them. */
export function tree(deal, steps, early = false) {
  const { spot, t, rate, vol } = deal;
  if (t <= 0) return payoff(deal, spot);
  const up = Math.exp(vol * Math.sqrt(t / steps));
  const chance = (Math.exp((rate * t) / steps) - 1 / up) / (up - 1 / up);
  if (!(chance > 0 && chance < 1)) throw new RangeError('too few steps for these inputs');
  const discount = Math.exp((-rate * t) / steps);
  const now = (level, ups) => payoff(deal, spot * up ** (2 * ups - level));
  const values = Float64Array.from({ length: steps + 1 }, (_, ups) => now(steps, ups));
  for (let level = steps - 1; level >= 0; level--) {
    for (let ups = 0; ups <= level; ups++) {
      const kept = discount * (chance * values[ups + 1] + (1 - chance) * values[ups]);
      values[ups] = early ? Math.max(kept, now(level, ups)) : kept;
    }
  }
  return values[0];
}

/** What being free to use it on any day adds. Both prices come from the same tree, so its roughness cancels out. */
export const early = (deal, steps = 500) => tree(deal, steps, true) - tree(deal, steps);

/**
 * Sell the option at the price its volatility gives, and hold as much stock as its delta says, put right `times` times on the way
 * (0 is never hedging at all). The stock really moves by `real`. Gives what's left at the end of each life.
 */
export function hedge(deal, { real = deal.vol, times = 26, runs = 2000, seed = 1 } = {}) {
  const { strike, t, rate, vol } = deal;
  const rand = random(seed);
  const steps = Math.max(1, times);
  const dt = t / steps;
  const grow = Math.exp(rate * dt);
  const premium = price(deal);
  return Float64Array.from({ length: runs }, () => {
    let spot = deal.spot;
    let cash = premium;
    let held = 0;
    for (let i = 0; i < steps; i++) {
      if (times) {
        const { delta } = greeks({ kind: deal.kind, spot, strike, t: t - i * dt, rate, vol });
        cash -= (delta - held) * spot;
        held = delta;
      }
      cash *= grow;
      spot *= Math.exp((rate - (real * real) / 2) * dt + real * Math.sqrt(dt) * normal(rand));
    }
    return cash + held * spot - payoff(deal, spot);
  });
}

/** The average, how sure it is, how far lives stray from it, and the line the worst one in twenty fall under. */
export function spread(lives) {
  const average = lives.reduce((sum, v) => sum + v, 0) / lives.length;
  const deviation = Math.sqrt(lives.reduce((sum, v) => sum + (v - average) ** 2, 0) / (lives.length - 1));
  return { average, deviation, error: deviation / Math.sqrt(lives.length), bad: Float64Array.from(lives).sort()[Math.floor(lives.length / 20)] };
}
