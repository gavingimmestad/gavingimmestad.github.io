"""Finds who supplies whom, and who uses what, in the words of companies' own annual reports. Writes chain/links.json.

    python tools/links.py FOLDER     # keeps every answer in FOLDER, so it can be stopped and run again

It asks the SEC's full-text search which 10-Ks from the last year contain phrases like "sales to Boeing" or "rely on TSMC".
The search says which report has the words, not the sentence around them, so the page shows the words and links to the report.
"""

import hashlib
import json
import re
import sys
import urllib.parse
from pathlib import Path

from filings import proper, run, sector

ROOT = Path(__file__).resolve().parents[1]
SINCE, UNTIL = "2025-12-01", "2026-12-20"
# what a company writes about somebody it sells to, and about somebody it buys from. {} is the other company.
SELLS = ["{} accounted for", "{} represented", "{} comprised", "sales to {}", "revenue from {}", "revenues from {}", "receivable from {}", "largest customer, {}", "customer, {}",
         "customers, including {}", "customers including {}", "customers such as {}", "customers include {}", "customers are {}", "supplier to {}", "we sell to {}", "loss of {}",
         "products to {}", "services to {}", "shipments to {}", "deliveries to {}"]
BUYS = ["purchased from {}", "purchase from {}", "purchases from {}", "purchasing from {}", "supplied by {}", "provided by {}", "supplier, {}", "suppliers, including {}", "suppliers including {}",
        "suppliers such as {}", "suppliers include {}", "hosted by {}", "licensed from {}", "foundries, including {}", "foundries such as {}", "franchise agreement with {}",
        "sourced from {}", "procured from {}", "contract manufacturer, {}", "contract manufacturers, including {}", "contract manufacturers such as {}", "deliveries from {}", "orders with {}", "order with {}"]      # "vendors such as {}" is left out: it's usually about rivals
LEANS = ["rely on {}", "depend on {}", "dependent on {}", "reliance on {}"]
SOLD_TO = ("Wholesale", "Drugs", "Oil and gas", "Transport")      # sellers lean on these as often as buyers do, so LEANS isn't asked about them
# read and turned down: egg shells, rivals' market shares, a payment for a licence, and a warehouse firm that may be the one paying
WRONG = ("CALM loss of Shell", "PEP The Coca-Cola Company represented", "PCVX Pfizer comprised", "IRON AbbVie comprised", "BTOC FedEx accounted for", "BTOC UPS accounted for", "ASPN GM represented")
MADE = ["manufactured by {}", "fabricated by {}", "products from {}"]      # "made by {}" is left out: it's usually a payment
USES = ["we use {}", "we utilize {}", "our use of {}", "use of {}", "using {}", "hosted on {}", "hosted by {}", "hosted in {}", "hosted with {}", "built on {}", "powered by {}", "run on {}", "runs on {}",
        "provided by {}", "rely on {}", "reliance on {}", "operate on {}", "deployed on {}", "migrated to {}", "implementation of {}", "implemented {}",
        "{} to host", "operated by {}", "managed by {}", "uses {}", "utilize {}", "utilizes {}", "leverage {}", "leveraging {}", "rely upon {}", "depend on {}", "dependent on {}", "migration to {}"]
