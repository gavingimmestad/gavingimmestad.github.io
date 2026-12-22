"""Writes work/models.xlsx: the bank, the loan and the loan book again, in live Excel formulas, checked against the code.

    pip install openpyxl -e ../bank-alm -e ../credit-risk
    python tools/workbook.py

It needs Windows with Excel, which calculates the workbook and saves it, and Node, for the loan. Excel writes the name
of whoever's using it and the folder it worked in into every file it saves, so the last step takes them out.
"""

import csv
import json
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

from bankalm import bootstrap, delta_nii, eve, eve_scenarios, position
from bankalm.measures import nii
from creditrisk import read_csv
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[1]
BOOK = ROOT.parent / "credit-risk" / "examples" / "loan_book.csv"
ASK = """
import { after, PAR, START, TENORS, TIER1 } from './tenor/bank.js';
import { ASKED, BANK, COMPANY, cushion, price, simulate, year } from './covenant/engine.js';
const study = (loan) => { const risk = simulate(COMPANY, loan);
  return { loan, risk, price: price(loan, risk), year: year(COMPANY, loan), room: cushion(COMPANY, loan) }; };
console.log(JSON.stringify({ tenors: TENORS, par: PAR, tier1: TIER1, positions: after(START), company: COMPANY, bank: BANK,
  loans: [ASKED, { ...ASKED, years: 10, keep: 1900 }].map(study) }));
"""
SCENARIOS = ["parallel up", "parallel down", "steepener", "flattener", "short up", "short down"]
SPEED = {"base": 1, "parallel up": 0, "parallel down": 2, "steepener": 0, "flattener": 2, "short up": 0, "short down": 2}

ARIAL = "Arial"
HEAD = PatternFill("solid", fgColor="1B2A41")
TYPE_HERE = PatternFill("solid", fgColor="FFF6CC")
MONEY, PCT, PCT2, TIMES = "#,##0.0;(#,##0.0);-", "0.0%;(0.0%);-", "0.00%;(0.00%);-", '0.00"x"'
THOUSANDS = "#,##0;(#,##0);-"


def put(ws, cell, value, kind="", fmt=None, wrap=False):
    """One cell. `kind` is head, title, input (type here), link (from another sheet), bold, note or nothing."""
    c = ws[cell]
    c.value = value
    colour = {"head": "FFFFFF", "input": "0000FF", "fixed": "0000FF", "link": "008000", "note": "5D6377"}.get(kind, "000000")
    c.font = Font(name=ARIAL, size=16 if kind == "title" else 10, bold=kind in ("head", "title", "bold", "section"), color=colour)
    if kind == "head":
        c.fill = HEAD
    if kind == "input":
        c.fill = TYPE_HERE
    if fmt:
        c.number_format = fmt
    c.alignment = Alignment(wrap_text=wrap or kind == "head", vertical="top" if wrap else "center", horizontal="center" if kind == "head" else "right" if str(value).endswith('"yes","NO")') else None)
    return c


def heads(ws, row, names, first=1):
    for i, name in enumerate(names):
        put(ws, f"{letter(first + i)}{row}", name, "head")


def widths(ws, sizes):
    for column, size in sizes.items():
        ws.column_dimensions[column].width = size


