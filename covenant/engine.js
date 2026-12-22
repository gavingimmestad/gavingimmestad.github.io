// Should a bank make this loan, and at what rate? The borrower's accounts, how bad a year it can take, how likely it is
// to run out of money, and what the bank has to charge. Money is in thousands of dollars.
import { normal, random } from '../js/random.js';
import { normalCdf } from '../recalc/formula.js';

/** A made-up company that prints and folds cartons for food makers. */
export const COMPANY = {
  name: 'Halyard Packaging',
  years: [2023, 2024, 2025],
  sales: [21400, 23100, 24600],
  materials: 0.62, // of every dollar it sells: board, ink and freight
  fixed: [5560, 5900, 6150], // wages, rent and power, which it pays whatever it sells
  depreciation: [900, 960, 1000],
  upkeep: [650, 700, 750], // what it spends to keep its machines running
  cash: 1300,
  tax: 0.25,
  debt: { amount: 2400, rate: 0.07, years: 6 }, // what it already owes
  security: 9000, // what the building and the new machines were valued at
};

/** What it asked for. `keep` is the cash it has to hold before its owners can take any out. */
export const ASKED = { amount: 6000, years: 7, rate: 0.0575, keep: 1300 };

/** What the bank insists on, and what things cost it. The numbers are made up, but they're ordinary ones. */
export const BANK = {
  cover: 1.25, cushion: 0.1, leverage: 3, advance: 0.75, chance: 0.02, // the rules
  funding: 0.042, running: 0.006, hurdle: 0.12, tax: 0.25, // what a rate has to pay for
  sale: 0.5, wear: 0.08, // machines sold in a hurry fetch half their value, and lose 8% of it a year
  floor: 0.15, // the least a bank may say it would lose on a loan backed by machinery (Basel, CRE32.16)
};

/** The level yearly payment that clears a loan. */
export const payment = ({ amount, rate, years }) => (rate ? (amount * rate) / (1 - (1 + rate) ** -years) : amount / years);

/** What's owed at the start of each year. */
export function balances(loan) {
  const owed = [loan.amount];
  while (owed.length < loan.years) owed.push(owed.at(-1) * (1 + loan.rate) - payment(loan));
  return owed;
}

/** The interest and the whole payment due on all its loans in year t. */
function due(company, loan, t) {
  const loans = [company.debt, loan].filter((l) => l.amount && t < l.years);
  return {
    interest: loans.reduce((sum, l) => sum + balances(l)[t] * l.rate, 0),
    payments: loans.reduce((sum, l) => sum + payment(l), 0),
  };
}

/** One year at some level of sales: the cash it makes, and how many times that covers what it owes its lenders. */
export function year(company, loan, sales = company.sales.at(-1), owes = due(company, loan, 0)) {
  const last = company.sales.length - 1;
  const ebitda = sales * (1 - company.materials) - company.fixed[last];
  const tax = company.tax * Math.max(0, ebitda - company.depreciation[last] - owes.interest);
  const free = ebitda - tax - company.upkeep[last];
  return { sales, ebitda, tax, free, ...owes, cover: free / owes.payments, leverage: (company.debt.amount + loan.amount) / ebitda };
}

/** How far sales can fall before a year's cash no longer covers its payments. */
export function cushion(company, loan) {
  const now = company.sales.at(-1);
  if (year(company, loan).cover < 1) return 0;
  let [low, high] = [0, 1];
  while (high - low > 1e-9) {
    const middle = (low + high) / 2;
    if (year(company, loan, now * (1 - middle)).cover > 1) low = middle; else high = middle;
  }
  return low;
}

