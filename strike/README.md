# strike

What an option is worth, and what happens to somebody who sells one. **[Open it](https://gavingimmestad.github.io/strike/)**

- **Price one:** the Black-Scholes price of a call or a put, its Greeks, and what it's worth across every price the stock could have.
- **Sell one:** 2,000 simulated lives of a seller who hedges never, once, monthly, weekly or daily. Hedging doesn't change the average. It narrows the spread. The slider lets the stock move more or less than you charged for.
- **Coin flips:** the same price from a binomial tree, which also knows what using the option early is worth.

## Is it right?

`tools/lab_check.py` asks options-pricer, my library in Python, about 200 random options, and the tests want the same prices, Greeks and trees. They also check the worked example in John Hull's textbook, that the seller's average equals the gap between two prices, and that what's left over shrinks the way Derman and Kamal worked out.

```bash
node --test test/strike.test.mjs
```

## What it leaves out

Dividends, trading costs, and the fact that real volatility isn't one number. It shows how the maths works. It isn't advice.

`engine.js` has the sums, and `app.js` is the page.