def curve_sheet(wb, data):
    ws = wb.create_sheet("Curve")
    put(ws, "A1", "The yield curve, and Basel's six shocks to it", "title")
    put(ws, "A2", "Par yields in, discount factors out. Past six months each bond pays twice a year and has to price at 100. Between two maturities the forward rate is flat, "
                  "so one number (x, the discount for each half-year) prices the next bond, and five steps of Newton's method find it.", "note")
    heads(ws, 4, ["Years", "Par yield", "Half-years since last", "Half-yearly discounts, summed", "x, first guess", "Step 1", "Step 2", "Step 3", "Step 4", "Step 5", "Discount", "Log of it", "Zero rate", "Bond prices at"])
    put(ws, "A5", 0)
    put(ws, "K5", 1)
    put(ws, "L5", 0)
    for i, (years, par) in enumerate(zip(data["tenors"], data["par"])):
        r, p = 6 + i, 5 + i
        put(ws, f"A{r}", "=1/12" if i == 0 else years, "fixed", "0.00")
        put(ws, f"B{r}", par, "input", PCT2)
        if years <= 0.5:
            put(ws, f"K{r}", f"=1/(1+B{r}*A{r})", fmt="0.000000")
            if years == 0.5:
                put(ws, f"D{r}", f"=K{r}", fmt="0.0000")
            put(ws, f"N{r}", f"=100*K{r}*(1+B{r}*A{r})", fmt="0.0000")
        else:
            put(ws, f"C{r}", f"=2*(A{r}-A{p})")
            put(ws, f"E{r}", f"=1/(1+B{r}/2)", fmt="0.000000")
            for old, new in zip("EFGHI", "FGHIJ"):
                x, n, half, d = f"{old}{r}", f"$C{r}", f"$B{r}/2", f"$K{p}"
                price = f"{half}*($D{p}+{d}*{x}*(1-{x}^{n})/(1-{x}))+{d}*{x}^{n}-1"
                slope = f"{d}*({half}*(1-({n}+1)*{x}^{n}+{n}*{x}^({n}+1))/(1-{x})^2+{n}*{x}^({n}-1))"
                put(ws, f"{new}{r}", f"={x}-({price})/({slope})", fmt="0.000000")
            put(ws, f"D{r}", f"=D{p}+K{p}*J{r}*(1-J{r}^C{r})/(1-J{r})", fmt="0.0000")
            put(ws, f"K{r}", f"=K{p}*J{r}^C{r}", fmt="0.000000")
            put(ws, f"N{r}", f"=100*(B{r}/2*D{r}+K{r})", fmt="0.0000")
        put(ws, f"L{r}", f"=LN(K{r})", fmt="0.0000")
        put(ws, f"M{r}", f"=-L{r}/A{r}", fmt=PCT2)
    rule = DataValidation(type="decimal", operator="between", formula1="0.0001", formula2="0.25", showErrorMessage=True, error="A yield between 0.01% and 25%.")
    ws.add_data_validation(rule)
    rule.add("B6:B16")
    put(ws, "A18", "Shock sizes", "section")
    for r, (name, size, why) in enumerate((("Every rate", 0.02, "Basel's sizes for the dollar, in force since January 2026 (BCBS d578)."), ("Short rates, at most", 0.03, "Fades as e^(-t/4)."), ("Long rates, at most", 0.0225, "Builds as 1 - e^(-t/4).")), 19):
        put(ws, f"A{r}", name)
        put(ws, f"C{r}", size, "input", PCT2)
        put(ws, f"D{r}", why, "note")
    put(ws, "A23", "Every month for thirty years. Shocked rates never go below -1% today, rising to zero at 20 years, unless they're there already.", "note")
    heads(ws, 24, ["Month", "Years", "Row above", "Log discount", "Zero rate", "Short shock", "Long shock", "Floor", "As it is", *(s.capitalize() for s in SCENARIOS)])
    moves = {"parallel up": "+$C$19", "parallel down": "-$C$19", "steepener": "-0.65*F{r}+0.9*G{r}", "flattener": "+0.8*F{r}-0.6*G{r}", "short up": "+F{r}", "short down": "-F{r}"}
    for m in range(361):
        r = 25 + m
        put(ws, f"A{r}", m if m else "Overnight")
        put(ws, f"B{r}", f"=A{r}/12" if m else "=1/365", fmt="0.000")
        put(ws, f"C{r}", f"=MIN(11,MATCH(B{r},$A$5:$A$16,1))")
        put(ws, f"D{r}", f"=INDEX($L$5:$L$16,C{r})+(B{r}-INDEX($A$5:$A$16,C{r}))/(INDEX($A$5:$A$16,C{r}+1)-INDEX($A$5:$A$16,C{r}))*(INDEX($L$5:$L$16,C{r}+1)-INDEX($L$5:$L$16,C{r}))", fmt="0.0000")
        put(ws, f"E{r}", f"=-D{r}/B{r}", fmt=PCT2)
        put(ws, f"F{r}", f"=$C$20*EXP(-B{r}/4)", fmt=PCT2)
        put(ws, f"G{r}", f"=$C$21*(1-EXP(-B{r}/4))", fmt=PCT2)
        put(ws, f"H{r}", f"=MIN(0,-0.01+0.0005*B{r},E{r})", fmt=PCT2)
        put(ws, f"I{r}", f"=EXP(D{r})", fmt="0.0000")
        for i, s in enumerate(SCENARIOS):
            put(ws, f"{letter(10 + i)}{r}", f"=EXP(-MAX(E{r}{moves[s].format(r=r)},H{r})*B{r})", fmt="0.0000")
    widths(ws, {"A": 11, **{letter(i): 11.5 for i in range(2, 16)}})
    ws.freeze_panes = "C25"
    return ws


# Where each position's cash flows go: name, kind, first column on the Cash flows sheet
FLOWS = [("30-year mortgages", "amortizing", 3), ("Car loans", "amortizing", 9), ("Commercial property loans", "bullet", 15), ("Treasury bonds", "bullet", 16), ("Business loans", "floating", 17),
         ("Home equity lines", "floating", 18), ("Cash, lent overnight", "floating", 19), ("Checking accounts", "deposits", 20), ("Savings accounts", "deposits", 21), ("1-year CDs", "bullet", 22),
         ("3-year CDs", "bullet", 23), ("Home Loan Bank borrowing", "bullet", 24), ("Swap, fixed side", "bullet", 25), ("Swap, floating side", "floating", 26)]
FIRST, LAST = 11, 371     # the overnight row and month 360


# The columns of the Bank sheet's balance sheet
AT = dict(before="B", amount="C", rate="D", years="E", freq="F", early="G", reset="H", stays="I", life="J", beta="K", sign="L")


