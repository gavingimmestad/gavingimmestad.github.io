"""Gets the yearly numbers of every US company from the SEC, for sieve/. They're public domain.

    python tools/filings.py FOLDER     # keeps what it has got in FOLDER, so it can be stopped and run again

About 500 requests for the numbers, then one for each company that has enough of them (what it does, and where it trades).
Only data.sec.gov is asked: www.sec.gov wants an email address in every request.
tools/sieve.py turns the folder into sieve/companies.json.
"""

import json
import re
import socket
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

_all = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: [x for x in _all(*a, **k) if x[0] == socket.AF_INET]     # IPv6 to these servers fails now and then
YEARS = range(2019, 2027)
OVER_A_YEAR = """RevenueFromContractWithCustomerExcludingAssessedTax Revenues RevenueFromContractWithCustomerIncludingAssessedTax SalesRevenueNet
    RevenuesNetOfInterestExpense NetIncomeLoss ProfitLoss OperatingIncomeLoss GrossProfit CostOfRevenue CostOfGoodsAndServicesSold
    NetCashProvidedByUsedInOperatingActivities PaymentsToAcquirePropertyPlantAndEquipment PaymentsToAcquireProductiveAssets
    InterestExpense InterestExpenseNonoperating InterestExpenseDebt InterestPaidNet IncomeTaxExpenseBenefit PaymentsForRepurchaseOfCommonStock PaymentsOfDividends
    PaymentsOfDividendsCommonStock ShareBasedCompensation""".split()
ON_A_DAY = """Assets Liabilities StockholdersEquity StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest AssetsCurrent LiabilitiesCurrent
    LongTermDebt LongTermDebtNoncurrent LongTermDebtCurrent DebtCurrent CashAndCashEquivalentsAtCarryingValue RetainedEarningsAccumulatedDeficit""".split()

# SIC codes, in words people use: the last code of each stretch, and what it is
SECTORS = [(999, "Farming"), (1299, "Mining"), (1399, "Oil and gas"), (1499, "Mining"), (1799, "Building"), (2199, "Food, drink and tobacco"),
           (2399, "Clothes and textiles"), (2599, "Wood and furniture"), (2799, "Paper and print"), (2829, "Chemicals"), (2834, "Drugs"), (2835, "Medical devices"), (2836, "Drugs"), (2899, "Chemicals"),
           (2999, "Oil and gas"), (3020, "Rubber and plastic"), (3021, "Clothes and textiles"), (3099, "Rubber and plastic"), (3199, "Clothes and textiles"), (3399, "Materials and metals"), (3499, "Materials and metals"), (3569, "Machinery"),
           (3579, "Computers and chips"), (3599, "Machinery"), (3659, "Electrical"), (3679, "Computers and chips"), (3699, "Electrical"), (3799, "Vehicles and aircraft"),
           (3829, "Instruments"), (3851, "Medical devices"), (3999, "Other goods"), (4799, "Transport"), (4899, "Phone, cable and media"), (4999, "Power, water and waste"),
           (5199, "Wholesale"), (5799, "Shops"), (5899, "Restaurants"), (5999, "Shops"), (6999, "Finance and property"), (7369, "Business services"), (7379, "Software and internet"),
           (7799, "Business services"), (7999, "Leisure"), (8099, "Health care"), (8999, "Business services"), (9999, "Other")]


def sector(sic: int) -> str:
    return next(name for last, name in SECTORS if sic <= last)


def proper(name: str) -> str:
    """'TJX COMPANIES INC /DE/' as 'Tjx Companies Inc'. Half of them are filed in capitals."""
    name = re.sub(r"\s*(\([A-Z]{2}\)|[/\\][A-Za-z ]{0,4}[/\\]?)\s*$", "", name).strip()
    letters = [c for c in name if c.isalpha()]
    if sum(c.isupper() for c in letters) < 0.6 * len(letters):
        return name
    short = set("INC CO CORP LTD THE OF AND NEW OIL GAS AIR PET DOT SON BIG SUN RED ONE CAR SEA SKY KEY ALL OLD DAY WAY ICE FOX ARC BOX FIT HUB JET LAB NET PRO TOP WEB".split())
    return " ".join(w.capitalize() if len(w.strip(".,")) > 3 and "&" not in w or w.strip(".,") in short else w for w in name.split())


