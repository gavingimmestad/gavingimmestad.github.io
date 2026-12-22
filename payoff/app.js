// The page: a loan to type in, what it costs, and what paying extra does.
import { fillTable, lineChart, niceDomain, onResize } from '../js/charts.js';
import { addMonths, comparePlans, housingCosts, toCSV, yearlyTotals } from './loan.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE] = ['#22a9d0', '#9b7bff'];
const whole = (x) => `$${Math.round(x).toLocaleString('en-US')}`;
const cents = (x) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const span = (months) => [[Math.floor(months / 12), 'year'], [months % 12, 'month']].filter(([n]) => n).map(([n, word]) => plural(n, word)).join(' and ') || 'no time';
const month = (yearMonth) => new Date(`${yearMonth}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const today = new Date();
const start = addMonths(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`, 1);
const EXAMPLES = { house: [350000, 6.5, 30, 200], car: [28000, 7.5, 5, 50], degree: [37000, 5.5, 10, 50] };
let biweekly = false;
let plans;

const number = (id) => { const { value } = $(id); if (value.trim() === '') return 0; return Number(value); };
const typed = () => ({ amount: number('amount'), ratePct: number('rate'), years: number('years-in'), start, extraMonthly: number('more'), lumpSum: number('lump'), lumpSumMonth: Math.max(1, Math.round(number('lump-year') * 12)), biweekly });

function drawBalance() {
  const { plan, base } = plans;
  const years = Math.ceil(base.rows.length / 12);
  const xs = Array.from({ length: years + 1 }, (_, i) => i);
  const owed = ({ rows }) => xs.map((y) => (y ? rows[Math.min(rows.length, y * 12) - 1].balance : rows[0].balance + rows[0].principal + rows[0].extra));
  const [mine, theirs] = [owed(plan), owed(base)];
  const every = Math.max(1, Math.ceil(years / 6));
  lineChart($('balance'), {
    height: 280, left: 58, xs,
    x: { domain: [0, years], ticks: xs.filter((y) => y % every === 0), format: String, title: 'years' },
    y: { ...niceDomain(0, theirs[0], 4), format: (v) => (v >= 1000 ? `$${v / 1000}k` : `$${v}`) },
    series: [{ color: REFERENCE, values: theirs }, { color: LIVE, values: mine }],
    tooltip: (i) => ({ title: i ? `After ${plural(i, 'year')}` : 'On day one', rows: [{ color: LIVE, value: whole(mine[i]), name: 'with the extra' }, { color: REFERENCE, value: whole(theirs[i]), name: 'without' }] }),
  });
}

function drawWays(loan) {
  const plain = { ...loan, extraMonthly: 0, lumpSum: 0, biweekly: false };
  const { payment } = comparePlans(plain);
  const half = Math.floor(loan.years / 2);
  const small = Math.max(10, Math.round(payment / 200) * 10); // about a twentieth of the payment
  const big = small * 20;
  const ways = [[`${whole(small)} a month`, { extraMonthly: small }], [`${whole(2 * small)} a month`, { extraMonthly: 2 * small }], ['Half every two weeks', { biweekly: true }],
    [`${whole(big)} after the first year`, { lumpSum: big, lumpSumMonth: 12 }], ...(half > 1 ? [[`${whole(big)} after ${plural(half, 'year')}`, { lumpSum: big, lumpSumMonth: half * 12 }]] : [])].filter(([, way]) => !way.lumpSum || way.lumpSumMonth < loan.years * 12); // not after it's paid off
  fillTable($('ways'), ways.map(([name, way]) => {
    const { plan, interestSaved, monthsSaved } = comparePlans({ ...plain, ...way });
    const paid = plan.rows.reduce((sum, row) => sum + row.extra, 0);
    return [name, whole(interestSaved), span(monthsSaved), cents(interestSaved / paid)];
  }));
}

function drawHome(loan) {
  const home = { amount: loan.amount, homeValue: number('worth'), taxRatePct: number('tax'), insurancePerYear: number('insurance'), hoaPerMonth: number('dues'), pmiRatePct: number('pmi') };
  const c = housingCosts(plans.plan.rows, home, plans.base.rows);
  const parts = [[c.tax, 'tax'], [c.insurance, 'insurance'], [c.hoa, 'dues'], [c.pmiMonths ? c.pmi : 0, 'mortgage insurance']].filter(([v]) => v).map(([v, name]) => `${cents(v)} of ${name}`);
  const words = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  $('home-about').textContent = parts.length
    ? `With ${words}, the first month is ${cents(plans.payment + c.firstMonthExtra)}, not ${cents(plans.payment)}. ${c.pmiMonths ? `The mortgage insurance ends after ${span(c.pmiMonths)}, in ${month(c.pmiLastMonth)}, and costs ${whole(c.pmiTotal)} by then.` : 'There is no mortgage insurance to pay.'}`
    : 'Nothing to add yet.';
}

function show() {
  const loan = typed();
  try {
    if (![loan.amount, loan.ratePct, loan.years, loan.extraMonthly, loan.lumpSum].every(Number.isFinite)) throw new RangeError('One of those is not a number.');
    plans = comparePlans(loan);
    drawHome(loan);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    $('story').textContent = error.message;
    for (const id of ['payment', 'interest', 'done', 'saved']) { $(id).textContent = '–'; $(`${id}-note`).textContent = ''; }
    return;
  }
  const { payment, planSummary: mine, baseSummary: plain, interestSaved, monthsSaved } = plans;
  const extra = loan.extraMonthly > 0 || loan.lumpSum > 0 || biweekly;
  $('story').textContent = `Borrow ${whole(loan.amount)} and you pay back ${whole(plain.totalPaid)}. ${extra ? `Paying extra gets you out ${span(monthsSaved)} early and keeps ${whole(interestSaved)} in your pocket.` : `That's ${cents(plain.totalPaid / loan.amount)} for every dollar.`}`;
  $('payment').textContent = cents(payment);
  $('payment-note').textContent = biweekly ? `or ${cents(payment / 2)} every two weeks` : 'loan and interest';
  $('interest').textContent = whole(mine.totalInterest);
  $('interest-note').textContent = extra ? `${whole(plain.totalInterest)} without the extra` : `on top of ${whole(loan.amount)}`;
  $('done').textContent = month(mine.payoffMonth);
  $('done-note').textContent = `in ${span(mine.months)}`;
  $('saved').textContent = extra ? whole(interestSaved) : '–';
  $('saved-note').textContent = extra ? `and ${span(monthsSaved)}` : 'try some extra';
  $('biweekly').setAttribute('aria-pressed', String(biweekly));
  drawBalance();
  drawWays(loan);
  fillTable($('by-year'), yearlyTotals(plans.plan.rows).map((y) => [String(y.year), cents(y.principal), cents(y.interest), cents(y.endBalance)]));
}

for (const input of document.querySelectorAll('.fields input')) input.addEventListener('input', show);
for (const [id, values] of Object.entries(EXAMPLES)) {
  $(id).addEventListener('click', () => {
    ['amount', 'rate', 'years-in', 'more'].forEach((field, i) => { $(field).value = values[i]; });
    $('lump').value = 0;
    biweekly = false;
    show();
  });
}
$('biweekly').addEventListener('click', () => { biweekly = !biweekly; show(); });
$('download').addEventListener('click', () => {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([toCSV(plans.plan.rows)], { type: 'text/csv' })), download: 'payments.csv' });
  link.click();
  URL.revokeObjectURL(link.href);
});
show();
onResize($('balance'), drawBalance);
