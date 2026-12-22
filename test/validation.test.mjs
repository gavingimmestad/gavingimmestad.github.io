// What the validation report says, against the numbers tools/validation.py wrote down.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import results from '../work/validation/results.js';

const page = readFileSync(new URL('../work/validation/index.html', import.meta.url), 'utf8').replace(/<[^>]+>/g, '');
const says = (text) => assert.ok(page.includes(text), `the report doesn't say "${text}"`);
const loss = (name) => results.changes.find((c) => c.name === name).loss;
const kind = (name) => results.outcomes.find((o) => o.name === name);
const built = loss('as built')[1];
const more = (name) => `${(100 * (loss(name)[1] / built - 1)).toFixed(0)}%`;

test('the second method lands within 1% at every setting, and Basel’s examples match', () => {
  for (const { model, exact } of results.benchmark) model.forEach((m, i) => assert.ok(Math.abs(m / exact[i] - 1) < 0.01));
  assert.equal(results.benchmark.length, 5);
  assert.ok(results.published.length === 6 && results.published.every((p) => p.model === p.basel));
});

test('the findings', () => {
  says(`${results.loans} loans and pools, $${results.exposure}m`);
  says(`goes from $${built.toFixed(0)}m to $${loss('fatter tails')[1].toFixed(0)}m`);
  says(`Allowing for that adds ${more('losses worse in bad years')}`);
  says(`Half my number gives $${loss('sectors half as linked')[1].toFixed(0)}m. Lockstep gives $${loss('sectors in lockstep')[1].toFixed(0)}m`);
  says(`Only ${more('mortgages as linked as they really were')} on this book`);
  says(`$${Math.min(...results.seeds).toFixed(1)}m to $${Math.max(...results.seeds).toFixed(1)}m. The exact answer is $${built.toFixed(1)}m`);
  says(`That alone moves the answer ${more('every default chance up a quarter')}`);
  assert.equal(results.seeds.length, 20);
  // all but one of them leave the average alone
  assert.equal(results.changes.filter((c) => c.loss[0].toFixed(1) !== '7.6').length, 1);
});

test('what really happened', () => {
  const mortgages = kind('mortgages');
  const past = mortgages.line.flatMap((v, i) => (v > mortgages.limits[1] ? [mortgages.from + i] : []));
  assert.deepEqual(past, [2009, 2010]);
  assert.equal(mortgages.years, 35);
  // two or more years in 35 past a one-in-100 line, if years had nothing to do with each other
  assert.equal((1 - 0.99 ** 35 - 35 * 0.01 * 0.99 ** 34).toFixed(2), '0.05');
  const ratio = mortgages.implied / mortgages.assumed;
  assert.ok(ratio > 1.75 && ratio < 2, 'nearly twice as closely');
  assert.ok(mortgages.line.slice(2018 - mortgages.from).every((v) => v < 0) && mortgages.line[2017 - mortgages.from] > 0);
  assert.deepEqual([kind('business loans').years, kind('business loans').over95], [41, 0]);
  for (const name of ['business loans', 'other consumer']) assert.ok(kind(name).implied < kind(name).assumed);
});
