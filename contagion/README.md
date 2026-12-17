# contagion

Forty made-up banks that lend to each other. Knock one over and see who goes with it, why, and what would have stopped it.

**[Open it](https://gavingimmestad.github.io/contagion/)**

![Forty banks drawn as circles joined by their loans, all of them red](still.webp)

## The model

Each bank has cash, loans to the public and loans to other banks. It owes its depositors and other banks, and what's left over is its capital. Six big banks lend to each other, and 34 small ones deal mostly with them, which is how Craig and von Peter (2014) found real interbank markets are built.

Knock a bank over and it loses 40% of its loans. A bank that has lost more than its capital has failed. Then:

1. **It can't pay everyone back.** Depositors come first, and other banks share what remains. What a bank can pay depends on what it is paid, so all forty are solved together, for the largest payments that are consistent with each other (Eisenberg and Noe, 2001).
2. **Failing costs money.** 10% of what it has left goes on winding it up (Rogers and Veraart, 2013). James (1991) measured about that much in real failures.
3. **Its loans are dumped.** The price of everybody's loans falls to `exp(−effect × share of all loans sold)` (Cifuentes, Ferrucci and Shin, 2005), which can sink a bank that never lent to it.

If that finishes off anyone new, it all happens again.

## What it found

These are averages over 100 banking systems, with capital at 7% of assets, 20% of assets lent to other banks, and a fire sale effect of 10%.

**It's nearly all or nothing.** Knocking over each big bank in every system gives 600 crises:

| Other banks that follow | Crises |
|---:|---:|
| 0 to 4 | 40 |
| 5 to 9 | 145 |
| 10 to 14 | 65 |
| 15 to 38 | 7 |
| all 39 | 343 |

**How big the biggest loans are matters more than how much capital there is.** The share of the other banks that follow:

| | One big bank fails | Two at once | Three at once | Lending left |
|---|---:|---:|---:|---:|
| Nothing changes | 66% | 100% | 100% | 100% |
| A point more capital for every bank | 44% | 98% | 100% | 100% |
| The same money, big six only | 47% | 98% | 100% | 100% |
| The same money, small banks only | 49% | 98% | 100% | 100% |
| Loans capped at half of capital | 0% | 89% | 100% | 65% |
| The same cut in lending, spread evenly | 27% | 95% | 100% | 65% |
| Loans capped at a quarter of capital | 0% | 0.5% | 84% | 41% |
| No fire sales | 32% | 89% | 99% | 100% |
| Failing costs nothing extra | 38% | 98% | 100% | 100% |

A cap at half of capital stops any single failure, but a bank can lose that much to each of two others. A cap at a quarter, where Basel's large exposures limit sits, holds for two as well. It costs more than half of the lending between banks.

## How it's checked

- The tests solve 30 systems by a second, slower method and compare every payment.
- With failure costs and fire sales switched off, the losses have to add up to exactly the first one.
- Balance sheets have to balance after every remedy, and what the page says about remedies is tested.
- The same seed has to give the same banks everywhere. It once didn't: shuffling by sorting with a random comparison gives different answers in different browsers.

```bash
node --test test/contagion.test.mjs
```

## Files

| | |
|---|---|
| `model.js` | the banks, the clearing and the rounds |
| `remedies.js` | the eight ways to stop a crisis |
| `study.js` | the two sections that run 100 systems on the reader's machine, a few milliseconds at a time |
| `view.js` | the network |
| `app.js` | the page: controls, what sank each bank, and the map of capital against lending |

It leaves out central banks, bailouts, deposit insurance, panicking depositors and everything that takes time. It's a model of who owes whom, not a forecast, and any likeness to a real bank's name is a coincidence.
