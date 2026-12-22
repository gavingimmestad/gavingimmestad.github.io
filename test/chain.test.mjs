// chain's rules on seven made-up companies, and its real links against relationships that are well known from outside it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Chain, reportUrl } from '../chain/engine.js';

const small = new Chain({
  since: '2025-12-01', until: '2026-12-20',
  companies: { CHIP: ['Chip Designs Inc', 'Computers and chips'], CASE: ['Case Makers', 'Materials and metals'], SHOP: ['Corner Shop', 'Shops'], BANK: ['First Bank', 'Finance and property'], PHON: ['Phone Co', 'Computers and chips'] },
  hubs: [{ ticker: 'PHON', name: 'Phone', sector: 'Computers and chips' }, { ticker: null, name: 'Foundry', sector: 'Computers and chips' }],
  products: [{ name: 'Big Cloud', owner: 'Phone', kind: 'Cloud', how: 'uses' }, { name: 'Ledger', owner: 'Books', kind: 'Business software', how: 'uses' }],
  links: [['BANK', 'uses', 0, ['hosted on Big Cloud'], '4/x/b.htm'], ['CASE', 'sells', 0, ['sales to Phone'], '2/x/c.htm'], ['CHIP', 'buys', 1, ['rely on Foundry'], '1/x/a.htm'], ['CHIP', 'sells', 0, ['Phone accounted for'], '1/x/a.htm'],
    ['PHON', 'buys', 1, ['manufactured by Foundry'], '9/x/p.htm'], ['SHOP', 'buys', 0, ['purchased from Phone'], '3/x/s.htm'], ['SHOP', 'uses', 0, ['we use Big Cloud'], '3/x/s.htm'], ['SHOP', 'uses', 1, ['using Ledger'], '3/x/s.htm']],
});
const names = (list) => list.map((l) => l.id);

test('a company sees both sides, whoever wrote it down', () => {
  const phone = small.company('PHON');
  assert.deepEqual([names(phone.suppliers), names(phone.customers)], [['CASE', 'CHIP', 'Foundry'], ['SHOP']]);
  assert.deepEqual(phone.suppliers.map((l) => l.by), ['CASE', 'CHIP', 'PHON']); // Foundry is there because Phone Co's own report says so
  assert.equal(phone.suppliers[0].words[0], 'sales to Phone');
  assert.deepEqual(names(phone.sells), ['Big Cloud']);
  const chip = small.company('CHIP');
  assert.deepEqual([names(chip.suppliers), names(chip.customers)], [['Foundry'], ['PHON']]);
  assert.equal(small.company('Foundry').name, 'Foundry'); // not listed in the US, so no ticker
  assert.equal(small.company('NOPE'), null);
});

test('a product knows who uses it, and what else they use', () => {
  const cloud = small.product('Big Cloud');
  assert.deepEqual([names(cloud.users), cloud.owner], [['BANK', 'SHOP'], 'PHON']);
  assert.deepEqual(cloud.also, [{ id: 'Ledger', count: 1 }]);
  assert.equal(small.product('Ledger').owner, null); // nobody in the list
});

test('if one stopped, the ones after it are found a step at a time, once each', () => {
  assert.deepEqual(small.ripple('Foundry', 3), [['CHIP', 'PHON'], ['SHOP']]);
  assert.deepEqual(small.ripple('Foundry', 1), [['CHIP', 'PHON']]);
  assert.deepEqual(small.ripple('SHOP', 3), []);
});

test('what two companies have in common', () => {
  assert.deepEqual(small.shared('CHIP', 'PHON'), { suppliers: ['Foundry'], customers: [], products: [] });
  assert.deepEqual(small.shared('BANK', 'SHOP').products, ['Big Cloud']);
});

test('people can find things by ticker, name or part of a name', () => {
  assert.equal(small.find('phon'), 'PHON'); assert.equal(small.find('  Phone Co '), 'PHON'); assert.equal(small.find('foundry'), 'Foundry');
  assert.equal(small.find('big cl'), 'Big Cloud'); assert.equal(small.find('corner'), 'SHOP'); assert.equal(small.find('zzz'), null); assert.equal(small.find(''), null);
});

test('the link goes to the report itself', () => {
  assert.equal(reportUrl('48465/000004846526000071/hrl-20261025.htm'), 'https://www.sec.gov/Archives/edgar/data/48465/000004846526000071/hrl-20261025.htm');
});

const real = new Chain(JSON.parse(readFileSync(new URL('../chain/links.json', import.meta.url), 'utf8')));

test('the real links have the ones everybody knows, the right way round', () => {
  const has = (seller, buyer) => assert.ok(names(real.company(buyer).suppliers).includes(seller), `${seller} supplies ${buyer}`);
  has('HRL', 'WMT'); has('MAT', 'WMT'); has('TSN', 'WMT'); has('CRUS', 'AAPL'); has('QRVO', 'AAPL'); has('HXL', 'BA'); has('MOG-A', 'BA');
  has('TSM', 'AMD'); has('TSM', 'CRUS'); has('BA', 'LUV'); has('BA', 'UAL'); has('Rolls-Royce', 'DAL'); has('Foxconn', 'NVDA');
  const users = (product, ticker) => assert.ok(names(real.product(product).users).includes(ticker), `${ticker} uses ${product}`);
  users('Boeing 737', 'LUV'); users('Boeing 737', 'UAL'); users('Airbus A320', 'JBLU'); users('Pratt & Whitney GTF', 'ULCC'); users('Amazon Web Services', 'SONO'); users('Amazon Web Services', 'UPWK');
  // read the wrong way or the wrong sense once, and put right
  const not = (seller, buyer) => assert.ok(!names(real.company(buyer)?.suppliers ?? []).includes(seller), `${seller} doesn't supply ${buyer}`);
  not('GM', 'ASPN'); assert.equal(real.find('alphabet'), 'GOOGL'); assert.equal(real.company('GOOG'), null); // one company, two kinds of share
  not('F', 'VC'); not('Airbus', 'HXL'); not('PEP', 'KO'); not('CALM', 'SHEL');
  assert.ok(real.product('F-35 Lightning').users.length < 60); // the accounts at the back of a report have a page F-35
});

test('every real link points at something', () => {
  assert.ok(real.links.length > 1000, `${real.links.length} links`);
  for (const [by, kind, other, words, report] of real.links) {
    assert.ok(real.data.companies[by] && ['sells', 'buys', 'uses'].includes(kind) && (kind === 'uses' ? real.data.products : real.data.hubs)[other], `${by} ${kind} ${other}`);
    assert.ok(words.length && /^\d+\/\d{18}\/[^/]+\.\w+$/.test(report), `${by} ${report}`);
  }
});