# ticker (or nothing, if it isn't listed in the US) | what it does | makes goods? | the names reports use
HUBS = """
WMT|Shops||Walmart;Wal-Mart
AMZN|Shops||Amazon;Amazon.com
COST|Shops||Costco
TGT|Shops||Target Corporation
HD|Shops||Home Depot;The Home Depot
LOW|Shops||Lowe's
KR|Shops||Kroger
ACI|Shops||Albertsons
CVS|Shops||CVS;CVS Health
|Shops||Walgreens
BBY|Shops||Best Buy
DG|Shops||Dollar General
DLTR|Shops||Dollar Tree
AZO|Shops||AutoZone
ORLY|Shops||O'Reilly
TSCO|Shops||Tractor Supply
CHWY|Shops||Chewy
MCD|Restaurants||McDonald's
SBUX|Restaurants||Starbucks
SYY|Wholesale|makes|Sysco
USFD|Wholesale|makes|US Foods
MCK|Wholesale|makes|McKesson;McKesson Corporation
COR|Wholesale|makes|Cencora;AmerisourceBergen
CAH|Wholesale|makes|Cardinal Health
ARW|Wholesale|makes|Arrow Electronics
AVT|Wholesale|makes|Avnet
SNX|Wholesale|makes|TD Synnex
INGM|Wholesale|makes|Ingram Micro
CDW|Wholesale|makes|CDW
AAPL|Computers and chips|makes|Apple;Apple Inc
MSFT|Software and internet|makes|Microsoft;Microsoft Corporation
GOOGL|Software and internet|makes|Google;Alphabet
META|Software and internet||Meta Platforms;Facebook
ORCL|Software and internet|makes|Oracle
IBM|Software and internet|makes|IBM
|Software and internet||OpenAI
|Software and internet||Anthropic
CRWV|Software and internet||CoreWeave
NVDA|Computers and chips|makes|NVIDIA;NVIDIA Corporation
INTC|Computers and chips|makes|Intel;Intel Corporation
AMD|Computers and chips|makes|AMD;Advanced Micro Devices
QCOM|Computers and chips|makes|Qualcomm
AVGO|Computers and chips|makes|Broadcom
MU|Computers and chips|makes|Micron
TXN|Computers and chips|makes|Texas Instruments
|Computers and chips|makes|Samsung;Samsung Electronics
|Computers and chips|makes|SK Hynix;SK hynix Inc
TSM|Computers and chips|makes|TSMC;Taiwan Semiconductor Manufacturing Company;Taiwan Semiconductor
GFS|Computers and chips|makes|GlobalFoundries
ASML|Computers and chips|makes|ASML
AMAT|Computers and chips|makes|Applied Materials
LRCX|Computers and chips|makes|Lam Research;Lam Research Corporation
|Computers and chips|makes|Tokyo Electron
CSCO|Computers and chips|makes|Cisco;Cisco Systems
DELL|Computers and chips|makes|Dell;Dell Technologies
HPQ|Computers and chips|makes|HP Inc
HPE|Computers and chips|makes|Hewlett Packard Enterprise;HPE
SMCI|Computers and chips|makes|Supermicro;Super Micro Computer
|Computers and chips|makes|Lenovo
|Computers and chips|makes|Foxconn;Hon Hai
JBL|Computers and chips|makes|Jabil
SANM|Computers and chips|makes|Sanmina
CLS|Computers and chips|makes|Celestica
ANET|Computers and chips|makes|Arista;Arista Networks
CIEN|Computers and chips|makes|Ciena
NOK|Computers and chips|makes|Nokia
ERIC|Computers and chips|makes|Ericsson
SONY|Computers and chips|makes|Sony
|Leisure|makes|Nintendo
T|Phone, cable and media||AT&T
VZ|Phone, cable and media||Verizon
TMUS|Phone, cable and media||T-Mobile
CMCSA|Phone, cable and media||Comcast
CHTR|Phone, cable and media||Charter Communications
NFLX|Phone, cable and media||Netflix
DIS|Phone, cable and media||Disney
TSLA|Vehicles and aircraft|makes|Tesla
GM|Vehicles and aircraft|makes|General Motors;GM
F|Vehicles and aircraft|makes|Ford;Ford Motor Company
STLA|Vehicles and aircraft|makes|Stellantis
TM|Vehicles and aircraft|makes|Toyota
HMC|Vehicles and aircraft|makes|Honda
|Vehicles and aircraft|makes|Volkswagen
|Vehicles and aircraft|makes|BMW
|Vehicles and aircraft|makes|Hyundai
|Vehicles and aircraft|makes|Mercedes-Benz
PCAR|Vehicles and aircraft|makes|PACCAR
|Vehicles and aircraft|makes|Daimler Truck;Daimler
|Vehicles and aircraft|makes|Volvo
CMI|Machinery|makes|Cummins
CAT|Machinery|makes|Caterpillar
DE|Machinery|makes|John Deere;Deere
BA|Vehicles and aircraft|makes|Boeing;The Boeing Company
|Vehicles and aircraft|makes|Airbus
LMT|Vehicles and aircraft|makes|Lockheed Martin
NOC|Vehicles and aircraft|makes|Northrop Grumman
GD|Vehicles and aircraft|makes|General Dynamics
RTX|Vehicles and aircraft|makes|RTX;Raytheon;Pratt & Whitney
GE|Vehicles and aircraft|makes|GE Aerospace
|Vehicles and aircraft|makes|Rolls-Royce
LHX|Vehicles and aircraft|makes|L3Harris
SPCX|Vehicles and aircraft|makes|SpaceX
HON|Vehicles and aircraft|makes|Honeywell
GEV|Machinery|makes|GE Vernova
|Machinery|makes|Siemens
|Machinery|makes|Vestas
FSLR|Electrical|makes|First Solar
|Electrical|makes|CATL;Contemporary Amperex
|Electrical|makes|LG Energy Solution
XOM|Oil and gas||ExxonMobil;Exxon Mobil;Exxon
CVX|Oil and gas||Chevron
SHEL|Oil and gas||Shell
COP|Oil and gas||ConocoPhillips
PSX|Oil and gas||Phillips 66
MPC|Oil and gas||Marathon Petroleum
VLO|Oil and gas||Valero
OXY|Oil and gas||Occidental
|Oil and gas||Saudi Aramco;Aramco
HAL|Oil and gas|makes|Halliburton
SLB|Oil and gas|makes|Schlumberger;SLB
BKR|Oil and gas|makes|Baker Hughes
PFE|Drugs|makes|Pfizer
MRK|Drugs|makes|Merck
JNJ|Drugs|makes|Johnson & Johnson;Janssen
LLY|Drugs|makes|Eli Lilly;Lilly
NVO|Drugs|makes|Novo Nordisk
ABBV|Drugs|makes|AbbVie
|Drugs|makes|Roche;Genentech
NVS|Drugs|makes|Novartis
BMY|Drugs|makes|Bristol-Myers Squibb
|Drugs|makes|Lonza
|Drugs|makes|Catalent
TMO|Instruments|makes|Thermo Fisher;Thermo Fisher Scientific
MDT|Medical devices|makes|Medtronic
UNH|Health care||UnitedHealthcare;UnitedHealth Group;UnitedHealth
DGX|Health care||Quest Diagnostics
FDX|Transport||FedEx
UPS|Transport||UPS;United Parcel Service
DAL|Transport||Delta Air Lines
UAL|Transport||United Airlines
AAL|Transport||American Airlines
UNP|Transport||Union Pacific
KO|Food, drink and tobacco|makes|Coca-Cola;The Coca-Cola Company
PEP|Food, drink and tobacco|makes|PepsiCo
|Food, drink and tobacco|makes|Nestle;Nestlé
PG|Chemicals|makes|Procter & Gamble;P&G
NKE|Clothes and textiles|makes|Nike;NIKE, Inc
GLW|Materials and metals|makes|Corning
NUE|Materials and metals|makes|Nucor
"""
# whose it is (a name above, or a new one) | what kind of thing | how it's asked: uses, or just names | the words
PRODUCTS = """
Amazon|Cloud|uses|Amazon Web Services;AWS
Microsoft|Cloud|uses|Microsoft Azure;Azure
Google|Cloud|uses|Google Cloud;Google Cloud Platform
Oracle|Cloud|uses|Oracle Cloud;Oracle Cloud Infrastructure
Snowflake|Data|uses|Snowflake
Databricks|Data|uses|Databricks
Salesforce|Business software|uses|Salesforce;Salesforce.com
Workday|Business software|uses|Workday
ServiceNow|Business software|uses|ServiceNow
SAP|Business software|uses|SAP;SAP S/4HANA;S/4HANA
Oracle|Business software|uses|NetSuite;Oracle NetSuite
Microsoft|Business software|uses|Microsoft 365;Office 365
Shopify|Business software|uses|Shopify
OpenAI|AI|uses|ChatGPT
Microsoft|AI|uses|Microsoft Copilot;Copilot
NVIDIA|AI|names|NVIDIA GPUs;NVIDIA H100;NVIDIA GB200;NVIDIA Blackwell
CrowdStrike|Security|uses|CrowdStrike;CrowdStrike Falcon
Microsoft|Security|uses|Microsoft Defender
Okta|Security|uses|Okta
KnowBe4|Security|uses|KnowBe4
Arctic Wolf|Security|uses|Arctic Wolf
Stripe|Payments|uses|Stripe
Apple|Payments|names|Apple Pay
Twilio|Payments and messages|uses|Twilio
Cadence|Chip design|names|Cadence Design Systems
Synopsys|Chip design|names|Synopsys
Arm|Chip design|names|Arm architecture;Arm Cortex;Arm Neoverse;Arm-based processor;Arm-based processors;Arm-based CPU;Arm-based CPUs;Arm-based server
Boeing|Aircraft|names|Boeing 737;737 MAX;B737
Boeing|Aircraft|names|Boeing 787;787 Dreamliner;B787
Boeing|Aircraft|names|Boeing 777;777X
Airbus|Aircraft|names|Airbus A320;A320neo;A321neo
Airbus|Aircraft|names|Airbus A350;A350
Embraer|Aircraft|names|Embraer 175;E175
Lockheed Martin|Defence|names|F-35 Lightning;F-35 program;F-35 aircraft;F-35 Joint Strike Fighter;Joint Strike Fighter;F-35 fighter
RTX|Engines|names|Pratt & Whitney GTF;GTF engine;geared turbofan
GE Aerospace|Engines|names|LEAP engine;LEAP-1A;LEAP-1B
Intuitive|Medical|names|da Vinci surgical
Novo Nordisk|Drugs|names|Ozempic;Wegovy
Eli Lilly|Drugs|names|Mounjaro;Zepbound
"""


