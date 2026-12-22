# payoff

What a loan really costs, and what paying a little extra is worth. **[Open it](https://gavingimmestad.github.io/payoff/)**

- Your payment, all the interest, the month it's gone, and what extra payments save in money and time.
- Five ways to pay early, with what each extra dollar saves.
- The rest of a house: tax, insurance, dues, and mortgage insurance until the law ends it.
- Every payment as a CSV.

## Is it right?

The tests compare payments and payoff dates with [recalc](../recalc/), whose loan formulas give Microsoft Excel's answers. Every schedule has to end at exactly zero and add up to the cent.

```bash
node --test test/payoff.test.mjs
```

It leaves out rates that change, fees and tax breaks. It's an estimate, not advice.

`loan.js` has the sums, and `app.js` is the page.
