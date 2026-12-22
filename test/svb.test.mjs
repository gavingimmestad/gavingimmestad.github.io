// What the Silicon Valley Bank page says, against the filings and the model behind it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { equity, shocked } from '../tenor/engine.js';
import { bank, CURVES, EQUITY, FILED, hedge, hedged, pool, QUARTERS, replay, shock, TREASURY } from '../work/svb/filed.js';

const page = readFileSync(new URL('../work/svb/index.html', import.meta.url), 'utf8').replace(/<[^>]+>/g, '');
const says = (text) => assert.ok(page.includes(text), `the page doesn't say "${text}"`);
const share = (life) => -shock(life) / FILED.equity;

test('a third of its equity, or more than half', () => {
  assert.equal(share(3).toFixed(2), '0.35');
  assert.ok(share(2) > 0.5);
  // Basel's way: half the deposits for four years, the rest gone tomorrow
  const basel = bank(4).map((p) => (p.type === 'deposits' ? { ...p, core: 0.5 } : p));
  const loss = (equity(basel, CURVES[0]) - equity(basel, shocked(CURVES[0], 'parallel up'), 0.8)) / FILED.equity;
  says(`the loss is ${(100 * loss).toFixed(0)}% of equity`);
});

test("the bank's own number needs three years", () => {
  assert.equal((-shock(3) / 1000).toFixed(1), '5.7');
  says('a loss of $5.7bn');
});

test('four of the five quarters land within half a point', () => {
  const misses = replay().map((m, i) => Math.abs(m - (QUARTERS[i].heldWorth / QUARTERS[i].held - 1)));
  assert.equal(misses.filter((m) => m < 0.005).length, 4);
  says(`The last is ${(100 * misses[4]).toFixed(1)} out`);
  const [slow, fast] = [0.04, 0.12].map((cpr) => (100 * -replay(pool(30, cpr))[4]).toFixed(1));
  says(`come out at −${slow}% or −${fast}%`);
});

test('the hole passes its equity at the end of September 2022, and only then', () => {
  const hole = QUARTERS.map((q) => q.held - q.heldWorth);
  assert.deepEqual(hole.map((h, i) => h > EQUITY[i]), [false, false, false, true, false]);
  says(`$${(hole[3] / 1000).toFixed(1)}bn against $${(EQUITY[3] / 1000).toFixed(1)}bn`);
});

test('what the hedge would have done, and cost', () => {
  const with20 = share(3) - hedged(20000) / FILED.equity;
  assert.ok(with20 < 0.15 && with20 > 0.14);
  const [threeMonth, tenYear] = [TREASURY[0][2], TREASURY[0][9]];
  assert.deepEqual([threeMonth, tenYear], [0.06, 1.52]);
  const cost = (20000 * (tenYear - threeMonth)) / 100;
  says(`cost $${cost.toFixed(0)}m in the first year`);
  says(`That's ${((100 * cost) / FILED.income).toFixed(0)}% of what the bank made from interest in 2021`);
  says(`worth about $${(equity(hedge(20000), CURVES[3]) / 1000).toFixed(1)}bn`);
});
