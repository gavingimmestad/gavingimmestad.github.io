"""Writes work/validation/results.js: the tests behind the validation report on credit-risk.

    pip install numpy scipy -e ../credit-risk
    python tools/validation.py chgallnsa.htm

The page is the Federal Reserve's own table of what US commercial banks have written off each quarter since 1985, saved
from https://www.federalreserve.gov/releases/chargeoff/chgallnsa.htm. It takes about four minutes.

The challenger works the loss distribution out without simulating anything. Given the economy and a sector, loans fail
independently, so the characteristic function of the loss is a product. Averaging that over the economy and the sectors,
then running a Fourier transform backwards, gives the whole distribution, exact to the size of the grid.
"""

import dataclasses
import html
import json
import re
import sys
from pathlib import Path

import numpy as np
from creditrisk import read_csv, simulate
from creditrisk.irb import capital, correlation, vasicek_cdf
from scipy.optimize import brentq
from scipy.stats import chi2, norm
from scipy.stats import t as student

ROOT = Path(__file__).resolve().parents[1]
BOOK = ROOT.parent / "credit-risk" / "examples" / "loan_book.csv"
STEP = 50_000.0     # dollars between points of the loss grid
POINTS = 8192
Z = np.linspace(-8.5, 8.5, 171)     # states of the economy, and of a sector
WEIGHT = norm.pdf(Z) * (Z[1] - Z[0])


def fixed(loan, rate):
    return np.full_like(rate, loan.lgd)


def worse_in_bad_years(loan, rate):
    """Frye and Jacobs (2012): the share lost rises with the default rate, and still averages the loan's own LGD."""
    k = (norm.ppf(loan.floored_pd) - norm.ppf(loan.floored_pd * loan.lgd)) / np.sqrt(1 - loan.correlation)
    return norm.cdf(norm.ppf(np.clip(rate, 1e-300, 1 - 1e-16)) - k) / np.clip(rate, 1e-300, 1)