def bank_sheet(wb, data):
    ws = wb.create_sheet("Bank")
    put(ws, "A1", "A $1.2 billion bank, and what a jump in rates does to it", "title")
    put(ws, "A2", "Millions of dollars. The bank is made up. Change a yellow cell and everything moves. To keep both limits, try a swap of 160 for 10 years and borrow for 10.", "note")
    put(ws, "A4", "What you can do", "section")
    levers = (("Swap: pay fixed, get floating ($m)", 0, None), ("For how many years", 5, "2,5,10"), ("Treasury bonds sold for cash ($m)", 0, None), ("Borrow from the Home Loan Bank for (years)", 2, "2,5,10"))
    for r, (name, value, choices) in enumerate(levers, 5):
        put(ws, f"A{r}", name)
        put(ws, f"B{r}", value, "input", "#,##0")
        rule = (DataValidation(type="list", formula1=f'"{choices}"', showErrorMessage=True, error="2, 5 or 10 years.") if choices
                else DataValidation(type="decimal", operator="between", formula1="0", formula2="200" if r == 7 else "1000", showErrorMessage=True, error="Zero or more, and no more bonds than it has."))
        ws.add_data_validation(rule)
        rule.add(f"B{r}")
    settings = (("Tier 1 capital ($m)", data["tier1"] / 1e6, MONEY, ""), ("Limit on value, share of Tier 1", 0.15, "0%", "Basel's line. US regulators ask each bank to set its own."),
                ("Limit on income, share of a year's", 0.10, "0%", "Mine."), ("The Home Loan Bank charges, over the curve", 0.005, PCT2, ""))
    for r, (name, value, fmt, note) in enumerate(settings, 9):
        put(ws, f"A{r}", name)
        put(ws, f"B{r}", value, "input", fmt)
        put(ws, f"C{r}", note, "note")

    names = [f[0] for f in FLOWS]
    top, bottom, first, last = 29, 28 + len(names), 47, 46 + len(names)
    row = {name: top + i for i, name in enumerate(names)}
    put(ws, "A27", "What it owns and owes", "section")
    heads(ws, 28, ["", "Before", "After what you did", "Rate", "Years", "Payments a year", "Paid off early, a year", "Resets every (years)", "Share that stays", "Stays (years)", "Share of a move it takes", "Owns +1, owes -1"])
    par = lambda years: f"INDEX(Curve!$B$6:$B$16,MATCH({years},Curve!$A$6:$A$16,0))"
    positions = {p["name"]: p for p in data["positions"]}
    for name, r in row.items():
        p, is_swap = positions.get(name, {}), name.startswith("Swap")
        kind = p.get("type", "floating" if "floating" in name else "fixed")
        cell = lambda key, value, how, fmt: put(ws, f"{AT[key]}{r}", value, how, fmt)
        put(ws, f"A{r}", name)
        if not is_swap:
            cell("before", p["balance"] / 1e6, "input", MONEY)
        cell("amount", {"Treasury bonds": f"=B{r}-B7", "Cash, lent overnight": f"=B{r}+B7"}.get(name, "=$B$5" if is_swap else f"=B{r}"), "", MONEY)
        rate = {"Home Loan Bank borrowing": f"={par('B8')}+B12", "Swap, fixed side": f"={par('B6')}", "Swap, floating side": "=Curve!B7"}.get(name)
        cell("rate", rate or p["rate"], "link" if rate else "input", PCT2)
        if kind == "fixed":
            years = {"Home Loan Bank borrowing": "=B8", "Swap, fixed side": "=B6"}.get(name)
            cell("years", years or p["years"], "" if years else "fixed", "0")
            cell("freq", p.get("freq", 2 if is_swap else 12), "fixed", "0")
        if p.get("cpr"):
            cell("early", p["cpr"], "input", PCT)
        if kind == "floating":
            cell("reset", {"Cash, lent overnight": "=1/365", "Swap, floating side": 0.25}.get(name, "=1/12"), "fixed", "0.000")
        if kind == "deposits":
            cell("stays", p["core"], "input", "0%")
            cell("life", p["core_life"], "input", "0.0")
        cell("beta", p.get("beta", 1), "input" if kind == "deposits" else "fixed", "0%")
        cell("sign", -1 if kind == "deposits" or p.get("side") == "liability" or name == "Swap, fixed side" else 1, "fixed", "0")

    put(ws, "A45", "Worth today, on each curve", "section")
    heads(ws, 46, ["", "As it is", *(s.capitalize() for s in SCENARIOS), "Comes due in a year, by time left"])
    for r, (name, kind, column) in enumerate(FLOWS, first):
        at = {key: f"{c}{row[name]}" for key, c in AT.items()}
        put(ws, f"A{r}", f"=A{row[name]}")
        for j, scenario in enumerate(["base", *SCENARIOS]):
            flow, on = letter(column + 2 * SPEED[scenario] + 1 if kind == "amortizing" else column), letter(9 + j)
            put(ws, f"{letter(2 + j)}{r}", f"=${at['sign']}*SUMPRODUCT('Cash flows'!{flow}${FIRST}:{flow}${LAST},Curve!{on}$25:{on}$385)", "link", MONEY)
        owed = letter(column + 2)     # what's left of a loan that pays off bit by bit, at today's speed
        due = {"amortizing": f"=SUMPRODUCT(('Cash flows'!{owed}12:{owed}22-'Cash flows'!{owed}13:{owed}23)*(1-'Cash flows'!$B12:$B22))",
               "bullet": f"=IF({at['years']}<1,{at['amount']}*(1-{at['years']}),0)", "floating": f"={at['amount']}*(1-{at['reset']})", "deposits": f"={at['amount']}"}[kind]
        put(ws, f"I{r}", due, "link" if kind == "amortizing" else "", MONEY)

    put(ws, "A14", "What it does to value", "section")
    heads(ws, 15, ["", "As it is", *(s.capitalize() for s in SCENARIOS)])
    for r, name in enumerate(("Equity value ($m)", "Change ($m)", "Change, share of Tier 1", "Inside the limit?"), 16):
        put(ws, f"A{r}", name, "bold" if r == 18 else "")
    for c in "BCDEFGH":
        put(ws, f"{c}16", f"=SUM({c}{first}:{c}{last})", fmt=MONEY)
        if c != "B":
            put(ws, f"{c}17", f"={c}16-$B16", fmt=MONEY)
            put(ws, f"{c}18", f"={c}17/$B$9", "bold", PCT)
            put(ws, f"{c}19", f'=IF({c}18>=-$B$10,"yes","NO")')
    put(ws, "A21", "What it does to a year's income", "section")
    heads(ws, 22, ["", "As it is", "Down 2 points", "Down 1 point", "Up 1 point", "Up 2 points"])
    for r, name in enumerate(("Interest earned less paid ($m)", "Change, share of a year's", "Inside the limit?"), 23):
        put(ws, f"A{r}", name, "bold" if r == 24 else "")
    sign, amount, rate, beta = (f"${AT[key]}${top}:${AT[key]}${bottom}" for key in ("sign", "amount", "rate", "beta"))
    put(ws, "B23", f"=SUMPRODUCT({sign},{amount},{rate})", fmt=MONEY)
    for c, move in zip("CDEF", (-0.02, -0.01, 0.01, 0.02)):
        # each rate takes its share of the move and stops at zero: the larger of (share x move) and (-rate)
        put(ws, f"{c}23", f"=$B23+SUMPRODUCT({sign}*$I${first}:$I${last}*({beta}*{move}-{rate}+ABS({beta}*{move}+{rate}))/2)", fmt=MONEY)
        put(ws, f"{c}24", f"={c}23/$B23-1", "bold", PCT)
        put(ws, f"{c}25", f'=IF({c}24>=-$B$11,"yes","NO")')

    chart = BarChart()
    chart.type, chart.height, chart.width, chart.gapWidth = "bar", 7.5, 15, 60
    chart.title, chart.legend, chart.roundedCorners = "Change in value, share of Tier 1", None, False
    chart.add_data(Reference(ws, min_col=3, max_col=8, min_row=18), from_rows=True, titles_from_data=False)
    chart.set_categories(Reference(ws, min_col=3, max_col=8, min_row=15))
    chart.series[0].graphicalProperties.solidFill = "22A9D0"
    chart.series[0].invertIfNegative = False
    chart.x_axis.scaling.orientation, chart.x_axis.tickLblPos = "maxMin", "low"
    chart.title.overlay = chart.x_axis.delete = chart.y_axis.delete = False
    chart.y_axis.number_format, chart.y_axis.majorGridlines = "0%", None
    ws.add_chart(chart, "J4")
    widths(ws, {"A": 42, **{letter(i): 13 for i in range(2, 13)}})
    ws.freeze_panes = "B4"
    return row


