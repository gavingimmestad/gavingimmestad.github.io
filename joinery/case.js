// The case: six questions, each answered by one query. An answer is right if one column of the result
// holds exactly the values that one of the first `key` columns of the solution does.

const SUSPECTS = `  SELECT account_id
  FROM cash
  WHERE amount BETWEEN 9000 AND 9999
  GROUP BY account_id
  HAVING count(*) >= 5`;

export const QUESTIONS = [
  {
    title: 'The one that slipped through',
    ask: "Banks in the US have to report every cash deposit over $10,000. One is missing from this bank's reports. Which account did it go into?",
    hint: 'A LEFT JOIN from cash to reports keeps the deposits that have no report, with NULL where the report would be.',
    key: 1,
    sql: `SELECT cash.account_id, cash.day, cash.amount
FROM cash
LEFT JOIN reports ON reports.cash_id = cash.id
WHERE cash.amount > 10000 AND reports.id IS NULL`,
    found: 'Account 1687 took $10,150 on 24 June. A little over the line, and nobody wrote it down.',
  },
  {
    title: 'Just under the line',
    ask: "Splitting up cash to stay under $10,000 is called structuring, and it's a crime in itself. Which accounts took five or more cash deposits of $9,000 to $9,999?",
    hint: "GROUP BY account_id puts each account's deposits together. WHERE picks the deposits, and HAVING picks the groups.",
    key: 1,
    sql: `SELECT account_id, count(*) AS deposits, sum(amount) AS total
FROM cash
WHERE amount BETWEEN 9000 AND 9999
GROUP BY account_id
HAVING count(*) >= 5
ORDER BY deposits DESC`,
    found: 'Nine accounts, all opened within days of each other. No other account did it more than twice.',
  },
  {
    title: 'Who was there?',
    ask: 'Counting the one that slipped through, those nine accounts took 60 big deposits, spread over eight branches. Who was on shift, at the right branch on the right day, for all of them?',
    hint: 'Join cash to shifts on both the day and the branch, then count the deposits each person was there for.',
    key: 2,
    sql: `WITH suspects AS (
${SUSPECTS}
)
SELECT staff.id, staff.name, staff.role, count(*) AS present
FROM cash
JOIN shifts ON shifts.day = cash.day AND shifts.branch_id = cash.branch_id
JOIN staff ON staff.id = shifts.staff_id
WHERE cash.amount >= 9000
  AND cash.account_id IN (SELECT account_id FROM suspects)
GROUP BY staff.id
HAVING count(*) = 60`,
    found: 'Marigold Larder, a relief teller who covers at every branch. The next person was there for 10 of the 60.',
  },
  {
    title: 'Follow the money',
    ask: "The cash didn't stay put. Follow every transfer of $5,000 or more out of the nine accounts, then out of wherever it went, until it stops. Which account does it stop in?",
    hint: 'WITH RECURSIVE starts from the nine accounts and keeps adding the accounts they sent money to. The last stop is the one that never sends $5,000 on.',
    key: 1,
    sql: `WITH RECURSIVE trail (account_id) AS (
${SUSPECTS}
  UNION
  SELECT transfers.to_id
  FROM trail
  JOIN transfers ON transfers.from_id = trail.account_id
  WHERE transfers.amount >= 5000
)
SELECT account_id
FROM trail
WHERE NOT EXISTS (
  SELECT 1 FROM transfers
  WHERE from_id = trail.account_id AND amount >= 5000
)`,
    found: "Account 1694. Nine accounts fed four, four fed two, and two fed one. It's called layering, and it's meant to lose you.",
  },
  {
    title: 'A familiar address',
    ask: "Account 1694 belongs to a company. Which member of staff lives at the company's address?",
    hint: 'Go from accounts to customers by customer_id, then from customers to staff by address.',
    key: 2,
    sql: `SELECT staff.id, staff.name, customers.name AS company, customers.address
FROM accounts
JOIN customers ON customers.id = accounts.customer_id
JOIN staff ON staff.address = customers.address
WHERE accounts.id = 1694`,
    found: 'Marigold Larder again. Checking company addresses against staff addresses is something real auditors do.',
  },
  {
    title: 'How much?',
    ask: 'Last one. How much money reached that account in all?',
    hint: 'One SUM over transfers is enough.',
    key: 1,
    sql: `SELECT sum(amount) AS total
FROM transfers
WHERE to_id = 1694`,
    found: '$496,850, in 13 transfers from April to December. Case closed.',
  },
];

const column = (rows, i) => new Set(rows.map((row) => row[i]));
const same = (a, b) => a.size === b.size && [...a].every((v) => b.has(v));

/** 'right', 'nearly' if the answer is in there with other things, or 'no'. */
export function check({ key }, solution, result) {
  if (!result.rows?.length) return 'no';
  const wanted = Array.from({ length: key }, (_, i) => column(solution.rows, i));
  const given = result.columns.map((_, i) => column(result.rows, i));
  if (given.some((g) => wanted.some((w) => same(g, w)))) return 'right';
  return given.some((g) => wanted.some((w) => [...w].every((v) => g.has(v)))) ? 'nearly' : 'no';
}
