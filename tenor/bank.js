// The bank you run, which is bank-alm's made-up example, and the ways you can change it. Money is in dollars.
import { bootstrap, equityChanges, income, incomeChange, swap } from './engine.js';

export const TENORS = [1 / 12, 0.25, 0.5, 1, 2, 3, 5, 7, 10, 20, 30];
export const PAR = [0.043, 0.0425, 0.0415, 0.04, 0.0385, 0.038, 0.0385, 0.04, 0.0415, 0.045, 0.0455]; // shaped like a Treasury curve, but made up
export const TIER1 = 135e6;
export const LIMITS = { value: 0.15, income: 0.1 };
export const MOVES = [-0.02, -0.01, 0.01, 0.02];

export const POSITIONS = [
  { type: 'fixed', name: '30-year mortgages', balance: 320e6, rate: 0.0625, years: 30, cpr: 0.08 },
  { type: 'fixed', name: 'Car loans', balance: 120e6, rate: 0.071, years: 5, cpr: 0.15 },
  { type: 'fixed', name: 'Commercial property loans', balance: 220e6, rate: 0.068, years: 7, amortizing: false },
  { type: 'fixed', name: 'Treasury bonds', balance: 200e6, rate: 0.039, years: 5, freq: 2, amortizing: false },
  { type: 'floating', name: 'Business loans', balance: 180e6, rate: 0.0775, years: 3, reset: 1 / 12 },
  { type: 'floating', name: 'Home equity lines', balance: 60e6, rate: 0.0825, years: 10, reset: 1 / 12 },
  { type: 'floating', name: 'Cash, lent overnight', balance: 60e6, rate: 0.043, years: 1 / 365, reset: 1 / 365 },
  { type: 'deposits', name: 'Checking accounts', balance: 250e6, rate: 0.001, beta: 0.15, core: 0.85, core_life: 4.5 },
  { type: 'deposits', name: 'Savings accounts', balance: 380e6, rate: 0.019, beta: 0.55, core: 0.6, core_life: 2.5 },
  { type: 'fixed', name: '1-year CDs', side: 'liability', balance: 160e6, rate: 0.042, years: 1, freq: 1, amortizing: false },
  { type: 'fixed', name: '3-year CDs', side: 'liability', balance: 100e6, rate: 0.039, years: 3, freq: 1, amortizing: false },
  { type: 'fixed', name: 'Home Loan Bank borrowing', side: 'liability', balance: 120e6, rate: 0.0435, years: 2, freq: 4, amortizing: false },
];

export const CURVE = bootstrap(TENORS, PAR);
/** The par rate for a number of years, and what the Home Loan Bank charges over it. */
export const market = (years) => PAR[TENORS.indexOf(years)];
export const SPREAD = 0.005;
const named = (name) => POSITIONS.find((p) => p.name === name);

/** Nothing done yet. `swap` is how much to swap and `length` for how long; `sold` is bonds sold for cash; `borrow` is years. */
export const START = { swap: 0, length: 5, sold: 0, borrow: 2 };

/** The balance sheet after a plan. Longer borrowing costs what two years costs it now, half a point over the curve. */
export function after({ swap: notional, length, sold, borrow }) {
  const changed = POSITIONS.map((p) => {
    if (p.name === 'Treasury bonds') return { ...p, balance: p.balance - sold };
    if (p.name === 'Cash, lent overnight') return { ...p, balance: p.balance + sold };
    if (p.name === 'Home Loan Bank borrowing') return { ...p, years: borrow, rate: market(borrow) + SPREAD };
    return p;
  }).filter((p) => p.balance > 0);
  return notional ? [...changed, ...swap(notional, length, market(length), market(0.25))] : changed;
}

/** How a balance sheet stands against both limits. Value is a share of Tier 1 capital, income a share of a year's. */
export function judge(positions) {
  const value = Object.fromEntries(Object.entries(equityChanges(positions, CURVE)).map(([s, change]) => [s, change / TIER1]));
  const earns = income(positions);
  const earnings = MOVES.map((move) => incomeChange(positions, move) / earns);
  const [worst, least] = [Math.min(...Object.values(value)), Math.min(...earnings)];
  return { value, worst, earns, earnings, least, ok: { value: worst >= -LIMITS.value, income: least >= -LIMITS.income } };
}

/** Every plan the sliders can make. */
export function* plans() {
  for (const borrow of [2, 5, 10]) {
    for (let sold = 0; sold <= named('Treasury bonds').balance; sold += 20e6) {
      yield { ...START, borrow, sold };
      for (const length of [2, 5, 10]) for (let notional = 20e6; notional <= 400e6; notional += 20e6) yield { swap: notional, length, sold, borrow };
    }
  }
}
