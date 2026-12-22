// The proof page's checks: this site's programs against answers that came from somewhere else.
// test/proof.test.mjs runs the same list.
import { estimate, hierarchical, maximumSharpe, minimumVariance, riskParity } from '../../ballast/engine.js';
import { cascade } from '../../contagion/model.js';
import { capital } from '../../covenant/engine.js';
import { random } from '../../js/random.js';
import { BUY, Book, SELL } from '../../matchbook/engine.js';
import { SlowBook } from '../../matchbook/slow.js';
import { EXAMPLES } from '../../recalc/examples.js';
import { CellError } from '../../recalc/formula.js';
import { Sheet } from '../../recalc/sheet.js';
import { after, CURVE, PAR, TENORS } from '../../tenor/bank.js';
import { discount, equityChanges, income, incomeChange } from '../../tenor/engine.js';
import { QUARTERS, replay } from '../svb/filed.js';
import validation from '../validation/results.js';

const at = (name) => [Number(name.slice(1)) - 1, name.charCodeAt(0) - 65];
const answer = (sheet, name) => { const v = sheet.value(...at(name)); return v instanceof CellError ? v.code : v; };
const type = (sheet, cells) => sheet.set(Object.entries(cells).map(([name, text]) => [...at(name), String(text)]));
const minus = (text) => text.replace('-', '−\u2060'); // and never split from its number
const dollars = (v) => minus(`${v < 0 ? '-' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`);

/**
 * Each check runs a program and gives back [what, mine, theirs] for every answer. Two numbers match when they're no more than
 * `within` apart, or that share of the bigger ones if it's `relative`. `known` picks out differences that are understood.
 */