def flows_sheet(wb, row):
    ws = wb.create_sheet("Cash flows")
    put(ws, "A1", "Every payment the bank gets or makes, month by month", "title")
    put(ws, "A2", "Millions of dollars. Mortgages and car loans come three ways, because people pay them off more slowly when rates rise (a fifth less) and faster when they fall (a fifth more).", "note")
    for r, name in ((4, "Amount"), (5, "Rate for each payment, or a year"), (6, "Payments, years, reset or share"), (7, "Paid off early, payments a year or months")):
        put(ws, f"A{r}", name, "note")
    put(ws, "A10", "Month", "head")
    put(ws, "B10", "Years", "head")
    for r in range(FIRST, LAST + 1):
        put(ws, f"A{r}", f"=Curve!A{r + 14}" if r > FIRST else 0, "link" if r > FIRST else "")
        put(ws, f"B{r}", f"=Curve!B{r + 14}", "link", "0.000")
    for name, kind, column in FLOWS:
        at = row[name]
        for speed, (label, scale) in enumerate((("slow", 0.8), ("as it is", 1), ("fast", 1.2)) if kind == "amortizing" else (("", 1),)):
            c = letter(column + 2 * speed if kind == "amortizing" else column)
            pay = letter(column + 2 * speed + 1) if kind == "amortizing" else c
            put(ws, f"{c}3", f"{name}{', ' + label if label else ''}", "bold", wrap=True)
            put(ws, f"{c}4", f"=Bank!{AT['amount']}{at}", "link", MONEY)
            put(ws, f"{pay}10", "Paid", "head")
            if kind == "amortizing":
                put(ws, f"{c}5", f"=Bank!{AT['rate']}{at}/12", "link", "0.0000%")
                put(ws, f"{c}6", f"=12*Bank!{AT['years']}{at}", "link", "0")
                put(ws, f"{c}7", f"=1-(1-MIN(1,Bank!{AT['early']}{at}*{scale}))^(1/12)", "link", "0.000%")
                put(ws, f"{c}10", "Owed", "head")
            elif kind == "bullet":
                for r, source in ((5, AT["rate"]), (6, AT["years"]), (7, AT["freq"])):
                    put(ws, f"{c}{r}", f"=Bank!{source}{at}", "link", PCT2 if r == 5 else "0")
            elif kind == "floating":
                put(ws, f"{c}5", f"=Bank!{AT['rate']}{at}", "link", PCT2)
                put(ws, f"{c}6", f"=Bank!{AT['reset']}{at}", "link", "0.000")
            else:
                put(ws, f"{c}5", f"=Bank!{AT['rate']}{at}", "link", PCT2)
                put(ws, f"{c}6", f"=Bank!{AT['stays']}{at}", "link", "0%")
                put(ws, f"{c}7", f"=ROUND(24*Bank!{AT['life']}{at},0)", "link", "0")
            for r in range(FIRST, LAST + 1):
                m, t = f"$A{r}", f"$B{r}"
                if kind == "amortizing":
                    if r == FIRST:
                        continue
                    put(ws, f"{c}{r}", f"={c}$4" if r == FIRST + 1 else f"={c}{r - 1}*(1+{c}$5)-{pay}{r - 1}", fmt=MONEY)
                    level = f"{c}{r}*{c}$5/(1-(1+{c}$5)^({m}-1-{c}$6))"
                    put(ws, f"{pay}{r}", f"=IF({m}>{c}$6,0,IF({m}={c}$6,{c}{r}*(1+{c}$5),{level}+{c}$7*({c}{r}*(1+{c}$5)-{level})))", fmt="#,##0.000;(#,##0.000);-")
                    continue
                if kind == "bullet":
                    formula = 0 if r == FIRST else f"=IF(OR({m}>12*{c}$6,MOD({m},12/{c}$7)<>0),0,{c}$4*{c}$5/{c}$7+IF({m}=12*{c}$6,{c}$4,0))"
                elif kind == "floating":
                    formula = f"=IF(ABS({t}-{c}$6)<0.001,{c}$4*(1+{c}$5*{c}$6),0)"
                elif r == FIRST:
                    formula = f"=(1-{c}$6)*{c}$4+{c}$5*{c}$4*{t}"
                else:
                    formula = f"=IF({m}>{c}$7,0,{c}$6*{c}$4/{c}$7+{c}$5*{c}$6*{c}$4*(1-({m}-1)/{c}$7)*({t}-$B{r - 1}))"
                put(ws, f"{c}{r}", formula, fmt="#,##0.000;(#,##0.000);-")
    widths(ws, {"A": 12, "B": 9, **{letter(i): 12 for i in range(3, 27)}})
    ws.row_dimensions[3].height = 42
    ws.freeze_panes = "C11"


