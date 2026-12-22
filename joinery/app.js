import { SCHEMA, tables } from './bank.js';
import { QUESTIONS, check } from './case.js';
import { Database } from './database.js';
import { AGGREGATES, FUNCTIONS, WINDOWS, textOf } from './functions.js';
import { BUG, RACE, startRace } from './lab.js';
import { paintSql } from './paint.js';
import { startTree } from './tree-view.js';

const $ = (id) => document.getElementById(id);
const whole = (n) => n.toLocaleString('en-US');
const plural = (n, word) => `${whole(n)} ${word}${n === 1 ? '' : 's'}`;
function make(tag, className = '', text = '') {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  if (tag === 'button') e.type = 'button';
  return e;
}

const db = new Database(tables());
const untouched = new Database([...db.tables.values()]); // the bank as it came, whatever happens to the other one
const use = { indexes: true, hashes: true, reorder: true };
const past = []; // the tables before each change, for Undo

const EXAMPLES = {
  'The busiest shops': `SELECT customers.name, customers.city, count(*) AS deposits, sum(cash.amount) AS taken
FROM customers
JOIN accounts ON accounts.customer_id = customers.id
JOIN cash ON cash.account_id = accounts.id
WHERE customers.kind = 'business' AND cash.amount > 0
GROUP BY customers.id
ORDER BY taken DESC
LIMIT 10`,
  'One account, with a running total': `SELECT day, amount,
  sum(amount) OVER (ORDER BY day, id) AS so_far,
  round(avg(amount) OVER (ORDER BY day, id ROWS BETWEEN 3 PRECEDING AND CURRENT ROW)) AS last_four
FROM cash
WHERE account_id = 8`,
  'The best paid in each town': `WITH ranked AS (
  SELECT city, name, job, income,
    rank() OVER (PARTITION BY city ORDER BY income DESC) AS place
  FROM customers
  WHERE kind = 'person'
)
SELECT city, place, name, job, income
FROM ranked
WHERE place <= 3
ORDER BY city, place`,
  'The year, month by month': `SELECT strftime('%Y-%m', day) AS month,
  count(*) AS transfers,
  sum(amount) AS moved,
  sum(CASE WHEN amount >= 5000 THEN 1 ELSE 0 END) AS large
FROM transfers
GROUP BY month
ORDER BY month`,
  'Who has no savings?': `SELECT job, count(*) AS people, round(avg(income)) AS income
FROM customers
WHERE kind = 'person' AND NOT EXISTS (
  SELECT 1 FROM accounts
  WHERE accounts.customer_id = customers.id AND accounts.kind = 'savings'
)
GROUP BY job
ORDER BY people DESC`,
  'Pay above the average for the job': `SELECT name, job, income,
  income - (SELECT round(avg(income)) FROM customers AS others WHERE others.job = customers.job) AS above
FROM customers
WHERE job IS NOT NULL
ORDER BY above DESC
LIMIT 10`,
  'Make a question quicker with an index': `CREATE INDEX IF NOT EXISTS cash_by_amount ON cash (amount);

SELECT day, account_id, amount
FROM cash
WHERE amount BETWEEN 9900 AND 9999
ORDER BY amount DESC`,
  'Change something, then change your mind': `BEGIN;
UPDATE customers SET income = income * 2 WHERE job = 'nurse';
SELECT job, round(avg(income)) AS income FROM customers GROUP BY job ORDER BY income DESC;
ROLLBACK;`,
  'FizzBuzz, with no tables at all': `WITH RECURSIVE n (i) AS (
  SELECT 1
  UNION ALL
  SELECT i + 1 FROM n WHERE i < 30
)
SELECT i, CASE WHEN i % 15 = 0 THEN 'FizzBuzz' WHEN i % 3 = 0 THEN 'Fizz' WHEN i % 5 = 0 THEN 'Buzz' ELSE '' || i END AS said
FROM n`,
};

