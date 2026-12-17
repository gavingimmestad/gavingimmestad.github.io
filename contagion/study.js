// The two sections that run hundreds of crises: how big they get, and what would stop them.
import { barChart, onResize, percent } from '../js/charts.js';
import { makeStructure } from './model.js';
import { crises, REMEDIES, tryRemedies } from './remedies.js';

const SYSTEMS = 100;
const SIZES = [['0 to 4 others', 0, 4], ['5 to 9', 5, 9], ['10 to 14', 10, 14], ['15 to 38', 15, 38], ['All 39 others', 39, 39]];
const SHARES = { domain: [0, 1.1], ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => percent(v, 0), color: '#cc3e98', muted: '#5b4fa0' };

/**
 * `now()` is what the sliders say, `remedy()` the remedy in use at the top of the page, `use(i)` switches one on
 * there, and `show(seed, bank)` plays a crisis there. Returns `draw`, and `run` for when a slider has moved.
 */
export function startStudy({ now, remedy, use, show }) {
  const [sizes, cures] = ['sizes', 'cures'].map((id) => document.getElementById(id));
  let together = 1;
  let job = 0;
  let done = 0; // systems so far
  let runs = [];
  let sums = [];
  let shown = -1;

  function start() {
    const mine = ++job;
    const { settings, rules } = now();
    [done, runs, shown] = [0, [], -1];
    sums = REMEDIES.map(() => ({ follow: 0, lending: 0 }));
    const next = () => { // a few milliseconds at a time, so the page never stalls
      if (mine !== job) return;
      const stop = performance.now() + 12;
      while (done < SYSTEMS && performance.now() < stop) {
        const seed = ++done;
        const structure = makeStructure(seed);
        runs.push(...crises(structure, settings, rules).map((crisis) => ({ seed, ...crisis })));
        tryRemedies(structure, settings, rules, together).forEach((r, i) => { sums[i].follow += r.follow; sums[i].lending += r.lending; });
      }
      draw();
      if (done < SYSTEMS) setTimeout(next);
    };
    next();
  }

  function draw() {
    if (!done) return;
    const inside = ([, lo, hi]) => runs.filter(({ followers }) => followers >= lo && followers <= hi);
    barChart(sizes.querySelector('.chart'), {
      ...SHARES, height: 230,
      rows: SIZES.map((size, i) => ({ label: size[0], value: inside(size).length / runs.length, selected: i === shown })),
      valueFormat: (v) => percent(v, v > 0 && v < 0.1 ? 1 : 0),
      tooltip: (i) => ({ title: SIZES[i][0], rows: [{ value: `${inside(SIZES[i]).length} of ${runs.length}`, name: 'crises' }] }),
      onPick: (i) => {
        const like = inside(SIZES[i]);
        if (!like.length) return;
        shown = i;
        const { seed, bank } = like[Math.floor(Math.random() * like.length)];
        show(seed, bank);
      },
    });
    const another = runs.filter((c) => c.another);
    const alone = runs.filter((c) => !c.another);
    const most = alone.length ? Math.max(...alone.map((c) => c.followers)) : 0;
    sizes.querySelector('.lede').textContent = another.length
      ? `A second big bank fell in ${percent(another.length / runs.length, 0)} of these crises. When one did, every bank went ${percent(another.filter((c) => c.followers === 39).length / another.length, 0)} of the time.`
        + (alone.length ? ` When none did, no more than ${most} ever followed.` : '')
      : `No second big bank ever fell with the sliders like this, and no more than ${most} banks ever followed.`;

    barChart(cures.querySelector('.chart'), {
      ...SHARES, height: 370, left: 244,
      rows: REMEDIES.map(({ name }, i) => ({ label: name, value: sums[i].follow / done, selected: i === remedy() })),
      valueFormat: (v) => percent(v, 0),
      threshold: { value: sums[0].follow / done, label: 'as it is', className: 'marker' },
      tooltip: (i) => ({ title: REMEDIES[i].name, rows: [{ value: percent(sums[i].follow / done, 1), name: 'of the other banks follow' },
        { value: percent(sums[i].lending / done, 0), name: 'of the lending between banks is left' }] }),
      onPick: use,
    });
  }

  const buttons = ['One big bank fails', 'Two at once', 'Three at once'].map((name, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = name;
    b.setAttribute('aria-pressed', String(i === 0));
    b.addEventListener('click', () => {
      together = i + 1;
      buttons.forEach((other) => other.setAttribute('aria-pressed', String(other === b)));
      start();
    });
    return b;
  });
  cures.querySelector('.fin-controls').append(...buttons);

  // nothing runs until the reader is nearly there, and a slider has to rest before it all runs again
  let timer;
  let near = false;
  new IntersectionObserver(([entry], watch) => {
    if (!entry.isIntersecting) return;
    watch.disconnect();
    near = true;
    start();
  }, { rootMargin: '700px' }).observe(sizes);
  onResize(sizes, draw);
  return { draw, run: () => { clearTimeout(timer); if (near) timer = setTimeout(start, 200); } };
}
