// What Silicon Valley Bank reported, and the rates of the day. Money is in millions of dollars.
import { bootstrap, equity, shocked, swap, worth } from '../../tenor/engine.js';

/**
 * From the accounts SVB Financial Group filed with the SEC, as the SEC's own data service gives them (CIK 719739):
 * bonds held to maturity and bonds available for sale, each at what they cost and at what they'd fetch.
 */
export const QUARTERS = [
  { end: '2021-12-31', held: 98202, heldWorth: 97227, sale: 27370, saleWorth: 27221 },
  { end: '2022-03-31', held: 98713, heldWorth: 91667, sale: 27287, saleWorth: 25991 },
  { end: '2022-06-30', held: 95820, heldWorth: 84579, sale: 28141, saleWorth: 26223 },
  { end: '2022-09-30', held: 93292, heldWorth: 77370, sale: 29502, saleWorth: 26711 },
  { end: '2022-12-31', held: 91327, heldWorth: 76169, sale: 28602, saleWorth: 26069 },
];
/** Shareholders' equity at the same five dates. */
export const EQUITY = [16236, 15980, 15918, 15509, 16004];
export const FILED = { equity: EQUITY[0], loans: 66276, cash: 14586, free: 125851, paid: 63352, debt: 2570, income: 3179 };

/** What its bonds earned in the last quarter of 2021, as a yearly rate: interest over the average of both quarter ends. */
export const YIELD = (4 * (1199 + 106 - 807 - 73)) / ((82371 + 22919 + 98202 + 27370) / 2);
/** The same sums for its loans over 2021, and for the deposits it paid interest on in that last quarter. */
const LOANS_EARN = 1966 / ((45181 + 66276) / 2);
const DEPOSITS_COST = (4 * (62 - 41)) / ((55794 + 63352) / 2);

/** US Treasury par yields, in percent, on the last trading day of each of those quarters. */
export const TENORS = [1 / 12, 2 / 12, 0.25, 0.5, 1, 2, 3, 5, 7, 10, 20, 30];
export const TREASURY = [
  [0.06, 0.05, 0.06, 0.19, 0.39, 0.73, 0.97, 1.26, 1.44, 1.52, 1.94, 1.9],
  [0.17, 0.35, 0.52, 1.06, 1.63, 2.28, 2.45, 2.42, 2.4, 2.32, 2.59, 2.44],
  [1.28, 1.68, 1.72, 2.51, 2.8, 2.92, 2.99, 3.01, 3.04, 2.98, 3.38, 3.14],
  [2.79, 3.2, 3.33, 3.92, 4.05, 4.22, 4.25, 4.06, 3.97, 3.83, 4.08, 3.79],
  [4.12, 4.41, 4.42, 4.76, 4.73, 4.41, 4.22, 3.99, 3.96, 3.88, 4.14, 3.97],
];
export const CURVES = TREASURY.map((par) => bootstrap(TENORS, par.map((y) => y / 100)));

/** Bonds held to maturity, as the mortgages in bank-alm's example bank: 30 years, 8% of them paid off early each year. */
export const pool = (years = 30, cpr = 0.08) => ({ type: 'fixed', name: 'Bonds held to maturity', balance: QUARTERS[0].held, rate: YIELD, years, cpr });

/** The whole bank at the end of 2021, if its deposits stay this many years on average. */
export const bank = (life) => [
  pool(),
  { type: 'fixed', name: 'Bonds available for sale', balance: QUARTERS[0].sale, rate: YIELD, years: 5, freq: 2, amortizing: false },
  { type: 'floating', name: 'Loans', balance: FILED.loans, rate: LOANS_EARN, years: 3, reset: 1 / 12 },
  { type: 'floating', name: 'Cash', balance: FILED.cash, rate: 0.0015, years: 1 / 365, reset: 1 / 365 },
  { type: 'deposits', name: 'Deposits that earn nothing', balance: FILED.free, rate: 0, core: 1, core_life: life },
  { type: 'deposits', name: 'Deposits that earn interest', balance: FILED.paid, rate: DEPOSITS_COST, core: 1, core_life: life },
  { type: 'fixed', name: 'Long-term debt', side: 'liability', balance: FILED.debt, rate: 0.024, years: 7, freq: 2, amortizing: false },
];

/** What the bonds are worth in each quarter's market, less what they cost, as a share of that. */
export const replay = (bonds = pool()) => CURVES.map((curve, i) => worth(bonds, curve, i ? 0.8 : 1) / bonds.balance - 1);

/** A ten-year swap at the end of 2021's prices: pay the ten-year rate, get the three-month one. */
export const hedge = (millions) => swap(millions, 10, 0.0152, 0.0006);
/** What the same two points adds to that swap, in millions. */
export const hedged = (millions) => equity(hedge(millions), shocked(CURVES[0], 'parallel up')) - equity(hedge(millions), CURVES[0]);

/** What two points on every rate does to the bank's value, in millions. */
export function shock(life) {
  const positions = bank(life);
  return equity(positions, shocked(CURVES[0], 'parallel up'), 0.8) - equity(positions, CURVES[0]);
}
