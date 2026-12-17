import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { random } from '../js/random.js';
import { EXAMPLES } from '../recalc/examples.js';
import { explain } from '../recalc/explain.js';
import { CellError, compile, FUNCTIONS, normalCdf, Range, shift } from '../recalc/formula.js';
import { GUIDE } from '../recalc/guide.js';
import { JOBS, measure } from '../recalc/lab.js';
import { read, Sheet } from '../recalc/sheet.js';
import { show } from '../recalc/show.js';

const at = (name) => [Number(name.slice(1)) - 1, name.charCodeAt(0) - 65];
const value = (sheet, name) => { const v = sheet.value(...at(name)); return v instanceof CellError ? v.code : v; };
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const type = (sheet, cells) => sheet.set(Object.entries(cells).map(([name, text]) => [...at(name), String(text)]));
const example = (name) => new Sheet(EXAMPLES.find((e) => e.name === name).cells);

// excel.json holds 1,200 formulas, most of them random, and what Microsoft Excel 16 answered.
const excel = JSON.parse(readFileSync(new URL('excel.json', import.meta.url), 'utf8'));
const differs = (formula) => /RATE\(/.test(formula) ? 'Excel stops looking after 20 tries' : 'Excel drops typed digits after the 15th';

test('gives the same answers as Microsoft Excel', () => {
  const sheet = new Sheet(Object.entries(excel.cells).map(([name, v]) => [...at(name), String(v)]));
  const different = [];
  for (const [formula, theirs] of Object.entries(excel.answers)) {
    type(sheet, { J1: formula });
    const mine = value(sheet, 'J1');
    const want = theirs?.error ?? theirs;
    if (mine === want || (typeof mine === 'number' && typeof want === 'number' && Math.abs(mine - want) < 1e-9 * Math.max(1, Math.abs(want)))) continue;
    different.push(formula);
  }
  const why = Map.groupBy(different, differs);
  assert.equal(why.get('Excel stops looking after 20 tries').length, 9, different.join('\n'));
  assert.deepEqual(why.get('Excel drops typed digits after the 15th'), ['=123456789012345678&""', '=0.1234567890123451=0.1234567890123459']);
  for (const formula of why.get('Excel stops looking after 20 tries')) assert.equal(excel.answers[formula].error, '#NUM!');
});

test('finds the rates Excel gives up on: a loan at that rate really is paid off', () => {
  const tried = Object.entries(excel.answers).filter(([, theirs]) => theirs?.error === '#NUM!').flatMap(([formula]) => formula.match(/RATE\([^)]*\)/g) ?? []);
  const found = [...new Set(tried)].map((call) => [call, new Sheet([[0, 0, `=${call}`]]).value(0, 0)]).filter(([, rate]) => typeof rate === 'number');
  assert.equal(found.length, 8); // one of them turns up in two formulas
  for (const [call, rate] of found) {
    const [n, payment, loan, left, early] = call.match(/-?[\d.]+/g).map(Number);
    let owed = loan;
    for (let i = 0; i < n; i++) owed = early ? (owed + payment) * (1 + rate) : owed * (1 + rate) + payment;
    close(owed, -left, 1e-6);
  }
});

test('the normal distribution matches adding up the area under the curve', () => {
  for (const z of [-6, -2.5, -0.3, 0, 0.7, 1.96, 4, 7.5]) {
    const steps = 20_000;
    const h = (z + 12) / steps;
    let area = 0;
    for (let i = 0; i <= steps; i++) area += (i === 0 || i === steps ? 1 : i % 2 ? 4 : 2) * Math.exp(-((-12 + i * h) ** 2) / 2);
    assert.ok(Math.abs(normalCdf(z) - (area * h) / 3 / Math.sqrt(2 * Math.PI)) < 1e-13, `at ${z}`);
  }
});

test('typed text is read the way it looks', () => {
  assert.deepEqual(['12', ' 12 ', '5%', '$1,200.50', '-$3', '1e3', 'TRUE', "'007", '1,2', 'x'].map((s) => read(s).value), [12, 12, 0.05, 1200.5, -3, 1000, true, '007', '1,2', 'x']);
});

test('a minus sign only goes missing from zero', () => {
  assert.deepEqual([show(-120, 'money'), show(-20, 'cents'), show(-0.1, 'percent'), show(-0.001, 'cents'), show(-0.0000001), show(1e6, 'money')], ['-$120', '-$20.00', '-10.0%', '$0.00', '-0.0000001', '$1,000,000']);
});

