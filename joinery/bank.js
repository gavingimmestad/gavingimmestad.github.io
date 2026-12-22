// A year at a made-up bank, 2025, with a money launderer somewhere in it. Nobody here is real.

import { normal, random } from '../js/random.js';
import { Table } from './database.js';

const CITIES = ['Alderwick', 'Brackenport', 'Candlemere', 'Dunmarsh', 'Easterly', 'Fallowby', 'Greyhaven', 'Hollowford'];
const FIRST = `Ottoline Barnaby Clementine Dashiell Euphemia Fitzgerald Guinevere Horatio Isadora Jasper Kerensa Leopold Marigold Nehemiah Odette Percival
  Quenby Rafferty Seraphina Thaddeus Ursula Valentine Wilhelmina Xanthe Yorick Zelda Ambrose Beatrix Caspian Delphine Emeric Florian Gideon Hester Ignatius
  Jocasta Lysander Mirabel Octavia Phineas`.split(/\s+/);
const LAST = `Vetch Sedge Larkspur Foxglove Bramble Tansy Thistle Sorrel Yarrow Campion Teasel Bracken Mallow Burdock Comfrey Hellebore Fennimore Wrenfield
  Plover Dunnock Nightjar Siskin Whimbrel Dabchick Corncrake Merganser Redpoll Fieldfare Bullfinch Goldcrest Lapwing Sandpiper Quillfeather Mossop Underbough
  Pennywhistle Candlewick Thimble Inkwell Larder`.split(/\s+/);
const ADJECTIVES = 'Copper Velvet Crooked Midnight Paper Amber Hollow Silver Wandering Painted Lucky Salted Little Second Golden Quiet'.split(' ');
const THINGS = 'Kettle Lantern Anchor Sparrow Button Ladder Teapot Compass Feather Pantry Wheelbarrow Harbour Clock Acorn Umbrella Orchard'.split(' ');
const CASHY = ['Café', 'Laundry', 'Bakery', 'Car Wash', 'Arcade', 'Barbers'];
const OTHER = ['Books', 'Builders', 'Dental', 'Freight', 'Insurance', 'Plumbing', 'Print', 'Software'];
const JOBS = [['nurse', 71], ['teacher', 58], ['cook', 36], ['driver', 44], ['engineer', 98], ['shop assistant', 31], ['accountant', 79], ['electrician', 62], ['gardener', 35], ['dentist', 155], ['student', 12], ['retired', 33]];
const STREETS = 'Sparrow Lane|Mill Road|Orchard Row|Cannon Street|Harbour View|Tallow Hill|Friars Walk|Station Road|Quarry Bank|Willow End'.split('|');

const t = (name, type) => ({ name, type });
export const SCHEMA = {
  branches: { key: 'id', columns: [t('id', 'int'), t('city', 'text'), t('opened', 'text')], say: 'One in each town.' },
  customers: { key: 'id', columns: [t('id', 'int'), t('name', 'text'), t('kind', 'text'), t('city', 'text'), t('address', 'text'), t('job', 'text'), t('income', 'int'), t('joined', 'text')], say: 'People and businesses. Businesses have no job or income.' },
  accounts: { key: 'id', columns: [t('id', 'int'), t('customer_id', 'int'), t('kind', 'text'), t('opened', 'text')], say: 'Checking, savings or business.' },
  cash: { key: 'id', columns: [t('id', 'int'), t('day', 'text'), t('account_id', 'int'), t('branch_id', 'int'), t('amount', 'int')], say: 'Over the counter, in dollars. Money taken out is negative.' },
  reports: { key: 'id', columns: [t('id', 'int'), t('cash_id', 'int'), t('filed', 'text')], say: 'What the bank told the government: every cash deposit over $10,000, or so it says.' },
  transfers: { key: 'id', columns: [t('id', 'int'), t('day', 'text'), t('from_id', 'int'), t('to_id', 'int'), t('amount', 'int')], say: 'From one account to another: wages, shopping, savings and the rest.' },
  staff: { key: 'id', columns: [t('id', 'int'), t('name', 'text'), t('role', 'text'), t('address', 'text'), t('hired', 'text')], say: 'Who works at the bank.' },
  shifts: { columns: [t('day', 'text'), t('branch_id', 'int'), t('staff_id', 'int')], say: 'Who was behind the counter, where, and when.' },
};
const INDEXES = [['accounts', 'customer_id'], ['cash', 'account_id'], ['transfers', 'from_id'], ['transfers', 'to_id'], ['reports', 'cash_id']];

