// sieve's sums on a company worked out by hand, on 80 real ones against pandas (test/sieve.json, from tools/sieve.py), and what's in its data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { checks, fits, flags, LARGEST, measure, promised, prices, QUALITIES, rank, toCSV, unchecked, unpack, value, worth } from '../sieve/engine.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const companies = unpack(read('../sieve/companies.json'));
const near = (a, b, within = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= within, `${what} ${a}, not ${b}`);
// four years of a made-up company that does everything right
const good = { ticker: 'GOOD', sector: 'Shops', end: '2025-12-31', float: 5000, count: 95, quarter: ['2026-09-30', 460, 400],
  sales: [1000, 1100, 1250, 1331], gross: [400, 450, 520, 600], operating: [100, 120, 150, 200], net: [70, 85, 105, 150], cash_in: [90, 100, 140, 210], spent: [30, 30, 40, 50],
  interest: [10, 10, 10, 8], buybacks: [0, 10, 20, 40], dividends: [0, 0, 0, 0], shares: [104, 102, 100, 98],
  assets: [900, 950, 1000, 1000], owed: [500, 480, 450, 400], current: [300, 310, 320, 360], due: [200, 200, 200, 200], debt: [200, 180, 160, 120], cash: [50, 60, 80, 120] };
const with_ = (some) => ({ ...good, ...some });

test('a company worked out by hand', () => {
  const m = measure(good);
  near(m.gross, 0.6); near(m.capital, 200 / 800); near(m.margin, 160 / 1331); near(m.owes, 0.4); near(m.cover, 25); near(m.backed, 60 / 1000);
  near(m.growth, 0.1); // 1000 to 1331 is 10% three times
  near(m.dilution, (98 / 104) ** (1 / 3) - 1); near(m.quarter, 0.15);
  assert.equal(m.profits, 4);
});

test("Piotroski's nine checks, passed and failed one at a time", () => {
  const passed = (c) => checks(c).filter((x) => x.ok).length;
  assert.deepEqual([checks(good).length, passed(good)], [9, 9]);
  const last = (field, v) => with_({ [field]: [...good[field].slice(0, -1), v] });
  assert.equal(passed(last('cash_in', 140)), 8); // less cash than profit
  assert.equal(passed(last('debt', 400)), 8);
  assert.equal(passed(last('current', 300)), 8);
  assert.equal(passed(last('shares', 101)), 8);
  assert.equal(passed(last('gross', 540)), 8); // 41.6% of sales before, 40.6% now
  assert.equal(passed(last('net', -5)), 7); // a loss, and a worse year than the last
});

test('what a company did not report is never a pass', () => {
  const quiet = with_({ gross: [null, null, null, null], shares: [null, null, null, null], interest: [null, null, null, null] });
  assert.deepEqual(checks(quiet).filter((x) => x.ok === null).map((x) => x.id), ['shares', 'gross']);
  const m = measure(quiet);
  assert.deepEqual([m.gross, m.dilution, m.cover], [null, null, null]);
  const noAssets = with_({ assets: [900, 950, null, 1000] }); // so last year's debt can't be sized
  assert.equal(checks(noAssets).find((x) => x.id === 'debt').ok, null);
});

test('a share count that doubles overnight is a split, not dilution', () => {
  assert.equal(measure(with_({ shares: [104, 102, 200, 196] })).dilution, null);
});

test('warnings go up when they should', () => {
  assert.deepEqual(flags(good), []);
  const bad = with_({ net: [-50, -60, 20, 30], cash_in: [-70, -80, -10, 5], shares: [100, 110, 121, 133], operating: [-20, -30, 5, 8], cash: [50, 60, 80, 60], quarter: ['2026-09-30', 300, 400] });
  assert.deepEqual(flags(bad).map((f) => f.id), ['losses', 'cash', 'burning', 'shares', 'interest', 'shrinking']);
});

