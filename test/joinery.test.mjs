import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { SCHEMA, records, tables } from '../joinery/bank.js';
import { QUESTIONS, check } from '../joinery/case.js';
import { Database } from '../joinery/database.js';
import { FUNCTIONS, AGGREGATES, WINDOWS } from '../joinery/functions.js';
import { BUG, RACE, WAYS } from '../joinery/lab.js';
import { Tree } from '../joinery/tree.js';
import { random } from '../js/random.js';
import { Maker, answer } from './queries.mjs';

const PLANS = [{}, { indexes: false }, { hashes: false }, { reorder: false }, { indexes: false, hashes: false, reorder: false }];

function pair(seed) {
  const make = new Maker(seed);
  const lite = new DatabaseSync(':memory:');
  const mine = new Database();
  for (const sql of make.schema()) { lite.exec(sql); mine.run(sql); }
  const ask = (sql) => { const s = lite.prepare(sql); s.setReturnArrays(true); return s.all(); };
  return { make, lite, mine, ask };
}

test('2,400 random queries get the answers SQLite gives, however they are planned', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { make, mine, ask } = pair(seed);
    for (let k = 0; k < 60; k++) {
      const { sql, ordered } = make.query();
      const want = answer(ask(sql), ordered);
      for (const options of k % 4 ? [{}] : PLANS) assert.equal(answer(mine.run(sql, options)[0].rows, ordered), want, `seed ${seed}, ${JSON.stringify(options)}: ${sql}`);
    }
  }
});

test('awkward values go through every function as they do in SQLite', () => {
  const lite = new DatabaseSync(':memory:');
  const db = new Database();
  const numbers = ['-2.5', '-1.5', '-0.5', '0.5', '1.5', '2.675', '1.005', '-7', '0', '12345.678', 'NULL'];
  const texts = ["''", "'a'", "'ledger'", "' pad '", "'Ünïcode 🙂!'", 'NULL'];
  const days = ["'2026-01-31'", "'2024-02-29'", "'2026-12-31 23:59'", "'2026-13-01'", "'soon'", 'NULL'];
  const calls = [
    ...numbers.flatMap((x) => [`round(${x})`, `round(${x}, 1)`, `round(${x}, 2)`, `round(${x}, -1)`, `abs(${x})`, `floor(${x})`, `ceil(${x})`, `sqrt(${x})`, `ln(${x})`, `exp(${x})`, `power(${x}, 2)`, `power(2, ${x})`, `CAST(${x} AS INTEGER)`, `CAST(${x} AS TEXT)`, `-7 / ${x}`, `-7 % ${x}`, `min(${x}, 1)`, `max(${x}, 1, 2)`, `nullif(${x}, 0)`]),
    ...texts.flatMap((s) => [`length(${s})`, `upper(substr(${s}, 1, 2))`, `trim(${s})`, `replace(${s}, 'e', '')`, `replace(${s}, '', 'x')`, `instr(${s}, 'e')`, `instr(${s}, '!')`, `CAST(${s} AS INTEGER)`, `${s} || 1.0`, `${s} LIKE '%E%'`,
      ...[-9, -3, -1, 0, 1, 2, 9].flatMap((a) => [`substr(${s}, ${a})`, ...[-2, 0, 1, 3].map((n) => `substr(${s}, ${a}, ${n})`)])]),
    ...days.flatMap((d) => [`julianday(${d})`, `date(${d})`, ...['+1 month', '-1 year', '+30 days', 'start of month', 'start of year'].map((c) => `date(${d}, '${c}')`), ...['%Y', '%m/%d', '%w', '%j', '100%%'].map((f) => `strftime('${f}', ${d})`)]),
    "CAST('12abc' AS INTEGER)", "CAST('3.75x' AS REAL)", "CAST('  -4' AS INTEGER)", '1e20 || 1', "0.00001234 || ''", "0.0001 || ''", "123456789012345678.0 || ''", "-1e15 || ''", "exp(1000) || ''", "1 IN (2, NULL)", 'NULL IN (1)', '1 NOT IN (2)', 'NULL AND 0', 'NULL OR 1', 'NOT NULL', '0.1 + 0.2', '7 / 2', '7 / 2.0', '-7 / 2', '2 * 3 + 4', '2 + 3 * 4', "'a' || 'b' = 'ab'", 'NOT 1 = 2', '- 3 - - 4', '1 < 2 = 1', '5 BETWEEN 1 AND 3 OR 1',
  ];
  for (const call of calls) {
    const s = lite.prepare(`SELECT ${call}`);
    s.setReturnArrays(true);
    assert.equal(answer(db.run(`SELECT ${call}`)[0].rows), answer(s.all()), call);
  }
  const [{ rows }] = db.run("WITH v (x) AS (VALUES (0.1), (1e15), (0.1), (-1e15), (0.1)) SELECT sum(x), avg(x) FROM v");
  assert.equal(rows[0][0].toFixed(12), '0.300000000000'); // added up the plain way it's 0.35
});