def loan_sheet(wb, data):
    ws = wb.create_sheet("Loan")
    co, bank = data["company"], data["bank"]
    put(ws, "A1", "Halyard Packaging wants $6 million", "title")
    put(ws, "A2", "Thousands of dollars. The company and the bank are made up. As it asked on the left, as I'd lend it on the right.", "note")
    put(ws, "A4", "The company, last year", "section")
    facts = [("Sales", co["sales"][-1], THOUSANDS, ""), ("Materials, share of sales", co["materials"], "0%", ""), ("Wages, rent and power", co["fixed"][-1], THOUSANDS, "The same whatever it sells"),
             ("Depreciation", co["depreciation"][-1], THOUSANDS, ""), ("Upkeep", co["upkeep"][-1], THOUSANDS, ""), ("Tax rate", co["tax"], "0%", ""), ("Debt it already has", co["debt"]["amount"], THOUSANDS, ""),
             ("Rate on that", co["debt"]["rate"], PCT2, ""), ("Years left on that", co["debt"]["years"], "0", ""), ("What it's buying was valued at", co["security"], THOUSANDS, "")]
    for r, (name, value, fmt, note) in enumerate(facts, 5):
        put(ws, f"A{r}", name)
        put(ws, f"B{r}", value, "input", fmt)
        put(ws, f"C{r}", note, "note")
    put(ws, "E4", "The bank", "section")
    rules = [("Cover, at least", bank["cover"], TIMES), ("Room for sales to fall, at least", bank["cushion"], "0%"), ("Debt against profit, at most", bank["leverage"], TIMES), ("Loan against security, at most", bank["advance"], "0%"),
             ("Chance it fails in a year, at most", bank["chance"], "0%"), ("What money costs it", bank["funding"], PCT2), ("Looking after a loan costs", bank["running"], PCT2), ("Return its owners want", bank["hurdle"], "0%"),
             ("Its tax rate", bank["tax"], "0%"), ("Least it may assume it would lose", bank["floor"], "0%")]
    for r, (name, value, fmt) in enumerate(rules, 5):
        put(ws, f"E{r}", name)
        put(ws, f"F{r}", value, "input", fmt)
    heads(ws, 16, ["The loan", "As it asked", "As I'd lend it", "The bank's rule"])
    lines = [("Amount", "amount", THOUSANDS), ("Years, up to 10", "years", "0"), ("Rate", "rate", PCT2)]
    for r, (name, key, fmt) in enumerate(lines, 17):
        put(ws, f"A{r}", name)
        for c, study in zip("BC", data["loans"]):
            put(ws, f"{c}{r}", study["loan"][key], "input", fmt)
    for r, (name, key, fmt) in enumerate((("Chance it fails in a year", "chance", PCT2), ("Share lost if it does", "lost", PCT), ("Losses to set aside on day one", "reserve", "#,##0.0")), 20):
        put(ws, f"A{r}", name)
        for c, study in zip("BC", data["loans"]):
            put(ws, f"{c}{r}", study["risk"][key], "input", fmt)
    put(ws, "D20", "These three come from 20,000 simulated lives of the loan on the covenant page. A formula can't work them out, so they don't move if you change the loan.", "note", wrap=True)
    ws.merge_cells("D20:G22")

    put(ws, "A24", "Can it pay?", "section")
    ebitda = "$B$5*(1-$B$6)-$B$7"
    for c, owed, worth in (("B", "I", "L"), ("C", "N", "Q")):
        put(ws, f"{c}25", f"={ebitda}", fmt=THOUSANDS)
        put(ws, f"{c}26", f"=$B$11*$B$12+{c}17*{c}19", fmt=THOUSANDS)
        put(ws, f"{c}27", f"=$B$10*MAX(0,{c}25-$B$8-{c}26)", fmt=THOUSANDS)
        put(ws, f"{c}28", f"={c}25-{c}27-$B$9", fmt=THOUSANDS)
        put(ws, f"{c}29", f"=-PMT($B$12,$B$13,$B$11)-PMT({c}19,{c}18,{c}17)", fmt=THOUSANDS)
        put(ws, f"{c}30", f"={c}28/{c}29", "bold", TIMES)
        # the profit that just covers its payments: before tax starts, or after it
        put(ws, f"{c}31", f"=IF({c}29+$B$9<=$B$8+{c}26,{c}29+$B$9,({c}29+$B$9-$B$10*($B$8+{c}26))/(1-$B$10))", fmt=THOUSANDS)
        put(ws, f"{c}32", f"=MAX(0,1-({c}31+$B$7)/(1-$B$6)/$B$5)", "bold", PCT)
        put(ws, f"{c}33", f"=($B$11+{c}17)/{c}25", "bold", TIMES)
        put(ws, f"{c}34", f"={c}17/$B$14", "bold", "0%")
        # Basel's capital for a loan to a company, CRE31
        put(ws, f"{c}37", f"=MAX({c}20,0.0005)", fmt=PCT2)
        put(ws, f"{c}38", f"=MAX({c}21,$F$14)", fmt=PCT)
        put(ws, f"{c}39", f"=SUM({owed}18:{owed}27)/{c}17", fmt="0.00")
        put(ws, f"{c}40", f"=0.12*(1-EXP(-50*{c}37))/(1-EXP(-50))+0.24*(1-(1-EXP(-50*{c}37))/(1-EXP(-50)))", fmt="0.000")
        put(ws, f"{c}41", f"=(0.11852-0.05478*LN({c}37))^2", fmt="0.0000")
        put(ws, f"{c}42", f"={c}38*(NORMSDIST((NORMSINV({c}37)+SQRT({c}40)*NORMSINV(0.999))/SQRT(1-{c}40))-{c}37)*(1+(MIN(5,MAX(1,{c}39))-2.5)*{c}41)/(1-1.5*{c}41)", "bold", PCT2)
        put(ws, f"{c}45", "=$F$10", fmt=PCT2)
        put(ws, f"{c}46", "=$F$11", fmt=PCT2)
        put(ws, f"{c}47", f"={c}22/SUM({worth}18:{worth}27)", fmt=PCT2)
        put(ws, f"{c}48", f"={c}42*($F$12/(1-$F$13)-$F$10)", fmt=PCT2)
        put(ws, f"{c}49", f"=SUM({c}45:{c}48)", "bold", PCT2)
        put(ws, f"{c}50", f"=$F$12+({c}19-{c}49)*(1-$F$13)/{c}42", "bold", PCT)
        put(ws, f"{c}51", f'=IF(AND({c}30>=$F$5,{c}32>=$F$6,{c}33<=$F$7,{c}34<=$F$8,{c}20<=$F$9,{c}19>={c}49),"yes","NO")', "bold")
    for r, name in ((25, "Profit before interest, tax and depreciation"), (26, "Interest"), (27, "Tax"), (28, "Cash left after tax and upkeep"), (29, "What it owes its lenders"), (30, "Cover: cash over what it owes"),
                    (31, "Profit it needs just to pay"), (32, "How far sales can fall"), (33, "Debt against profit"), (34, "Loan against security"), (37, "Chance it fails, at least 0.05%"), (38, "Share lost, at least the floor"),
                    (39, "Average life of the loan, years"), (40, "How closely it follows the economy"), (41, "Adjustment for longer loans"), (42, "Capital, share of the loan"), (45, "Borrowing the money"), (46, "Looking after it"),
                    (47, "Losses it expects"), (48, "Paying for the capital"), (49, "Rate it needs"), (50, "What the bank's owners earn"), (51, "Keeps all six rules?")):
        put(ws, f"A{r}", name)
    for r, link in ((30, "F5"), (32, "F6"), (33, "F7"), (34, "F8")):
        put(ws, f"D{r}", f"={link}", fmt=ws[link].number_format)
    put(ws, "A36", "What a one-in-a-thousand year needs (Basel, CRE31)", "section")
    put(ws, "A44", "What the rate has to pay for", "section")
    put(ws, "A52", "Most US banks hold a flat 8% or more, not this formula. That would make the loan dearer.", "note")
    for first, c, title in ((8, "B", "As it asked"), (13, "C", "As I'd lend it")):
        put(ws, f"{letter(first)}16", title, "section")
        heads(ws, 17, ["Year", "Owed", "Interest", "Paid off", "Worth today"], first)
        year, owed, interest, paid, worth = (letter(first + i) for i in range(5))
        for n in range(1, 11):
            r = 17 + n
            put(ws, f"{year}{r}", n)
            put(ws, f"{owed}{r}", f"={c}$17" if n == 1 else f"={owed}{r - 1}-{paid}{r - 1}", fmt=THOUSANDS)
            put(ws, f"{interest}{r}", f"={owed}{r}*{c}$19", fmt=THOUSANDS)
            put(ws, f"{paid}{r}", f"=IF({year}{r}>{c}$18,0,-PMT({c}$19,{c}$18,{c}$17)-{interest}{r})", fmt=THOUSANDS)
            put(ws, f"{worth}{r}", f"={owed}{r}/(1+{c}$19)^{year}{r}", fmt=THOUSANDS)
    widths(ws, {"A": 44, "B": 14, "C": 14, "D": 15, "E": 33, "F": 10, "G": 3, **{letter(i): 12.5 for i in range(8, 18)}})
    ws.freeze_panes = "B4"


