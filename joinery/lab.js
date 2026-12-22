// One question, answered with and without the things that make it quick, and one that SQLite gets wrong.

export const RACE = `SELECT branches.city, count(*) AS deposits, sum(cash.amount) AS taken
FROM branches
JOIN cash ON cash.branch_id = branches.id
JOIN accounts ON accounts.id = cash.account_id
JOIN customers ON customers.id = accounts.customer_id
WHERE customers.kind = 'business' AND cash.amount > 0
GROUP BY branches.city
ORDER BY taken DESC`;

// Order 2 has no code, so it shouldn't match a coupon. SQLite 3.50.4 and 3.53.4 give it coupon 2, which has no code either.
export const BUG = `CREATE TABLE coupons (id INTEGER PRIMARY KEY, code TEXT, off INTEGER);
CREATE INDEX by_code ON coupons (code);
CREATE TABLE orders (id INTEGER PRIMARY KEY, code TEXT);
CREATE TABLE live (coupon_id INTEGER);

INSERT INTO coupons VALUES (1, 'SUMMER', 10), (2, NULL, 20);
INSERT INTO orders VALUES (1, 'SPRING'), (2, NULL);
INSERT INTO live VALUES (1), (2);

SELECT orders.id, coupons.id, coupons.off
FROM orders
LEFT JOIN coupons ON coupons.code = orders.code
  AND coupons.id IN (SELECT coupon_id FROM live)`;

// in the order of the rows on the page
export const WAYS = [{}, { indexes: false }, { reorder: false }, { indexes: false, hashes: false }, { indexes: false, hashes: false, reorder: false }];

/** The rows looked at, and the milliseconds from the quickest of a few goes. */
export function measure(db, options) {
  let best = { ms: Infinity };
  const until = performance.now() + 150;
  do {
    const [{ ms, looked }] = db.run(RACE, options);
    if (ms < best.ms) best = { ms, looked };
  } while (performance.now() < until);
  return best;
}

export function startRace(button, root, title, db) {
  const rows = [...root.querySelectorAll('tbody tr')];
  button.onclick = () => {
    button.disabled = true;
    title.textContent = 'On your machine';
    for (const row of rows) for (const td of row.querySelectorAll('td')) td.textContent = '…';
    const next = (i) => {
      if (i === WAYS.length) { button.disabled = false; return; }
      const { ms, looked } = measure(db, WAYS[i]);
      const [count, took] = rows[i].querySelectorAll('td');
      count.textContent = looked.toLocaleString('en-US');
      took.textContent = `${ms < 100 ? ms.toFixed(1) : Math.round(ms)} ms`;
      setTimeout(() => next(i + 1), 30); // let the row show
    };
    setTimeout(() => next(0), 30);
  };
}
