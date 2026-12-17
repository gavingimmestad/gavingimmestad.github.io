import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cascade, CORE, fragility, makeStructure, makeSystem } from '../contagion/model.js';
import { apply, crises, REMEDIES, tryRemedies } from '../contagion/remedies.js';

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

test('a seed means the same banks in every browser', () => {
  // these came out the same in Node and Chrome; sorting with a random comparison once made them differ
  const { banks, links } = makeStructure(3);
  assert.equal(links.length, 149);
  assert.equal(links.slice(40, 52).map((l) => `${l.from}>${l.to}`).join(' '), '5>10 11>5 5>11 1>11 11>31 12>1 12>3 1>12 12>32 13>0 13>1 13>5');
  assert.equal(Math.round(banks.reduce((s, b) => s + b.size, 0)), 4113);
});

test('what sank a bank adds up to at least the capital it had', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const system = makeSystem(makeStructure(seed), { capital: 0.06 });
    const { why, failedIn } = cascade(system, seed % 6);
    system.banks.forEach((b, i) => {
      if (failedIn[i] < 0) { assert.equal(why[i], undefined); return; }
      const { own, banks, prices } = why[i];
      assert.ok(own + banks + prices >= b.equity - 1e-6, b.name);
      assert.ok(banks > -1e-9 && banks <= b.lent + 1e-9 && prices >= 0);
      if (i === seed % 6) close(own, 0.4 * b.loans); else assert.equal(own, 0);
    });
  }
});

test('balance sheets still balance with every remedy in place, and the same money is spent on capital', () => {
  const system = makeSystem(makeStructure(4), { capital: 0.07 });
  const equity = (s) => s.banks.reduce((sum, b) => sum + b.equity, 0);
  for (const remedy of REMEDIES) {
    const changed = apply(remedy, system);
    for (const b of changed.banks) {
      close(b.cash + b.loans + b.lent, b.size);
      close(b.equity + b.deposits + b.borrowed, b.size);
      assert.ok(b.deposits > 0);
    }
    if (/capital for|money/.test(remedy.name)) close(equity(changed) - equity(system), 0.01 * system.banks.reduce((s, b) => s + b.size, 0));
  }
});

test('the page is right about what would stop a crisis, and how big they get', () => {
  const [settings, rules] = [{ capital: 0.07, interbank: 0.2 }, { fireSale: 0.1 }]; // where the sliders start
  const average = (together) => {
    const sums = REMEDIES.map(() => ({ follow: 0, lending: 0 }));
    for (let seed = 1; seed <= 100; seed++) tryRemedies(makeStructure(seed), settings, rules, together).forEach((r, i) => { sums[i].follow += r.follow / 100; sums[i].lending += r.lending / 100; });
    return Object.fromEntries(REMEDIES.map(({ name }, i) => [name, sums[i]]));
  };
  const [one, two, three] = [1, 2, 3].map(average);
  const [half, quarter, evenly] = ['Loans capped at half of capital', 'Loans capped at a quarter of capital', 'The same cut in lending, spread evenly'];
  assert.equal(one[half].follow, 0);
  assert.ok(one[evenly].follow > 0.25 && one[evenly].follow < 0.3);
  close(one[evenly].lending, one[half].lending);
  assert.ok(two[half].follow > 0.85 && two[quarter].follow < 0.01 && three[quarter].follow > 0.8);
  assert.ok(one[quarter].lending < 0.5);
  const capital = REMEDIES.filter(({ name }) => /capital for|money/.test(name)).map(({ name }) => one[name].follow);
  assert.ok(Math.max(...capital) - Math.min(...capital) < 0.05 && Math.max(...capital) < one['Nothing changes'].follow - 0.15);

  const runs = Array.from({ length: 100 }, (_, i) => crises(makeStructure(i + 1), settings, rules)).flat();
  const share = (test) => runs.filter(test).length / runs.length;
  assert.ok(share((c) => c.followers > 14 && c.followers < 39) < 0.03 && share((c) => c.followers === 39) > 0.5, 'all or nothing');
  assert.ok(runs.filter((c) => c.another).every((c) => c.followers > 0));
});

test('more lending stops making it worse at about 30%, unless the first loss is held at the same number of dollars', () => {
  const average = (interbank, same) => {
    let sum = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const [base, system] = [0.2, interbank].map((lent) => makeSystem(makeStructure(seed), { capital: 0.08, interbank: lent }));
      for (let i = 0; i < CORE; i++) sum += (cascade(system, i, same ? { hit: (0.4 * base.banks[i].loans) / system.banks[i].loans } : {}).failures - 1) / 39 / CORE / 40;
    }
    return sum;
  };
  const [at10, at30, at45] = [0.1, 0.3, 0.45].map((x) => average(x));
  assert.ok(at10 < at30 - 0.3 && at45 < at30 - 0.05, `${at10}, ${at30}, ${at45}`);
  assert.ok(average(0.45, true) > average(0.3, true));
});
