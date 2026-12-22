// The Excel workbook: Excel's saved answers against the code, and nothing personal left in the file.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';

import { ASKED, COMPANY, cushion, price, simulate, year } from '../covenant/engine.js';
import { after, CURVE, POSITIONS, START } from '../tenor/bank.js';
import { equity, equityChanges, income, SCENARIOS } from '../tenor/engine.js';

/** The files inside a zip, as text. It reads the list at the end, which is where a zip says what it holds. */
function unzip(bytes) {
  const files = {};
  let at = bytes.readUInt32LE(bytes.lastIndexOf('PK\x05\x06', undefined, 'latin1') + 16);
  while (bytes.readUInt32LE(at) === 0x02014b50) {
    const [method, size] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20)];
    const [name, extra, comment] = [28, 30, 32].map((k) => bytes.readUInt16LE(at + k));
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    files[bytes.toString('utf8', at + 46, at + 46 + name)] = (method ? inflateRawSync(data) : data).toString('utf8');
    at += 46 + name + extra + comment;
  }
  return files;
}

const files = unzip(readFileSync(new URL('../work/models.xlsx', import.meta.url)));
const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
/** The value Excel last worked out for a cell. */
function cell(sheet, address) {
  const xml = files[`xl/worksheets/sheet${names.indexOf(sheet) + 1}.xml`];
  const [, attributes, inside] = xml.match(new RegExp(`<c r="${address}"([^>]*)>(.*?)</c>`));
  const [, value] = inside.match(/<v>(.*?)<\/v>/);
  return /t="(str|s)"/.test(attributes) ? value : Number(value);
}
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not ${b}`);

test('every check in the workbook passes, and no cell is an error', () => {
  assert.deepEqual(names, ['Start', 'Bank', 'Curve', 'Cash flows', 'Loan', 'Loan book', 'Checks']);
  assert.equal(cell('Checks', 'A3'), '24 of 24 match');
  for (const [name, xml] of Object.entries(files)) assert.ok(!/t="e"/.test(xml), name);
});

test('the bank in Excel is the bank in tenor', () => {
  const changes = equityChanges(POSITIONS, CURVE);
  near(cell('Bank', 'B16') * 1e6, equity(after(START), CURVE), 1, 'equity');
  SCENARIOS.forEach((s, i) => near(cell('Bank', `${'CDEFGH'[i]}17`) * 1e6, changes[s], 1, s));
  near(cell('Bank', 'B23') * 1e6, income(POSITIONS), 1, 'income');
});

test('the loan in Excel is the loan in covenant', () => {
  for (const [column, loan] of [['B', ASKED], ['C', { ...ASKED, years: 10, keep: 1900 }]]) {
    near(cell('Loan', `${column}30`), year(COMPANY, loan).cover, 1e-9, 'cover');
    near(cell('Loan', `${column}32`), cushion(COMPANY, loan), 1e-8, 'how far sales can fall');
    near(cell('Loan', `${column}49`), price(loan, simulate(COMPANY, loan)).needed, 1e-9, 'the rate it needs');
  }
});

test('Excel left no name or folder behind', () => {
  assert.match(files['docProps/core.xml'], /<dc:creator><\/dc:creator>.*<cp:lastModifiedBy><\/cp:lastModifiedBy>/);
  const everything = Object.values(files).join('\n');
  assert.ok(!/[A-Z]:\\|absPath|\\Users\\|<Company>[^<]/.test(everything));
});
