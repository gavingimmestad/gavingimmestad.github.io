# gavingimmestad.github.io

The source of a personal site: thirteen programs to use right in the browser, from a stock exchange to a stock screener, bank stress tests and option pricing drawn from real tool output, a live deep zoom into the Mandelbrot set on your GPU, and a terminal fractal explorer.

**Live: https://gavingimmestad.github.io/**

The undersleep game that used to live here moved into the mandelbrot explorer, where it has its own spot on the menu.

## The programs

Each has its own page, its own tests and no dependencies, and its preview on the front page runs on the same engine. The folder names link to how each one works and what it found.

| [matchbook](matchbook/) | [sieve](sieve/) | [chain](chain/) | [contagion](contagion/) |
|---|---|---|---|
| [![A heat map of orders waiting on a simulated stock exchange](matchbook/still.webp)](https://gavingimmestad.github.io/matchbook/) | [![Companies as dots, and the ones left after each rule](sieve/still.webp)](https://gavingimmestad.github.io/sieve/) | [![A company with its suppliers on the left and its customers on the right](chain/still.webp)](https://gavingimmestad.github.io/chain/) | [![Forty banks joined by their loans](contagion/still.webp)](https://gavingimmestad.github.io/contagion/) |

| [strike](strike/) | [tenor](tenor/) | [covenant](covenant/) | [payoff](payoff/) |
|---|---|---|---|
| [![What an option is worth at every price of the stock](strike/still.webp)](https://gavingimmestad.github.io/strike/) | [![Six shocks to a bank, and the limit](tenor/still.webp)](https://gavingimmestad.github.io/tenor/) | [![Three hundred runs of a loan, with the ones that failed in pink](covenant/still.webp)](https://gavingimmestad.github.io/covenant/) | [![A mortgage falling to nothing, with and without extra payments](payoff/still.webp)](https://gavingimmestad.github.io/payoff/) |

| [ballast](ballast/) | [recalc](recalc/) | [joinery](joinery/) | [darts](darts/) |
|---|---|---|---|
| [![A grid of what a portfolio held, year by year](ballast/still.webp)](https://gavingimmestad.github.io/ballast/) | [![A spreadsheet of what a company is worth](recalc/still.webp)](https://gavingimmestad.github.io/recalc/) | [![A query that adds up what each shop took, with its answer below](joinery/still.webp)](https://gavingimmestad.github.io/joinery/) | [![Darts inside and outside a quarter circle](darts/still.webp)](https://gavingimmestad.github.io/darts/) |

| [lookout](lookout/) |
|---|
| [![A link that says paypal.com, and where it really goes](lookout/still.webp)](https://gavingimmestad.github.io/lookout/) |

- **matchbook** is a stock exchange's matching engine: a price-time priority order book in typed arrays, with noise traders, informed traders and a market maker to trade against. Under the live market, its page follows one trade step by step, and has three experiments on what trading really costs. It gets through 17 million orders a second in a browser on a laptop, and a button times it on yours. The tests send 30,000 random orders to it and to a slow, obvious book, and every trade has to match.
- **sieve** is a stock screener built on what US companies file with the SEC. Sort 2,259 of them by your own rules, see warnings about the ones running out of cash or printing shares, paste in your own prices, and work out how much growth a price is counting on. It says what the evidence for rules like these is, which isn't much. The tests compare 80 real companies with pandas.
- **chain** shows who supplies whom. Every link is a phrase a company wrote in its yearly report, such as "sales to Boeing", found with the SEC's full-text search, and each leads to the report. It also follows who'd be hit if one stopped, counts which products everybody uses, and shows what two companies share.
- **contagion** is forty made-up banks that lend to each other. Knock one over and it works out who can still pay whom (Eisenberg and Noe's clearing model, with failure costs and fire sales), round by round, and what sank each one. Then it tries eight ways to stop it on a hundred banking systems. The tests solve 30 systems a second way and compare every payment.
- **strike** prices an option, then lets you sell one and hedge it never, weekly or daily through 2,000 simulated lives. The tests match 200 random options with options-pricer, and the spread with what theory says it should be.
- **tenor** gives you a made-up $1.2 billion bank that loses 41% of its capital if rates rise two points. Swap, sell and borrow until all six of Basel's shocks fit inside the limits, then print the memo for the committee. Of the 2,013 plans the controls can make, 9 work. The tests run four of them through bank-alm in Python and compare to the cent.
- **covenant** is a $6 million loan to decide. It works out what the borrower can pay, how far its sales can fall, how often it fails in 20,000 simulated lives, and what rate covers the risk, then prints the credit memo. The tests check its capital formula against the examples Basel published.
- **payoff** works out what a loan really costs and what paying extra is worth, with the tax and insurance on a house and every payment as a CSV. The tests compare it with recalc's Excel-tested formulas.
- **ballast** splits money across 30 US industries in seven ways, from an even split to risk parity, hierarchical risk parity, Markowitz's maximum Sharpe and momentum, and runs each through eighty years of real returns. Then it asks whether the winner was lucky: by shuffling history a thousand times, by counting every version tried (White's reality check), and by looking at what happened after the idea was published. The tests compare every method with scipy.
- **recalc** is a spreadsheet: a parser, 54 functions and a dependency graph that recalculates only what an edit can reach. Pick a cell and it shows its working, piece by piece. `test/excel.json` holds 1,200 formulas, most of them random, with Microsoft Excel's answers. It agrees on 1,189; the rest are `RATE` calls Excel gives up on and numbers typed with more than 15 digits.
- **joinery** is a SQL database with a year of a made-up bank's books in it, and somebody in there is laundering money. Six queries find them, and every answer shows the steps it took. It got 400,000 random queries the way SQLite does, and turned up a bug in SQLite on the way.
- **darts** finds π by throwing darts, then in six better ways, and counts how often each one's 95% range is right. The tests give it the same random numbers as [monte-carlo-sim](https://github.com/gavingimmestad/monte-carlo-sim) in Python and want the same answers.
- **lookout** is three checks for before you click, post or paste: where a link really goes, what a photo says about you (with a clean copy to save), and which passwords are in a text. The page's own rules forbid it to connect to anything. It goes by the same rules as [opsec](https://github.com/gavingimmestad/opsec), a command-line tool in Python, and the tests compare 94 answers, down to the last byte of each cleaned photo.

[The notes](https://gavingimmestad.github.io/notes/) tell eleven real bugs from these projects: what went wrong, and what finds them now.

## What else is on the page

- **A live deep zoom.** The background dives on its own through nine famous places (Seahorse Valley, a double spiral, the Feigenbaum point, a mini Mandelbrot, the Burning Ship, small copies of the Celtic and the Perpendicular Ship, and more), with the 15 colour schemes from the terminal explorer. It never slows down or waits at the bottom. Four of the dives are to points that look alike at every depth, and those run for 17 minutes, to 10<sup>280</sup>×.
- **Explore mode.** Drag to move, scroll or pinch to zoom, double-click to dive, `space` for the autopilot, `a` for ASCII or the smooth picture, `p` for the next palette, `f` for the next formula (Mandelbrot, Burning Ship, Celtic, Buffalo, Perpendicular Ship, Tricorn), `r` to reset, `Esc` to leave. The Mandelbrot goes to 10<sup>280</sup>× here too, and the other formulas to 10<sup>26</sup>×. The address bar keeps a `#view=` link to wherever you are, so a view can be shared.
- **ASCII mode, the default.** The same view drawn as coloured characters, ranked like the terminal explorer ranks them; `a` switches to the smooth picture and back. The GPU does all of it, the ranking and the characters too, so the page never waits for anything to come back.
- **A terminal window** playing frames recorded from the real program, including a dive 10<sup>28</sup>× deep and the 3D Mandelbulb.
- **undersleep's preview**, which only plays when asked, because it flashes.
- **Stress-testing a bank.** Interactive charts of real output from [bank-alm](https://github.com/gavingimmestad/bank-alm) and [credit-risk](https://github.com/gavingimmestad/credit-risk): pick one of the six Basel rate shocks to see the curve move and what each does to equity value, or slide how much sectors move together to see the loss tail against the Basel formula's. Every chart has a table of its numbers, and the tooltips work from the keyboard.
- **redscan's audit of its demo lab.** The real output of a scan: the risk score, the ATT&CK tactics its findings open, the TLS grade, and the fix-first plan as the risk score falling fix by fix, with the [full report](redscan-report.html) it wrote.
- **Markets.** options-pricer's volatility smiles, with a slider for Heston's stock-volatility correlation against Merton's jumps and Black-Scholes' flat line; and backtest-lab's five strategies on its synthetic sample prices against buy and hold.

## How the deep zoom works

Plain float32 maths on a GPU turns to mush near 10<sup>5</sup>×. Instead, the page computes one *reference orbit* at the centre of the view in JavaScript BigInts and uploads it as a texture. Each pixel then iterates only its tiny difference from that orbit, in float32 (perturbation theory):

```
d(n+1) = 2·Z(n)·d(n) + d(n)² + dc
```

When the full value `Z + d` gets smaller than `d`, or the reference runs out, the pixel carries on from `d = Z + d` at the start of the orbit (rebasing). That replaces the usual glitch detection, and it lets the reference escape early. The Burning Ship and its relatives fold `z²` with `abs()`: `|xy|`, `|x² − y²|` or `x|y|`. Each fold is perturbed exactly with `diffabs(c, d) = |c + d| − |c|`, worked out without cancellation. For `|x² − y²|` the orbit texture carries `x² − y²` as a third channel, computed in doubles, because float32 copies of `x` and `y` would lose it exactly where the fold needs it. Filaments thinner than a pixel stay visible on the Mandelbrot thanks to a distance estimate from the derivative `dz/dc`.

Most of those steps are never taken one by one. While `d` is small, a whole stretch of the orbit comes to a single formula, `d → A·d + C·d² + B·dc`. The page works out `A`, `B` and `C` for stretches of 4, 8, 16 and more steps, and each pixel takes the longest jump its `d` allows (bilinear approximation, with the square kept). Points inside the set stop early as well: once the steps have squeezed everything around a point together, it's falling into a cycle and will never escape. And each formula has its own shader, so no pixel has to ask at every step which one it's on.

Even so, a deep picture takes longer than a frame. So the smooth look draws each one a slice a frame, for where the view will be by the time it's done, and until then it shows the last one, moved and scaled to fit. The motion keeps the screen's pace while the resolution follows the GPU's, and a view that stops moving gets one more picture at full resolution.

The centre is a pair of 1,100-bit BigInts, like the terminal explorer's: doubles carry about 16 digits, and would stop the zoom near 10<sup>13</sup>×. Everything else is a difference from that centre, which a double holds down to about 10<sup>-308</sup>, and that is what sets the limit now.

Float32 gives out much sooner, near 10<sup>-38</sup>, and squaring gets there in half the way. So once a Mandelbrot pixel is narrower than 10<sup>-18</sup>, a second shader takes over the start of each point. It keeps `d` as a float and a separate exponent, and moves only by jumps, from a table whose numbers carry exponents too. When `d` has grown enough for plain float32, the usual loop carries on, and it hands back whenever a point returns that close to 0. The folded formulas have no jumps, so they stop at 10<sup>26</sup>×.

`js/math.js` holds all of the maths with no DOM, and the tests check it against plain iteration. That includes float32 copies of the shader's loops, jumps and all, at zooms up to 10<sup>12</sup>×. The jumps for deeper views are checked in doubles, down to 10<sup>280</sup>×, against points followed in BigInts.

## Run it

It's a static site with no build step and no dependencies:

```bash
python -m http.server 8000    # then open http://localhost:8000
npm test                      # node --test
```

`tools/capture.mjs` re-records the terminal frames from a local copy of the mandelbrot explorer: `node tools/capture.mjs ../mandelbrot`.

`tools/redscan_data.py` rewrites `redscan.json` from a `redscan --json` scan of its demo lab; its docstring has the commands.

`tools/markets.py` rewrites `markets.json` from local copies of options-pricer and backtest-lab: `pip install -e ../options-pricer -e ../backtest-lab`, then `python tools/markets.py`.

`tools/news.py` rewrites `news.json`, the dates in the release calendar, from the agencies' own pages: `pip install pypdfium2`, then `python tools/news.py`. It needs running every autumn, once the next year's dates are out, or when an agency moves one.

`tools/market.mjs` runs every matchbook experiment again and rewrites `matchbook/results.js`, which takes about a minute: `node tools/market.mjs`.

`tools/ballast.mjs` runs ballast's eighty years again from Kenneth French's data and rewrites `ballast/market.js` and `ballast/results.js`, which takes two or three minutes; its first lines say what to download. The data itself can't be shared, so it stays out of this repository. `tools/ballast_check.py` rewrites scipy's answers in `test/ballast.json`.

`tools/excel.ps1` asks a local copy of Excel every formula in `test/excel.json` again and rewrites its answers: `powershell -ExecutionPolicy Bypass -File tools/excel.ps1`.

`tools/tenor_check.py` rewrites `test/tenor.json`, bank-alm's own answers for tenor; its first lines say what it needs.

`tools/lookout_rules.py` copies opsec's rules into `lookout/rules.js` and its answers into `test/lookout.json`: `pip install -e ../opsec pillow`, then `python tools/lookout_rules.py`.

`tools/filings.py` gets every US company's yearly numbers from the SEC, `tools/sieve.py` turns them into `sieve/companies.json` and pandas' answers for the tests, and `tools/links.py` finds the links in `chain/links.json`. Each one's first lines say how to run it.

`tools/lab_check.py` rewrites `test/strike.json` and `test/darts.json`, the answers of options-pricer and monte-carlo-sim: `pip install -e ../options-pricer`, then `python tools/lab_check.py ../monte-carlo-sim`.

`tools/finance.py` rewrites `finance.json` from local copies of the two banking tools: `pip install -e ../bank-alm -e ../credit-risk`, then `python tools/finance.py`.

## Layout

| Path | |
|---|---|
| `index.html`, `site.css` | the front page |
| `matchbook/`, `sieve/`, `chain/`, `contagion/`, `strike/`, `tenor/`, `covenant/`, `payoff/`, `ballast/`, `recalc/`, `joinery/`, `darts/`, `lookout/` | the programs, each with a README that says what every file does |
| `notes/` | eleven bugs worth telling |
| `apps.css`, `js/apps.js` | the programs' shared look, and their live previews on the front page |
| `og/` | the pictures links to the site show when shared |
| `js/math.js` | palettes, reference orbits, the jumps along them, dive targets: pure and tested |
| `js/fractal.js` | the WebGL2 renderer, ASCII mode included |
| `js/hero.js` | autopilot, explore mode, controls, adaptive resolution |
| `js/terminal.js` | plays `frames.json` in the terminal window |
| `js/paper.js` | what the memos in tenor and covenant are built from |
| `js/charts.js`, `js/finance.js` | small SVG charts, and the banking section that draws `finance.json` with them |
| `js/scan.js` | the redscan section, from `redscan.json` |
| `js/markets.js` | the markets section, from `markets.json` |
| `js/news.js` | the release calendar at the end of it, from `news.json` |
| `test/*.test.mjs` | `node --test` suite |

## Privacy

No cookies, analytics, trackers, web fonts or third-party requests. Everything is served from this repository.

## License

MIT
