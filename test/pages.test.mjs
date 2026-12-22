// Every link on the site has to lead somewhere, and every control needs a name.
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const pages = globSync('{*.html,*/index.html}', { cwd: root }).map((path) => path.replaceAll('\\', '/')).filter((path) => path !== 'redscan-report.html');

test('every link, anchor and picture on the site is there', () => {
  const live = 'https://gavingimmestad.github.io/';
  assert.ok(pages.length > 8, 'the pages were found');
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
