# ballast

Seven ways to split money across 30 American industries, run through eighty years of real returns and then tested against luck.

**[Open it](https://gavingimmestad.github.io/ballast/)**

![A grid of thirty industries by eighty years, brighter where more of the money went](still.webp)

## The methods

Each month a method looks at the months before, picks its weights and trades to them. Nothing is ever bet against, and there's no borrowing.

| | |
|---|---|
| Equal weights | a thirtieth in each industry |
| Inverse volatility | less in whatever has swung about the most |
| Risk parity | every industry brings the same share of the risk, counting what moves together |
| Hierarchical risk parity | line up what moves together, then keep halving the line, with more for the calmer half (López de Prado, 2016) |
| Minimum variance | the calmest mix the past would have allowed |
| Maximum Sharpe | the best return for the risk, if the future were like the past (Markowitz, 1952) |
| Momentum | the six industries that grew the most over the last year |

Covariances come from the last ten years, pulled towards their average correlation by as much as Ledoit and Wolf (2004) work out is best. Hierarchical risk parity gets them as they come, as in the paper.

## What it found

July 1946 to October 2026, with 0.25% paid on everything bought or sold:

| | Return a year | Volatility | Sharpe ratio | Worst fall | Traded a year |
|---|---:|---:|---:|---:|---:|
| Equal weights | 11.4% | 15.7% | 0.53 | −53% | 0.3× |
| Inverse volatility | 11.4% | 15.0% | 0.54 | −52% | 0.3× |
| Risk parity | 11.5% | 14.8% | 0.55 | −50% | 0.3× |
| Hierarchical risk parity | 11.2% | 14.0% | 0.56 | −47% | 1.1× |
| Minimum variance | 9.9% | 11.8% | 0.54 | −40% | 0.7× |
| Maximum Sharpe | 10.8% | 18.5% | 0.44 | −62% | 2.4× |
| Momentum | 14.8% | 17.3% | 0.67 | −48% | 5.2× |

**Splitting evenly is hard to beat.** Four of the clever ways finish within 0.04 of its Sharpe ratio, and the textbook one comes last. DeMiguel, Garlappi and Uppal (2009) tried 14 methods and found none that reliably beat it either.

**Momentum's lead isn't luck in the order of the months.** Deal the same months out in a random order and the lead goes: in 1,000 shuffles, not one gave momentum as big a lead as it really had. The best managed 0.03 against a real 0.14.

**But it was one of many.** Counting every length of history, the noise turned down or not, and momentum holding three, six or ten, there are 48 versions here. If none were truly better than an even split, the best of them would still look this good about 1 time in 11 (White's reality check, 2000).

**And it faded.** Moskowitz and Grinblatt published momentum in industries in 1999. Its Sharpe ratio beat an even split's by 0.21 up to then, and by 0.01 since.

**The textbook loses because averages are so hard to learn.** In made-up markets the best possible portfolio is known. These are the true Sharpe ratios maximum Sharpe reaches, averaged over 40 markets. An even split gets 0.53 and the best there is gets 0.72:

| Years of returns seen | Going by the averages it saw | Told the true averages |
|---:|---:|---:|
| 3 | 0.52 | 0.67 |
| 5 | 0.54 | 0.68 |
| 10 | 0.58 | 0.70 |
| 20 | 0.61 | 0.71 |
| 40 | 0.65 | 0.72 |
| 80 | 0.68 | 0.72 |
| 160 | 0.69 | 0.72 |

## How it's checked

- `tools/ballast_check.py` works out the same weights with numpy and scipy, by other methods, on four sets of returns. The tests compare every number.
- backtest-lab, my Python backtester (private for now), has the same methods with different solvers. Given the same eighty years, every one comes to the same money to within a billionth.
- The tests rewrite the future and check that no earlier choice changes.
- Coin flips have to look like luck to the reality check, and a method that's truly better has to pass it.
- Every number the page quotes is compared with `results.js`, or worked out again.

```bash
node --test test/ballast.test.mjs
```

## The data

The returns are the 30 industry portfolios and the Treasury bill rate from [Kenneth French's data library](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html). He lets people publish statistics and charts made from them, but not the data itself, so it isn't here and never should be. `tools/ballast.mjs` works out the real history from a downloaded copy and writes only the results. What runs live in the browser is made-up markets, drawn with the real averages, volatilities and correlations.

## Files

| | |
|---|---|
| `engine.js` | the seven methods, running them month by month, and the made-up markets |
| `luck.js` | the reality check and the shuffles |
| `view.js` | the grid of holdings, and the chart of real leads beside shuffled ones |
| `app.js` | the page |
| `market.js`, `results.js` | written by `tools/ballast.mjs`: the industries' statistics, and what every method did |

It leaves out taxes (momentum would owe plenty), betting against things, and how hard it was to buy a whole industry before there were funds for it. It's a study of methods, not advice.