def exact(loans, together, lost=fixed, tails=None, moves={}):
    """(expected loss, 99.9% VaR, expected shortfall) with no simulation. `tails` is the t copula's degrees of freedom,
    and `moves` replaces how closely a class of loan follows the economy."""
    k = np.arange(POINTS // 2 + 1)
    turn = np.exp(-2j * np.pi * np.arange(POINTS) / POINTS)
    sectors = sorted({loan.sector for loan in loans})
    stretch = chance = np.ones(1)
    if tails:     # every loan's threshold is stretched by one shared random factor, evenly spaced here in its logarithm
        y = np.linspace(np.log(chi2.ppf(1e-9, tails)), np.log(chi2.ppf(1 - 1e-12, tails)), 48)
        stretch = np.sqrt(np.exp(y) / tails)
        chance = chi2.pdf(np.exp(y), tails) * np.exp(y)
    pmf = np.zeros(POINTS)
    for s, share in zip(stretch, chance / chance.sum()):
        total = np.ones((len(Z), len(k)), complex)
        for sector in sectors:
            inside = np.ones((len(Z), len(k)), complex)
            for loan in (x for x in loans if x.sector == sector):
                start = student.ppf(loan.floored_pd, tails) if tails else norm.ppf(loan.floored_pd)
                r = moves.get(loan.asset_class, loan.correlation)
                rate = norm.cdf((start * s - np.sqrt(r) * Z) / np.sqrt(1 - r))
                gone = loan.ead * lost(loan, rate) * (rate if loan.pool else 1) / STEP
                if np.ptp(gone) == 0:
                    gone = gone[:1]     # the same loss whatever the economy does, so one row will do
                low = np.floor(gone).astype(int)
                part = (gone - low)[:, None]
                jump = turn[low[:, None] * k % POINTS] * (1 - part + part * turn[k])
                inside *= jump if loan.pool else 1 + rate[:, None] * (jump - 1)
            if together < 1:     # average over what else happens to the sector
                mix = norm.pdf((Z - np.sqrt(together) * Z[:, None]) / np.sqrt(1 - together))
                inside = (mix / mix.sum(axis=1, keepdims=True)) @ inside
            total *= inside
        pmf += share * np.fft.irfft(WEIGHT @ total, POINTS)
    loss = np.arange(POINTS) * STEP
    at = int(np.searchsorted(np.cumsum(pmf), 0.999))
    beyond = pmf[at:].copy()
    beyond[0] -= beyond.sum() - 0.001     # only as much of the first point as makes the tail 0.1%
    return float(pmf @ loss), float(loss[at]), float(beyond @ loss[at:] / 0.001)


def history(path):
    """Each kind of loan's net charge-offs, as a share of what was lent, by calendar year."""
    clean = lambda cell: html.unescape(re.sub(r"<[^>]+>", " ", cell)).strip()
    rows = [[clean(c) for c in re.findall(r"(?is)<t[hd].*?</t[hd]>", row)]
            for row in re.findall(r"(?is)<tr.*?</tr>", Path(path).read_text(encoding="utf-8", errors="replace"))]
    quarters = {r[0]: r[1:] for r in rows if r and re.fullmatch(r"\d{4}:[1-4]", r[0])}
    kinds = {"mortgages": 1, "commercial property": 2, "credit cards": 5, "other consumer": 6, "business loans": 8}
    assert "0.52" == quarters["2026:3"][10] and len(quarters["2026:3"]) == 11, "the table's columns have moved"
    out = {}
    for name, column in kinds.items():
        years = {}
        for year in range(1985, 2026):
            cells = [quarters[f"{year}:{q}"][column] for q in range(1, 5)]
            if all(re.fullmatch(r"-?[\d.]+", c) for c in cells):
                years[year] = sum(map(float, cells)) / 400
        out[name] = years
    return out


# Which of Basel's classes each kind belongs to, and the share lost in a default, as in the example loan book.
KINDS = {"mortgages": ("mortgage", 0.2), "commercial property": ("corporate", 0.35), "credit cards": ("revolving", 0.8),
         "other consumer": ("retail", 0.5), "business loans": ("corporate", 0.45)}


def spread(average, r):
    """How much a year's default rate varies in the model, for a pool that follows the economy this closely."""
    rate = norm.cdf((norm.ppf(average) - np.sqrt(r) * Z) / np.sqrt(1 - r))
    return float(np.sqrt(WEIGHT @ rate**2 - average**2))


def outcomes(path):
    out = []
    for name, years in history(path).items():
        kind, lgd = KINDS[name]
        rates = np.array(list(years.values())) / lgd     # the default rate behind each year's losses
        average = float(rates.mean())
        assumed = correlation(kind, average)
        # how closely they'd have to follow the economy for the model's years to vary as much as the real ones did
        implied = brentq(lambda r: spread(average, r) - rates.std(ddof=1), 1e-4, 0.95)
        ranks = [vasicek_cdf(r, average, assumed) if r > 0 else 0.0 for r in rates]
        worst = int(np.argmax(rates))
        # the losses the model says one year in 20, and one in 100, should pass
        lines = [lgd * norm.cdf((norm.ppf(average) + np.sqrt(assumed) * norm.ppf(q)) / np.sqrt(1 - assumed)) for q in (0.95, 0.99)]
        out.append({"name": name, "from": min(years), "years": len(years), "average": float(np.mean(list(years.values()))),
                    "assumed": assumed, "implied": implied,
                    "over95": sum(r > 0.95 for r in ranks), "over99": sum(r > 0.99 for r in ranks),
                    "worst": {"year": list(years)[worst], "loss": list(years.values())[worst], "rank": ranks[worst]},
                    "limits": [round(100 * float(x), 3) for x in lines], "line": [round(100 * v, 3) for v in years.values()]})
    return out


if __name__ == "__main__":
    loans = read_csv(str(BOOK))
    published = [(0.001, 29.65), (0.0025, 49.47), (0.005, 69.61), (0.01, 92.32), (0.1, 193.09), (0.2, 238.23)]
    m = lambda xs: [round(x / 1e6, 3) for x in xs]
    results = {
        "loans": len(loans), "exposure": round(sum(x.ead for x in loans) / 1e6, 1),
        "published": [{"pd": pd, "basel": rw, "model": round(1250 * capital("corporate", pd, 0.45), 2)} for pd, rw in published],
        "benchmark": [], "seeds": [], "changes": [],
    }
    for together in (0.0, 0.25, 0.5, 0.75, 1.0):
        run = simulate(loans, sector_corr=together, scenarios=400_000, seed=7)
        results["benchmark"].append({"together": together, "model": m([run.expected_loss, run.var, run.es]), "exact": m(exact(loans, together))})
        print(results["benchmark"][-1])
    for seed in range(1, 21):
        results["seeds"].append(m([simulate(loans, scenarios=200_000, seed=seed).var])[0])
    print("20 seeds:", min(results["seeds"]), "to", max(results["seeds"]))
    results["outcomes"] = outcomes(sys.argv[1])
    for o in results["outcomes"]:
        assert o["over95"] == sum(v > o["limits"][0] for v in o["line"]) and o["over99"] == sum(v > o["limits"][1] for v in o["line"])
        print({k: v for k, v in o.items() if k != "line"})
    mortgages = results["outcomes"][0]["implied"]
    scaled = lambda f: [dataclasses.replace(x, pd=min(0.99, x.pd * f)) for x in loans]
    built = exact(loans, 0.5)
    for name, value in (("as built", built), ("losses worse in bad years", exact(loans, 0.5, lost=worse_in_bad_years)),
                        ("fatter tails", exact(loans, 0.5, tails=10)),
                        ("every default chance up a quarter", exact(scaled(1.25), 0.5)), ("sectors half as linked", exact(loans, 0.25)), ("sectors in lockstep", exact(loans, 1.0)),
                        ("mortgages as linked as they really were", exact(loans, 0.5, moves={"mortgage": mortgages}))):
        assert abs(value[0] / built[0] - 1) < 1e-4 or "chance" in name, "these change the bad years, not the average"
        results["changes"].append({"name": name, "loss": m(value)})
        print(name, m(value))
    out = ROOT / "work" / "validation" / "results.js"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("// Written by tools/validation.py.\nexport default " + json.dumps(results, separators=(",", ":")) + ";\n", encoding="utf-8", newline="\n")
