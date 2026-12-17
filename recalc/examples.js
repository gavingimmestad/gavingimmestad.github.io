// The sheets that come with the page. `styles` are [block, look, number format]; later ones win.
import { GUIDE } from './guide.js';

const name = (c) => String.fromCharCode(65 + c);
/** Rows of text starting at a row number, as cells. */
const block = (top, rows) => rows.flatMap((row, i) => row.map((text, c) => [top - 1 + i, c, String(text)]).filter(([, , text]) => text !== ''));
const years = [1, 2, 3, 4, 5];
const across = (first, rest) => years.map((_, i) => (i === 0 ? first : rest(name(i), name(i + 1))));
const down = (f) => years.map((_, i) => f(name(i + 1)));

const valuation = {
  name: 'Valuation',
  about: 'A discounted cash flow for a made-up coffee chain, in $ millions. Blue cells are the assumptions: change one and watch it run through the sheet.',
  start: [17, 1],
  widths: [230, 100, 100, 100, 100, 100, 110],
  cells: [
    ...block(1, [['A made-up coffee chain, in $ millions'], [],
      ['Assumptions', '', '', "What it's worth"],
      ['Sales this year', '$500', '', 'The next five years', '', '', '=SUM(B26:F26)'],
      ['Sales growth', '8%', '', 'Everything after', '', '', '=F24*(1+B12)/(B11-B12)*F25'],
      ['Operating margin', '14%', '', 'The whole business', '', '', '=G4+G5'],
      ['Tax rate', '25%', '', 'Less net debt', '', '', '=-B13'],
      ['Depreciation, of sales', '4%', '', 'All the shares', '', '', '=G6+G7'],
      ['Capital spending, of sales', '6%', '', 'Each share', '', '', '=G8/B14'],
      ['Working capital, of new sales', '10%', '', 'Share of it after year 5', '', '', '=G5/G6'],
      ['Discount rate', '9%', '', 'Check: the NPV function agrees', '', '', '=ROUND(NPV(B11,B24:F24)-G4,6)=0'],
      ['Growth after year 5', '2.5%'],
      ['Net debt', '$120'],
      ['Shares, in millions', '50']]),
    ...block(16, [['The next five years'],
      ['Year', ...across('1', (p) => `=${p}17+1`)],
      ['Sales', ...across('=B4*(1+$B$5)', (p) => `=${p}18*(1+$B$5)`)],
      ['Operating profit', ...down((c) => `=${c}18*$B$6`)],
      ['Tax', ...down((c) => `=-${c}19*$B$7`)],
      ['Depreciation', ...down((c) => `=${c}18*$B$8`)],
      ['Capital spending', ...down((c) => `=-${c}18*$B$9`)],
      ['Working capital', ...across('=-(B18-$B$4)*$B$10', (p, c) => `=-(${c}18-${p}18)*$B$10`)],
      ['Free cash flow', ...down((c) => `=SUM(${c}19:${c}23)`)],
      ['Discount factor', ...down((c) => `=1/(1+$B$11)^${c}17`)],
      ['Worth today', ...down((c) => `=${c}24*${c}25`)]]),
    ...block(28, [['Each share, by discount rate (down) and growth after year 5 (across)'], [],
      ['', ...[-1, -0.5, 0, 0.5, 1].map((d) => `=$B$12+${d}%`)],
      ...[-2, -1, 0, 1, 2].map((d, i) => [`=$B$11+${d}%`,
        ...down((c) => `=(NPV($A${31 + i},$B$24:$F$24)+$F$24*(1+${c}$30)/($A${31 + i}-${c}$30)/(1+$A${31 + i})^5-$B$13)/$B$14`)])]),
  ],
  styles: [
    ['A1:A1', 'title'], ['A3:G3', 'head'], ['A16:F17', 'head'], ['A28:A28', 'head'], ['A30:F30', 'head', 'percent'], ['A31:A35', 'head', 'percent'],
    ['B4:B14', 'input', 'percent'], ['B4:B4', 'input', 'money'], ['B13:B13', 'input', 'money'], ['B14:B14', 'input'],
    ['G4:G8', '', 'money'], ['G9:G9', 'strong', 'cents'], ['G10:G10', '', 'percent'],
    ['B18:F24', '', 'money'], ['A24:F24', 'strong', 'money'], ['B25:F25', '', 'factor'], ['B26:F26', '', 'money'],
    ['B31:F35', '', 'cents'], ['D33:D33', 'strong', 'cents'],
  ],
};