test('a number is rounded to fit its cell, and never cut short', () => {
  const fit = (v, format) => show(v, format, 11);
  assert.deepEqual([1 / 3, -2 / 3, 1234.56789012, 123456789012, 1e-7 / 3, 42].map((v) => fit(v)), ['0.333333333', '-0.66666667', '1234.56789', '1.23457E+11', '3.33333E-08', '42']);
  assert.deepEqual([fit(1234567.5, 'cents'), fit(12345678, 'cents')], ['####', '####']);
  assert.equal(show(1234567.5, 'cents', 13), '$1,234,567.50');
});

test('copying a formula moves its references, except the pinned ones', () => {
  assert.equal(shift('=A1+$A1+A$1+$A$1', 2, 1), '=B3+$A3+B$1+$A$1');
  assert.equal(shift('=SUM( A1:B2 )&"A1"&LOG10(C3)', 1, 1), '=SUM( B2:C3 )&"A1"&LOG10(D4)');
  assert.equal(shift('=A1', -1, 0), '=#REF!');
  assert.equal(shift('A1', 5, 5), 'A1');
});

test('after any edit, every cell is what working it out from scratch would give', () => {
  const rand = random(11);
  const SIDE = 7;
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const cell = () => `${'ABCDEFG'[Math.floor(rand() * SIDE)]}${1 + Math.floor(rand() * SIDE)}`;
  const entry = () => pick([
    () => '', () => String(Math.floor(rand() * 20)), () => `=${cell()}+${cell()}`, () => `=${cell()}*2-${cell()}`,
    () => `=SUM(${cell()}:${cell()})`, () => `=IF(${cell()}>5,${cell()},1)`, () => `=IFERROR(1/${cell()},0)`, () => `=${cell()}/${cell()}`,
  ])();
  const sheet = new Sheet();
  let loops = 0;
  for (let edit = 0; edit < 1500; edit++) {
    sheet.set(Array.from({ length: 1 + Math.floor(rand() * 2) }, () => [...at(cell()), entry()]));
    if (edit % 10 === 9) { sheet.undo(); sheet.redo(); sheet.undo(); }
    // The slow way: follow each formula down to the numbers, and give up if it comes back round.
    const done = new Map();
    const find = (r, c, trail) => {
      const key = `${r},${c}`;
      if (trail.includes(key)) return 'loop';
      if (done.has(key)) return done.get(key);
      const text = sheet.text(r, c);
      let v;
      if (!text.startsWith('=')) v = read(text).value;
      else {
        const { run, refs } = compile(text.slice(1));
        for (const { r0, c0, r1, c1 } of refs) for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) if (find(i, j, [...trail, key]) === 'loop') return 'loop';
        try { v = run({ value: (i, j) => find(i, j, []) }); } catch (e) { if (!(e instanceof CellError)) throw e; v = e; }
      }
      done.set(key, v);
      return v;
    };
    for (let r = 0; r < SIDE; r++) {
      for (let c = 0; c < SIDE; c++) {
        const want = find(r, c, []);
        const got = sheet.value(r, c);
        if (want === 'loop') { loops++; assert.equal(got.code, '#CYCLE!'); } else if (want instanceof CellError) assert.equal(got.code, want.code);
        else assert.equal(got, want);
      }
    }
  }
  assert.ok(loops > 100, 'the random sheets should include loops');
});

test('an edit only touches what depends on it, and a loop clears when it is broken', () => {
  const sheet = new Sheet();
  type(sheet, { A1: 1, A2: '=A1+1', A3: '=A2*A2', B1: 5, B2: '=B1' });
  assert.equal(type(sheet, { A1: 2 }).length, 2);
  assert.equal(value(sheet, 'A3'), 9);
  type(sheet, { A1: '=A3' });
  assert.deepEqual(['A1', 'A2', 'A3', 'B2'].map((n) => value(sheet, n)), ['#CYCLE!', '#CYCLE!', '#CYCLE!', 5]);
  sheet.undo();
  assert.deepEqual(['A1', 'A2', 'A3'].map((n) => value(sheet, n)), [2, 3, 9]);
  sheet.redo();
  assert.equal(value(sheet, 'A2'), '#CYCLE!');
});

test('the valuation agrees with itself, and the middle of its table is its answer', () => {
  const sheet = example('Valuation');
  for (const growth of ['8%', '-3%', '15%']) {
    type(sheet, { B5: growth });
    assert.equal(value(sheet, 'G11'), true);
    close(value(sheet, 'D33'), value(sheet, 'G9'));
  }
});