// ---- running what's in the box
const SHOWN = 200;
const box = $('sql');
const write = (sql) => { box.value = sql; paintSql($('paint'), sql); };

function listRows({ columns, rows }) {
  const table = make('table');
  const head = table.createTHead().insertRow();
  for (const c of columns) { const th = make('th', c.type === 'text' ? '' : 'num', c.name); th.scope = 'col'; head.append(th); }
  const body = table.createTBody();
  for (const row of rows.slice(0, SHOWN)) {
    const tr = body.insertRow();
    columns.forEach(({ type }, i) => {
      const v = row[i];
      if (v === null) tr.append(make('td', 'none', 'NULL'));
      else tr.append(make('td', type === 'text' ? '' : 'num', type === 'real' ? textOf(Number(v.toFixed(4)), 'real').replace(/\.0$/, '') : String(v)));
    });
  }
  return table;
}

function listSteps(steps, body, depth = 0) {
  const line = (say, note, numbers) => {
    const tr = body.insertRow();
    const th = make('th', '', say);
    th.scope = 'row';
    th.style.setProperty('--depth', depth);
    if (note) th.append(make('small', '', note));
    tr.append(th, ...numbers.map((n) => make('td', '', n === undefined ? '' : whole(Math.round(n)))));
  };
  const blank = [undefined, undefined, undefined];
  for (const s of steps) {
    for (const q of s.subs ?? []) {
      line(s.say, q.runs ? `ran ${plural(q.runs, 'time')}${q.saved ? `, and had the answer ready ${plural(q.saved, 'time')}` : ''}` : 'never needed', blank);
      listSteps(q.steps, body, depth + 1);
    }
    if (s.subs) continue;
    line(s.say, s.note, s.half ? blank : [s.looked === undefined ? undefined : s.looked + (s.built ?? 0), s.guess, s.out]);
    if (s.steps) listSteps(s.steps, body, depth + 1);
  }
}

function run() {
  const before = db.tables;
  let results;
  let error;
  try { results = db.run(box.value, use); } catch (e) { error = e; results = e.done ?? []; }
  if (db.tables !== before) { past.push(before); $('undo').disabled = false; listTables(); }
  paintSql($('paint'), box.value, error);

  const answer = results.findLast((r) => r.rows);
  const total = (key) => results.reduce((sum, r) => sum + r[key], 0);
  const said = results.map((r) => r.say).filter(Boolean).join(' ');
  const rows = answer && `${plural(answer.rows.length, 'row')}${answer.rows.length > SHOWN ? `, the first ${SHOWN} shown` : ''}`;
  $('status').classList.toggle('bad', Boolean(error));
  $('status').textContent = error ? `${said} ${error.message}`.trim() : !results.length ? "There's nothing to run. Try SELECT * FROM cash."
    : [said, rows, `${total('ms').toFixed(1)} ms`, `looked at ${plural(total('looked'), 'row')}`].filter(Boolean).join(' · ');
  if (error && !answer) return; // what was there stays, so a slip doesn't clear the desk
  $('rows').replaceChildren(...(answer ? [listRows(answer)] : []));
  const body = $('plan').tBodies[0];
  body.replaceChildren();
  listSteps((answer ?? results.findLast((r) => r.steps))?.steps ?? [], body);
  if (answer && !error) judge(answer);
}

