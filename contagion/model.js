// A made-up banking system, and what happens to it when one bank fails.
//
// The clearing follows Eisenberg and Noe (2001): each bank pays what it owes if it can, and shares
// out what it has if it can't, so what one bank can pay depends on what all the others pay. Winding
// up a failed bank costs part of its assets (Rogers and Veraart, 2013), depositors are paid before
// other banks, and a failed bank's loans are dumped on the market, which marks down everyone
// else's (Cifuentes, Ferrucci and Shin, 2005).
import { normal, random } from '../js/random.js';

const NAMES = ['Basalt', 'Meridian', 'Harrow', 'Northgate', 'Sable', 'Quarry', 'Alder', 'Birch', 'Cinder', 'Dune',
  'Ember', 'Fjord', 'Garnet', 'Heath', 'Indigo', 'Juniper', 'Kestrel', 'Larch', 'Moss', 'Nettle', 'Ochre', 'Pewter',
  'Quill', 'Rowan', 'Slate', 'Thistle', 'Umber', 'Vesper', 'Willow', 'Yarrow', 'Zinc', 'Amber', 'Bracken', 'Cobalt',
  'Drift', 'Elm', 'Flint', 'Gorse', 'Hazel', 'Ivy'];
export const CORE = 6; // the big banks, which come first in the list

/**
 * Who the banks are and who lends to whom. Real interbank markets have a few big banks that all
 * deal with each other, and many small ones that deal mostly with them (Craig and von Peter, 2014).
 */
export function makeStructure(seed = 1, count = 40) {
  const rand = random(seed);
  const banks = Array.from({ length: count }, (_, i) => ({
    name: NAMES[i],
    core: i < CORE,
    size: Math.exp(i < CORE ? 6.2 + 0.4 * normal(rand) : 3.6 + 0.7 * normal(rand)), // total assets, $bn
    buffer: 0.8 + 0.4 * rand(), // how its capital compares with everyone's
    lending: 0.7 + 0.6 * rand(), // and its lending to other banks
  }));
  const links = []; // from a lender to a borrower
  const link = (from, to, weight) => links.push({ from, to, weight: weight * (0.5 + rand()) });
  for (let i = 0; i < CORE; i++) for (let j = 0; j < CORE; j++) if (i !== j && rand() < 0.8) link(i, j, banks[j].size);
  for (let i = CORE; i < count; i++) {
    const partners = [...Array(CORE).keys()]; // shuffled by hand, because sorting at random differs between browsers
    for (let k = CORE - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [partners[k], partners[j]] = [partners[j], partners[k]];
    }
    for (const j of partners.slice(0, 1 + Math.floor(rand() * 3))) link(i, j, 1);
    for (const j of partners.slice(0, 1 + Math.floor(rand() * 2))) link(j, i, banks[i].size);
    if (rand() < 0.5) {
      const j = CORE + Math.floor(rand() * (count - CORE));
      if (j !== i) link(i, j, 0.5);
    }
  }
  return { banks, links };
}

/**
 * Balance sheets for that structure. `capital` is the average equity as a share of assets, and
 * `interbank` the share of their assets banks lend each other. Assets always equal liabilities.
 */
export function makeSystem(structure, { capital = 0.06, interbank = 0.2 } = {}) {
  const { links } = structure;
  const count = structure.banks.length;
  const weights = new Float64Array(count);
  for (const l of links) weights[l.from] += l.weight;
  const amounts = links.map((l) => (structure.banks[l.from].size * interbank * structure.banks[l.from].lending * l.weight) / weights[l.from]);
  const owed = new Float64Array(count);
  links.forEach((l, k) => { owed[l.to] += amounts[k]; });
  // no bank funds more than 60% of itself from other banks
  const trim = structure.banks.map((b, i) => Math.min(1, (0.6 * b.size) / (owed[i] || 1)));
  const loans = links.map((l, k) => ({ from: l.from, to: l.to, amount: amounts[k] * trim[l.to] }));
  const lent = new Float64Array(count);
  const borrowed = new Float64Array(count);
  for (const l of loans) { lent[l.from] += l.amount; borrowed[l.to] += l.amount; }
  const banks = structure.banks.map((b, i) => {
    const equity = capital * b.buffer * b.size;
    const outside = b.size - lent[i];
    return { name: b.name, core: b.core, size: b.size, equity, lent: lent[i], borrowed: borrowed[i],
      deposits: b.size - equity - borrowed[i], cash: 0.1 * outside, loans: 0.9 * outside };
  });
  return { banks, loans };
}

