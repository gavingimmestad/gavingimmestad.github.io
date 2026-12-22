// The memo to the committee, written from the plan on the page.
import { percent } from '../js/charts.js';
import { grid, make } from '../js/paper.js';
import { after, judge, LIMITS, market, POSITIONS, SPREAD } from './bank.js';
import { SCENARIOS } from './engine.js';

const millions = (x) => `$${Math.round(x / 1e6)}m`;
const tenths = (x) => `$${(x / 1e6).toFixed(1)}m`;
const name = (s) => s[0].toUpperCase() + s.slice(1);

/** The same bank with every deposit staying half as long as the model says. */
export const flighty = (positions) => positions.map((p) => (p.type === 'deposits' ? { ...p, core_life: p.core_life / 2 } : p));

export function memo(plan, before, now) {
  if (!(now.ok.value && now.ok.income)) {
    return [make('p', 'There is no memo to write yet.', 'memo-title'), make('p', "This plan doesn't keep both limits, so it isn't something to ask a committee for. Move the controls above until it does, or press “Show me one that works”.")];
  }
  const asks = [
    plan.swap && `Swap ${millions(plan.swap)} for ${plan.length} years, paying a fixed rate and receiving the three-month one.`,
    plan.borrow > 2 && `Replace the $120m we owe the Home Loan Bank in two years with ${plan.borrow}-year borrowing.`,
    plan.sold && `Sell ${millions(plan.sold)} of our Treasury bonds and lend the cash overnight.`,
  ].filter(Boolean);
  const cost = now.earns - before.earns;
  const borrowing = POSITIONS.find((p) => p.name === 'Home Loan Bank borrowing');
  const longer = borrowing.balance * (market(plan.borrow) + SPREAD - borrowing.rate);
  const [was, is] = [judge(flighty(POSITIONS)), judge(flighty(after(plan)))];
  const row = (label, a, b, limit) => [label, percent(a, 1, true), percent(b, 1, true), percent(-limit, 0)];
  return [
    make('p', 'To the Asset and Liability Committee, from Treasury', 'memo-to'),
    make('p', 'Bringing interest rate risk back inside our limits', 'memo-title'),
    make('p', [make('strong', 'What I’m asking for. '), `Approval to do ${asks.length === 1 ? 'one thing' : asks.length === 2 ? 'two things' : 'three things'} together:`]),
    make('ul', asks.map((a) => make('li', a))),
    make('p', [make('strong', 'Why. '), `We lend for up to thirty years and pay for it with deposits and short borrowing. If every rate rose two points tomorrow, the bank’s value would fall by ${percent(-before.value['parallel up'], 1)} of its Tier 1 capital. Our limit is ${percent(LIMITS.value, 0)}. With this plan the worst of the six standard shocks costs ${percent(-now.worst, 1)}.`]),
    grid(['', 'Today', 'With the plan', 'Limit'], [
      ...SCENARIOS.map((s) => row(name(s), before.value[s], now.value[s], LIMITS.value)),
      row('A year’s income, rates down two points', before.earnings[0], now.earnings[0], LIMITS.income),
      row('A year’s income, rates up two points', before.earnings.at(-1), now.earnings.at(-1), LIMITS.income),
    ]),
    make('p', 'Shocks are changes in the economic value of equity, as a share of Tier 1 capital.', 'memo-small'),
    make('p', [make('strong', 'What it costs. '), `Next to nothing this year, if rates stay where they are: income goes from ${tenths(before.earns)} to ${tenths(now.earns)}. Borrowing for longer costs ${tenths(longer)} more, and the swap${plan.sold ? ' and the cash win' : ' wins'} back ${tenths(cost + longer)}, because short rates are a little above longer ones today. The real price is what we give up if rates fall. Two points down would take ${percent(-now.earnings[0], 1)} off the year’s income, against ${percent(-before.earnings[0], 1)} now.`]),
    make('p', [make('strong', 'What could make this wrong. '), `Deposits. The model says most checking money stays four and a half years. If every deposit stayed half as long as we assume, the worst shock would cost ${percent(-is.worst, 1)} of capital with the plan and ${percent(-was.worst, 1)} without it. ${is.ok.value ? 'We’d still be inside the limit.' : 'We’d be over the limit either way, so I’d look at deposit behaviour every quarter and come back if it changes.'}`]),
  ];
}
