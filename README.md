# gavingimmestad.github.io

The source of a personal site: a live deep zoom into the Mandelbrot set on your GPU, real output from a terminal fractal explorer, and a few finance and terminal projects.

**Live: https://gavingimmestad.github.io/**

The undersleep game that used to live here moved into the mandelbrot explorer, where it has its own spot on the menu.

## What's on the page

- **A live deep zoom.** The background dives on its own through nine famous places (Seahorse Valley, a double spiral, the Feigenbaum point, a mini Mandelbrot, the Burning Ship, small copies of the Celtic and the Perpendicular Ship, and more) to about 10<sup>12</sup>×, with the 15 colour schemes from the terminal explorer.
- **Explore mode.** Drag to move, scroll or pinch to zoom, double-click to dive, `space` for the autopilot, `a` for ASCII or the smooth picture, `p` for the next palette, `f` for the next formula (Mandelbrot, Burning Ship, Celtic, Buffalo, Perpendicular Ship, Tricorn), `r` to reset, `Esc` to leave. The address bar keeps a `#view=` link to wherever you are, so a view can be shared.
- **ASCII mode, the default.** The same view drawn as coloured characters, ranked like the terminal explorer ranks them; `a` switches to the smooth GPU picture and back. The escape times come back from the GPU asynchronously, up to three frames in flight, so the page never waits on it.
- **A terminal window** playing frames recorded from the real program, including a dive 10<sup>28</sup>× deep and the 3D Mandelbulb.
- **undersleep's preview**, which only plays when asked, because it flashes.
- **Stress-testing a bank.** Interactive charts of real output from [bank-alm](https://github.com/gavingimmestad/bank-alm) and [credit-risk](https://github.com/gavingimmestad/credit-risk): pick one of the six Basel rate shocks to see the curve move and what each does to equity value, or slide how much sectors move together to see the loss tail against the Basel formula's. Every chart has a table of its numbers, and the tooltips work from the keyboard.
- **redscan's audit of its demo lab.** The real output of a scan: the risk score, the ATT&CK tactics its findings open, the TLS grade, and the fix-first plan as the risk score falling fix by fix, with the [full report](redscan-report.html) it wrote.
- **Markets.** options-pricer's volatility smiles, with a slider for Heston's stock-volatility correlation against Merton's jumps and Black-Scholes' flat line; and backtest-lab's five strategies on its synthetic sample prices against buy and hold.

## How the deep zoom works

Plain float32 maths on a GPU turns to mush near 10<sup>5</sup>×. Instead, the page computes one *reference orbit* at the centre of the view in JavaScript doubles and uploads it as a texture. Each pixel then iterates only its tiny difference from that orbit, in float32 (perturbation theory):

```
d(n+1) = 2·Z(n)·d(n) + d(n)² + dc
```

When the full value `Z + d` gets smaller than `d`, or the reference runs out, the pixel carries on from `d = Z + d` at the start of the orbit (rebasing). That replaces the usual glitch detection, and it lets the reference escape early. The Burning Ship and its relatives fold `z²` with `abs()`: `|xy|`, `|x² − y²|` or `x|y|`. Each fold is perturbed exactly with `diffabs(c, d) = |c + d| − |c|`, worked out without cancellation. For `|x² − y²|` the orbit texture carries `x² − y²` as a third channel, computed in doubles, because float32 copies of `x` and `y` would lose it exactly where the fold needs it. Filaments thinner than a pixel stay visible on the Mandelbrot thanks to a distance estimate from the derivative `dz/dc`. The render resolution drops when frames get slow and recovers when there's room.

The depth limit is the centre itself: doubles carry about 16 digits, so the page stops near widths of 10<sup>-13</sup>. The terminal explorer gets past that with 1,100-bit BigInt centres.

`js/math.js` holds all of the maths with no DOM, and the tests check it against plain iteration. That includes a float32 copy of the shader's loop at a 10<sup>11</sup>× zoom.

## Run it

It's a static site with no build step and no dependencies:

```bash
python -m http.server 8000    # then open http://localhost:8000
npm test                      # node --test
```

`tools/capture.mjs` re-records the terminal frames from a local copy of the mandelbrot explorer: `node tools/capture.mjs ../mandelbrot`.

`tools/redscan_data.py` rewrites `redscan.json` from a `redscan --json` scan of its demo lab; its docstring has the commands.

`tools/markets.py` rewrites `markets.json` from local copies of options-pricer and backtest-lab: `pip install -e ../options-pricer -e ../backtest-lab`, then `python tools/markets.py`.

`tools/finance.py` rewrites `finance.json` from local copies of the two banking tools: `pip install -e ../bank-alm -e ../credit-risk`, then `python tools/finance.py`.

## Layout

| Path | |
|---|---|
| `index.html`, `site.css` | the page |
| `js/math.js` | palettes, reference orbits, perturbation, dive targets: pure and tested |
| `js/fractal.js` | the WebGL2 renderer and the ASCII painter |
| `js/hero.js` | autopilot, explore mode, controls, adaptive resolution |
| `js/terminal.js` | plays `frames.json` in the terminal window |
| `js/charts.js`, `js/finance.js` | small SVG charts, and the banking section that draws `finance.json` with them |
| `js/scan.js` | the redscan section, from `redscan.json` |
| `js/markets.js` | the markets section, from `markets.json` |
| `test/*.test.mjs` | `node --test` suite |

## Privacy

No cookies, analytics, trackers, web fonts or third-party requests. Everything is served from this repository.

## License

MIT