def distinct(words: list[str]) -> list[str]:
    """Without the ones another already says: "customer, Boeing" beside "largest customer, Boeing". The search doesn't see commas, so neither does this."""
    plain = [re.sub(r"[^\w &']", "", w).lower() for w in words]
    return [w for i, w in enumerate(words) if not any(plain[i] in p and (plain[i] != p or j < i) for j, p in enumerate(plain) if j != i)]


def table(text: str) -> list[list[str]]:
    return [line.split("|") for line in text.strip().splitlines()]


def buys(kind: str, makes: bool, name: str) -> list[str]:
    """What to ask about buying from it. Nobody buys supplies from a shop, but they do rent Amazon's computers. Drug makers' rivals write "manufactured by" too."""
    if kind in ("Shops", "Restaurants") and name != "Amazon":
        return []
    return BUYS + (LEANS if kind not in SOLD_TO else []) + (MADE if makes and kind != "Drugs" else [])


def question(phrases: list[str], start: int = 0) -> str:
    return "https://efts.sec.gov/LATEST/search-index?" + urllib.parse.urlencode({"q": " OR ".join(f'"{p}"' for p in phrases), "forms": "10-K", "dateRange": "custom",
                                                                                "startdt": SINCE, "enddt": UNTIL, **({"from": start} if start else {})})