def book_sheet(wb):
    ws = wb.create_sheet("Loan book")
    with open(BOOK, newline="", encoding="utf-8") as f:
        loans = list(csv.DictReader(f))
    first, last = 14, 13 + len(loans)
    put(ws, "A1", f"{len(loans)} loans, and the capital Basel wants behind them", "title")
    put(ws, "A2", "Dollars. Every borrower is made up. The formulas are CRE31's: the loss in a one-in-a-thousand year, less the loss you expect anyway, with more for a longer company loan.", "note")
    heads(ws, 4, ["Kind", "Loans", "Lent", "Expected loss", "Capital", "Risk-weighted", "Risk weight", "Least chance allowed"])
    for r, (kind, floor) in enumerate((("corporate", 0.0005), ("mortgage", 0.0005), ("revolving", 0.001), ("retail", 0.0005)), 5):
        put(ws, f"A{r}", kind)
        put(ws, f"B{r}", f"=COUNTIF($D${first}:$D${last},A{r})", fmt="0")
        for c, source in (("C", "E"), ("D", "N"), ("E", "L"), ("F", "M")):
            put(ws, f"{c}{r}", f"=SUMIF($D${first}:$D${last},$A{r},{source}${first}:{source}${last})", fmt=THOUSANDS)
        put(ws, f"G{r}", f"=F{r}/C{r}", fmt=PCT)
        put(ws, f"H{r}", floor, "fixed", PCT2)
    put(ws, "A9", "Altogether", "bold")
    for c in "BCDEF":
        put(ws, f"{c}9", f"=SUM({c}5:{c}8)", "bold", "0" if c == "B" else THOUSANDS)
    put(ws, "G9", "=F9/C9", "bold", PCT)
    put(ws, "A11", "How sure the bank wants to be")
    put(ws, "C11", 0.999, "input", "0.0%")
    heads(ws, 13, ["Loan", "Name", "Industry", "Kind", "Lent", "Chance it fails", "Share lost", "Years left", "Chance used", "Follows the economy", "Capital, share", "Capital", "Risk-weighted", "Expected loss"])
    for i, loan in enumerate(loans):
        r = first + i
        for c, key in zip("ABCD", ("id", "name", "sector", "class")):
            put(ws, f"{c}{r}", loan[key])
        for c, key, fmt in (("E", "ead", THOUSANDS), ("F", "pd", PCT2), ("G", "lgd", "0%"), ("H", "maturity", "0")):
            put(ws, f"{c}{r}", float(loan[key]), "fixed", fmt)
        put(ws, f"I{r}", f"=MAX(F{r},VLOOKUP(D{r},$A$5:$H$8,8,FALSE))", fmt=PCT2)
        near = lambda speed: f"(1-EXP(-{speed}*I{r}))/(1-EXP(-{speed}))"
        put(ws, f"J{r}", f'=IF(D{r}="corporate",0.12*{near(50)}+0.24*(1-{near(50)}),IF(D{r}="mortgage",0.15,IF(D{r}="revolving",0.04,0.03*{near(35)}+0.16*(1-{near(35)}))))', fmt="0.000")
        b = f"(0.11852-0.05478*LN(I{r}))^2"
        put(ws, f"K{r}", f'=G{r}*(NORMSDIST((NORMSINV(I{r})+SQRT(J{r})*NORMSINV($C$11))/SQRT(1-J{r}))-I{r})*IF(D{r}="corporate",(1+(MIN(5,MAX(1,H{r}))-2.5)*{b})/(1-1.5*{b}),1)', fmt=PCT2)
        put(ws, f"L{r}", f"=K{r}*E{r}", fmt=THOUSANDS)
        put(ws, f"M{r}", f"=12.5*L{r}", fmt=THOUSANDS)
        put(ws, f"N{r}", f"=I{r}*G{r}*E{r}", fmt=THOUSANDS)
    widths(ws, {"A": 13, "B": 44, "C": 24, "D": 14, "E": 14, "F": 15, "G": 12, "H": 12, "I": 12, "J": 12, "K": 12, "L": 13, "M": 14, "N": 13})
    ws.freeze_panes = f"C{first}"
    ws.auto_filter.ref = f"A13:N{last}"


