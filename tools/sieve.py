"""Turns the filings tools/filings.py got into sieve/companies.json, and writes test/sieve.json: what pandas makes of the same numbers.

    pip install pandas
    python tools/sieve.py FOLDER

Money is in millions of dollars. A number a company didn't report is null, never 0.
"""

import json
import math
import sys
from pathlib import Path

import pandas as pd
from filings import ON_A_DAY, OVER_A_YEAR, YEARS, proper, sector

ROOT = Path(__file__).resolve().parents[1]
# shortcut: 2025 and 2026 are written into the code here and in filings.py, so both need a year added when most of 2026's reports are in
FOLDER = Path(sys.argv[1])
FIELDS = ["sales", "gross", "operating", "net", "cash_in", "spent", "interest", "buybacks", "dividends", "shares",
          "assets", "owed", "current", "due", "debt", "cash"]


def rows(tag: str, when: str) -> list[dict]:
    path = FOLDER / f"{tag}_{when}.json"
    return (json.loads(path.read_text(encoding="utf-8")) or {"data": []})["data"] if path.exists() else []


def millions(value: float | None) -> float | None:
    """To four figures, which is all a ratio needs."""
    return None if value is None or not math.isfinite(value) else float(f"{value / 1e6:.4g}")


def first(*values):
    return next((v for v in values if v is not None), None)


def load():
    year = {tag: {(r["cik"], y): r for y in YEARS for r in rows(tag, f"CY{y}")} for tag in (*OVER_A_YEAR, "WeightedAverageNumberOfDilutedSharesOutstanding")}
    day = {tag: {(r["cik"], r["end"]): r["val"] for y in YEARS for q in range(1, 5) for r in rows(tag, f"CY{y}Q{q}I")} for tag in ON_A_DAY}
    return year, day


