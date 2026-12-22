# joinery

A SQL database written from scratch, holding a year of a made-up bank's books. Somebody in there is laundering money, and six questions will find them. It runs in the browser and has no dependencies.

**[Open it](https://gavingimmestad.github.io/joinery/)**

![A query that adds up what each shop took, with its answer below](still.webp)

## The case

| The question | What answers it |
|---|---|
| Which big cash deposit was never reported? | a `LEFT JOIN`, and looking for what isn't there |
| Which accounts keep paying in just under $10,000? | `GROUP BY` and `HAVING` |
| Who was on shift for all 60 of those deposits? | a join on the day and the branch |
| Where does the money end up? | `WITH RECURSIVE` |
| Who lives at that company's address? | two joins |
| How much got there? | one `SUM` |

Splitting cash to stay under the reporting line is called structuring, and passing it along until it's hard to follow is called layering. Banks look for both. An answer counts if the right values are in one column of it, however the query was written.

## From a question to its answer

1. `parse.js` turns the text into a tree. Every node remembers its place in the text, so a mistake can be underlined.
2. `expr.js` turns each expression into a function. Names and types are checked here, before any row is read.
3. `query.js` picks a plan. It guesses how many rows a condition keeps by trying it on 400 of them, then builds the cheapest order to join the tables from smaller sets of them, as IBM's System R did in 1979.
4. Rows go through the plan one at a time, and every step counts what it saw. That's what the page shows under each answer.

The tables and indexes are B+ trees that are never changed in place. A change copies the few pages above it and shares the rest, so undoing a transaction is only going back to the old tree.

## What the shortcuts save

The takings of every business, by town, from four tables. The answer is the same each time. On the laptop it was written on:

| What it can use | Rows looked at | Time |
|---|---:|---:|
| Everything | 7,631 | 0.5 ms |
| No indexes | 19,557 | 0.9 ms |
| The tables in the order they're written | 30,434 | 2.2 ms |
| No indexes or hash tables | 1,898,598 | 53.2 ms |
| None of the three | 11,509,434 | 349 ms |

## Is it right?

SQLite got the same questions: joins, subqueries, groups, windows and recursion, made up at random. After 400,000 of them, every answer matches. The tests ask 2,400 of them each time, make 1,600 random changes to both databases, and put 6,000 through a tree while checking that its old versions are still whole.

Getting there found three real bugs in this one, and [one in SQLite](https://gavingimmestad.github.io/joinery/#theirs). Then I broke the code on purpose in 48 places. The tests caught 44, and the other four can't change an answer.

```bash
node --test test/joinery.test.mjs    # compares with the SQLite inside Node, so it needs version 24
```

## Files

| | |
|---|---|
| `parse.js` | the language: tokens, parser and error messages |
| `expr.js`, `functions.js` | expressions, and every function |
| `query.js` | the planner, and running a plan |
| `tree.js` | the storage |
| `database.js` | tables, changes and transactions |
| `bank.js`, `case.js` | the made-up bank, and the six questions |
| `app.js`, `lab.js`, `tree-view.js`, `paint.js` | the page: the editor, the timing table, the index you can add to, and the colours |

It leaves out `RIGHT JOIN`, foreign keys, views, `RANGE` frames and saving to disk. SQLite has nothing to do with this.