def checks_sheet(wb, data):
    """The workbook's answers beside the code's. Each is a name, the cell, the code's answer, how close, and a format."""
    book = [position(p) for p in data["positions"]]
    curve = bootstrap(data["tenors"], data["par"])
    changes = eve_scenarios(book, curve)
    loans = read_csv(str(BOOK))
    dollar, tiny = 1e-6, 1e-9     # a dollar, on the sheets that are in millions
    rows = [("Bank: equity value ($m)", "Bank!B16", eve(book, curve) / 1e6, dollar, MONEY)]
    rows += [(f"Bank: {s}, change in value ($m)", f"Bank!{letter(3 + i)}17", changes[s] / 1e6, dollar, MONEY) for i, s in enumerate(SCENARIOS)]
    rows += [("Bank: a year's income ($m)", "Bank!B23", nii(book) / 1e6, dollar, MONEY)]
    rows += [(f"Bank: income, rates {'up' if bp > 0 else 'down'} {abs(bp) // 100} point{'s' if abs(bp) > 100 else ''}", f"Bank!{c}24", delta_nii(book, bp) / nii(book), tiny, PCT2) for c, bp in zip("CDEF", (-200, -100, 100, 200))]
    for c, study, name in zip("BC", data["loans"], ("as it asked", "as I'd lend it")):
        rows += [(f"Loan, {name}: cover", f"Loan!{c}30", study["year"]["cover"], tiny, TIMES), (f"Loan, {name}: how far sales can fall", f"Loan!{c}32", study["room"], 1e-8, PCT2),
                 (f"Loan, {name}: capital", f"Loan!{c}42", study["price"]["held"], tiny, PCT2), (f"Loan, {name}: rate it needs", f"Loan!{c}49", study["price"]["needed"], tiny, PCT2),
                 (f"Loan, {name}: what the owners earn", f"Loan!{c}50", study["price"]["earns"], tiny, PCT2)]
    rows += [("Loan book: expected loss ($)", "'Loan book'!D9", sum(x.expected_loss for x in loans), 1, THOUSANDS), ("Loan book: capital ($)", "'Loan book'!E9", sum(x.irb_capital for x in loans), 1, THOUSANDS)]
    ws = wb.create_sheet("Checks")
    put(ws, "A1", "Does the workbook agree with the code?", "title")
    put(ws, "A2", "The code's answers were typed in when this file was made. Change a yellow cell and these should stop matching, because the code hasn't seen your change.", "note")
    heads(ws, 4, ["What", "This workbook", "The code", "Apart", "Close enough", "Matches?"])
    for r, (name, cell, answer, close, fmt) in enumerate(rows, 5):
        put(ws, f"A{r}", name)
        put(ws, f"B{r}", f"={cell}", "link", fmt)
        put(ws, f"C{r}", answer, "fixed", fmt)
        put(ws, f"D{r}", f"=ABS(B{r}-C{r})", fmt="0.0E+00")
        put(ws, f"E{r}", close, "fixed", "0.0E+00")
        put(ws, f"F{r}", f'=IF(D{r}<=E{r},"yes","NO")')
    last = 4 + len(rows)
    put(ws, "A3", f'=COUNTIF(F5:F{last},"yes")&" of {len(rows)} match"', "bold")
    put(ws, f"A{last + 2}", "The bank's answers come from bank-alm 0.2.0, the loan's from the covenant page, and the loan book's from credit-risk 0.1.0.", "note")
    widths(ws, {"A": 48, "B": 16, "C": 16, "D": 12, "E": 14, "F": 11})
    ws.freeze_panes = "A5"