test('a warning that cannot be checked says so', () => {
  assert.deepEqual(unchecked(good), []);
  const quiet = with_({ interest: [null, null, null, null], cash: [null, null, null, null], shares: [100, 200, 300, 400], quarter: null });
  assert.deepEqual([flags(quiet), unchecked(quiet)], [[], ['shares', 'interest', 'shrinking']]); // it has cash left over, so it can't be running out
  assert.deepEqual(unchecked(with_({ cash: [null, null, null, null], spent: [30, 30, 40, 500] })), ['cash']);
  assert.deepEqual(unchecked(with_({ net: [-5, null, 105, 150] })), ['losses']); // it could have been two
});

test('what a price says', () => {
  const v = value(good, 40); // 95 million shares at $40 is $3.8 billion, all in millions
  near(v.size, 3800); near(v.pe, 3800 / 150); near(v.free, 160 / 3800); near(v.ebit, (3800 + 120 - 120) / 200);
  assert.equal(value(with_({ net: [70, 85, 105, -10] }), 40).pe, null);
  for (const field of ['debt', 'cash']) assert.equal(value(with_({ [field]: [null, null, null, null] }), 40).ebit, null, field); // not a company without any
});

test('the growth a price is counting on gives that price back', () => {
  for (const growth of [-0.05, 0, 0.08, 0.2]) near(promised(worth(160, growth, 0.09), 160, 0.09), growth, 1e-6);
  // ten level years at 10% and then level for ever is the plain 1/10 rule: ten times the cash
  near(worth(100, 0, 0.1, 0), 1000, 1e-6);
  assert.equal(promised(3800, -5, 0.09), null);
});

test('pasted prices are read however a spreadsheet writes them', () => {
  assert.deepEqual([...prices('AAPL\t$1,234.50\nbrk-b, 480.1\nBRK.A 720000\nTicker,Price\nXYZ #N/A\n\n"MSFT","410"')], [['AAPL', 1234.5], ['BRK-B', 480.1], ['BRK-A', 720000], ['MSFT', 410]]);
});

test('a comma is read as a decimal where it can only be one', () => {
  assert.deepEqual([...prices('HRL\t24,10\nMAT;31,5\nCARG,"36,20"\nNVR 7.250,50\nTAP 0,755\nKHC 1,234\nAZO 1,234,567.5')],
    [['HRL', 24.1], ['MAT', 31.5], ['CARG', 36.2], ['NVR', 7250.5], ['TAP', 0.755], ['KHC', 1234], ['AZO', 1234567.5]]);
  assert.equal(prices('HRL 1,2,3\nMAT 1.2.3\nTAP ,').size, 0);
});

test('real companies match pandas', () => {
  const by = new Map(companies.map((c) => [c.ticker, c]));
  const theirs = Object.entries(read('sieve.json'));
  assert.equal(theirs.length, 80);
  assert.deepEqual(Object.keys(theirs[0][1]).sort(), ['backed', 'capital', 'gross', 'growth', 'margin', 'owes']);
  for (const [ticker, row] of theirs) {
    const mine = measure(by.get(ticker));
    for (const [name, wanted] of Object.entries(row)) {
      if (wanted === null || mine[name] === null) assert.equal(mine[name], wanted, `${ticker} ${name}`);
      else near(mine[name], wanted, 1e-9, `${ticker} ${name}`);
    }
  }
});

test('the ranking puts the best on top and says nothing about what it cannot judge', () => {
  const worse = with_({ ticker: 'WORSE', gross: [100, 100, 100, 100], operating: [10, 10, 10, 10], cash_in: [5, 5, 5, 60], owed: [800, 850, 900, 950] });
  const quiet = with_({ ticker: 'QUIET', operating: [null, null, null, null], due: [null, null, null, null], shares: [null, null, null, null], spent: [null, null, null, null], sales: [null, null, null, 1331] });
  const ids = QUALITIES.map((q) => q.id);
  const out = rank([worse, good, quiet], ids);
  assert.deepEqual(out.map((r) => r.company.ticker), ['GOOD', 'WORSE', 'QUIET']); // no prices, so what it costs isn't counted
  assert.equal(out[2].score, null);
});