const START = Date.UTC(2025, 0, 1);
const iso = (n) => new Date(START + n * 86400000).toISOString().slice(0, 10);
const DAYS = Array.from({ length: 365 }, (_, n) => iso(n));
const open = (n) => new Date(START + n * 86400000).getUTCDay() !== 0; // closed on Sundays

/** The rows of every table, by name. The same seed always makes the same bank. */
export function records(seed = 7) {
  const rand = random(seed);
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  const about = (middle, spread) => middle * Math.exp(spread * normal(rand));
  const shuffled = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const openDay = (lo, hi) => { let n = int(lo, hi); while (!open(n)) n = Math.min(364, n + 1) === n ? n - 2 : n + 1; return n; };

  const names = shuffled(FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`)));
  const firms = shuffled(ADJECTIVES.flatMap((a) => THINGS.map((b) => `${a} ${b}`)));
  const homes = shuffled(STREETS.flatMap((s) => Array.from({ length: 160 }, (_, i) => `${i + 1} ${s}`)));

  const branches = CITIES.map((city, i) => [i + 1, city, `${int(1921, 2011)}-0${int(1, 9)}-15`]);

  // staff: seven to a branch, and five more who cover wherever they're needed
  const staff = Array.from({ length: 61 }, (_, i) => [i + 1, names.pop(), i >= 56 ? 'relief teller' : i % 7 === 0 ? 'manager' : i % 7 === 1 ? 'adviser' : 'teller', homes.pop(), `${int(2004, 2024)}-${String(int(1, 12)).padStart(2, '0')}-01`]);
  const shifts = [];
  const where = new Map(); // relief teller, then day, to branch
  for (let n = 0; n < 365; n++) {
    if (!open(n)) continue;
    for (const [id] of staff) {
      if (id <= 56) { if (rand() < 0.72) shifts.push([DAYS[n], Math.ceil(id / 7), id]); continue; }
      if (rand() < 0.1) continue;
      const branch = 1 + ((Math.floor(n / 4) * (2 * (id - 56) + 1) + id) % 8); // moves on every few days
      shifts.push([DAYS[n], branch, id]);
      where.set(`${id} ${n}`, branch);
    }
  }

  const customers = [];
  const accounts = [];
  // each gives back the new row's id, which is how many there are now
  const join = (name, kind, address, job, income, joined) => customers.push([customers.length + 1, name, kind, pick(CITIES), address, job, income, joined]);
  const openAccount = (customer, kind, opened) => accounts.push([accounts.length + 1, customer, kind, opened]);
  const longAgo = () => `${int(1998, 2024)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;

  const shops = [];
  const tills = [];
  for (let i = 0; i < 150; i++) {
    const cashy = i < 60;
    const joined = longAgo();
    const id = join(`${firms.pop()} ${pick(cashy ? CASHY : OTHER)}`, 'business', homes.pop(), null, null, joined);
    const account = openAccount(id, 'business', joined);
    shops.push(account);
    if (cashy) tills.push([account, customers[id - 1][3], i % 6 ? Math.min(5200, about(3400, 0.3)) : about(19000, 0.1)]); // a few are busy enough to be reported every week
  }
  const people = [];
  for (let i = 0; i < 1050; i++) {
    const mine = i < 22 ? staff[int(0, 60)] : null; // some of the staff bank here too
    const [job, pay] = mine ? ['bank clerk', 47] : pick(JOBS);
    const joined = longAgo();
    const known = mine && !customers.some((c) => c[1] === mine[1]);
    const id = join(known ? mine[1] : names.pop(), 'person', known ? mine[3] : homes.pop(), job, Math.round(about(pay, 0.22)) * 1000, joined);
    const account = openAccount(id, 'checking', joined);
    const savings = rand() < 0.45 ? openAccount(id, 'savings', joined) : null;
    people.push({ account, savings, income: customers[id - 1][6], branch: CITIES.indexOf(customers[id - 1][3]) + 1, employer: job === 'retired' || job === 'student' ? null : pick(shops) });
  }

  // ---- an ordinary year
  const cash = [];
  const transfers = [];
  const send = (n, from, to, amount) => transfers.push([n, from, to, Math.max(1, Math.round(amount))]);
  for (const p of people) {
    for (let month = 0; month < 12; month++) {
      const payday = Math.floor(month * 30.4) + 27;
      if (p.employer) send(payday, p.employer, p.account, p.income / 12);
      if (p.savings && rand() < 0.5) send(payday + 1, p.account, p.savings, about(p.income / 80, 0.4));
      for (let k = int(0, 1); k > 0; k--) send(int(0, 29) + Math.floor(month * 30.4), p.account, pick(shops), about(62, 0.8));
      if (rand() < 0.5) cash.push([openDay(month * 30, month * 30 + 29), p.account, p.branch, -20 * int(1, 20)]);
      if (rand() < 0.06) cash.push([openDay(month * 30, month * 30 + 29), p.account, p.branch, 10 * int(2, 180)]);
    }
    if (rand() < 0.2) send(int(20, 350), p.account, pick(shops), about(8500, 0.5)); // a car, a roof, a wedding
  }
  for (const [account, city, week] of tills) {
    for (let n = int(0, 6); n < 365; n += 7) cash.push([open(n) ? n : n - 1, account, CITIES.indexOf(city) + 1, Math.round(about(week, 0.28) / 5) * 5]);
  }

  // ---- and the other thing. Cash comes in just under the line, then moves until it's hard to follow.
  const crook = staff[58];
  const fronts = ['Paper Lantern Trading', 'Quiet Harbour Imports', 'Second Compass Consulting', 'Little Orchard Holdings', 'Amber Clock Services', 'Hollow Button Estates', 'Pale Moth Holdings'];
  const firm = (name, address, joined) => openAccount(join(name, 'business', address, null, null, joined), 'business', joined);
  const layers = [[], [], []];
  for (let i = 0; i < 9; i++) {
    const joined = iso(34 + int(0, 8));
    layers[0].push(openAccount(join(names.pop(), 'person', homes.pop(), pick(['student', 'driver', 'cook']), int(14, 33) * 1000, joined), 'checking', joined));
  }
  fronts.slice(0, 4).forEach((name) => layers[1].push(firm(name, homes.pop(), iso(int(5, 30)))));
  fronts.slice(4, 6).forEach((name) => layers[2].push(firm(name, homes.pop(), iso(int(5, 30)))));
  const last = firm(fronts[6], crook[3], iso(2));
  const held = new Map([...layers.flat(), last].map((id) => [id, 0]));
  let turn = shuffled(layers[0]);
  let slipped = false;
  for (let n = 60; n < 345; n++) {
    const branch = where.get(`${crook[0]} ${n}`);
    if (branch && rand() < 0.28) {
      const into = turn.pop();
      if (!turn.length) turn = shuffled(layers[0]);
      const over = !slipped && n > 170;
      const amount = over ? 10150 : 9000 + 10 * int(5, 97);
      slipped ||= over;
      cash.push([n, into, branch, amount, over]);
      held.set(into, held.get(into) + amount);
    }
    // each account passes on most of what it has, a few days later
    layers.forEach((layer, depth) => {
      for (const from of layer) {
        const has = held.get(from);
        if (has < 8000 * (depth + 1) || rand() > 0.3) continue;
        const to = depth === 2 ? last : pick(layers[depth + 1]);
        const amount = Math.round((has * (0.93 + 0.06 * rand())) / 10) * 10;
        send(n + 1, from, to, amount);
        held.set(from, has - amount);
        held.set(to, held.get(to) + amount);
      }
    });
    if (rand() < 0.25) send(n, pick(layers.flat()), pick(shops), about(70, 0.6)); // small change, to look normal
  }

  const number = (rows) => rows.sort((a, b) => a[0] - b[0]).map(([n, ...rest], i) => [i + 1, DAYS[Math.min(364, n)], ...rest]);
  const counter = number(cash);
  const reports = counter.filter((row) => row[4] > 10000 && !row[5]).map((row, i) => [i + 1, row[0], row[1]]);
  return { branches, customers, accounts, cash: counter.map((row) => row.slice(0, 5)), reports, transfers: number(transfers), staff, shifts };
}

/** The same bank as tables, with the indexes a bank would have. */
export function tables(seed) {
  const rows = records(seed);
  return Object.entries(SCHEMA).map(([name, { key, columns }]) => {
    let table = Table.from(name, columns.map((c) => ({ ...c, notNull: c.name === key })), key ? [0] : null, rows[name]);
    for (const [on, column] of INDEXES) if (on === name) table = table.indexed(`${name}_${column}`, [columns.findIndex((c) => c.name === column)], false);
    return table;
  });
}