def frames():
    """(tag, unit, period) for every number wanted."""
    for tag in OVER_A_YEAR:
        yield from ((tag, "USD", f"CY{y}") for y in YEARS)
    yield from (("WeightedAverageNumberOfDilutedSharesOutstanding", "shares", f"CY{y}") for y in YEARS)
    for tag in ON_A_DAY:        # companies close their books in different months
        yield from ((tag, "USD", f"CY{y}Q{q}I") for y in YEARS for q in range(1, 5))
    for tag in (*OVER_A_YEAR[:3], "NetIncomeLoss"):
        yield from ((tag, "USD", f"CY{y}Q{q}") for y in (2025, 2026) for q in (2, 3))


def get(url: str, path: Path, keep=lambda said: said) -> str:
    if path.exists():
        return "had"
    for attempt in range(5):
        time.sleep(0.35)      # with three at a time, well under the ten a second the SEC allows
        try:
            ask = urllib.request.Request(url, headers={"User-Agent": "stock-research-script/1.0"})
            with urllib.request.urlopen(ask, timeout=60) as reply:
                body = reply.read()
            path.write_text(json.dumps(keep(json.loads(body))), encoding="utf-8")
            return "got"
        except urllib.error.HTTPError as error:
            if error.code == 404:
                path.write_text("null")
                return "none"
            time.sleep(10 * (attempt + 1) if error.code in (403, 429) else 2)
        except (OSError, ValueError):
            time.sleep(2 * (attempt + 1))
    return "failed"


def about(said: dict) -> dict:
    forms = ((said.get("filings") or {}).get("recent") or {}).get("form") or []
    return {key: said.get(key) for key in ("name", "tickers", "exchanges", "sic", "sicDescription")} | {"yearly": next((f for f in forms if f in ("10-K", "20-F", "40-F")), None)}


def run(jobs, workers: int = 3) -> None:
    jobs, tally = list(jobs), {}
    with ThreadPoolExecutor(workers) as pool:
        for i, said in enumerate(pool.map(lambda job: get(*job), jobs), 1):
            tally[said] = tally.get(said, 0) + 1
            if i % 100 == 0 or i == len(jobs):
                print(i, "of", len(jobs), tally, flush=True)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    (folder / "companies").mkdir(parents=True, exist_ok=True)
    run((f"https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/{unit}/{when}.json", folder / f"{tag}_{when}.json") for tag, unit, when in frames())
    run((f"https://data.sec.gov/api/xbrl/frames/dei/EntityCommonStockSharesOutstanding/shares/CY2026Q{q}I.json", folder / f"EntityCommonStockSharesOutstanding_CY2026Q{q}I.json")
        for q in range(1, 5))
    run((f"https://data.sec.gov/api/xbrl/frames/dei/EntityPublicFloat/USD/CY{y}Q{q}I.json", folder / f"EntityPublicFloat_CY{y}Q{q}I.json") for y in (2025, 2026) for q in range(1, 5))

    def has(tag: str, year: int, least: float = -1e18) -> set[int]:
        found = json.loads((folder / f"{tag}_CY{year}.json").read_text(encoding="utf-8")) or {"data": []}
        return {row["cik"] for row in found["data"] if row["val"] >= least}
    sales = set().union(*(has(tag, 2025, 10e6) for tag in OVER_A_YEAR[:5]))      # $10 million of them, or the ratios mean little
    earned = has("NetIncomeLoss", 2025) | has("ProfitLoss", 2025)
    run((f"https://data.sec.gov/submissions/CIK{cik:010d}.json", folder / "companies" / f"{cik}.json", about)
        for cik in sorted(sales & earned & has("NetCashProvidedByUsedInOperatingActivities", 2025)))