test('the mortgage ends at zero, and its interest is what IPMT adds up to', () => {
  const sheet = example('Mortgage');
  type(sheet, { B7: 0 });
  close(value(sheet, 'F371') + 1, 1, 1e-6);
  close(value(sheet, 'F6'), 30);
  const months = new Sheet(Array.from({ length: 360 }, (_, i) => [i, 0, `=-IPMT(6.5%/12,${i + 1},360,320000)`]));
  months.set([[0, 1, '=SUM(A1:A360)']]);
  close(value(sheet, 'F5'), value(months, 'B1'));
  type(sheet, { B7: 200 });
  assert.ok(value(sheet, 'F8') > 4 && value(sheet, 'F7') > 0);
});

test('the option sheet gets the textbook example right (Hull: $4.76 and $0.81)', () => {
  const sheet = example('Options');
  type(sheet, { B3: 42, B4: 40, B5: '10%', B6: '20%', B8: 0.5 });
  assert.equal(value(sheet, 'F5').toFixed(2), '4.76');
  assert.equal(value(sheet, 'F6').toFixed(2), '0.81');
  assert.equal(value(sheet, 'F7'), true);
  type(sheet, { B18: '20%', B3: '=A23' });
  close(value(sheet, 'B23'), value(sheet, 'F5'));
});

test('every function is in the guide once, and its example works', () => {
  const sheet = example('Functions');
  const { rows } = EXAMPLES.find((e) => e.name === 'Functions');
  assert.deepEqual(GUIDE.flatMap(([, functions]) => functions.map(([name]) => name)).sort(), Object.keys(FUNCTIONS).sort());
  for (const [name, row] of Object.entries(rows)) {
    assert.equal(value(sheet, `A${row}`), name);
    assert.ok(sheet.text(row - 1, 3).startsWith(`=${name}(`), name);
    assert.equal(value(sheet, `C${row}`), sheet.text(row - 1, 3));
    assert.ok(sheet.value(row - 1, 3) !== null && !(sheet.value(row - 1, 3) instanceof CellError), name);
  }
});

test("a formula's working ends at the cell's own answer, in every example", () => {
  let pieces = 0;
  const count = ({ parts }) => { pieces++; parts.forEach(count); };
  for (const { cells } of EXAMPLES) {
    const sheet = new Sheet(cells);
    for (const [r, c, text] of cells) {
      if (!text.startsWith('=')) continue;
      const top = explain(compile(text.slice(1)).tree, sheet);
      const got = top.value instanceof Range ? top.value.at(0, 0) : top.value;
      assert.deepEqual(got ?? 0, sheet.value(r, c));
      count(top);
    }
  }
  assert.ok(pieces > 10_000);
});

test('the working shows which pieces were never needed, and where an error began', () => {
  const sheet = new Sheet();
  const flat = (p) => [[p.label, p.skipped ? 'skipped' : p.value instanceof CellError ? p.value.code : p.value], ...p.parts.flatMap(flat)];
  const shown = (text) => flat(explain(compile(text).tree, sheet)).map((x) => x.join(' ')).join(' | ');
  assert.equal(shown('IF(1>2,1/0,7)'), 'IF 7 | > false | 1 1 | 2 2 | / skipped | 1 skipped | 0 skipped | 7 7');
  assert.equal(shown('IF(1/0,2,3)'), 'IF #DIV/0! | / #DIV/0! | 1 1 | 0 0 | 2 skipped | 3 skipped');
  assert.equal(shown('IFERROR(4,1/0)'), 'IFERROR 4 | 4 4 | / skipped | 1 skipped | 0 skipped');
  assert.equal(shown('IFERROR(SQRT(-1),5)'), 'IFERROR 5 | SQRT #NUM! | minus -1 | 1 1 | 5 5');
});

test('what a cell says depends on it is what an edit works out again', () => {
  const sheet = example('Valuation');
  for (const name of ['B4', 'B11', 'B14', 'B18', 'G9']) {
    const after = sheet.downstream(...at(name));
    const formula = sheet.text(...at(name)).startsWith('=');
    assert.deepEqual([...type(sheet, { [name]: sheet.text(...at(name)) })].sort((a, b) => a - b), [...(formula ? [at(name)[0] * 14 + at(name)[1]] : []), ...after].sort((a, b) => a - b));
  }
});

test('the timing table has a row for each job, and its cell counts are right', () => {
  const page = readFileSync(new URL('../recalc/index.html', import.meta.url), 'utf8');
  const rows = [...page.split('id="times"')[1].matchAll(/<tr><th>[^<]+<\/th><td>([\d,]+)<\/td>/g)].map(([, n]) => Number(n.replace(',', '')));
  assert.deepEqual(JOBS.map((job) => measure(job).count), rows);
});
