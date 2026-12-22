# tenor

You run the money at a made-up $1.2 billion bank. Get all six interest rate shocks inside the limit without giving up too much income, then print the memo you'd take to the committee. It runs in the browser and has no dependencies.

**[Open it](https://gavingimmestad.github.io/tenor/)**

![Six bars for six shocks to interest rates, two of them far past the limit](still.webp)

## The problem

The bank has lent for up to thirty years with money that could leave tomorrow. If every rate rises two points, it loses 41% of its Tier 1 capital. Basel's line is 15%. There are four things you can do about it: swap fixed interest for floating, pick how long the swap lasts, sell Treasury bonds, and borrow for longer.

| Move | Worst shock to value | Which one | Income if rates fall two points | Inside both limits |
|---|---:|---|---:|---|
| Nothing | −41.3% | parallel up | −3.6% | no |
| Sell all $200m of its Treasury bonds | −31.2% | steepener | −11.5% | no |
| Swap $200m for five years | −30.6% | steepener | −9.5% | no |
| Swap $200m for ten years | −19.7% | parallel up | −9.6% | no |
| Borrow for ten years instead of two | −31.0% | parallel up | −3.6% | no |
| Swap $160m for ten years and borrow for ten | −13.7% | parallel up | −8.5% | yes |

Of the 2,013 plans the controls can make, 9 keep both limits, and every one of them borrows for ten years and swaps for ten. Swaps protect value and put income at risk. Borrowing for longer protects value and leaves income alone.

## How it's checked

- It's [bank-alm](https://github.com/gavingimmestad/bank-alm)'s engine, written again in JavaScript. Four plans go through both, and they agree to the cent.
- Every bond on the yield curve has to come out at exactly its price.
- The same code goes through [Silicon Valley Bank's accounts](https://gavingimmestad.github.io/work/svb/), and the Python version has to agree there too.
- The shocks are Basel's sizes for the dollar since January 2026. What the page says about plans is tested.

```bash
node --test test/tenor.test.mjs
```

## Files

| | |
|---|---|
| `engine.js` | the yield curve, the shocks, and what they do to value and income |
| `bank.js` | the balance sheet, the limits, and what a plan does to them |
| `memo.js` | the memo to the committee |
| `app.js` | the page |

The bank and its curve are made up. Swaps cost nothing to enter and need no collateral, bonds sell at what the curve says they're worth, and loans have no caps or floors.
