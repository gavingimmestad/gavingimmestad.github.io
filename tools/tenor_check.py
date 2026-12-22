"""Writes test/tenor.json: bank-alm's own answers for the bank in tenor/ and for Silicon Valley Bank in work/svb/.

    pip install -e ../bank-alm
    python tools/tenor_check.py

The balance sheets come from the pages' own files, by way of Node, so both sides start from the same numbers.
"""

import json
import subprocess
from pathlib import Path

from bankalm import bootstrap, delta_nii, eve, eve_scenarios, position
from bankalm.measures import nii, present_value
from bankalm.shocks import shocked

ROOT = Path(__file__).resolve().parents[1]
ASK = """
import { after, PAR, START, TENORS } from './tenor/bank.js';
import * as svb from './work/svb/filed.js';
const plans = [START, { ...START, swap: 200e6 }, { ...START, sold: 200e6 }, { swap: 160e6, length: 10, sold: 0, borrow: 10 }];
console.log(JSON.stringify({ tenors: TENORS, par: PAR, plans: plans.map((plan) => ({ plan, positions: after(plan) })),
  svb: { tenors: svb.TENORS, treasury: svb.TREASURY, pool: svb.pool(), bank: svb.bank(3) } }));
"""


def answers(positions, curve):
    book = [position(p) for p in positions]
    return {"value": eve_scenarios(book, curve), "income": nii(book), "earnings": {bp: delta_nii(book, bp) for bp in (-200, -100, 100, 200)}}


if __name__ == "__main__":
    asked = json.loads(subprocess.run(["node", "--input-type=module", "-e", ASK], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    curve = bootstrap(asked["tenors"], asked["par"])
    svb = asked["svb"]
    curves = [bootstrap(svb["tenors"], [y / 100 for y in row]) for row in svb["treasury"]]
    book = [position(p) for p in svb["bank"]]
    out = {
        "plans": [{"plan": p["plan"], **answers(p["positions"], curve)} for p in asked["plans"]],
        "svb": {"pool": [present_value(position(svb["pool"]), c, 0.8 if i else 1.0) for i, c in enumerate(curves)],
                "shock": eve(book, shocked(curves[0], "parallel up"), 0.8) - eve(book, curves[0])},
    }
    (ROOT / "test" / "tenor.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(out["svb"], indent=1))