def keep(said: dict) -> dict:
    """Only what's used, and only the report itself: its exhibits are contracts and lists of subsidiaries."""
    hits = said["hits"]
    return {"total": hits["total"]["value"], "hits": [
        {"id": h["_id"], "who": s["display_names"][0], "cik": int(s["ciks"][0]), "sic": int((s["sics"] or [0])[0]), "date": s["file_date"]}
        for h in hits["hits"] if (s := h["_source"])["file_type"] in ("10-K", "10-K/A", "EX-13", "EX-13.1")]}


class Asker:
    def __init__(self, folder: Path):
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)

    def path(self, url: str) -> Path:
        return self.folder / (hashlib.sha1(url.encode()).hexdigest()[:20] + ".json")

    def ask(self, groups: list[list[str]], start: int = 0) -> list[dict]:
        urls = [question(g, start) for g in groups]
        run([(u, self.path(u), keep) for u in urls], workers=8)
        return [json.loads(self.path(u).read_text(encoding="utf-8")) if self.path(u).exists() else {"total": 0, "hits": []} for u in urls]

    def phrases(self, wanted: list[str]) -> dict[str, list[dict]]:
        """Each phrase's reports. Asked six at a time first, because most phrases are in none."""
        wanted = list(dict.fromkeys(wanted))
        groups = [wanted[i:i + 6] for i in range(0, len(wanted), 6)]
        some = [p for g, said in zip(groups, self.ask(groups)) if said["total"] for p in g]
        found = dict(zip(some, self.ask([[p] for p in some])))
        for start in (100, 200, 300, 400):      # shortcut: stops at 500 reports a phrase, and the most any has is 48. Go on past that if one gets near it
            more = [p for p in some if found[p]["total"] > start]
            for p, said in zip(more, self.ask([[p] for p in more], start)):
                found[p]["hits"] += said["hits"]
        return {p: said["hits"] for p, said in found.items() if said["hits"]}


