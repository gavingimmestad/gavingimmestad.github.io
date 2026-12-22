// The calendar at the end of the markets section: the next US releases that move the dollar,
// from news.json, which tools/news.py writes from the agencies' own calendars.
export const KINDS = {
  fed: { name: 'Fed rate decision', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
    why: 'The cost of borrowing dollars. Higher than expected usually lifts the dollar.' },
  jobs: { name: 'Jobs report', url: 'https://www.bls.gov/news.release/empsit.nr0.htm',
    why: 'Hiring, pay and unemployment. A strong month makes a rate cut less likely.' },
  cpi: { name: 'Consumer prices (CPI)', url: 'https://www.bls.gov/news.release/cpi.nr0.htm',
    why: 'How much prices rose. More than expected makes a rate cut less likely.' },
  ppi: { name: 'Producer prices (PPI)', url: 'https://www.bls.gov/news.release/ppi.nr0.htm',
    why: 'What producers got for what they sold, an early hint about shop prices.' },
  gdp: { name: 'GDP', url: 'https://www.bea.gov/data/gdp/gross-domestic-product',
    why: 'How much the economy grew last quarter.' },
  pce: { name: 'PCE prices', url: 'https://www.bea.gov/data/personal-consumption-expenditures-price-index',
    why: 'The inflation measure behind the Fed\'s 2% target.' },
  retail: { name: 'Retail sales', url: 'https://www.census.gov/retail/sales.html',
    why: 'What shops and restaurants took, an early look at consumer spending.' },
};

const midnight = (time) => new Date(time).setHours(0, 0, 0, 0);

/** Each release's next date, soonest first. One that came out earlier today still counts. */
export const next = (dates, now) => Object.entries(dates)
  .map(([kind, times]) => ({ kind, time: times.map((t) => Date.parse(t)).find((t) => t >= midnight(now)) }))
  .filter(({ time }) => time)
  .sort((a, b) => a.time - b.time);

/** How far off it is: "out today", "today", "tomorrow", "in 5 days". */
export const away = (time, now) => (time <= now ? 'out today'
  : new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(Math.round((midnight(time) - midnight(now)) / 864e5), 'day'));

const make = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text, ...props });

export async function startNews(panel) {
  if (!panel) return;
  const note = panel.querySelector('.news-note');
  try {
    const { checked, dates } = await (await fetch('news.json')).json();
    const now = Date.now();
    const list = next(dates, now);
    if (!list.length) throw new Error('news.json has run out of dates: run tools/news.py');
    panel.querySelector('.news').replaceChildren(...list.map(({ kind, time }) => {
      const { name, url, why } = KINDS[kind];
      const when = make('time', new Date(time).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        { dateTime: new Date(time).toISOString() });
      when.append(' ', make('span', away(time, now)));
      const item = document.createElement('li');
      item.append(when, make('a', name, { href: url }), make('p', why));
      return item;
    }));
    note.textContent = `The dates are the agencies' own, last checked on ${new Date(`${checked}T12:00`).toLocaleDateString('en-US', { dateStyle: 'long' })}. They sometimes move.`;
  } catch (error) {
    note.className = 'fin-error';
    note.textContent = 'The dates didn\'t load. They are in news.json in the site\'s repository.';
    console.error(error);
  }
}