/** The same bank in SQLite. */
function liteBank() {
  const lite = new DatabaseSync(':memory:');
  const rows = records(7);
  for (const [name, { key, columns }] of Object.entries(SCHEMA)) {
    lite.exec(`CREATE TABLE ${name} (${columns.map((c) => `${c.name} ${c.type === 'int' ? 'INTEGER' : 'TEXT'}${c.name === key ? ' PRIMARY KEY' : ''}`)}); BEGIN`);
    const put = lite.prepare(`INSERT INTO ${name} VALUES (${columns.map(() => '?')})`);
    for (const row of rows[name]) put.run(...row);
    lite.exec('COMMIT');
  }
  lite.exec('CREATE INDEX one ON cash (account_id); CREATE INDEX two ON transfers (from_id); CREATE INDEX three ON accounts (customer_id); CREATE INDEX four ON transfers (to_id)');
  return lite;
}

test('questions about 48,000 rows get the same answers too, without looking at more than they need', () => {
  const lite = liteBank();
  const db = new Database(tables());
  const most = { // the question, and how many rows it should take at most
    'SELECT * FROM cash WHERE account_id = 5 ORDER BY day, id': 60,
    'SELECT * FROM transfers ORDER BY id DESC LIMIT 5': 5,
    'SELECT id, amount FROM transfers ORDER BY amount DESC, id LIMIT 7': 20000,
    'SELECT id, day FROM transfers WHERE amount > 100 ORDER BY day DESC, amount, id LIMIT 3000 OFFSET 4000': 20000,
    'SELECT c.name, a.kind, x.amount FROM customers c JOIN accounts a ON a.customer_id = c.id JOIN cash x ON x.account_id = a.id WHERE c.id = 40': 80,
    "SELECT b.city, count(*), sum(x.amount) FROM branches b JOIN cash x ON x.branch_id = b.id JOIN accounts a ON a.id = x.account_id JOIN customers c ON c.id = a.customer_id WHERE c.kind = 'business' GROUP BY b.city": 8000,
    'SELECT job, count(*), avg(income), min(joined) FROM customers GROUP BY job HAVING count(*) > 50': 1300,
    'SELECT id, sum(amount) OVER (PARTITION BY account_id ORDER BY day, id) FROM cash ORDER BY id': 10300,
    'SELECT count(*) FROM transfers t WHERE amount > (SELECT avg(amount) FROM transfers x WHERE x.from_id = t.from_id)': 45000,
    'SELECT name FROM staff WHERE id NOT IN (SELECT staff_id FROM shifts WHERE branch_id = 3)': 14300,
  };
  for (const [sql, limit] of Object.entries(most)) {
    const s = lite.prepare(sql);
    s.setReturnArrays(true);
    const [{ rows, looked }] = db.run(sql);
    const ordered = / ORDER BY /.test(sql);
    assert.equal(answer(rows, ordered), answer(s.all(), ordered), sql);
    assert.ok(looked <= limit, `${looked} rows for ${sql}`);
  }
  // an index on id once swallowed the condition on day
  for (const options of PLANS.slice(0, 4)) assert.equal(db.run("SELECT count(*) FROM cash a JOIN cash b ON a.id = b.id WHERE coalesce(a.day, '') > b.day", options)[0].rows[0][0], 0);
  assert.equal(db.run('SELECT id FROM cash UNION ALL SELECT id FROM transfers LIMIT 10')[0].rows.length, 10);
  assert.equal(db.run('SELECT id FROM branches UNION ALL SELECT id FROM transfers LIMIT 10')[0].rows.length, 10);
});