const FIRST = 12;
const MONTHS = 360;
const mortgage = {
  name: 'Mortgage',
  about: 'Thirty years of payments, month by month, in over 2,000 formulas. Change the rate, or what you pay extra, and every month after it is worked out again.',
  start: [6, 1],
  widths: [170, 120, 110, 110, 110, 120],
  cells: [
    ...block(1, [['Paying off a house'], [],
      ['House price', '$400,000', '', 'You borrow', '', '=B3*(1-B4)'],
      ['Down payment', '20%', '', 'Each month', '', '=-PMT(B5/12,B6*12,F3)'],
      ['Interest rate', '6.5%', '', 'Interest in all', '', `=SUM(C${FIRST}:C${FIRST + MONTHS - 1})`],
      ['Years', '30', '', 'Years until it is paid off', '', `=COUNTIF(B${FIRST}:B${FIRST + MONTHS - 1},">0.005")/12`],
      ['Extra each month', '$200', '', 'Interest the extra saves', '', '=F4*B6*12-F3-F5'],
      ['=IF(B6>30,"This sheet stops at 30 years","")', '', '', 'Years it saves', '', '=B6-F6'], [], [],
      ['Month', 'Owed before', 'Interest', 'Paid off', 'Extra', 'Owed after']]),
    ...block(FIRST, Array.from({ length: MONTHS }, (_, i) => {
      const r = FIRST + i;
      return [i ? `=A${r - 1}+1` : '1', i ? `=F${r - 1}` : '=F3', `=B${r}*$B$5/12`, `=MIN(B${r},$F$4-C${r})`, `=MIN(B${r}-D${r},$B$7)`, `=B${r}-D${r}-E${r}`];
    })),
  ],
  styles: [
    ['A1:A1', 'title'], ['A8:A8', 'error'], ['A11:F11', 'head'],
    ['B3:B7', 'input', 'money'], ['B4:B5', 'input', 'percent'], ['B6:B6', 'input'],
    ['F3:F7', '', 'cents'], ['F4:F4', 'strong', 'cents'], ['F6:F6', '', 'tenths'], ['F7:F7', 'strong', 'cents'], ['F8:F8', 'strong', 'tenths'],
    [`B${FIRST}:F${FIRST + MONTHS - 1}`, '', 'cents'],
  ],
};