def history(cik: int, year: dict, day: dict) -> dict[int, dict]:
    """A company's years, each with its closing day and every field."""
    out = {}
    for y in YEARS:
        net = first(year["NetIncomeLoss"].get((cik, y)), year["ProfitLoss"].get((cik, y)))
        if not net:
            continue
        end = net["end"]

        def over(*tags):        # only a number for the very same year will do
            return first(*(r["val"] for t in tags if (r := year[t].get((cik, y))) and r["end"] == end))

        def on(*tags):
            return first(*(day[t].get((cik, end)) for t in tags))
        both = [v for v in (over("Revenues"), over("RevenueFromContractWithCustomerExcludingAssessedTax")) if v is not None]
        sales = max(both) if both else over("RevenueFromContractWithCustomerIncludingAssessedTax", "RevenuesNetOfInterestExpense", "SalesRevenueNet")
        cost = over("CostOfRevenue", "CostOfGoodsAndServicesSold")
        assets, equity = on("Assets"), on("StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "StockholdersEquity")
        parts = [on("LongTermDebtNoncurrent"), on("LongTermDebtCurrent", "DebtCurrent")]
        shares = over("WeightedAverageNumberOfDilutedSharesOutstanding")
        out[y] = {
            "end": end, "sales": sales, "gross": first(over("GrossProfit"), sales - cost if sales is not None and cost is not None else None),
            "operating": over("OperatingIncomeLoss"), "net": net["val"], "cash_in": over("NetCashProvidedByUsedInOperatingActivities"),
            "spent": over("PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"), "interest": over("InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestPaidNet"),
            "buybacks": over("PaymentsForRepurchaseOfCommonStock"), "dividends": over("PaymentsOfDividendsCommonStock", "PaymentsOfDividends"), "shares": shares,
            "assets": assets, "owed": first(on("Liabilities"), assets - equity if assets is not None and equity is not None else None), "current": on("AssetsCurrent"), "due": on("LiabilitiesCurrent"),
            "debt": first(on("LongTermDebt"), sum(p or 0 for p in parts) if parts[0] is not None else None), "cash": on("CashAndCashEquivalentsAtCarryingValue"),
        }
    return out


def believable(past: dict[int, dict]) -> None:
    """Blanks what can't be right. Reports are typed by people, and a few figures are a thousand times too big or in the wrong box."""
    for now in past.values():
        size = max(now["assets"] or 0, now["sales"] or 0)
        for field in ("net", "cash_in", "operating", "gross"):
            if now[field] is not None and size and abs(now[field]) > 5 * size:
                now[field] = None
        if now["net"] == now["sales"]:
            now["net"] = None
    counts = sorted(now["shares"] for now in past.values() if now["shares"])
    for now in past.values():
        if now["shares"] and (now["shares"] > 30e9 or now["shares"] > 300 * counts[(len(counts) - 1) // 2]):
            now["shares"] /= 1000


# Worth more than $100 billion in December 2026, so the page doesn't list them. A filed size can be a year and a half old, and can't say.
# shortcut: read off a public ranking by hand, so check it again each time the filings are fetched
OVER = set("""AAPL ABBV ABNB ABT ACN ADI ADP AMAT AMD AMGN AMZN ANET APH APP AVGO AXP BA BAC BKNG BLK BMY BRK-B BX C CAT CB CME COF COP COST CRM CRWD CSCO CVS CVX DE DELL
DHR DIS EQIX ETN FTNT GD GE GEV GILD GOOGL GS HCA HD IBKR IBM INTC INTU ISRG JNJ JPM KLAC KO LIN LLY LMT LOW LRCX MA MAR MCD MCK MDT META MO MRK MRVL MS MSFT MU NEE NEM NET NFLX NVDA
ORCL PANW PEP PFE PG PGR PH PLD PLTR PM QCOM REGN RTX SBUX SCCO SCHW SNOW SO SPCX SPGI STX SYK T TJX TMO TMUS TSLA TXN UBER UNH UNP V VLO VRTX VZ WDC WELL WFC WMT XOM""".split())


def worth(filed: float | None, shares: float | None, assets: float) -> float | None:
    """What the shares outsiders hold were worth, on the front of the report. Some type it in thousands. The price of one share gives that away, or what the company owns."""
    if filed and filed > 200 * assets:
        return filed / 1000
    if not filed or not shares:
        return filed or None
    if filed / shares < 0.1 and filed < 0.01 * assets:
        return filed * 1000
    return filed


def counted(past: dict[int, dict], shares: float | None, size: float | None) -> None:
    """Some count their shares in thousands, or millions, and don't say so. No share here costs $10,000: NVR's, the dearest, is under 8,000."""
    while shares and (size or 0) / shares > 10_000:
        shares *= 1000
        for now in past.values():
            now["shares"] = now["shares"] and now["shares"] * 1000


def quarter(cik: int, table: dict) -> list | None:
    """The latest quarter's sales beside the same quarter a year before."""
    for q in (3, 2):
        for tag in OVER_A_YEAR[:3]:
            now, then = table[tag, 2026, q].get(cik), table[tag, 2025, q].get(cik)
            if now and then:
                return [now["end"], millions(now["val"]), millions(then["val"])]
    return None


if __name__ == "__main__":
    year, day = load()
    table = {(t, y, q): {r["cik"]: r for r in rows(t, f"CY{y}Q{q}")} for t in OVER_A_YEAR[:3] for y in (2025, 2026) for q in (2, 3)}
    floats, counts = {}, {}
    for y in (2025, 2026):
        for q in range(1, 5):
            floats |= {r["cik"]: r["val"] for r in rows("EntityPublicFloat", f"CY{y}Q{q}I")}
    for q in range(1, 5):
        counts |= {r["cik"]: r["val"] for r in rows("EntityCommonStockSharesOutstanding", f"CY2026Q{q}I")}
    companies, left = [], {}
    for path in sorted((FOLDER / "companies").glob("*.json"), key=lambda p: int(p.stem)):
        cik, about = int(path.stem), json.loads(path.read_text(encoding="utf-8")) or {}
        ticker = next((t for t, x in zip(about.get("tickers") or [], about.get("exchanges") or []) if x in ("NYSE", "Nasdaq", "CBOE")), None)
        sic = int(about.get("sic") or 0)
        past = history(cik, year, day)
        believable(past)
        latest = max(past, default=0)
        now = past.get(latest, {})
        lately = quarter(cik, table)
        why = ("not on a big exchange" if not ticker else "foreign, so what trades here isn't the share it counts" if about.get("yearly") in ("20-F", "40-F") else "a bank, insurer, fund or landlord" if 6000 <= sic <= 6799 else "no recent year" if latest < 2025
               else "too little to go on" if len(past) < 3 or any(now.get(k) is None for k in ("sales", "net", "cash_in", "assets", "owed")) or now["sales"] < 10e6
               else "no shares to buy" if not floats.get(cik) and now["shares"] is None
               # the quarter a year before the latest one is part of a year that ended later
               else "a year smaller than one of its quarters" if lately and now["end"][:4] == "2025" and now["end"][5:] >= lately[0][5:] and millions(now["sales"]) < lately[2] else None)
        if why:
            left[why] = left.get(why, 0) + 1
            continue
        size = worth(floats.get(cik), now["shares"], now["assets"])
        counted(past, now["shares"], size)
        years = sorted(past)[-5:]
        companies.append({
            "ticker": ticker, "name": proper(about["name"]), "sector": sector(sic), "what": about.get("sicDescription") or "", "cik": cik, "end": now["end"],
            "float": millions(size), "big": int(ticker in OVER), "count": millions(counts.get(cik)), "quarter": lately,
            **{f: [millions(past[y][f]) if y in past else None for y in range(years[0], latest + 1)] for f in FIELDS},
        })
    companies.sort(key=lambda c: c["ticker"])
    keys = list(companies[0])
    text = json.dumps({"keys": keys, "rows": [[c[k] for k in keys] for c in companies]}, separators=(",", ":"), ensure_ascii=False)
    (ROOT / "sieve/companies.json").write_text(text + "\n", encoding="utf-8", newline="\n")

    # the same measures again, by pandas, for the page's tests to match
    at = lambda f, back=0: pd.Series({c["ticker"]: (c[f][-1 - back] if len(c[f]) > back else None) for c in companies}, dtype=float)
    check = pd.DataFrame({
        "gross": at("gross") / at("assets"), "capital": at("operating") / (at("assets") - at("due")).where(lambda left: left > 0),      # a return on less than nothing means nothing
        "margin": (at("cash_in") - at("spent")) / at("sales"),
        "owes": at("owed") / at("assets"), "growth": (at("sales") / at("sales", 3)) ** (1 / 3) - 1, "backed": (at("cash_in") - at("net")) / at("assets"),
    })
    pick = check.sample(80, random_state=1).sort_index()
    (ROOT / "test/sieve.json").write_text(json.dumps({t: {k: None if not math.isfinite(v) else v for k, v in row.items()} for t, row in pick.iterrows()}, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(len(companies), "companies,", len(text) // 1024, "KB; left out:", left)
