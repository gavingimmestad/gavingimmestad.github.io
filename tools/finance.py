"""Writes finance.json, the numbers behind the banking section, from the real tools.

    pip install -e ../bank-alm -e ../credit-risk
    python tools/finance.py

Every number comes from bank-alm and credit-risk run on their example files: a made-up
bank and a made-up loan book.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from bankalm import SCENARIOS, shocked
from bankalm.report import load, summary
from creditrisk import read_csv, simulate
from creditrisk.stats import cdf, ppf

ROOT = Path(__file__).resolve().parents[1]
BANK = ROOT.parent / "bank-alm" / "examples" / "community_bank.json"
BOOK = ROOT.parent / "credit-risk" / "examples" / "loan_book.csv"
CORRELATIONS = (0.0, 0.25, 0.5, 0.75, 1.0)
CHANCES = np.geomspace(0.5, 1e-4, 61)       # 1 in 2 down to 1 in 10,000


def r(x, places=6):
    return round(float(x), places)


def bank_part():
    bank = load(str(BANK))
    s = summary(bank)
    grid = np.linspace(0.25, 30, 120)
    return {
        "name": s["bank"], "tier1": r(s["tier1"], 0), "assets": r(s["assets"], 0),
        "t": [r(t, 4) for t in grid],
        "today": [r(z) for z in bank.curve.zero(grid)],
        "scenarios": [{"name": name,
                       "curve": [r(z) for z in shocked(bank.curve, name, bank.sizes).zero(grid)],
                       "delta_eve": r(s["delta_eve"][name], 0),
                       "share": r(s["delta_eve"][name] / s["tier1"])} for name in SCENARIOS],
        "nii": r(s["nii"], 0),
        "delta_nii": {str(bp): r(v, 0) for bp, v in s["delta_nii"].items()},
        "duration_gap": r(s["duration"]["gap"], 4),
    }


def credit_part():
    loans = read_csv(str(BOOK))
    exposure = np.array([loan.lgd * loan.ead for loan in loans])
    pd = np.array([loan.floored_pd for loan in loans])
    rho = np.array([loan.correlation for loan in loans])
    expected = float(np.dot(exposure, pd))

    def formula_loss(chance):
        # one factor, very many small loans: the loss is a falling function of the factor,
        # so the loss exceeded with this chance is the loss at the factor's own quantile
        z = ppf(chance)
        return float(np.dot(exposure, cdf((np.array([ppf(p) for p in pd]) - np.sqrt(rho) * z)
                                          / np.sqrt(1 - rho))))

    runs = []
    for corr in CORRELATIONS:
        result = simulate(loans, sector_corr=corr, scenarios=400_000, seed=7)
        runs.append({"corr": corr, "el": r(result.expected_loss, 0), "var": r(result.var, 0),
                     "es": r(result.es, 0), "capital": r(result.economic_capital, 0),
                     "loss": [r(np.quantile(result.losses, 1 - c), 0) for c in CHANCES]})
        print(f"sector correlation {corr}: VaR {result.var / 1e6:.1f}m", file=sys.stderr)
    return {
        "loans": len(loans), "exposure": r(sum(loan.ead for loan in loans), 0),
        "chance": [r(c, 8) for c in CHANCES],
        "formula": {"loss": [r(formula_loss(c), 0) for c in CHANCES],
                    "var": r(formula_loss(0.001), 0),
                    "capital": r(formula_loss(0.001) - expected, 0)},
        "runs": runs,
    }


if __name__ == "__main__":
    data = {"bank": bank_part(), "credit": credit_part()}
    (ROOT / "finance.json").write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"finance.json: {(ROOT / 'finance.json').stat().st_size:,} bytes", file=sys.stderr)