const d1 = (s, v) => `(LN(${s}/$B$4)+($B$5+${v}^2/2)*$B$8)/(${v}*SQRT($B$8))`;
const call = (s, v) => `${s}*NORM.S.DIST(${d1(s, v)},TRUE)-$B$4*EXP(-$B$5*$B$8)*NORM.S.DIST(${d1(s, v)}-${v}*SQRT($B$8),TRUE)`;
const options = {
  name: 'Options',
  about: 'What the right to buy or sell a share is worth, by the Black–Scholes formula, with a table of how it moves.',
  start: [5, 1],
  widths: [190, 100, 100, 100, 100, 100, 100, 100],
  cells: [
    ...block(1, [['What an option is worth'], [],
      ['Share price', '$100', '', 'd1', '', `=${d1('B3', 'B6')}`],
      ['Strike price', '$105', '', 'd2', '', '=F3-B6*SQRT(B8)'],
      ['Interest rate', '4%', '', 'Right to buy (call)', '', '=B3*NORM.S.DIST(F3,TRUE)-B4*EXP(-B5*B8)*NORM.S.DIST(F4,TRUE)'],
      ['Volatility', '25%', '', 'Right to sell (put)', '', '=B4*EXP(-B5*B8)*NORM.S.DIST(-F4,TRUE)-B3*NORM.S.DIST(-F3,TRUE)'],
      ['Days left', '90', '', 'Check: put-call parity holds', '', '=ROUND(F5-F6-(B3-B4*EXP(-B5*B8)),9)=0'],
      ['Years left', '=B7/365'], [],
      ['', 'Call', 'Put'],
      ['Delta: per $1 in the share', '=NORM.S.DIST(F3,TRUE)', '=B11-1'],
      ['Gamma: change in delta', '=NORM.S.DIST(F3,FALSE)/(B3*B6*SQRT(B8))', '=B12'],
      ['Vega: per 1% of volatility', '=B3*NORM.S.DIST(F3,FALSE)*SQRT(B8)/100', '=B13'],
      ['Theta: per day that passes', '=-(B3*NORM.S.DIST(F3,FALSE)*B6/(2*SQRT(B8))+B5*B4*EXP(-B5*B8)*NORM.S.DIST(F4,TRUE))/365',
        '=-(B3*NORM.S.DIST(F3,FALSE)*B6/(2*SQRT(B8))-B5*B4*EXP(-B5*B8)*NORM.S.DIST(-F4,TRUE))/365']]),
    ...block(16, [['The call, by share price (down) and volatility (across)'], [],
      ['', '10%', '15%', '20%', '25%', '30%', '40%', '50%'],
      ...[80, 85, 90, 95, 100, 105, 110, 115, 120].map((p, i) => [`=$B$4*${p}%`,
        ...Array.from({ length: 7 }, (_, c) => `=${call(`$A${19 + i}`, `${name(c + 1)}$18`)}`)])]),
  ],
  styles: [
    ['A1:A1', 'title'], ['A10:C10', 'head'], ['A16:A16', 'head'], ['A18:H18', 'head', 'percent'], ['B18:H18', 'input', 'percent'], ['A19:A27', 'head', 'cents'],
    ['B3:B4', 'input', 'cents'], ['B5:B6', 'input', 'percent'], ['B7:B7', 'input'], ['B8:B8', '', 'factor'],
    ['F3:F4', '', 'factor'], ['F5:F6', 'strong', 'cents'], ['B11:C14', '', 'factor'], ['B19:H27', '', 'cents'],
  ],
};

const guide = { rows: {} }; // function → its row
{
  let row = 5;
  const rows = [];
  const heads = [];
  const formats = [];
  for (const [group, functions] of GUIDE) {
    heads.push(row);
    rows.push([group]);
    for (const [fn, what, example, format] of functions) {
      guide.rows[fn] = ++row;
      rows.push([fn, what, `'${example}`, example]);
      if (format) formats.push([`D${row}:D${row}`, '', format]);
    }
    row++;
  }
  Object.assign(guide, {
    name: 'Functions',
    about: `All ${Object.keys(guide.rows).length} functions, each with an example that works on the little table to the right. Change the table, or an example, and see what happens.`,
    start: [guide.rows.SUM - 1, 3],
    widths: [130, 330, 250, 130, 40, 90, 80, 80],
    cells: [
      ...block(1, [['Every function, with an example'], [], ['Function', 'What it does', 'For example', 'Answer', '', 'Item', 'Price', 'Sold']]),
      ...block(5, rows),
      ...[['Coffee', '$3.50', '120'], ['Tea', '$2.75', '80'], ['Cake', '$4.25', '45'], ['Juice', '$3.00', '60'], [], ['Year', 'Cash'],
        ['0', '-$1000'], ['1', '$300'], ['2', '$400'], ['3', '$400'], ['4', '$300']]
        .flatMap((values, i) => values.map((text, c) => [3 + i, 5 + c, text])),
    ],
    styles: [['A1:A1', 'title'], ['A3:H3', 'head'], ...heads.map((r) => [`A${r}:D${r}`, 'head']), ...Object.values(guide.rows).map((r) => [`A${r}:A${r}`, 'strong']),
      ['F9:G9', 'head'], ['F4:F7', 'input'], ['G4:G7', 'input', 'cents'], ['H4:H7', 'input'], ['G10:G14', 'input', 'money'], ...formats],
  });
}

const blank = { name: 'Blank', about: 'All yours. Paste from Excel or Google Sheets works, and so does copying back.', start: [0, 0], widths: [], cells: [], styles: [] };

export const EXAMPLES = [valuation, mortgage, options, guide, blank];
