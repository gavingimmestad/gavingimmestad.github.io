// How a value looks in its cell.
import { CellError, text } from './formula.js';

const places = (n) => ({ minimumFractionDigits: n, maximumFractionDigits: n });
const look = (options) => new Intl.NumberFormat('en-US', options);
const LOOKS = {
  percent: look({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 2 }),
  money: look({ style: 'currency', currency: 'USD', ...places(0) }),
  cents: look({ style: 'currency', currency: 'USD', ...places(2) }),
  factor: look(places(4)),
  tenths: look(places(1)),
};

/** `room` is how many characters fit. A plain number is rounded to fit; a formatted one is never cut short. */
export function show(v, format, room = Infinity) {
  if (v instanceof CellError) return v.code;
  if (typeof v !== 'number') return text(v);
  const fits = (s) => s.length <= room;
  if (format) {
    const s = LOOKS[format].format(v).replace(/^-(?=[^1-9]*$)/, ''); // nothing rounds to minus zero
    return fits(s) ? s : '####';
  }
  const full = text(Number(v.toPrecision(10)));
  if (fits(full)) return full;
  if (Math.abs(v) >= 1e-4) {
    for (let p = 9; p >= 0; p--) {
      const s = text(Number(v.toFixed(p)));
      if (fits(s)) return s;
    }
  }
  for (let p = 5; p >= 0; p--) {
    const s = v.toExponential(p).replace(/e([+-])(\d+)$/, (_, sign, n) => `E${sign}${n.padStart(2, '0')}`);
    if (fits(s)) return s;
  }
  return '####';
}
