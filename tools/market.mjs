// Runs matchbook's experiments and saves what they found in matchbook/results.js. Takes about a minute:
//   node tools/market.mjs
import { writeFileSync } from 'node:fs';

import { buying, informed, news } from '../matchbook/experiments.js';

const round = (x) => Number(x.toPrecision(4));
const table = (inputs, run) => {
  const rows = inputs.map(run);
  return Object.fromEntries(Object.keys(rows[0]).map((key) => [key, rows.map((r) => round(r[key]))]));
};
const SIZES = [0, 5, 10, 20, 40, 80];
const RATES = [0, 1, 2, 4, 8, 16, 32];
const PIECES = [1, 2, 3, 5, 7, 10, 15, 20, 30, 45, 60];

const results = {
  news: { cents: SIZES, ...table(SIZES, (x) => news(x)) },
  informed: { rate: RATES, ...table(RATES, (x) => informed(x)) },
  buying: { pieces: PIECES, orders: [500, 1000, 2000].map((qty) => ({ qty, ...table(PIECES, (x) => buying(qty, x)) })) },
};
writeFileSync(new URL('../matchbook/results.js', import.meta.url),
  `// Written by tools/market.mjs from experiments.js. Don't edit it by hand.\nexport default ${JSON.stringify(results, null, 2).replace(/\[[^\][{]*\]/g, (list) => list.replace(/\s+/g, ' '))};\n`);
console.log(results.news, results.informed, JSON.stringify(results.buying.orders));
