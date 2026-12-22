// Seven ways to find pi by chance, the same seven as monte-carlo-sim. Each averages draws whose true average is pi, and says how
// sure it is. `rand` gives numbers from 0 to 1, taken in the order Python takes them, so the tests can compare the two.

export const METHODS = [
  { id: 'hit-or-miss', name: 'Darts', about: 'Throw a dart at a square and see whether it lands inside the quarter circle. The share that do is π/4. It only learns yes or no from each one, so it learns slowly.' },
  { id: 'mean-value', name: 'Heights', about: "Pick a place along the bottom and measure how high the curve is there. The average height is π/4. A height says more than a yes or a no, so the error nearly halves." },
  { id: 'antithetic', name: 'Mirrored', about: 'For every place it picks, it measures the mirrored place too. The curve is high at one end and low at the other, so the two mistakes partly cancel.' },
  { id: 'control-variate', name: 'With a helper', about: 'It measures a second curve at the same places, one whose average is known exactly. How far the helper is off says how far the answer is off, and most of that can be taken away.' },
  { id: 'stratified', name: 'Slices', about: 'Cut the bottom into equal slices and pick two places in each. No part gets missed or visited too often. It breaks the usual rule: ten times the points gives about thirty times the accuracy.' },
  { id: 'importance', name: 'Where it matters', about: 'Pick more often where the curve is high, then weigh each answer down to make up for it. A straight line is a rough guide to where that is, so the gain is modest.' },
  { id: 'quasi-random', name: 'Evenly spread', about: "The points aren't random at all. Each one lands in the biggest gap left by the others, and 32 shifted copies show how sure it is. It's slow to get going, then passes nearly everything." },
];
const COPIES = 32;

const height = (x) => 4 * Math.sqrt(1 - x * x); // its average from 0 to 1 is pi

/** Places 0, 1/2, 1/4, 3/4, 1/8... (van der Corput): the digits of i in binary, back to front. */
function gap(i) {
  let place = 0;
  for (let scale = 0.5, left = i; left; left >>= 1, scale /= 2) place += scale * (left & 1);
  return place;
}

const average = (xs) => { let sum = 0; for (const x of xs) sum += x; return sum / xs.length; };
function sure(draws) {
  const mean = average(draws);
  let sum = 0;
  for (const x of draws) sum += (x - mean) ** 2;
  return { mean, error: Math.sqrt(sum / (draws.length - 1) / draws.length) };
}

/** Pi from n looks at the curve: { mean, error }, where error is the standard error. */
export function estimate(method, n, rand) {
  const draw = (count) => Float64Array.from({ length: count }, rand);
  if (method === 'hit-or-miss') {
    const [x, y] = [draw(n), draw(n)];
    return sure(x.map((v, i) => (v * v + y[i] * y[i] <= 1 ? 4 : 0)));
  }
  if (method === 'mean-value') return sure(draw(n).map(height));
  if (method === 'antithetic') return sure(draw(n >> 1).map((x) => (height(x) + height(1 - x)) / 2));
  if (method === 'control-variate') {
    const x = draw(n);
    const [f, helper] = [x.map(height), x.map((v) => 4 * (1 - v * v))];
    const [meanF, meanH] = [average(f), average(helper)];
    let [together, alone] = [0, 0];
    for (let i = 0; i < n; i++) { together += (f[i] - meanF) * (helper[i] - meanH); alone += (helper[i] - meanH) ** 2; }
    return sure(f.map((v, i) => v - (together / alone) * (helper[i] - 8 / 3)));
  }
  if (method === 'importance') return sure(draw(n).map((u) => { const x = 2 - Math.sqrt(4 - 3 * u); return (height(x) * 3) / (4 - 2 * x); }));
  if (method === 'stratified') {
    const slices = n >> 1;
    let [sum, apart] = [0, 0];
    for (let i = 0; i < slices; i++) {
      const [a, b] = [height((i + rand()) / slices), height((i + rand()) / slices)];
      sum += a + b;
      apart += (a - b) ** 2;
    }
    return { mean: sum / (2 * slices), error: Math.sqrt(apart) / (2 * slices) };
  }
  const copies = Math.min(COPIES, n >> 1);
  const places = Float64Array.from({ length: Math.floor(n / copies) }, (_, i) => gap(i));
  return sure(draw(copies).map((shift) => average(places.map((p) => height((p + shift) % 1)))));
}

/** How far off it usually is at this many points: the root of the average squared error over some runs. */
export function typicalError(method, n, runs, rand) {
  let sum = 0;
  for (let i = 0; i < runs; i++) sum += (estimate(method, n, rand).mean - Math.PI) ** 2;
  return Math.sqrt(sum / runs);
}

/** The share of 95% intervals that have pi in them. */
export function coverage(method, n, runs, rand) {
  let held = 0;
  for (let i = 0; i < runs; i++) { const { mean, error } = estimate(method, n, rand); held += Math.abs(mean - Math.PI) <= 1.959964 * error; }
  return held / runs;
}