export const CHECKS = [
  {
    id: 'basel', within: 0.005, show: (v) => `${v.toFixed(2)}%`,
    run: () => validation.published.map(({ pd, basel }) => [`Chance of failing ${100 * pd}%`, 1250 * capital(pd, 0.45), basel]),
  },
  {
    id: 'svb', within: 1, show: (v) => minus(`${v.toFixed(1)}%`),
    run: () => replay().map((loss, i) => [new Date(QUARTERS[i].end).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), 100 * loss, 100 * (QUARTERS[i].heldWorth / QUARTERS[i].held - 1)]),
  },
  {
    id: 'excel', within: 1e-9, relative: true, show: (v) => (typeof v === 'number' ? minus(String(Number(v.toPrecision(12)))) : String(v)),
    known: (formula, theirs) => (theirs === '#NUM!' && /RATE\(/.test(formula)) || /\d{16}/.test(formula),
    run: ({ excel }) => {
      const sheet = new Sheet(Object.entries(excel.cells).map(([name, v]) => [...at(name), String(v)]));
      return Object.entries(excel.answers).map(([formula, theirs]) => {
        type(sheet, { J1: formula });
        return [formula, answer(sheet, 'J1'), theirs?.error ?? theirs];
      });
    },
  },
  {
    id: 'hull', within: 0.005, show: (v) => `$${v.toFixed(2)}`,
    run: () => {
      const sheet = new Sheet(EXAMPLES.find((e) => e.name === 'Options').cells);
      type(sheet, { B3: 42, B4: 40, B5: '10%', B6: '20%', B8: 0.5 });
      return [['The right to buy', answer(sheet, 'F5'), 4.76], ['The right to sell', answer(sheet, 'F6'), 0.81]];
    },
  },
  {
    id: 'weights', within: 1e-6, show: (v) => `${[...v].sort((a, b) => b - a).slice(0, 3).map((w) => `${(100 * w).toFixed(1)}%`).join(', ')}…`,
    run: ({ ballast }) => ballast.flatMap(({ returns, hrp, parity, variance, sharpe }) => {
      const [months, n] = [returns.length, returns[0].length];
      const seen = estimate(Float64Array.from(returns.flat()), n, 0, months);
      const share = (w) => { const all = w.reduce((a, b) => a + b, 0); return Array.from(w, (v) => v / all); };
      const [mine, theirs] = [[hierarchical(seen.plain, n), riskParity(seen.cov, n), minimumVariance(seen.cov, n), maximumSharpe(seen.cov, n, seen.mean)], [hrp, parity, variance, sharpe]];
      return ['Hierarchical risk parity', 'Risk parity', 'Minimum variance', 'Maximum Sharpe'].map((name, i) => [`${name}, ${n} assets over ${months} months`, share(mine[i]), theirs[i]]);
    }),
  },
  {
    id: 'bank', within: 1e-9, relative: true, show: dollars,
    run: ({ tenor }) => tenor.plans.flatMap(({ plan, value, income: earned, earnings }, i) => {
      const bank = after(plan);
      const mine = equityChanges(bank, CURVE);
      return [...Object.entries(value).map(([shock, change]) => [`Bank ${i + 1}: value, ${shock}`, mine[shock], change]), [`Bank ${i + 1}: a year's income`, income(bank), earned],
        ...Object.entries(earnings).map(([bp, change]) => [`Bank ${i + 1}: income, rates ${bp > 0 ? 'up' : 'down'} ${Math.abs(bp) / 100}`, incomeChange(bank, bp / 1e4), change])];
    }),
  },
  {
    id: 'curve', within: 1e-9, relative: true, show: (v) => v.toFixed(6),
    run: () => TENORS.map((years, i) => {
      const halves = Array.from({ length: Math.floor(years * 2) }, (_, k) => discount(CURVE, (k + 1) / 2));
      const worth = years <= 0.5 ? (1 + PAR[i] * years) * discount(CURVE, years) : (PAR[i] / 2) * halves.reduce((a, b) => a + b) + halves.at(-1);
      return [years < 1 ? `Due in months: ${Math.round(12 * years)}` : `Due in years: ${years}`, 100 * worth, 100];
    }),
  },
  {
    id: 'exchange', within: 0, show: ([price, shares, resting, arriving]) => `${shares} at ${price}, order ${resting} with ${arriving}`,
    run: () => {
      const rand = random(7);
      const [fast, slow, mine, live] = [new Book({ levels: 60, capacity: 4096 }), new SlowBook(), [], []];
      fast.onTrade = (...trade) => mine.push(trade.slice(0, 5));
      for (let i = 1; i <= 10_000; i++) {
        const [side, price, qty, u] = [rand() < 0.5 ? BUY : SELL, Math.floor(rand() * 60), 1 + Math.floor(rand() * 30), rand()];
        if (u < 0.5) live.push([fast.limit(side, price, qty, i), slow.send(side, price, qty, i, true)]);
        else if (u < 0.9 && live.length) {
          const [id, order] = live.splice(Math.floor(rand() * live.length), 1)[0];
          fast.cancel(id);
          slow.orders = slow.orders.filter((o) => o !== order);
        } else {
          fast.take(side, price, qty, i);
          slow.send(side, price, qty, i, false);
        }
      }
      return Array.from({ length: Math.max(mine.length, slow.trades.length) }, (_, i) => [`Trade ${i + 1}`, mine[i] ?? [], slow.trades[i] ?? []]);
    },
  },
  {
    id: 'chain', within: 1e-9, show: (v) => `$${v.toFixed(0)}`,
    run: () => {
      const bank = (b) => ({ name: '', size: 0, lent: 0, borrowed: 0, deposits: 0, cash: 0, loans: 0, ...b });
      const { paid, assets, depositLoss } = cascade({
        banks: [bank({ loans: 100, deposits: 45, borrowed: 50 }), bank({ loans: 20, lent: 50, borrowed: 40 }), bank({ loans: 30, lent: 40, deposits: 45 })],
        loans: [{ from: 1, to: 0, amount: 50 }, { from: 2, to: 1, amount: 40 }],
      }, 0, { hit: 0.7, costs: 0, fireSale: 0 });
      return [["What A's depositors lose", depositLoss[0], 15], ['What A pays B', paid[0], 0], ['What B pays C', paid[1], 20], ['What C has left after its depositors', assets[2] - 45, 5]];
    },
  },
];

/** Runs every check in the browser, letting the page draw in between. */
export async function* runAll() {
  const files = Object.fromEntries(await Promise.all(['excel', 'tenor', 'ballast'].map(async (name) => [name, await (await fetch(new URL(`../../test/${name}.json`, import.meta.url))).json()])));
  for (const check of CHECKS) {
    await new Promise((next) => { setTimeout(next); });
    const start = performance.now();
    const rows = check.run(files);
    yield { check, rows, ms: performance.now() - start };
  }
}

function same({ within, relative }, mine, theirs) {
  if (Array.isArray(theirs)) return mine.length === theirs.length && theirs.every((v, i) => same({ within, relative }, mine[i], v));
  return mine === theirs || (typeof mine === 'number' && typeof theirs === 'number' && Math.abs(mine - theirs) <= within * (relative ? Math.max(1, Math.abs(theirs)) : 1));
}

/** How many answers match, once every number of mine is made too big by `mistake`. It passes if every difference is a known one. */
export function mark(check, rows, mistake = 0) {
  const off = (v) => (typeof v === 'number' ? v * (1 + mistake) : v);
  const different = rows.filter(([, mine, theirs]) => !same(check, Array.isArray(mine) ? mine.map(off) : off(mine), theirs));
  return { agree: rows.length - different.length, ok: different.every(([name, , theirs]) => check.known?.(name, theirs)) };
}
