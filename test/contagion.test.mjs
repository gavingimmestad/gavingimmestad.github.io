import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cascade, fragility, makeStructure, makeSystem } from '../contagion/model.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const bank = (b) => ({ name: '', size: 0, lent: 0, borrowed: 0, deposits: 0, cash: 0, loans: 0, ...b });

test('balance sheets balance, whatever the sliders say', () => {
  const structure = makeStructure(5);
  for (const capital of [0.02, 0.08, 0.15]) {
    for (const interbank of [0.05, 0.25, 0.45]) {
      const { banks, loans } = makeSystem(structure, { capital, interbank });
      for (const b of banks) {
        close(b.cash + b.loans + b.lent, b.size);
        close(b.equity + b.deposits + b.borrowed, b.size);
        assert.ok(b.deposits > 0 && b.loans > 0, b.name);
      }
      close(loans.reduce((s, l) => s + l.amount, 0), banks.reduce((s, b) => s + b.borrowed, 0));
    }
  }
});

test('a chain worked out by hand', () => {
  // A owes B 50 and B owes C 40. A holds 100 of loans against 45 of deposits and loses 70 of them, so it has
  // 30, all of it owed to depositors: B gets nothing. B has 20 + 0 against 40 owed, so C gets 20 of its 40.
  const system = {
    banks: [bank({ loans: 100, deposits: 45, borrowed: 50 }), bank({ loans: 20, lent: 50, borrowed: 40 }), bank({ loans: 30, lent: 40, deposits: 45 })],
    loans: [{ from: 1, to: 0, amount: 50 }, { from: 2, to: 1, amount: 40 }],
  };
  const end = cascade(system, 0, { hit: 0.7, costs: 0, fireSale: 0 });
  assert.deepEqual([...end.failedIn], [0, 1, -1]);
  close(end.paid[0], 0);
  close(end.paid[1], 20);
  close(end.assets[2] - 45, 5);
  close(end.depositLoss[0], 15);
});

test('with no failure costs or fire sales, the first loss is only passed around, never made bigger', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const system = makeSystem(makeStructure(seed), { capital: 0.04, interbank: 0.3 });
    const before = system.banks.reduce((s, b) => s + b.equity, 0);
    for (const first of [0, 3, 17]) {
      const { rounds, depositLoss } = cascade(system, first, { costs: 0, fireSale: 0 });
      const after = rounds.at(-1).equity.reduce((s, e) => s + e, 0);
      close(before - after + depositLoss.reduce((s, d) => s + d, 0), 0.4 * system.banks[first].loans, 1e-5);
    }
  }
});

test('the payments are the largest consistent set: plain iteration from above finds the same ones', () => {
  const options = { hit: 0.4, costs: 0.1, fireSale: 0.1 };
  for (let seed = 1; seed <= 30; seed++) {
    const system = makeSystem(makeStructure(seed), { capital: 0.05, interbank: 0.25 });
    const { banks, loans } = system;
    const first = seed % 6;
    const all = banks.reduce((s, b) => s + b.loans, 0);
    // everything at once, no rounds: price, assets, who fails and what they pay, over and over
    let pays = banks.map((b) => b.borrowed);
    let failed = banks.map(() => false);
    for (let pass = 0; pass < 400; pass++) {
      const price = Math.exp((-options.fireSale * banks.reduce((s, b, i) => s + (failed[i] ? b.loans : 0), 0)) / all);
      const has = banks.map((b, i) => b.cash + b.loans * price - (i === first ? options.hit * b.loans : 0)
        + loans.reduce((s, l) => s + (l.from === i ? (l.amount * pays[l.to]) / banks[l.to].borrowed : 0), 0));
      failed = banks.map((b, i) => has[i] < b.deposits + b.borrowed - 1e-9 * b.size);
      pays = banks.map((b, i) => (failed[i] ? Math.min(b.borrowed, Math.max(0, (1 - options.costs) * has[i] - b.deposits)) : b.borrowed));
    }
    const end = cascade(system, first, options);
    assert.deepEqual([...end.failedIn].map((r) => r >= 0), failed, `seed ${seed}`);
    pays.forEach((p, i) => close(end.paid[i], p, 1e-5));
  }
});

test('more capital never makes it worse, and fire sales never make it better', () => {
  for (let seed = 1; seed <= 20; seed++) {
    let last = Infinity;
    for (let capital = 0.02; capital < 0.16; capital += 0.02) {
      const now = fragility(makeSystem(makeStructure(seed), { capital, interbank: 0.25 }));
      assert.ok(now <= last + 1e-12, `seed ${seed} at ${capital}`);
      last = now;
    }
  }
  const system = makeSystem(makeStructure(2), { capital: 0.05, interbank: 0.25 });
  assert.ok(fragility(system, { fireSale: 0.3 }) >= fragility(system, { fireSale: 0 }));
});
