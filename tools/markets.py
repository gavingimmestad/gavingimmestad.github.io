"""Writes markets.json, the numbers behind the markets section, from the real tools.

    pip install -e ../options-pricer -e ../backtest-lab
    python tools/markets.py

The smiles come from options-pricer's Heston and Merton models. The backtests come from
backtest-lab on its sample prices, which are synthetic random walks, not market history.
"""

import math
import sys
from pathlib import Path

import json
from backtestlab import (buy_and_hold, fixed_weights, inverse_volatility, load_prices, momentum,
                         run_backtest, sma_crossover, summarize)
from optionpricer.heston import HestonParams, heston_price
from optionpricer.implied_vol import implied_vol_smile
from optionpricer.jump_diffusion import merton_price

ROOT = Path(__file__).resolve().parents[1]
PRICES = ROOT.parent / "backtest-lab" / "examples" / "sample_prices.csv"
SPOT, T, RATE, VOL = 100.0, 0.5, 0.03, 0.2
STRIKES = [70 + 2.5 * i for i in range(25)]          # 70 to 130
RHOS = (-0.9, -0.6, -0.3, 0.0, 0.3)
MERTON = {"vol": 0.15, "lam": 0.4, "jump_mean": -0.12, "jump_vol": 0.12}


def smiles():
    heston = []
    for rho in RHOS:
        p = HestonParams(v0=VOL ** 2, kappa=2.0, theta=VOL ** 2, xi=0.6, rho=rho)
        vols = implied_vol_smile(lambda kind, k: heston_price(kind, SPOT, k, T, RATE, p), SPOT, STRIKES, T, RATE)
        heston.append({"rho": rho, "vols": [round(v, 6) for v in vols]})
        print(f"heston rho {rho}: {vols[0]:.3f} to {vols[-1]:.3f}", file=sys.stderr)
    merton = implied_vol_smile(lambda kind, k: merton_price(kind, SPOT, k, T, RATE, **MERTON),
                               SPOT, STRIKES, T, RATE)
    return {"spot": SPOT, "years": T, "flat": VOL, "strikes": STRIKES, "heston": heston,
            "merton": [round(v, 6) for v in merton], "merton_params": MERTON}


def backtests():
    prices = load_prices(PRICES)
    strategies = {
        "buy and hold": buy_and_hold(prices),
        "60/30/10, quarterly": fixed_weights(prices, {"STOCKS": 0.6, "BONDS": 0.3, "GOLD": 0.1}),
        "SMA crossover": sma_crossover(prices),
        "dual momentum": momentum(prices),
        "inverse volatility": inverse_volatility(prices),
    }
    weekly = prices.index[::5]
    out = []
    for name, weights in strategies.items():
        result = run_backtest(prices, weights, cost_bps=5, cash_rate=0.02)
        stats = summarize(result.equity, result.turnover)
        out.append({"name": name, "equity": [round(float(v), 1) for v in result.equity.loc[weekly]],
                    "cagr": round(stats["CAGR"], 6), "sharpe": round(stats["Sharpe"], 4),
                    "max_drawdown": round(stats["Max drawdown"], 6),
                    "volatility": round(stats["Volatility"], 6)})
        print(f"{name}: CAGR {stats['CAGR']:.2%}, Sharpe {stats['Sharpe']:.2f}", file=sys.stderr)
    years = [round(d.year + (d.dayofyear - 1) / 365.25, 4) for d in weekly]
    return {"dates": [d.strftime("%Y-%m-%d") for d in weekly], "years": years, "strategies": out}


if __name__ == "__main__":
    data = {"smile": smiles(), "backtest": backtests()}
    assert all(math.isfinite(v) for h in data["smile"]["heston"] for v in h["vols"])
    (ROOT / "markets.json").write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"markets.json: {(ROOT / 'markets.json').stat().st_size:,} bytes", file=sys.stderr)