test('a rule nobody can check is a rule not met', () => {
  const m = measure(good);
  assert.ok(fits(m, { capital: { least: 0.25 }, owes: { most: 0.4 } }));
  assert.ok(!fits(m, { capital: { least: 0.26 } }));
  assert.ok(!fits(m, { owes: { most: 0.39 } }));
  assert.ok(!fits({ ...m, capital: null }, { capital: { least: -1 } }));
  assert.ok(fits({ ...m, capital: null }, {}));
});

test('with prices, companies can be ranked by what they cost', () => {
  const dear = with_({ ticker: 'DEAR' });
  const out = rank([dear, good, with_({ ticker: 'NONE' })], ['free'], new Map([['GOOD', 10], ['DEAR', 90]]));
  assert.deepEqual(out.map((r) => [r.company.ticker, r.score]), [['GOOD', 1], ['DEAR', 0], ['NONE', null]]);
  near(out[0].v.free, 160 / 950); assert.equal(out[0].m.size, 950); assert.equal(out[2].v, null);
});

test('nothing over $100 billion is listed, by its filing or by the price typed in', () => {
  assert.equal(LARGEST, 100000);
  const big = with_({ ticker: 'BIG', float: 250000 });
  assert.deepEqual(rank([big, good], ['gross']).map((r) => r.company.ticker), ['GOOD']);
  assert.deepEqual(rank([good], ['gross'], new Map([['GOOD', 2000]])), []); // 95 million shares at $2,000
  // the filed size can be a year and a half old, so the ones known to have grown past it since are marked
  const grown = with_({ ticker: 'GROWN', big: 1 });
  assert.deepEqual(rank([grown, good], ['gross']).map((r) => r.company.ticker), ['GOOD']);
  assert.equal(rank([grown], ['gross'], new Map([['GROWN', 50]])).length, 1); // a price typed in is newer than the mark
  assert.deepEqual(rank([with_({ float: null })], []), []); // nor one whose size nobody knows
  const listed = new Set(rank(companies, []).map((r) => r.company.ticker));
  for (const ticker of ['INTC', 'DELL', 'MRVL', 'NET', 'AAPL']) assert.ok(!listed.has(ticker) && companies.some((c) => c.ticker === ticker), ticker);
});

test('the CSV opens in a spreadsheet as it is', () => {
  const [head, first] = toCSV(rank([with_({ name: 'Good, "Better" & Co' })], ['gross'])).split('\r\n');
  assert.ok(head.startsWith('ticker,name,sector,'));
  assert.ok(first.startsWith('GOOD,"Good, ""Better"" & Co",Shops,'));
  assert.equal(head.split(',').length, first.replace(/"([^"]|"")*"/g, 'x').split(',').length);
});

test('the data is what the page says it is', () => {
  assert.ok(companies.length > 1500, `${companies.length} companies`);
  assert.equal(new Set(companies.map((c) => c.ticker)).size, companies.length);
  for (const c of companies) {
    assert.ok(c.sector !== 'Finance and property' && c.end >= '2025-01-01' && c.sales.at(-1) >= 10, c.ticker);
    for (const field of ['sales', 'net', 'assets', 'shares']) assert.equal(c[field].length, c.sales.length, `${c.ticker} ${field}`);
  }
  // Universal Display typed $6.8 trillion for $6.8 billion, and Monarch $1.2 million for $1.2 billion. A year of JAKKS's sales came to less than one of its quarters.
  const float = (ticker) => companies.find((c) => c.ticker === ticker).float;
  near(float('OLED'), 6792); near(float('MCRI'), 1200); near(float('NVDA'), 4000000); near(float('RPAY'), 399.7); near(float('WTTR'), 837.4);
  assert.equal(companies.find((c) => c.ticker === 'RPAY').shares.at(-1), 85.56);
  assert.ok(!companies.some((c) => c.ticker === 'JAKK'));
  // three count their shares in thousands and don't say so
  for (const [ticker, millions] of [['EVER', 37.75], ['BRKR', 151.8], ['TEM', 174.3]]) near(value(companies.find((c) => c.ticker === ticker), 1).size, millions, 1e-6, ticker);
  const abbott = companies.find((c) => c.ticker === 'ABT'); // from its 10-K for 2025
  assert.equal(abbott.sales.at(-1), 44330);
});
