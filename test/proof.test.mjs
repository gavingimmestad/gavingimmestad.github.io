// The proof page: every check on it passes, and every one of them can fail.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { CHECKS, mark } from '../work/proof/checks.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('work/proof/index.html');
const page = html.replace(/<[^>]+>/g, '');
const files = Object.fromEntries(['excel', 'tenor', 'ballast'].map((name) => [name, JSON.parse(read(`test/${name}.json`))]));
const results = CHECKS.map((check) => [check, check.run(files)]);
const got = Object.fromEntries(results.map(([check, rows]) => [check.id, { of: rows.length, ...mark(check, rows) }]));

test('every check passes', () => {
  for (const [id, { ok, of }] of Object.entries(got)) assert.ok(ok && of > 0, id);
  assert.deepEqual([...html.matchAll(/data-check="(\w+)"/g)].map((m) => m[1]), CHECKS.map((c) => c.id), 'the page lists the same checks');
});

test('every check would notice a mistake', () => {
  for (const [check, rows] of results) assert.ok(!mark(check, rows, 0.01).ok, `${check.id} lets a 1% mistake through`);
});

test('what the page says about them', () => {
  const missing = (mistake) => results.filter(([check, rows]) => mark(check, rows, mistake).ok).map(([check]) => check.id);
  assert.equal(CHECKS.length - missing(1e-6).length, 5, 'five notice one part in a million');
  assert.deepEqual(missing(1e-3), ['svb', 'hull'], 'the hardest to wake');
  assert.deepEqual([got.excel.agree, got.excel.of], [1189, 1200]);
  assert.match(page, /1,200 formulas/);
  assert.match(page, /agrees on 1,189/);
  assert.equal(got.bank.of, 44);
  assert.match(page, /44 answers/);
  assert.equal(got.basel.of, 6);
  assert.equal(got.curve.of, 11);
  assert.ok(got.exchange.of > 1000, 'plenty of trades');
});
