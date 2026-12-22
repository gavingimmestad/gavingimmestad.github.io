"""Writes test/strike.json and test/darts.json: options-pricer's and monte-carlo-sim's own answers, for strike/ and darts/.

    pip install -e ../options-pricer numpy
    python tools/lab_check.py ../monte-carlo-sim

darts gets the very random numbers Python used, so both sides throw the same points.
"""

import json
import sys
from pathlib import Path

import numpy as np
from optionpricer.binomial import binomial_price
from optionpricer.black_scholes import greeks, price

ROOT = Path(__file__).resolve().parents[1]


class Heard:
    """A random number generator that writes down everything it says."""

    def __init__(self, seed: int):
        self.rng, self.said = np.random.default_rng(seed), []

    def random(self, size):
        out = self.rng.random(size)
        self.said += out.ravel().tolist()
        return out


def options() -> list[dict]:
    rng, out = np.random.default_rng(1), []
    for i in range(200):
        deal = {"kind": ("call", "put")[i % 2], "spot": round(rng.uniform(40, 180), 2), "strike": 100.0, "t": round(rng.uniform(0.02, 3), 3),
                "rate": round(rng.uniform(0, 0.1), 4), "vol": round(rng.uniform(0.08, 0.9), 3)}
        g = greeks(**deal)
        steps = int(rng.integers(20, 120))
        out.append({**deal, "steps": steps, "price": price(**deal), "greeks": {k: getattr(g, k) for k in ("delta", "gamma", "vega", "theta", "rho")},
                    "european": binomial_price(**deal, steps=steps), "american": binomial_price(**deal, steps=steps, american=True)})
    return out


def pi(folder: str) -> list[dict]:
    sys.path.insert(0, folder)
    from mcpi import METHODS, estimate
    out = []
    for seed, method in enumerate(METHODS):
        for n in (4, 7, 64, 200):
            heard = Heard(seed)
            mean, error = estimate(method, n, heard)
            out.append({"method": method, "n": n, "random": heard.said, "mean": mean, "error": error})
    return out


if __name__ == "__main__":
    for name, rows in (("strike", options()), ("darts", pi(sys.argv[1]))):
        (ROOT / f"test/{name}.json").write_text(json.dumps(rows) + "\n", encoding="utf-8", newline="\n")
        print(name, len(rows))
