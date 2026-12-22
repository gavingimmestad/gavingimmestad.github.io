# matchbook

A stock exchange's matching engine, with simulated traders to trade against. It runs in the browser and has no dependencies.

**[Open it](https://gavingimmestad.github.io/matchbook/)**

![Shares waiting at each price over time, pink for sellers and blue for buyers, with every trade as a circle](still.webp)

## The order book

An exchange keeps a queue of orders at every price. A new order trades with the best price first, then with whoever has waited longest at that price. `engine.js` does that without allocating any memory:

- An order is a slot in a few typed arrays, linked to the orders before and after it at its price.
- A new order joins the end of a queue, and a cancel unlinks one slot. Neither looks at any other order.
- Slots are reused, so an order's id is `generation × 2²² + slot`. A late cancel for an order that has already traded finds a newer generation there and does nothing.
- The best bid and ask are remembered. When the last order at the best price goes, the book walks over the empty prices to the next one. Nothing else ever searches.

In Chrome on the laptop it was written on, two million orders (45% new, 45% cancels, 10% that trade) go through at 17.2 million a second. This is how long a new order or a cancel takes as the book fills up, against the obvious design:

| Orders waiting | This engine | One sorted list a side |
|---:|---:|---:|
| 100 | 45 ns | 140 ns |
| 1,000 | 39 ns | 195 ns |
| 10,000 | 42 ns | 450 ns |
| 100,000 | 56 ns | 4,255 ns |

## The market around it

| Who | How often | What they do |
|---|---|---|
| Noise traders | 60 orders and 9 trades a second | leave orders near the price and lose patience, or buy and sell at random |
| Informed traders | 8 looks a second | know what the stock is worth, and take any price that's wrong by more than 1.5¢ |
| The market maker | 5 new sets of quotes a second | quotes four prices a side, leans away from the shares it already holds, and backs off when trading turns one-sided |
| You | | buy, sell, leave orders, or break some news |

What the stock is worth wanders on its own and jumps when news breaks. Every random number comes from one seed, so the same market can be run twice with one thing changed.

## What it found

**News is what hurts a market maker.** What it makes in the five seconds after news breaks, over 1,000 markets each:

| News | Market maker makes | Loses money in |
|---:|---:|---:|
| none | $3.32 | 33% of runs |
| 5¢ | $2.69 | 33% of runs |
| 10¢ | −$0.67 | 44% of runs |
| 20¢ | −$14 | 69% of runs |
| 40¢ | −$53 | 83% of runs |
| 80¢ | −$183 | 91% of runs |

**Informed traders make trading dearer, and the price right.** Averages over a minute, 100 markets each:

| Looks a second | Spread | Price is off by |
|---:|---:|---:|
| 0 | 1.64¢ | 33.8¢ |
| 1 | 1.97¢ | 9.9¢ |
| 2 | 2.10¢ | 5.0¢ |
| 4 | 2.26¢ | 3.3¢ |
| 8 | 2.42¢ | 2.5¢ |
| 16 | 2.59¢ | 2.0¢ |
| 32 | 2.74¢ | 1.7¢ |

**Big orders cost less in pieces, but luck matters more.** Buying 2,000 shares, about a third of everything on offer. Each market was run twice from the same seed, with and without the buyer, so the difference is exactly what the buying did:

| Pieces, one a second | Your own buying adds, a share | Luck moves it, either way |
|---:|---:|---:|
| all at once | 10.4¢ | none |
| 2 | 8.2¢ | 2.1¢ |
| 5 | 4.8¢ | 4.9¢ |
| 10 | 3.1¢ | 7.5¢ |
| 30 | 1.8¢ | 12.4¢ |
| 60 | 1.5¢ | 17.2¢ |

## How it's checked

- 30,000 random orders go to this book and to a slow one that re-sorts a plain list for every trade. Every trade has to match, and so do the shares left at every price.
- Shares and cash always add up to zero across everyone in the market.
- The tests run some of the experiments again, and fail if the code has moved on and the saved answers haven't.

```bash
node --test test/matchbook.test.mjs
node tools/market.mjs                  # runs every experiment again and rewrites results.js, about a minute
```

## Files

| | |
|---|---|
| `engine.js` | the order book |
| `market.js` | the traders |
| `view.js` | the heat map |
| `steps.js` | one trade, a step at a time |
| `experiments.js`, `results.js` | the experiments, and the answers the page draws |
| `bench.js` | the speed test, and the sorted list it's compared with |
| `slow.js` | a slow, obvious book that the tests and the [proof page](https://gavingimmestad.github.io/work/proof/) check this one against |
| `app.js`, `lab.js` | the page: the live market, and the sections under it |

It leaves out opening auctions, hidden orders, fees, risk checks and networks.
