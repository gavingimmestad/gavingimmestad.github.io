# covenant

A made-up company wants $6 million to buy its building and new machines. Decide if a bank should lend it, change the deal until it keeps all six rules, and print the credit memo. It runs in the browser and has no dependencies.

**[Open it](https://gavingimmestad.github.io/covenant/)**

![Three hundred runs of the loan, with the ones that failed in pink](still.webp)

## The answer

The company makes 1.29 times what it would owe, and the bank only asks for 1.25. It's still a no, because one ordinary bad year would leave it short.

| Deal | Room for sales to fall | Chance it fails, over its life | Lost if it does | Rate it needs | Rules kept |
|---|---:|---:|---:|---:|---:|
| As it asked: 7 years at 5.75% | 6.5% | 18% | 8% | 5.42% | 4 of 6 |
| The same, over 10 years | 10.2% | 12% | 21% | 5.57% | 6 of 6 |
| 10 years at 6.5% | just under 10% | 12% | 22% | 5.63% | 5 of 6 |
| 10 years, holding $1.9m of cash | 10.2% | 9% | 19% | 5.42% | 6 of 6 |

Time is what fixes it. Over nine years or fewer, no rate makes the whole $6 million work. Charging more doesn't make it safer either: the payments go up, and the loan breaks a rule again.

## How it works

- **Can it pay?** Sales, less materials, less the costs that don't move, less tax and upkeep, over everything it owes its lenders that year. Then the fall in sales that takes that to exactly one.
- **How likely is it to fail?** 20,000 lives of the loan, with sales swinging about 5% a year. It fails in the year it can't make a payment.
- **What should it cost?** The bank's own cost of money, its staff, the losses it expects, and a return on the capital Basel's formula says to hold.

## How it's checked

- The capital formula has to match all six examples Basel published.
- The simulation has to agree with the answer you can work out exactly for a one-year loan.
- Everything the page says about the deals is tested.

```bash
node --test test/covenant.test.mjs
```

## Files

| | |
|---|---|
| `engine.js` | the company, the bank's rules, the simulation and the price |
| `memo.js` | the credit memo |
| `app.js` | the page |

It leaves out recessions that hit every loan at once, the owner's guarantee, and meeting the people who run the place. The company and the bank's numbers are made up.
