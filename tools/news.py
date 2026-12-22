"""Writes news.json, the dates in the calendar at the end of the markets section, from the agencies' own calendars.

    pip install pypdfium2
    python tools/news.py

The Labor Department's dates come from the White House's schedule of the year's main releases, because bls.gov turns
scripts away. It comes out every autumn at a new address, so change SCHEDULE then. Run this again if a date moves.
"""

import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import pypdfium2

ROOT = Path(__file__).resolve().parents[1]
SCHEDULE = "https://www.whitehouse.gov/wp-content/uploads/2026/10/FY2027-PFEI.pdf"
NEW_YORK = ZoneInfo("America/New_York")


def get(url):
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as reply:
        return reply.read()


def utc(day, clock="8:30 AM"):
    local = datetime.strptime(f"{day} {clock}", "%B %d %Y %I:%M %p").replace(tzinfo=NEW_YORK)
    return local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def fed():
    """The second day of each meeting, when the decision comes out. Strategy meetings, like October 2027's, are left out."""
    page = get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm").decode()
    for year in re.split(r"(?=\d{4} FOMC Meetings</a>)", page)[1:]:
        for row in year.split("fomc-meeting__month")[1:]:
            day = re.search(r"<strong>[^<]*?(\w+)</strong>.*?__date[^>]*>\d+-(\d+)", row, re.S)
            if day and int(year[:4]) >= date.today().year and "Strategy Meeting" not in row:
                yield utc(f"{day[1]} {day[2]} {year[:4]}", "2:00 PM")


def commerce():
    releases = json.loads(get("https://apps.bea.gov/API/signup/release_dates.json"))
    for kind, name in (("gdp", "Gross Domestic Product"), ("pce", "Personal Income and Outlays")):
        yield kind, [datetime.fromisoformat(d).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
                     for d in releases[name]["release_dates"]]


def retail():
    page = re.sub(r"<[^>]+>|\s+", " ", get("https://www.census.gov/economic-indicators/calendar-listview.html").decode())
    for month_day, year, clock in re.findall(
            r"Advance Monthly Sales for Retail and Food Services\s+(\w+ \d+), (\d{4})\s+(\d+:\d+ [AP]M)", page):
        yield utc(f"{month_day} {year}", clock)


def labor():
    text = "".join(page.get_textpage().get_text_range() for page in pypdfium2.PdfDocument(get(SCHEDULE)))
    year = re.search(r"INDICATORS FOR (\d{4})", text)[1]
    for kind, name in (("jobs", "The Employment Situation"), ("cpi", "Consumer Price Index"), ("ppi", "Producer Price Indexes")):
        days = re.search(name + r"\s*\(Data are for previous month\)\s*((?:\d+\s+){12})", text)[1].split()
        yield kind, [utc(f"{date(2000, i + 1, 1):%B} {day} {year}") for i, day in enumerate(days)]


if __name__ == "__main__":
    dates = {"fed": fed(), "retail": retail(), **dict(commerce()), **dict(labor())}
    today = date.today().isoformat()
    dates = {kind: sorted({d for d in times if d >= today}) for kind, times in dates.items()}
    for kind, times in dates.items():
        print(f"{kind}: {len(times)} dates, {times[0]} to {times[-1]}", file=sys.stderr)
    (ROOT / "news.json").write_text(json.dumps({"checked": today, "dates": dates}, separators=(",", ":")) + "\n", encoding="utf-8")