// ---- the case
let question = 0;
const solved = new Set();
const solutions = new Map();
function showQuestion() {
  const q = QUESTIONS[question];
  const done = solved.has(question);
  $('case-number').textContent = `Question ${question + 1} of ${QUESTIONS.length}`;
  $('case-title').textContent = q.title;
  $('case-ask').textContent = q.ask;
  $('case-found').textContent = done ? q.found : '';
  $('case-found').classList.toggle('done', done);
  $('onward').hidden = !done || question === QUESTIONS.length - 1;
  $('case-dots').replaceChildren(...QUESTIONS.map((other, i) => {
    const dot = make('button', solved.has(i) ? 'done' : '', i + 1);
    dot.setAttribute('aria-label', `Question ${i + 1}, ${other.title}${solved.has(i) ? ', solved' : ''}`);
    if (i === question) dot.setAttribute('aria-current', 'true');
    dot.onclick = () => { question = i; showQuestion(); $('case-dots').children[i].focus(); };
    return dot;
  }));
}
function judge(result) {
  if (solved.has(question)) return;
  if (!solutions.has(question)) solutions.set(question, untouched.run(QUESTIONS[question].sql)[0]);
  const verdict = check(QUESTIONS[question], solutions.get(question), result);
  if (verdict === 'right') { solved.add(question); showQuestion(); }
  // any big enough list has the answer in it somewhere, so only say so for a short one
  else $('case-found').textContent = verdict === 'nearly' && result.rows.length <= 100 ? 'The answer is in there, with other things. Can you narrow it down?' : '';
}
$('hint').onclick = () => { $('case-found').textContent = QUESTIONS[question].hint; };
$('solve').onclick = () => { write(QUESTIONS[question].sql); run(); };
$('onward').onclick = () => { question++; showQuestion(); box.focus(); };

// ---- the rest of the desk
function listTables() {
  $('tables').replaceChildren(...[...db.tables.values()].map((t) => {
    const b = make('button');
    b.title = SCHEMA[t.name]?.say ?? '';
    b.append(make('strong', '', t.name), make('span', '', plural(t.tree.size, 'row')), make('small', '', t.columns.map((c) => c.name).join(', ')));
    b.onclick = () => { write(`SELECT *\nFROM ${t.name}\nLIMIT 50`); run(); };
    return b;
  }));
}
box.addEventListener('input', () => paintSql($('paint'), box.value));
box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } });
$('run').onclick = run;
$('undo').onclick = () => {
  db.tables = past.pop();
  db.saved = null;
  $('undo').disabled = !past.length;
  listTables();
  $('status').textContent = 'Put the tables back as they were before that.';
};
$('examples').append(...Object.keys(EXAMPLES).map((name) => new Option(name, name)));
$('examples').onchange = (e) => { if (e.target.value) { write(EXAMPLES[e.target.value]); run(); } e.target.value = ''; };
for (const b of $('options').children) {
  b.onclick = () => { use[b.dataset.use] = !use[b.dataset.use]; b.setAttribute('aria-pressed', use[b.dataset.use]); run(); };
}

const fromBelow = (sql) => { write(sql); run(); $('program').querySelector('.desk').scrollIntoView(); };
const functions = Object.entries({ ...FUNCTIONS, ...AGGREGATES, ...WINDOWS }).filter(([name]) => name !== 'pow' && name !== 'ceiling'); // other names for the same thing
for (const group of new Set(functions.map(([, f]) => f.group))) {
  const div = make('div');
  div.append(make('h3', '', group), ...functions.filter(([, f]) => f.group === group).map(([name, f]) => {
    const b = make('button', 'chip', name);
    b.title = f.say;
    b.onclick = () => fromBelow(`-- ${f.say}\n${f.example}`);
    return b;
  }));
  $('functions').append(div);
}

$('open-race').onclick = () => fromBelow(RACE);
paintSql($('bug'), BUG);
$('open-bug').onclick = () => fromBelow(`DROP TABLE IF EXISTS coupons; DROP TABLE IF EXISTS orders; DROP TABLE IF EXISTS live;\n\n${BUG}`);
startRace($('time'), $('times'), $('times-title'), untouched);
startTree();
showQuestion();
listTables();
write(`-- The biggest days over the counter
SELECT cash.day, customers.name, branches.city, cash.amount
FROM cash
JOIN accounts ON accounts.id = cash.account_id
JOIN customers ON customers.id = accounts.customer_id
JOIN branches ON branches.id = cash.branch_id
ORDER BY cash.amount DESC, cash.id
LIMIT 8`);
run();
