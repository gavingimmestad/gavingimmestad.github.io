// The page for employers makes a lot of claims in few words. Each has to hold, and every link on the site has to lead somewhere.
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import ballast from '../ballast/results.js';
import { CHECKS } from '../work/proof/checks.js';
import { FILED, shock } from '../work/svb/filed.js';
import validation from '../work/validation/results.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const text = (path) => read(path).replace(/<[^>]+>/g, '');
const page = text('work/index.html');
const pages = globSync('{*.html,*/index.html,work/*/index.html}', { cwd: root }).map((path) => path.replaceAll('\\', '/')).filter((path) => path !== 'redscan-report.html');
const says = (words) => assert.ok(page.includes(words), `the page doesn't say "${words}"`);

test('what it says about banks and loans', () => {
  const front = [...read('index.html').matchAll(/<dt>([^<]+)<\/dt>/g)].map(([, number]) => number); // front.test.mjs works these out
  says('Only 9 plans in 2,013 work');
  assert.ok(front.includes('9 of 2,013'));
  says('from 18% to 9%');
  assert.ok(front.includes('18% to 9%'));
  says('costs about a third of its equity');
  assert.ok(Math.abs(-shock(3) / FILED.equity - 1 / 3) < 0.03);
  says('It failed 14 months later'); // from the accounts' date to 10 March 2023
  assert.equal(Math.floor((Date.UTC(2023, 2, 10) - Date.UTC(2021, 11, 31)) / 864e5 / 30.44), 14);
});

test('what it says about the validation report', () => {
  const findings = [...read('work/validation/index.html').matchAll(/<b>\d\. (High|Medium|Low)\.<\/b>/g)].map(([, size]) => size);
  assert.deepEqual([findings.length, findings.filter((size) => size === 'High').length], [5, 2]);
  says('Five findings, two of them high');
  says('within 1% of the model at every setting');
  for (const { model, exact } of validation.benchmark) model.forEach((loss, i) => assert.ok(Math.abs(loss / exact[i] - 1) < 0.01));
  says('back to 1985');
  assert.equal(Math.min(...validation.outcomes.map((o) => o.from)), 1985);
  says("Mortgages passed the model's one-in-100 line twice");
  assert.equal(validation.outcomes.find((o) => o.name === 'mortgages').over99, 2);
  says('Nine checks');
  assert.equal(CHECKS.length, 9);
});

test('what it says about markets', () => {
  says('against 1,000 shuffled histories. Not one matched it');
  assert.deepEqual([ballast.luck.momentum.asGood, ballast.shuffles], [0, 1000]);
  says('Nearly all of its lead came before 1999');
  const lead = (when) => when.momentum[2] - when.equal[2];
  assert.ok(lead(ballast.before) > 10 * lead(ballast.after));
  says('Seven ways');
  assert.equal(Object.keys(ballast.methods).length, 7);
});

test('every link, anchor and picture on the site is there', () => {
  const live = 'https://gavingimmestad.github.io/';
  assert.ok(pages.length > 12, 'the pages were found');
  for (const path of pages) {
    const here = new URL(path, live);
    for (const [, link] of read(path).matchAll(/(?:(?:href|src)=|property="og:image" content=)"([^"]+)"/g)) {
      const to = new URL(link, here);
      if (to.origin !== here.origin) continue;
      const file = decodeURIComponent(to.pathname.slice(1)).replace(/(^|\/)$/, '$1index.html');
      assert.ok(existsSync(new URL(file, root)), `${path} links to ${link}, which isn't there`);
      if (to.hash.length > 1 && file.endsWith('.html')) assert.ok(read(file).includes(`id="${to.hash.slice(1)}"`), `${path} links to ${link}, and that page has no such part`);
    }
  }
});

test('every label names its slider, box or list, not the number shown beside it', () => {
  let checked = 0;
  for (const path of pages) {
    for (const [, opening, inside] of read(path).matchAll(/<label([^>]*)>([^]*?)<\/label>/g)) {
      const [control] = /<(?:input|select|textarea)\b[^>]*>/.exec(inside);
      const named = /\bfor="([^"]+)"/.exec(opening)?.[1];
      // with no "for", a label names the first control in it, and an <output> counts as one
      const first = /<(?:button|input|meter|output|progress|select|textarea)\b[^>]*>/.exec(inside)[0];
      assert.ok(named ? control.includes(` id="${named}"`) : first === control, `${path}: the label doesn't name ${control}`);
      checked += 1;
    }
  }
  assert.ok(checked > 15, 'the labels were found');
});
