// Ways to stop a crisis, each tried on the same banks. A remedy changes the banks, or the rules they fail by.
import { cascade, CORE, makeSystem } from './model.js';

const sum = (xs, f) => xs.reduce((total, x) => total + f(x), 0);
const lending = (system) => sum(system.loans, (l) => l.amount);

/** The same banks with different loans between them. The public makes up the difference, as borrowers and as depositors. */
function relend(system, amount) {
  const loans = system.loans.map((l) => ({ ...l, amount: amount(l) }));
  const lent = new Float64Array(system.banks.length);
  const borrowed = new Float64Array(system.banks.length);
  for (const l of loans) { lent[l.from] += l.amount; borrowed[l.to] += l.amount; }
  return { loans, banks: system.banks.map((b, i) => ({ ...b, lent: lent[i], borrowed: borrowed[i],
    deposits: b.size - b.equity - borrowed[i], cash: 0.1 * (b.size - lent[i]), loans: 0.9 * (b.size - lent[i]) })) };
}

/** Capital worth 1% of all the banks' assets, shared out by size among the banks `who` picks. */
const capital = (who) => (system) => {
  const share = (0.01 * sum(system.banks, (b) => b.size)) / sum(system.banks.filter(who), (b) => b.size);
  return { loans: system.loans, banks: system.banks.map((b) => (who(b) ? { ...b, equity: b.equity + share * b.size, deposits: b.deposits - share * b.size } : b)) };
};

/** No loan to another bank bigger than `share` of the lender's capital. */
const limit = (share) => (system) => relend(system, (l) => Math.min(l.amount, share * system.banks[l.from].equity));

export const REMEDIES = [
  { name: 'Nothing changes' },
  { name: 'A point more capital for every bank', change: capital(() => true) },
  { name: 'The same money, big six only', change: capital((b) => b.core) },
  { name: 'The same money, small banks only', change: capital((b) => !b.core) },
  { name: 'Loans capped at half of capital', change: limit(0.5) },
  { name: 'The same cut in lending, spread evenly', change: (system) => {
    const kept = lending(limit(0.5)(system)) / lending(system);
    return relend(system, (l) => l.amount * kept);
  } },
  { name: 'Loans capped at a quarter of capital', change: limit(0.25) },
  { name: 'No fire sales', rules: { fireSale: 0 } },
  { name: 'Failing costs nothing extra', rules: { costs: 0 } },
];

export const apply = ({ change = (system) => system }, system) => change(system);

/**
 * Knocks over the big banks in turn, `together` at a time, with each remedy in place. For each remedy: the
 * average share of the other banks that follow, and how much of the lending between banks is left.
 */
export function tryRemedies(structure, settings, rules, together = 1) {
  const system = makeSystem(structure, settings);
  const others = structure.banks.length - together;
  return REMEDIES.map((remedy) => {
    const changed = apply(remedy, system);
    let follow = 0;
    for (let i = 0; i < CORE; i++) {
      const first = Array.from({ length: together }, (_, k) => (i + k) % CORE);
      follow += (cascade(changed, first, { ...rules, ...remedy.rules }).failures - together) / others / CORE;
    }
    return { follow, lending: lending(changed) / lending(system) };
  });
}

/** Each big bank failing alone: how many others follow, and whether another big one is among them. */
export function crises(structure, settings, rules) {
  const system = makeSystem(structure, settings);
  return Array.from({ length: CORE }, (_, bank) => {
    const { failures, failedIn } = cascade(system, bank, rules);
    return { bank, followers: failures - 1, another: failedIn.slice(0, CORE).filter((round) => round > 0).length > 0 };
  });
}
