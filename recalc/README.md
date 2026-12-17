# recalc

A spreadsheet written from scratch: a formula language, 54 functions and an engine that only recalculates what an edit can reach.

**[Open it](https://gavingimmestad.github.io/recalc/)**

![A table of what each share is worth at different growth and discount rates](still.webp)

## From text to a number

Typing `=IF(A1>3,A1*2,0)` into a cell does this:

1. `tokenize` splits it into pieces: names, references, numbers, text and operators.
2. `compile` parses those with Excel's order of operations, which has some surprises: `-2^2` is 4 and `2^3^2` is 64.
3. Every piece of the parsed tree is a small function, so a formula is parsed once, when it's typed. Recalculating only calls it.
4. The references in it go into a graph of which cells read which.

`explain.js` walks the same tree to show a cell's working, piece by piece. The side of an `IF` that wasn't chosen is marked as not needed, because it never ran.

## Only what changed

An edit finds everything downstream of it, then works each of those cells out once, after everything it reads (Kahn, 1962). Cells that never come free are in a loop, so they say `#CYCLE!`, and they recover when the loop is broken. In Chrome on the laptop it was written on:

| | Cells worked out | Time |
|---|---:|---:|
| Open the mortgage | 2,166 | 5.57 ms |
| Change its interest rate | 1,804 | 0.95 ms |
| Open the valuation | 92 | 0.50 ms |
| Change its discount rate | 47 | 0.029 ms |
| Change the number of shares | 26 | 0.028 ms |
| Open the options sheet | 86 | 1.74 ms |
| Change one column's volatility | 9 | 0.025 ms |

## Is it right?

`test/excel.json` holds 1,200 formulas, most of them random, with Microsoft Excel's answers. This agrees on 1,189. Nine of the others use `RATE` where Excel gives up after 20 tries and this finds the rate, and the tests pay off a loan at each of those rates to prove it. The other two are numbers typed with more than 15 digits, which Excel cuts short.

All 2,700 cells of the example sheets match Excel too.

The tests also make 1,500 random edits, undos and redos, and after each one compare the sheet with a slow version that works every cell out from scratch. That has caught two real bugs, both with loops inside `IFERROR`.

```bash
node --test test/recalc.test.mjs
powershell -ExecutionPolicy Bypass -File tools/excel.ps1    # asks a local copy of Excel every formula again
```

## The functions

| | |
|---|---|
| Adding up | `SUM` `SUMIF` `SUMPRODUCT` `PRODUCT` `COUNT` `COUNTA` `COUNTIF` |
| Averages and spread | `AVERAGE` `MEDIAN` `MIN` `MAX` `STDEV` `VAR` `CORREL` `NORM.S.DIST` `NORMSDIST` |
| Money | `PMT` `IPMT` `PPMT` `PV` `FV` `NPER` `RATE` `NPV` `IRR` |
| Deciding | `IF` `IFERROR` `AND` `OR` `NOT` |
| Finding things | `VLOOKUP` `MATCH` `INDEX` |
| Maths | `ROUND` `ROUNDUP` `ROUNDDOWN` `INT` `MOD` `ABS` `POWER` `SQRT` `EXP` `LN` `LOG` `LOG10` `PI` |
| Text | `CONCAT` `LEFT` `RIGHT` `MID` `LEN` `UPPER` `LOWER` `TRIM` |

Each has an example on the Functions sheet, with data you can change.

## Files

| | |
|---|---|
| `formula.js` | the language: tokens, parser, values, errors and functions |
| `sheet.js` | the cells, the graph, recalculation, undo and redo |
| `explain.js` | a formula's working |
| `examples.js`, `guide.js` | the sheets that come with it, and an example of every function |
| `show.js` | number formats |
| `app.js`, `lab.js` | the page: the grid, keyboard, clipboard and working, and the timing table |

It leaves out dates, charts, array formulas, inserting rows and saving.