def start_sheet(ws):
    ws.title = "Start"
    put(ws, "A1", "Three bank models with every formula showing", "title")
    put(ws, "A3", "These are the models behind the banking pages at gavingimmestad.github.io, built again from nothing in Excel. There are no macros and no hidden sheets.", wrap=True)
    heads(ws, 5, ["Sheet", "What it answers"])
    for r, (name, what) in enumerate((("Bank", "What does a jump in interest rates do to a bank's value, and to a year's income? Swap, sell or borrow and watch it change."),
                                      ("Curve", "What is money in the future worth today, now and after each of Basel's six shocks?"), ("Cash flows", "When does every dollar come in or go out, for thirty years?"),
                                      ("Loan", "Should a bank lend a packaging company $6 million, and at what rate?"), ("Loan book", "How much capital does Basel want behind 159 loans?"), ("Checks", "Does this workbook agree with the Python and JavaScript?")), 6):
        c = put(ws, f"A{r}", name)
        c.hyperlink = f"#'{name}'!A1"
        c.font = Font(name=ARIAL, size=10, underline="single", color="0B6F8A")
        put(ws, f"B{r}", what)
    put(ws, "A13", "Right now")
    put(ws, "B13", "=Checks!A3", "link")
    put(ws, "A15", "Colours", "section")
    put(ws, "A16", 1.23, "input")
    put(ws, "B16", "Change these.")
    put(ws, "A17", 1.23, "fixed")
    put(ws, "B17", "Typed in, but part of how the model works.")
    put(ws, "A18", 1.23)
    put(ws, "B18", "Worked out on the same sheet.")
    put(ws, "A19", 1.23, "link")
    put(ws, "B19", "Worked out from another sheet.")
    put(ws, "A21", "Sources", "section")
    for r, source in enumerate(("Basel Committee, Interest rate risk in the banking book (d368, 2016), and the 2024 shock sizes (d578).", "Basel Committee, CRE31 and CRE32, for capital.",
                                "The banks, the borrowers and the yield curve are made up. The code is at github.com/gavingimmestad."), 22):
        put(ws, f"A{r}", source, "note")
    widths(ws, {"A": 16, "B": 112})
    ws.merge_cells("A3:B3")
    ws.row_dimensions[3].height = 28


CALCULATE = """
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $book = $excel.Workbooks.Open($args[0])
  $excel.CalculateFull()
  $book.Worksheets.Item(1).Activate()
  $book.SaveAs($args[1], 51)
  $book.Close($false)
} finally {
  $excel.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
"""


def scrub(source, target):
    """Copies a workbook without the names and the folder Excel writes into it."""
    blank = {"docProps/core.xml": [(r"(<dc:creator>).*?(</dc:creator>)", r"\1\2"), (r"(<cp:lastModifiedBy>).*?(</cp:lastModifiedBy>)", r"\1\2")],
             "docProps/app.xml": [(r"<Company>.*?</Company>", ""), (r"<Manager>.*?</Manager>", "")],
             "xl/workbook.xml": [(r"(?s)<mc:AlternateContent.*?</mc:AlternateContent>", ""), (r"<x15ac:absPath[^>]*/>", ""), (r"<xr:revisionPtr[^>]*/>", ""), (r"<fileSharing[^>]*/>", "")]}
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as new:
        for name in old.namelist():
            data = old.read(name)
            for pattern, to in blank.get(name, []):
                data = re.sub(pattern, to, data.decode("utf-8")).encode("utf-8")
            new.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)


if __name__ == "__main__":
    asked = json.loads(subprocess.run(["node", "--input-type=module", "-e", ASK], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    wb = Workbook()
    start_sheet(wb.active)
    rows = bank_sheet(wb, asked)
    curve_sheet(wb, asked)
    flows_sheet(wb, rows)
    loan_sheet(wb, asked)
    book_sheet(wb)
    checks_sheet(wb, asked)
    for ws in wb:
        ws.sheet_view.showGridLines = False
        ws.conditional_formatting.add("B4:Q60", CellIsRule(operator="equal", formula=['"NO"'], font=Font(color="C62828", bold=True)))
        ws.page_setup.orientation, ws.page_setup.fitToHeight = "landscape", 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
    with tempfile.TemporaryDirectory() as folder:
        draft, done, script = (Path(folder) / name for name in ("draft.xlsx", "done.xlsx", "calculate.ps1"))
        wb.save(draft)
        script.write_text(CALCULATE, encoding="utf-8")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), str(draft), str(done)], check=True)
        scrub(done, ROOT / "work" / "models.xlsx")
    print((ROOT / "work" / "models.xlsx").stat().st_size, "bytes")