/** The tree's own rules: pages in order and not too full, each labelled by its first entry, every branch as deep. */
function sound(tree) {
  assert.notEqual(tree.root.kids?.length, 1);
  let size = 0;
  const walk = (page, depth) => {
    assert.ok(page.keys.length <= tree.width && (page.keys.length || page === tree.root));
    for (let i = 1; i < page.keys.length; i++) assert.ok(tree.order(page.keys[i - 1], page.keys[i]) < 0);
    if (!page.kids) { size += page.keys.length; return depth; }
    assert.equal(page.kids.length, page.keys.length);
    const depths = page.kids.map((kid, i) => { assert.equal(kid.keys[0], page.keys[i]); return walk(kid, depth + 1); });
    assert.equal(new Set(depths).size, 1);
    return depths[0];
  };
  assert.equal(walk(tree.root, 1), tree.depth);
  assert.equal(size, tree.size);
}

test('1,600 random changes leave the same tables as SQLite, and indexes that agree with them', () => {
  let failed = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { make, lite, mine, ask } = pair(seed);
    for (let k = 0; k < 40; k++) {
      const sql = make.change(1000 * (k + 1));
      const outcome = (fn) => { try { fn(); return 'worked'; } catch { return 'failed'; } };
      const want = outcome(() => lite.exec(sql));
      assert.equal(outcome(() => mine.run(sql)), want, `seed ${seed}: ${sql}`);
      if (want === 'failed') failed++;
      for (const name of ['a', 'b', 'c']) {
        const table = mine.tables.get(name);
        assert.equal(answer(mine.run(`SELECT * FROM ${name} ORDER BY id`)[0].rows, true), answer(ask(`SELECT * FROM ${name} ORDER BY id`), true), `seed ${seed}: ${sql}`);
        for (const tree of [table.tree, ...table.indexes.map((x) => x.tree)]) { sound(tree); assert.equal(tree.size, table.rows.length); }
        for (const x of table.indexes) assert.deepEqual(new Set(x.tree.all()), new Set(table.rows));
      }
    }
  }
  assert.ok(failed > 100, `${failed} were meant to fail`);
});

test('the tree stays in order through 6,000 changes, and every old version is still whole', () => {
  const rand = random(5);
  for (const width of [3, 4, 16]) {
    let tree = new Tree((a, b) => a - b, width);
    const want = new Set();
    const kept = [];
    for (let i = 0; i < 2000; i++) {
      const n = Math.floor(rand() * 400);
      if (want.has(n)) { tree = tree.remove(n); want.delete(n); } else { tree = tree.add(n); want.add(n); }
      if (i % 100 === 0) { sound(tree); kept.push([tree, [...want].sort((a, b) => a - b)]); }
    }
    for (const [old, list] of kept) {
      assert.deepEqual(old.all(), list);
      const from = Math.floor(rand() * 400);
      const [up, down] = [[], []];
      old.scan((k) => k >= from, (k) => { up.push(k); });
      old.back((k) => k >= from, (k) => { down.push(k); });
      assert.deepEqual([up, down], [list.filter((k) => k >= from), list.filter((k) => k < from).reverse()]);
    }
  }
});

test('a tree emptied one entry at a time gets shallower as it goes', () => {
  let tree = Tree.from(Array.from({ length: 200 }, (_, i) => i), (a, b) => a - b, 4);
  const depths = [];
  for (let i = 0; i < 200; i++) { tree = tree.remove((i * 73) % 200); sound(tree); depths.push(tree.depth); }
  assert.equal(tree.size, 0);
  assert.deepEqual(depths, depths.toSorted((a, b) => b - a));
});

test('pages filled in a random order end up at least half full', () => {
  const rand = random(9);
  let tree = new Tree((a, b) => a - b, 10);
  for (let i = 0; i < 5000; i++) tree = tree.add(rand());
  let leaves = 0;
  const walk = (page) => (page.kids ? page.kids.forEach(walk) : leaves++);
  walk(tree.root);
  assert.ok(leaves < 5000 / 5, `${leaves} pages`);
});

