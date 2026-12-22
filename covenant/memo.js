// The credit memo, written from the loan on the page.
import { percent } from '../js/charts.js';
import { grid, make } from '../js/paper.js';
import { ASKED, BANK, COMPANY, simulate, year } from './engine.js';

const millions = (thousands) => `$${(thousands / 1000).toFixed(2).replace(/0$/, '')}m`;
const times = (x) => `${x.toFixed(2)}×`;
const WORDS = ['', '', '', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export function memo(now, asked) {
  if (!now.ok) {
    return [make('p', 'There is no memo to write yet.', 'memo-title'), make('p', 'This loan breaks at least one of the bank’s rules, so it isn’t one to recommend. Move the controls above until it keeps all six, or press “Show me one that works”.')];
  }
  const { loan, risk, price } = now;
  const changes = [
    loan.amount !== ASKED.amount && `lend ${millions(loan.amount)}, not ${millions(ASKED.amount)}`,
    loan.years !== ASKED.years && `spread it over ${WORDS[loan.years]} years, not ${WORDS[ASKED.years]}`,
    loan.rate !== ASKED.rate && `charge ${percent(loan.rate, 2)}, not ${percent(ASKED.rate, 2)}`,
    loan.keep !== ASKED.keep && `have it hold ${millions(loan.keep)} of cash before its owners take any out`,
  ].filter(Boolean);
  const last = COMPANY.sales.length - 1;
  // each year as it was, before this loan
  const past = COMPANY.sales.map((sales, i) => {
    const then = { ...COMPANY, fixed: Array(last + 1).fill(COMPANY.fixed[i]), depreciation: Array(last + 1).fill(COMPANY.depreciation[i]), upkeep: Array(last + 1).fill(COMPANY.upkeep[i]) };
    return year(then, { amount: 0, years: 1, rate: 0 }, sales);
  });
  const rough = simulate(COMPANY, loan, { swing: 0.08 });
  const needs = asked.price.needed;
  return [
    make('p', 'To the Credit Committee, from Commercial Lending', 'memo-to'),
    make('p', `${COMPANY.name}: ${millions(loan.amount)} over ${WORDS[loan.years]} years, to buy its building and new machines`, 'memo-title'),
    make('p', [make('strong', 'Recommendation. '), `Approve, with changes. It asked for ${millions(ASKED.amount)} over ${WORDS[ASKED.years]} years at ${percent(ASKED.rate, 2)}. I’d ${changes.join(', and ')}.`]),
    make('p', [make('strong', 'The company. '), `It prints and folds cartons for food makers. Sales have grown ${percent(COMPANY.sales[last] / COMPANY.sales[0] - 1, 0)} in two years. It already owes ${millions(COMPANY.debt.amount)}, and what it’s buying was valued at ${millions(COMPANY.security)}.`]),
    grid(['', ...COMPANY.years.map(String)], [
      ['Sales', ...COMPANY.sales.map((x) => `$${(x / 1000).toFixed(1)}m`)],
      ['Profit before interest, tax and depreciation', ...past.map((p) => `$${(p.ebitda / 1000).toFixed(2)}m`)],
      ['Cash left after tax and upkeep', ...past.map((p) => `$${(p.free / 1000).toFixed(2)}m`)],
    ]),
    make('p', [make('strong', 'Why not as asked. '), `It would make ${times(asked.year.cover)} what it owes, which passes. But its wages, rent and power don’t shrink when its sales do. A ${percent(asked.room, 1)} fall in sales would leave it short, and in 20,000 simulated lives of the loan it failed in ${percent(asked.risk.ever, 0)}.`]),
    grid(['', 'As asked', 'As proposed', 'Our rule'], [
      ['Cash it makes against what it owes', times(asked.year.cover), times(now.year.cover), `at least ${times(BANK.cover)}`],
      ['How far sales can fall', percent(asked.room, 1), percent(now.room, 1), `at least ${percent(BANK.cushion, 0)}`],
      ['Debt against yearly profit', times(asked.year.leverage), times(now.year.leverage), `at most ${times(BANK.leverage)}`],
      ['Loan against what secures it', percent(ASKED.amount / COMPANY.security, 0), percent(loan.amount / COMPANY.security, 0), `at most ${percent(BANK.advance, 0)}`],
      ['Chance it fails in a year', percent(asked.risk.chance, 2), percent(risk.chance, 2), `at most ${percent(BANK.chance, 0)}`],
      ['Rate, against the rate it needs', `${percent(ASKED.rate, 2)} / ${percent(needs, 2)}`, `${percent(loan.rate, 2)} / ${percent(price.needed, 2)}`, 'at or above'],
    ]),
    make('p', [make('strong', 'What I’d hold it to. '), `Cover of at least ${times(BANK.cover)}, checked every year on its accounts. Total debt no more than ${BANK.leverage} times profit. No money to its owners while it holds less than ${millions(loan.keep)}. First claim on the building and the machines.`]),
    make('p', [make('strong', 'What we earn. '), `${percent(price.earns, 0)} a year on the capital behind it, against the ${percent(BANK.hurdle, 0)} we ask for. We’d set aside $${Math.round(risk.reserve)},000 on day one for the losses we expect over its life.`]),
    make('p', [make('strong', 'What could make this wrong. '), `Two things. If its sales swung 8% a year instead of 5%, the chance of failing would be ${percent(rough.chance, 1)} a year${rough.chance > BANK.chance ? ', over our rule' : ''}, so I’d want more than three years of accounts before signing. And I’ve assumed the building and machines fetch half their value in a hurry. If it failed, we’d expect to lose ${percent(risk.lost, 0)} of what it still owed us.`]),
  ];
}
