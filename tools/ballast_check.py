"""Writes test/ballast.json: outside answers for the ways of splitting money in ballast/engine.js.

    pip install numpy scipy
    python tools/ballast_check.py

The two optimisers are scipy's non-negative least squares, risk parity is scipy's root finder, and hierarchical risk
parity is scipy's clustering followed by the steps in Lopez de Prado's paper, on covariances that aren't shrunk. The
shrinkage is worked out term by term from the definitions in Ledoit and Wolf's paper, the slow way. The returns are
random, with a common swing so that they move together the way industries do.
"""

import json
from pathlib import Path

import numpy as np
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.linalg import solve_triangular
from scipy.optimize import nnls, root


def shrink(returns):
    """The covariances and how far to pull them in, from appendix B of Ledoit and Wolf (2004)."""
    months, n = returns.shape
    y = returns - returns.mean(axis=0)
    s = y.T @ y / months
    sd = np.sqrt(np.diag(s))
    level = np.mean([s[i, j] / (sd[i] * sd[j]) for i in range(n) for j in range(i)])
    target = np.array([[s[i, i] if i == j else level * sd[i] * sd[j] for j in range(n)] for i in range(n)])
    pi = rho = 0.0
    for i in range(n):
        for j in range(n):
            product = y[:, i] * y[:, j] - s[i, j]
            pi += np.mean(product**2)
            if i == j:
                rho += np.mean(product**2)
            else:
                rho += level / 2 * sd[j] / sd[i] * np.mean((y[:, i] ** 2 - s[i, i]) * product)
                rho += level / 2 * sd[i] / sd[j] * np.mean((y[:, j] ** 2 - s[j, j]) * product)
    amount = float(np.clip((pi - rho) / np.sum((target - s) ** 2) / months, 0, 1))
    fair = months / (months - 1)
    return amount, (amount * target + (1 - amount) * s) * fair, s * fair


def smallest(cov, b):
    """The x >= 0 with the smallest x'Cx / 2 - b'x, which is |L'x - L^-1 b|^2 for C = LL'."""
    low = np.linalg.cholesky(cov)
    return nnls(low.T, solve_triangular(low, b, lower=True), maxiter=10_000)[0]


def hrp(cov):
    sd = np.sqrt(np.diag(cov))
    order = leaves_list(linkage(np.sqrt((1 - np.clip(cov / np.outer(sd, sd), -1, 1)) / 2), "single")).tolist()
    weights = np.ones(len(cov))

    def variance(items):
        inverse = 1 / np.diag(cov)[items]
        inverse /= inverse.sum()
        return inverse @ cov[np.ix_(items, items)] @ inverse

    clusters = [order]
    while clusters:
        clusters = [c[a:b] for c in clusters if len(c) > 1 for a, b in ((0, len(c) // 2), (len(c) // 2, len(c)))]
        for left, right in zip(clusters[::2], clusters[1::2]):
            alpha = 1 - variance(left) / (variance(left) + variance(right))
            weights[left] *= alpha
            weights[right] *= 1 - alpha
    return order, weights


def parity(cov):
    n = len(cov)
    scale = 1 / np.sqrt(np.diag(cov) * n)
    found = root(lambda y: np.exp(y) * scale * (cov @ (np.exp(y) * scale)) - 1 / n, np.zeros(n), tol=1e-13)
    assert np.abs(found.fun).max() < 1e-12, found.message
    return np.exp(found.x) * scale


def share(x):
    return (x / x.sum()).round(9).tolist()


if __name__ == "__main__":
    rng = np.random.default_rng(2026)
    cases = []
    for n, months in ((4, 90), (8, 60), (30, 120), (30, 36)):
        together = rng.normal(0.006, 0.045, (months, 1)) * rng.uniform(0.4, 1.4, n)
        returns = (together + rng.normal(0.001, 1, (months, n)) * rng.uniform(0.02, 0.06, n)).round(4)
        amount, cov, plain = shrink(returns)
        order, weights = hrp(plain)
        cases.append({
            "returns": returns.tolist(), "shrunk": round(amount, 9), "cov": [float(f"{v:.9g}") for v in cov[np.tril_indices(n)]],
            "order": order, "hrp": share(weights), "parity": share(parity(cov)), "variance": share(smallest(cov, np.ones(n))),
            "sharpe": share(smallest(cov, returns.mean(axis=0))), "raw": share(smallest(plain, np.ones(n))),
        })
        print(n, "assets,", months, "months: shrunk", cases[-1]["shrunk"], "holding", sum(w > 0 for w in cases[-1]["variance"]))
    out = Path(__file__).resolve().parents[1] / "test" / "ballast.json"
    out.write_text(json.dumps(cases, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
