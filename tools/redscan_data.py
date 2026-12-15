"""Writes redscan.json, the numbers behind the redscan section, from a real scan.

    pip install -e ../redscan
    python ../redscan/tools/demo_lab.py            # in another terminal
    TZ=UTC0 redscan 127.0.0.1 -n -p 21,23,2375,6379,8080,8443 --json lab.json --html redscan-report.html
    python tools/redscan_data.py lab.json

-n keeps this machine's name out of it, and TZ=UTC0 its time zone.
"""

import json
import sys
from collections import Counter
from pathlib import Path

from redscan.attack import TACTICS, TECHNIQUES

ROOT = Path(__file__).resolve().parents[1]


def main(path: str) -> None:
    scan = json.loads(Path(path).read_text(encoding="utf-8"))
    host = scan["hosts"][0] if "hosts" in scan else scan
    findings = {(f["id"], f["port"], f["proto"]): f for f in host["findings"]}
    path_ = {step["tactic"]: step for step in host["attack_path"]}
    out = {
        "risk": host["risk"],
        "open": host["counts"]["open"],
        "severities": Counter(f["severity"] for f in host["findings"]),
        "findings": len(host["findings"]),
        "tls_grades": host.get("tls_grades", {}),
        "tactics": [{"name": tactic, "worst": path_[tactic]["worst"] if tactic in path_ else None,
                     "techniques": [f"{tid} {TECHNIQUES[tid][0]}" for tid in path_[tactic]["techniques"]]
                     if tactic in path_ else []} for tactic in TACTICS],
        "plan": [{"port": f"{step['port']}/{step['proto']}", "risk_after": step["risk_after"],
                  "clears": step["findings"],
                  "what": max((findings[(rule, step["port"], step["proto"])] for rule in step["findings"]),
                              key=lambda f: ("info", "low", "medium", "high", "critical").index(f["severity"])),
                  } for step in host["fix_plan"] if step["points"]],
    }
    for step in out["plan"]:
        worst = step.pop("what")
        step["title"], step["severity"] = worst["title"], worst["severity"]
    (ROOT / "redscan.json").write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"redscan.json: {len(out['plan'])} fixes, {sum(1 for t in out['tactics'] if t['worst'])} tactics",
          file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