/** The value with this much of the normal distribution below it. */
export function normalInverse(p) {
  let [low, high] = [-38, 38];
  for (let i = 0; i < 100; i++) {
    const middle = (low + high) / 2;
    if (normalCdf(middle) < p) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Basel's capital for a loan to a company, for each dollar lent (CRE31): the loss in a one-in-a-thousand year less the
 * loss it expects anyway, with more for a longer loan. The sums are credit-risk's.
 */
export function capital(chance, lost, years = 2.5) {
  const pd = Math.max(chance, 0.0005);
  const near = (1 - Math.exp(-50 * pd)) / (1 - Math.exp(-50));
  const moves = 0.12 * near + 0.24 * (1 - near); // how much it moves with the economy
  const bad = normalCdf((normalInverse(pd) + Math.sqrt(moves) * normalInverse(0.999)) / Math.sqrt(1 - moves));
  const b = (0.11852 - 0.05478 * Math.log(pd)) ** 2;
  return (lost * (bad - pd) * (1 + (Math.min(5, Math.max(1, years)) - 2.5) * b)) / (1 - 1.5 * b);
}

/** What the security would fetch in a hurry, t years from now. */
export const saleValue = (company, t, bank = BANK) => company.security * bank.sale * (1 - bank.wear) ** t;

/**
 * The life of the loan, many times over. Each year sales move by a random amount and carry on from there. The company
 * builds up the cash it has promised to keep, and its owners take the rest. The year it runs out, it defaults: the bank
 * is owed that year's balance and sells the security.
 */
export function simulate(company, loan, { swing = 0.05, runs = 20000, seed = 1, bank = BANK } = {}) {
  const rand = random(seed);
  const owed = balances(loan);
  const owes = owed.map((_, t) => due(company, loan, t));
  const keep = Math.max(loan.keep ?? 0, company.cash);
  const defaults = owed.map(() => 0);
  let owedThen = 0;
  let lostThen = 0;
  let reserve = 0;
  for (let run = 0; run < runs; run++) {
    let { cash } = company;
    let sales = company.sales.at(-1);
    for (let t = 0; t < loan.years; t++) {
      sales *= Math.exp(swing * normal(rand) - swing ** 2 / 2);
      const { free, payments } = year(company, loan, sales, owes[t]);
      cash = Math.min(keep, cash + free - payments);
      if (cash >= 0) continue;
      const loss = Math.max(0, owed[t] - saleValue(company, t + 1, bank));
      defaults[t]++;
      owedThen += owed[t];
      lostThen += loss;
      reserve += loss / (1 + loan.rate) ** (t + 1);
      break;
    }
  }
  const ever = defaults.reduce((a, b) => a + b, 0) / runs;
  return {
    byYear: defaults.map((n) => n / runs),
    ever,
    chance: 1 - (1 - ever) ** (1 / loan.years), // the same thing as a steady yearly chance
    lost: owedThen ? lostThen / owedThen : 0, // the share of what it's owed that the bank doesn't get back
    reserve: reserve / runs, // the lifetime loss US banks set aside on day one (CECL)
  };
}

/** What the loan has to charge, piece by piece, and what the bank's owners earn at the rate on the table. */
export function price(loan, risk, bank = BANK) {
  const owed = balances(loan);
  const life = owed.reduce((sum, b) => sum + b, 0) / loan.amount; // the average time a dollar is lent for
  const held = capital(risk.chance, Math.max(risk.lost, bank.floor), life);
  const parts = {
    funding: bank.funding,
    running: bank.running,
    losses: risk.reserve / owed.reduce((sum, b, t) => sum + b / (1 + loan.rate) ** (t + 1), 0),
    capital: held * (bank.hurdle / (1 - bank.tax) - bank.funding), // it's lent out too, so it saves borrowing that much
  };
  const needed = parts.funding + parts.running + parts.losses + parts.capital;
  return { parts, needed, held, life, earns: bank.hurdle + ((loan.rate - needed) * (1 - bank.tax)) / held };
}

/** The bank's six rules, and whether this loan keeps them. */
export function rules(company, loan, risk, bank = BANK) {
  const { cover, leverage } = year(company, loan);
  const room = cushion(company, loan);
  const { needed } = price(loan, risk, bank);
  const advance = loan.amount / company.security;
  return [
    { id: 'cover', value: cover, limit: bank.cover, ok: cover >= bank.cover },
    { id: 'cushion', value: room, limit: bank.cushion, ok: room >= bank.cushion },
    { id: 'leverage', value: leverage, limit: bank.leverage, ok: leverage <= bank.leverage },
    { id: 'advance', value: advance, limit: bank.advance, ok: advance <= bank.advance },
    { id: 'chance', value: risk.chance, limit: bank.chance, ok: risk.chance <= bank.chance },
    { id: 'rate', value: loan.rate, limit: needed, ok: loan.rate >= needed },
  ];
}
