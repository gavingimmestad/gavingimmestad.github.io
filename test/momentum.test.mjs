// What the research note says, against the results ballast already has.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import results from '../ballast/results.js';

const page = readFileSync(new URL('../work/momentum/index.html', import.meta.url), 'utf8').replace(/<[^>]+>/g, '');
const says = (text) => assert.ok(page.includes(text), `the note doesn't say "${text}"`);
const at = results.costs.indexOf(results.cost);
const { momentum, equal, sharpe } = results.methods;
const [mine, even] = [momentum, equal].map((m) => m.growth[at]);
const ratio = (year) => mine[year - results.years[0]] / even[year - results.years[0]];
const lead = (i) => momentum.scores[i][2] - equal.scores[i][2];

test('the money', () => {
  says(`$1 became about $${(Math.round(mine.at(-1) / 1000) * 1000).toLocaleString('en-US')}`);
  says(`thirty made about $${(Math.round(even.at(-1) / 100) * 100).toLocaleString('en-US')}`);
  says(`By the end of 1999 momentum had ${ratio(1999).toFixed(1)} times`);
  says(`Twenty years later it had ${ratio(2019).toFixed(1)} times`);
  assert.ok(ratio(2022) > ratio(2019) * 1.4 && ratio(2026) < ratio(2022));
});

test('the three tests for luck', () => {
  const { luck, shuffles, tried, best } = results;
  says(`was ${luck.momentum.edge.toFixed(2)}. The best of the ${shuffles.toLocaleString('en-US')} shuffles was ${luck.momentum.most.toFixed(2)}`);
  says(`the best of ${tried} would still look this good about 1 time in ${Math.round(1 / best.among)}`);
  const [before, after] = [results.before, results.after].map((then) => then.momentum[2] - then.equal[2]);
  assert.ok(before > 0.2 && after < 0.02 && results.published === 1999);
});

test('what trading costs it', () => {
  assert.equal(Math.round(momentum.traded), 5);
  // the lead at 0.75%, between the two costs on either side of it
  assert.deepEqual(results.costs.slice(3), [0.005, 0.01]);
  assert.ok(Math.abs((lead(3) + lead(4)) / 2) < 0.005);
  assert.equal(equal.traded.toFixed(2), '0.34'); // "a third of its value a year"
  assert.ok(equal.scores[at][2] - sharpe.scores[at][2] > 0.08); // "beat the textbook portfolio"
});