def filer(hit: dict) -> tuple[str, str] | None:
    """('Hormel Foods Corp', 'HRL') from 'HORMEL FOODS CORP /DE/  (HRL)  (CIK 0000048465)'. None if it has no ticker."""
    m = re.match(r"(.*?)\s*\(([A-Z0-9.\-]+)(?:,[^)]*)?\)\s*\(CIK", hit["who"])
    return (proper(m[1]), {"GOOG": "GOOGL"}.get(m[2], m[2])) if m else None      # Alphabet's two kinds of share


if __name__ == "__main__":
    asker = Asker(Path(sys.argv[1]) / "links")
    hubs = [(t, kind, bool(makes), names.split(";")) for t, kind, makes, names in table(HUBS)]
    products = [(owner, kind, how, names.split(";")) for owner, kind, how, names in table(PRODUCTS)]
    fill = lambda templates, names: [t.format(n) for n in names for t in templates]
    asked = [p for _, kind, makes, names in hubs for p in fill(SELLS + buys(kind, makes, names[0]), names)] + [p for *_, how, names in products for p in (names if how == "names" else fill(USES, names))]
    print(len(asked), "phrases", flush=True)
    found = asker.phrases(asked)

    companies, links = {}, {}

    def note(hit: dict, kind: str, other: int, words: str) -> None:
        if not (who := filer(hit)):
            return
        name, ticker = who
        companies.setdefault(ticker, [name, sector(hit["sic"])])
        key = (ticker, kind, other)
        if hit["date"] >= links.get(key, ("",))[0]:
            old = links[key][2] if key in links and links[key][0] == hit["date"] else []
            links[key] = (hit["date"], hit["id"], old + [words] if words not in old else old, hit["cik"])

    for i, (ticker, kind, makes, names) in enumerate(hubs):
        for name in names:
            for templates, way in ((SELLS, "sells"), (buys(kind, makes, names[0]), "buys")):
                for t in templates:
                    for hit in found.get(t.format(name), []):
                        who = filer(hit)
                        if not who or (ticker and who[1] == ticker) or re.search(rf"\b{re.escape(names[0])}\b", who[0], re.I):
                            continue
                        if f"{who[1]} {t.format(name)}" in WRONG:
                            continue
                        if t in LEANS and kind == sector(hit["sic"]) == "Vehicles and aircraft":
                            continue      # a parts maker "dependent on Ford" is selling to it
                        # a shop or wholesaler that writes "Nike accounted for 20%" means of what it bought
                        turned = way == "sells" and t.startswith("{}") and makes and 5000 <= hit["sic"] <= 5999
                        note(hit, "buys" if turned else way, i, t.format(name))
    for i, (owner, kind, how, names) in enumerate(products):
        for name in names:
            for p in [name] if how == "names" else fill(USES, [name]):
                for hit in found.get(p, []):
                    who = filer(hit)
                    if who and not re.search(rf"\b{re.escape(owner)}\b", who[0], re.I):
                        note(hit, "uses", i, p)
    for (ticker, way, i), (_, _, words, _) in list(links.items()):      # a seller that leans on its customer, or quotes figures "provided by" it, isn't buying from it
        if way == "buys" and (ticker, "sells", i) in links and all(w.startswith(tuple(t[:-3] for t in LEANS + ["provided by {}"])) for w in words):
            del links[ticker, way, i]
    out = {
        "since": SINCE, "until": UNTIL, "companies": companies,
        "hubs": [{"ticker": t or None, "name": names[0], "also": names[1:], "sector": kind} for t, kind, _, names in hubs],
        "products": [{"name": names[0], "owner": owner, "kind": kind, "how": how} for owner, kind, how, names in products],
        # who wrote it, what they do (sells to, buys from or uses), number of the hub or product, their words, the report
        "links": [[t, kind, other, distinct(words)[:4], f"{cik}/{report.replace('-', '', 2).replace(':', '/')}"] for (t, kind, other), (_, report, words, cik) in sorted(links.items())],
    }
    (ROOT / "chain").mkdir(exist_ok=True)
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False)
    (ROOT / "chain/links.json").write_text(text + "\n", encoding="utf-8", newline="\n")
    print(len(links), "links from", len(companies), "companies,", len(text) // 1024, "KB")
