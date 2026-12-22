// A bank's interest rate risk: what its equity is worth and what it earns when rates move.
// The sums are bank-alm's, in JavaScript. test/tenor.test.mjs checks them against the Python tool.

export const SCENARIOS = ['parallel up', 'parallel down', 'steepener', 'flattener', 'short up', 'short down'];
export const SHOCKS = { parallel: 0.02, short: 0.03, long: 0.0225 }; // Basel's sizes for the dollar since January 2026
export const PREPAY = { 'parallel up': 0.8, 'parallel down': 1.2, steepener: 0.8, flattener: 1.2, 'short up': 0.8, 'short down': 1.2 };
const OVERNIGHT = 1 / 365;

/**
 * The curve behind a set of par yields, as a function from years to a continuously compounded rate. A tenor of six
 * months or less is a bill at simple interest. A longer one is a bond paying twice a year that has to price at par,
 * which settles its rate given the ones before it. Between tenors the forward rate is flat.
 */
export function bootstrap(tenors, par) {
  const knots = [0];
  const logs = [0]; // the log of what a dollar at each knot is worth today
  const curve = (t) => {
    const last = knots.length - 1;
    if (t >= knots[last]) return -logs[last] / knots[last];
    let k = 1;
    while (knots[k] < t) k++;
    return -(logs[k - 1] + ((t - knots[k - 1]) / (knots[k] - knots[k - 1])) * (logs[k] - logs[k - 1])) / t;
  };
  tenors.forEach((years, i) => {
    knots.push(years);
    const set = (rate) => { logs[knots.length - 1] = -rate * years; };
    if (years <= 0.5) { set(Math.log(1 + par[i] * years) / years); return; }
    const price = () => {
      let coupons = 0;
      for (let k = 1; k <= years * 2; k++) coupons += discount(curve, k / 2);
      return (par[i] / 2) * coupons + discount(curve, years);
    };
    let [low, high] = [-0.5, 1];
    while (high - low > 1e-15) {
      const middle = (low + high) / 2;
      set(middle);
      if (price() > 1) low = middle; else high = middle;
    }
    set((low + high) / 2);
  });
  return curve;
}

export const discount = (curve, t) => Math.exp(-curve(t) * t);

/** The curve after one of Basel's shocks, held above the standard's floor: -1% today, rising to 0 at 20 years. */
export function shocked(curve, scenario, { parallel, short, long } = SHOCKS) {
  const near = (t) => short * Math.exp(-t / 4); // the short shock fades with time and the long one builds
  const far = (t) => long * (1 - Math.exp(-t / 4));
  const move = {
    'parallel up': () => parallel, 'parallel down': () => -parallel, 'short up': near, 'short down': (t) => -near(t),
    steepener: (t) => -0.65 * near(t) + 0.9 * far(t), flattener: (t) => 0.8 * near(t) - 0.6 * far(t),
  }[scenario];
  return (t) => {
    const rate = curve(t);
    return Math.max(rate + move(t), Math.min(0, -0.01 + 0.0005 * t, rate));
  };
}

const PAYS = {
  /** A loan or bond at a fixed rate. It repays bit by bit with some of it paid off early, or all at the end. */
  fixed({ balance, rate, years, freq = 12, amortizing = true, cpr = 0 }, prepay) {
    const n = Math.round(years * freq);
    const i = rate / freq;
    const early = 1 - (1 - Math.min(cpr * prepay, 1)) ** (1 / freq);
    const paid = [];
    let left = balance;
    for (let k = 0; k < n; k++) {
      const last = k === n - 1;
      const payment = i ? (left * i) / (1 - (1 + i) ** (k - n)) : left / (n - k);
      const due = amortizing ? payment - left * i : last ? left : 0;
      const principal = due + (amortizing && !last ? early * (left - due) : 0);
      paid.push([(k + 1) / freq, principal, left * i]);
      left -= principal;
    }
    return paid;
  },
  /** Worth par again as soon as its rate resets, so nothing after that matters. */
  floating({ balance, rate, years, reset = 0.25 }) {
    const next = Math.min(reset, years);
    return [[next, balance, balance * rate * next]];
  },
  /** Money with no end date. Some could leave overnight; the core leaves evenly over twice its average life. */
  deposits({ balance, rate, core = 0.7, core_life = 3 }) {
    const months = Math.max(1, Math.round(24 * core_life));
    const paid = [];
    let left = balance;
    let before = 0;
    for (let k = 0; k <= months; k++) {
      const t = k ? k / 12 : OVERNIGHT;
      const leaves = k ? (core * balance) / months : (1 - core) * balance;
      paid.push([t, leaves, rate * left * (t - before)]);
      left -= leaves;
      before = t;
    }
    return paid;
  },
};

/** Everything a position pays: [years from now, principal, interest]. */
export const payments = (position, prepay = 1) => PAYS[position.type](position, prepay);

const sign = ({ type, side }) => (type === 'deposits' || side === 'liability' ? -1 : 1);

export function worth(position, curve, prepay = 1) {
  let total = 0;
  for (const [t, principal, interest] of payments(position, prepay)) total += (principal + interest) * discount(curve, t);
  return total;
}

/** What the assets are worth less what the liabilities are. */
export const equity = (positions, curve, prepay = 1) => positions.reduce((sum, p) => sum + sign(p) * worth(p, curve, prepay), 0);

/** How much each of Basel's six shocks changes that. */
export function equityChanges(positions, curve, sizes = SHOCKS) {
  const today = equity(positions, curve);
  return Object.fromEntries(SCENARIOS.map((s) => [s, equity(positions, shocked(curve, s, sizes), PREPAY[s]) - today]));
}

/** A year's interest earned less interest paid, with today's balances and rates. */
export const income = (positions) => positions.reduce((sum, p) => sum + sign(p) * p.balance * p.rate, 0);

/**
 * How a year's income changes if every rate jumps by `move` today. Whatever resets or matures is put back at its old
 * rate plus its share, beta, of the move. A bank sets its own deposit rates, so those move at once. None go below zero.
 */
export function incomeChange(positions, move) {
  let total = 0;
  for (const p of positions) {
    const { type, rate, beta = type === 'deposits' ? 0.5 : 1 } = p;
    const change = Math.max(beta * move, -rate);
    const resets = type === 'deposits' ? [[0, p.balance]] : payments(p);
    for (const [t, principal] of resets) if (t < 1) total += sign(p) * change * principal * (1 - t);
  }
  return total;
}

/** A swap that pays a fixed rate and receives a floating one, as the two loans it amounts to. */
export const swap = (notional, years, fixed, floating) => [
  { type: 'fixed', name: 'Swap, fixed side', side: 'liability', balance: notional, rate: fixed, years, freq: 2, amortizing: false },
  { type: 'floating', name: 'Swap, floating side', balance: notional, rate: floating, years, reset: 0.25 },
];