test('adding to a tree of 100,000 copies only the pages on the way down', () => {
  const tree = Tree.from(Array.from({ length: 100000 }, (_, i) => i * 2), (a, b) => a - b);
  const pages = (t) => { const all = new Set(); const walk = (p) => { all.add(p); p.kids?.forEach(walk); }; walk(t.root); return all; };
  const before = pages(tree);
  const fresh = [...pages(tree.add(77777))].filter((p) => !before.has(p));
  assert.equal(tree.depth, 3);
  assert.ok(fresh.length <= 4, `${fresh.length} pages copied out of ${before.size}`);
});

test('a transaction can be undone, and a statement that fails changes nothing', () => {
  const db = new Database();
  db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE); INSERT INTO t (name) VALUES ('a'), ('b')");
  const rows = () => db.run('SELECT * FROM t ORDER BY id')[0].rows;
  assert.throws(() => db.run("INSERT INTO t (name) VALUES ('c'), ('a')"), /already has a row with name a/);
  assert.throws(() => db.run('UPDATE t SET name = NULL WHERE id = 2'), /can't be NULL/);
  assert.deepEqual(rows(), [[1, 'a'], [2, 'b']]);
  db.run("BEGIN; DELETE FROM t WHERE id = 1; INSERT INTO t (name) VALUES ('z'); CREATE TABLE extra (n INTEGER)");
  assert.deepEqual(rows(), [[2, 'b'], [3, 'z']]);
  db.run('ROLLBACK');
  assert.deepEqual(rows(), [[1, 'a'], [2, 'b']]);
  assert.throws(() => db.run('SELECT * FROM extra'), /no table called extra/);
  // NULLs are never the same as each other, so a unique column can have several
  db.run('CREATE TABLE u (n INTEGER UNIQUE, m INTEGER); INSERT INTO u VALUES (NULL, 1), (NULL, 1), (3, 1)');
  assert.throws(() => db.run('CREATE UNIQUE INDEX once ON u (m)'), /already has a row with m 1/);
  // what's already there stays as it was
  for (const sql of ['CREATE TABLE u (other TEXT)', 'CREATE INDEX u_n ON u (m)']) assert.throws(() => db.run(sql), /There's already an? (table|index) called u/);
  const { tables: was } = db;
  for (const sql of ['CREATE TABLE IF NOT EXISTS u (other TEXT)', 'CREATE INDEX IF NOT EXISTS u_n ON u (m)']) assert.match(db.run(sql)[0].say, /There was already an? (table|index) called u/);
  assert.equal(db.tables, was);
});

test('mistakes are caught before anything runs, and point at the right place', () => {
  const db = new Database(tables());
  const wrong = {
    'SELECT nme FROM customers': ["There's no column called nme. Did you mean name?", 'nme'],
    'SELECT * FROM custmers': ["There's no table called custmers. Did you mean customers?", 'custmers'],
    'SELECT * FORM cash': ['Didn\'t expect “FORM” here. Did you mean FROM?', 'FORM'],
    "SELECT * FROM cash WHERE amount = 'ten'": ["Can't compare a number with text.", "amount = 'ten'"],
    'SELECT * FROM cash WHERE day > 2025': ["Can't compare text with a number. Put quotes round the number to make it text.", 'day > 2025'],
    'SELECT name, count(*) FROM customers GROUP BY city': ['Each row here is a whole group, so name could be many values. Add it to GROUP BY, or use something like MAX(name).', 'name'],
    'SELECT city, (SELECT count(*) FROM accounts a WHERE a.customer_id = c.id) FROM customers c GROUP BY city': ['Each row here is a whole group, so c.id could be many values. Add it to GROUP BY, or use something like MAX(c.id).', 'c.id'],
    'SELECT id FROM accounts JOIN customers ON customer_id = customers.id': ['id is in both accounts and customers. Say which: accounts.id.', 'id'],
    'SELECT * FROM cash WHERE sum(amount) > 5': ["SUM can't be used in WHERE, which looks at one row at a time. Filter groups with HAVING.", 'sum(amount)'],
    'SELECT * FROM cash WHERE rank() OVER (ORDER BY amount) < 4': ["RANK OVER can't be used in WHERE. Give the query a name with WITH, then filter it outside.", 'rank() OVER (ORDER BY amount)'],
    "SELECT 'it is FROM cash": ["This text never ends. It needs a closing '.", "'it is FROM cash"],
    'SELECT length() FROM cash': ['LENGTH takes 1 argument, not 0.', 'length()'],
    'SELECT name + 1 FROM customers': ["Can't use + on text. To join text together, use ||.", 'name + 1'],
    'SELECT id FROM branches UNION SELECT id, city FROM branches': ['Both halves of UNION need the same number of columns, and they have 1 and 2.', 'UNION'],
    'SELECT * FROM cash a RIGHT JOIN cash b ON a.id = b.id': ["RIGHT JOIN isn't supported. LEFT JOIN with the tables the other way round does the same as RIGHT.", 'RIGHT'],
    'SELECT "cash" FROM cash': ["There's no column called cash. Text goes in single quotes.", '"cash"'],
  };
  for (const [sql, [message, at]] of Object.entries(wrong)) {
    assert.throws(() => db.run(sql), (e) => { assert.equal(e.message, message, sql); assert.equal(sql.slice(e.at, e.end), at, sql); return true; });
  }
  assert.throws(() => db.run('SELECT count(*) FROM cash a, cash b WHERE a.amount < b.amount'), /Stopped after looking at 30 million rows/);
  assert.throws(() => db.run('WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n'), /n never stops/);
});

test('every function has an example that runs', () => {
  const db = new Database(tables());
  for (const [name, { say, example }] of Object.entries({ ...FUNCTIONS, ...AGGREGATES, ...WINDOWS })) {
    const [{ rows }] = db.run(example);
    assert.ok(say && rows.length && rows[0].at(-1) !== undefined, name);
  }
});

test('the bank is the same every time, and has one person in it who was there for everything', () => {
  assert.deepEqual(records(7), records(7));
  const db = new Database(tables());
  const ask = (sql) => db.run(sql)[0].rows;
  const suspects = 'SELECT account_id FROM cash WHERE amount BETWEEN 9000 AND 9999 GROUP BY account_id HAVING count(*) >= 5';
  assert.equal(ask(suspects).length, 9);
  assert.equal(ask('SELECT count(*) FROM cash c LEFT JOIN reports r ON r.cash_id = c.id WHERE c.amount > 10000 AND r.id IS NULL')[0][0], 1);
  // nobody else comes near
  const present = ask(`SELECT s.id, count(*) FROM cash c JOIN shifts x ON x.day = c.day AND x.branch_id = c.branch_id JOIN staff s ON s.id = x.staff_id WHERE c.amount >= 9000 AND c.account_id IN (${suspects}) GROUP BY s.id ORDER BY 2 DESC`);
  const [[deposits]] = ask(`SELECT count(*) FROM cash WHERE amount >= 9000 AND account_id IN (${suspects})`);
  assert.equal(present[0][1], deposits);
  assert.ok(present[1][1] < deposits / 4);
});

test('each question in the case is solved by its own query, and what it then says is true', () => {
  const db = new Database(tables());
  const ask = (sql) => db.run(sql)[0].rows;
  const answers = QUESTIONS.map((q) => db.run(q.sql)[0]);
  QUESTIONS.forEach((q, i) => {
    assert.equal(check(q, answers[i], answers[i]), 'right', q.title);
    assert.equal(check(q, answers[i], db.run('SELECT 1 AS n WHERE 0')[0]), 'no');
    assert.equal(check(q, answers[i], db.run('SELECT id FROM customers WHERE id < 3')[0]), 'no', q.title);
  });
  // only the column that answers the question has to match, and extra rows don't
  assert.equal(check(QUESTIONS[0], answers[0], db.run('SELECT id, 1687 FROM branches')[0]), 'right');
  assert.equal(check(QUESTIONS[0], answers[0], db.run('SELECT id FROM accounts')[0]), 'nearly');

  const suspects = answers[1].rows.map(([id]) => id);
  const [missed, , person, stop, home, total] = answers.map((a) => a.rows);
  assert.deepEqual(missed, [[1687, '2025-06-24', 10150]]);
  assert.match(QUESTIONS[0].found, /1687 took \$10,150 on 24 June/);
  assert.equal(suspects.length, 9);
  const opened = ask(`SELECT min(opened), max(opened) FROM accounts WHERE id IN (${suspects})`)[0];
  assert.ok(Date.parse(opened[1]) - Date.parse(opened[0]) <= 7 * 864e5, String(opened));
  assert.equal(ask(`SELECT max(n) FROM (SELECT count(*) AS n FROM cash WHERE amount BETWEEN 9000 AND 9999 AND account_id NOT IN (${suspects}) GROUP BY account_id) AS x`)[0][0], 2);
  const big = `cash WHERE amount >= 9000 AND account_id IN (${suspects})`;
  assert.deepEqual(ask(`SELECT count(*), count(DISTINCT branch_id) FROM ${big}`), [[60, 8]]);
  assert.deepEqual(person.map((r) => [r[1], r[3]]), [['Marigold Larder', 60]]);
  const others = ask(`SELECT staff_id, count(*) FROM (SELECT day, branch_id FROM ${big}) AS c JOIN shifts ON shifts.day = c.day AND shifts.branch_id = c.branch_id GROUP BY staff_id ORDER BY 2 DESC LIMIT 2`);
  assert.deepEqual(others.map((r) => r[1]), [60, 10]);
  // nine, four, two, one
  const layers = [suspects];
  while (layers.length < 4) layers.push(ask(`SELECT DISTINCT to_id FROM transfers WHERE amount >= 5000 AND from_id IN (${layers.at(-1)})`).map(([id]) => id));
  assert.deepEqual(layers.map((l) => l.length), [9, 4, 2, 1]);
  assert.deepEqual([stop, layers[3]], [[[1694]], [1694]]);
  assert.equal(home[0][1], 'Marigold Larder');
  assert.deepEqual(ask('SELECT sum(amount), count(*), min(substr(day, 6, 2)), max(substr(day, 6, 2)) FROM transfers WHERE to_id = 1694'), [[496850, 13, '04', '12']]);
  assert.equal(total[0][0], 496850);
});

test('what the page says about the engine is so', () => {
  const page = readFileSync(new URL('../joinery/index.html', import.meta.url), 'utf8');
  const db = new Database(tables());
  const shown = [...page.matchAll(/<td>([\d,]+)<\/td><td>[\d.]+ ms<\/td>/g)].map((m) => m[1]);
  const runs = WAYS.map((way) => db.run(RACE, way)[0]);
  assert.deepEqual(shown, runs.map((r) => r.looked.toLocaleString('en-US')));
  for (const r of runs) assert.equal(answer(r.rows, true), answer(runs[0].rows, true));
  assert.equal(Tree.from(Array.from({ length: 200000 }, (_, i) => i), (a, b) => a - b).depth, 3);
  const lite = liteBank();
  const [{ n }] = lite.prepare("SELECT count(*) AS n FROM cash WHERE amount < 'lots'").all();
  assert.equal(n, db.tables.get('cash').rows.length);
});

test('an order with no code gets no coupon, whatever SQLite says', () => {
  const right = [[1, null, null], [2, null, null]];
  for (const options of PLANS) assert.deepEqual(new Database().run(BUG, options).at(-1).rows, right);
  const at = BUG.indexOf('SELECT orders.id');
  const theirs = (setup) => { const lite = new DatabaseSync(':memory:'); lite.exec(setup); const s = lite.prepare(BUG.slice(at)); s.setReturnArrays(true); return s.all(); };
  assert.deepEqual(theirs(BUG.slice(0, at).replace(/CREATE INDEX.*/, '')), right); // it agrees once the index is gone
  // a later SQLite may well have fixed it
  if (process.versions.sqlite === '3.50.4') assert.deepEqual(theirs(BUG.slice(0, at)), [...right, [2, 2, 20]]);
});