/**
 * Bank `first`, or several in a list, loses `hit` of its loans. Each round finds the banks that can no longer pay,
 * works out what everyone then gets, and looks again. Returns the rounds, the final reckoning, and `why`: what
 * each failed bank had lost when it ran out of capital, split into its own bad loans, loans to other banks
 * that weren't paid back, and the falling price of the loans it kept.
 */
export function cascade(system, first, { hit = 0.4, costs = 0.1, fireSale = 0.1 } = {}) {
  const { banks, loans } = system;
  const count = banks.length;
  const loss = new Float64Array(count);
  for (const i of [first].flat()) loss[i] = hit * banks[i].loans;
  const allLoans = banks.reduce((sum, b) => sum + b.loans, 0);
  const failedIn = new Int16Array(count).fill(-1);
  const paid = Float64Array.from(banks, (b) => b.borrowed); // to other banks, so far assumed in full
  const assets = new Float64Array(count); // what each bank has once the payments are in
  const rounds = [];
  const why = [];
  let sold = 0;
  for (let round = 0; ; round++) {
    const price = Math.exp((-fireSale * sold) / allLoans);
    settle(system, failedIn, paid, assets, loss, price, costs);
    const failed = [];
    const equity = Float64Array.from(banks, (b, i) => assets[i] - b.deposits - b.borrowed);
    for (let i = 0; i < count; i++) if (failedIn[i] < 0 && equity[i] < -1e-9 * banks[i].size) failed.push(i);
    rounds.push({ failed, price, equity: equity.map((e, i) => (failedIn[i] < 0 ? Math.max(0, e) : 0)) });
    if (!failed.length) break;
    for (const i of failed) {
      failedIn[i] = round;
      sold += banks[i].loans;
      const prices = banks[i].loans * (1 - price);
      why[i] = { own: loss[i], banks: banks[i].size - assets[i] - loss[i] - prices, prices };
    }
  }
  const depositLoss = banks.map((b, i) => (failedIn[i] < 0 ? 0 : Math.max(0, b.deposits - (1 - costs) * Math.max(0, assets[i]))));
  const total = banks.reduce((sum, b) => sum + b.size, 0);
  return { rounds, failedIn, why, paid, assets, depositLoss, first,
    failures: failedIn.reduce((n, r) => n + (r >= 0), 0),
    failedShare: banks.reduce((sum, b, i) => sum + (failedIn[i] < 0 ? 0 : b.size), 0) / total };
}

/**
 * Payments between banks, given who has failed. Starts from what was paid before and works down to
 * the largest set of payments that is consistent, because a failed bank that is paid less pays less.
 */
function settle({ banks, loans }, failedIn, paid, assets, loss, price, costs) {
  for (let pass = 0; pass < 1000; pass++) {
    for (let i = 0; i < banks.length; i++) assets[i] = banks[i].cash + banks[i].loans * price - loss[i];
    for (const l of loans) assets[l.from] += (l.amount * paid[l.to]) / banks[l.to].borrowed;
    let moved = 0;
    for (let i = 0; i < banks.length; i++) {
      if (failedIn[i] < 0) continue;
      const left = Math.max(0, (1 - costs) * Math.max(0, assets[i]) - banks[i].deposits);
      const pays = Math.min(paid[i], left);
      moved = Math.max(moved, paid[i] - pays);
      paid[i] = pays;
    }
    if (moved < 1e-10) return;
  }
}

/** When one of the big banks fails, the share of the other banks that follow, on average. */
export function fragility(system, options) {
  let sum = 0;
  for (let i = 0; i < CORE; i++) sum += (cascade(system, i, options).failures - 1) / (system.banks.length - 1);
  return sum / CORE;
}
