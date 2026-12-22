// Loan sums, with no page in them, so the same file runs in the browser and under node --test. It's the engine of loan-calculator.

const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Level payment that repays `principal` over `months` at an APR given in percent. */
export function monthlyPayment(principal, annualRatePct, months) {
  if (!(principal > 0)) throw new RangeError("Loan amount must be greater than 0.");
  if (!(Number.isInteger(months) && months >= 1)) throw new RangeError("Term must be at least one month.");
  if (!(annualRatePct >= 0 && annualRatePct < 100)) throw new RangeError("Interest rate must be between 0% and 100%.");
  const r = annualRatePct / 1200;
  if (r === 0) return principal / months;
  return (principal * r) / (1 - (1 + r) ** -months);
}

/** "2026-11" plus 3 months is "2027-02". Plain arithmetic, so no time-zone surprises. */
export function addMonths(yearMonth, offset) {
  const [year, month] = yearMonth.split("-").map(Number);
  const total = year * 12 + (month - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/**
 * Month-by-month schedule. Amounts are rounded to cents each month like a
 * lender's statement; the final payment absorbs the leftover cents.
 *
 * Each row: n, month ("YYYY-MM"), payment (scheduled principal + interest
 * actually due), extra, total, interest, principal, balance (after payment).
 */
export function buildSchedule({ amount, ratePct, years, start = "2026-01", extraMonthly = 0, lumpSum = 0, lumpSumMonth = 1, biweekly = false }) {
  if (!(years > 0 && years <= 50)) throw new RangeError("Term must be between 1 month and 50 years.");
  if (extraMonthly < 0 || lumpSum < 0) throw new RangeError("Extra payments cannot be negative.");
  if (!/^\d{4}-\d{2}$/.test(start)) throw new RangeError("Start month must look like 2026-01.");

  const months = Math.round(years * 12);
  const payment = round2(monthlyPayment(amount, ratePct, months));
  // Half the payment every two weeks is 26 halves = 13 payments a year: one extra payment, spread over 12 months.
  if (biweekly) extraMonthly = round2(extraMonthly + payment / 12);
  const r = ratePct / 1200;
  const rows = [];
  let balance = round2(amount);

  for (let n = 1; n <= months && balance > 0; n++) {
    const interest = round2(balance * r);
    let principal = round2(payment - interest);
    let extra = 0;
    if (n === months || principal >= balance) {
      principal = balance;
    } else {
      const wanted = extraMonthly + (n === lumpSumMonth ? lumpSum : 0);
      extra = round2(Math.min(wanted, balance - principal));
    }
    balance = round2(balance - principal - extra);
    rows.push({
      n,
      month: addMonths(start, n - 1),
      payment: round2(interest + principal),
      extra,
      total: round2(interest + principal + extra),
      interest,
      principal,
      balance,
    });
  }
  return { payment, rows };
}

export function summarize(rows) {
  let interest = 0;
  let paid = 0;
  for (const row of rows) {
    interest += row.interest;
    paid += row.total;
  }
  return {
    totalInterest: round2(interest),
    totalPaid: round2(paid),
    months: rows.length,
    payoffMonth: rows.length ? rows[rows.length - 1].month : null,
  };
}

/** The loan as entered, next to the same loan with no extra payments. */
export function comparePlans(loan) {
  const plan = buildSchedule(loan);
  const base = loan.extraMonthly > 0 || loan.lumpSum > 0 || loan.biweekly ? buildSchedule({ ...loan, extraMonthly: 0, lumpSum: 0, biweekly: false }) : plan;
  const planSummary = summarize(plan.rows);
  const baseSummary = summarize(base.rows);
  return {
    payment: plan.payment,
    plan,
    base,
    planSummary,
    baseSummary,
    interestSaved: round2(baseSummary.totalInterest - planSummary.totalInterest),
    monthsSaved: baseSummary.months - planSummary.months,
  };
}

/**
 * What owning the home costs on top of principal and interest: property tax and
 * insurance (usually paid through escrow), HOA dues and private mortgage insurance.
 *
 * PMI is only required when the loan is more than 80% of the home's value, and it
 * is charged until the `scheduled` balance (the loan with no extra payments) reaches
 * 78% of that value: the point where US lenders must cancel it (Homeowners Protection
 * Act). Extra payments don't move that date, though they let the borrower ask sooner.
 */
export function housingCosts(rows, { amount, homeValue = 0, taxRatePct = 0, insurancePerYear = 0, hoaPerMonth = 0, pmiRatePct = 0 }, scheduled = rows) {
  if (![homeValue, taxRatePct, insurancePerYear, hoaPerMonth, pmiRatePct].every((v) => v >= 0)) {
    throw new RangeError("Housing costs cannot be negative.");
  }
  const tax = round2((homeValue * taxRatePct) / 1200);
  const insurance = round2(insurancePerYear / 12);
  const hoa = round2(hoaPerMonth);
  const pmiRequired = homeValue > 0 && pmiRatePct > 0 && amount > homeValue * 0.8;
  const pmi = pmiRequired ? round2((amount * pmiRatePct) / 1200) : 0;

  let opening = amount;
  let pmiMonths = 0;
  for (const row of scheduled.slice(0, rows.length)) {
    if (!(pmi > 0 && opening > homeValue * 0.78)) break;
    pmiMonths++;
    opening = row.balance;
  }
  const fixed = round2(tax + insurance + hoa);
  return {
    tax,
    insurance,
    hoa,
    pmi,
    pmiMonths,
    pmiTotal: round2(pmi * pmiMonths),
    pmiLastMonth: pmiMonths ? rows[pmiMonths - 1].month : null,
    firstMonthExtra: round2(fixed + (pmiMonths ? pmi : 0)),
    lifetimeExtra: round2(fixed * rows.length + pmi * pmiMonths),
  };
}

/** Totals per calendar year (useful for tax time: mortgage interest is reported by calendar year). */
export function yearlyTotals(rows) {
  const years = [];
  for (const row of rows) {
    const year = Number(row.month.slice(0, 4));
    let entry = years[years.length - 1];
    if (!entry || entry.year !== year) {
      entry = { year, principal: 0, interest: 0, endBalance: 0 };
      years.push(entry);
    }
    entry.principal = round2(entry.principal + row.principal + row.extra);
    entry.interest = round2(entry.interest + row.interest);
    entry.endBalance = row.balance;
  }
  return years;
}

export function toCSV(rows) {
  const header = "Payment,Month,Scheduled payment,Extra,Total paid,Interest,Principal,Balance";
  const lines = rows.map((r) => {
    const money = [r.payment, r.extra, r.total, r.interest, r.principal, r.balance].map((v) => v.toFixed(2));
    return [r.n, r.month, ...money].join(",");
  });
  return [header, ...lines].join("\n") + "\n";
}
