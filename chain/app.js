// The page: a company or product in the middle, what it's tied to on either side, and the reports that say so.
import { el, onResize } from '../js/charts.js';
import { Chain, reportUrl } from './engine.js';

const $ = (id) => document.getElementById(id);
const [LIVE, REFERENCE] = ['#22a9d0', '#9b7bff'];
const [SIDE, ROWS] = [12, 25]; // how many fit beside the middle, and in the table before it's asked for more
const TRIES = ['AAPL', 'BA', 'WMT', 'TSM', 'NVDA', 'Boeing 737', 'Amazon Web Services', 'Ozempic'];
const plural = (n, word) => `${n} ${n === 1 ? word : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`;
const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
let chain;

function make(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
const nameOf = (id) => chain.company(id)?.name ?? id;
const tidy = (name) => name.replace(/,? (inc|corp|co|ltd|plc|llc|corporation|company|holdings?)\.?$/i, '');

function chip(id, extra) {
  const b = make('button', id, { type: 'button', class: 'chip', title: nameOf(id) });
  if (extra) b.append(' ', make('i', extra));
  b.addEventListener('click', () => { go(id); $('program').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  return b;
}

/** One side of the map. The best connected go first, because there isn't room for everyone. */
function side(list, links, none) {
  const weight = (id) => { const c = chain.company(id); return c ? c.suppliers.length + c.customers.length : 0; };
  const order = [...links].sort((a, b) => weight(b.id) - weight(a.id) || (a.id < b.id ? -1 : 1));
  list.replaceChildren(...order.slice(0, SIDE).map(({ id }) => {
    const li = make('li');
    const b = make('button', undefined, { type: 'button' });
    b.append(make('b', id));
    if (nameOf(id) !== id) b.append(make('span', tidy(nameOf(id))));
    b.addEventListener('click', () => go(id));
    li.append(b);
    return li;
  }));
  if (order.length > SIDE) list.append(make('li', `and ${order.length - SIDE} more, below`, { class: 'none' }));
  if (!order.length) list.append(make('li', none, { class: 'none' }));
}

function wires() {
  const map = $('map');
  const svg = map.querySelector('svg');
  const box = map.getBoundingClientRect();
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  svg.replaceChildren();
  const card = map.querySelector('.middle-card').getBoundingClientRect();
  const y = card.top + card.height / 2 - box.top;
  for (const [list, colour, from, to] of [['left', REFERENCE, 'right', card.left], ['right', LIVE, 'left', card.right]]) {
    for (const b of $(list).querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      const [x1, y1, x2] = [r[from] - box.left, r.top + r.height / 2 - box.top, to - box.left];
      const bend = (x1 + x2) / 2;
      el(svg, 'path', { d: `M${x1} ${y1}C${bend} ${y1} ${bend} ${y} ${x2} ${y}`, stroke: colour });
    }
  }
}

function evidence(rows, all = false) {
  $('evidence').querySelector('tbody').replaceChildren(...(all ? rows : rows.slice(0, ROWS)).map(({ what, link }) => {
    const row = make('tr');
    const who = make('td');
    const open = make('button', link.by, { type: 'button', 'aria-label': `Go to ${nameOf(link.by)}` });
    open.addEventListener('click', () => { go(link.by); $('program').scrollIntoView(); });
    who.append(open, ` ${chain.company(link.by).full ?? nameOf(link.by)}`);
    const words = make('td');
    link.words.forEach((w, i) => words.append(i ? ', ' : '', make('q', w)));
    const report = make('td');
    report.append(make('a', 'Open it', { href: reportUrl(link.report), 'aria-label': `Open ${nameOf(link.by)}'s report` }));
    row.append(make('th', what), who, words, report);
    return row;
  }));
  const hidden = rows.length - ROWS;
  $('more').hidden = all || hidden <= 0;
  $('more').textContent = `Show ${hidden} more`;
  $('more').onclick = () => evidence(rows, true);
}

function showCompany(c) {
  $('left-name').textContent = 'Supplies it';
  $('right-name').textContent = 'Buys from it';
  side($('left'), c.suppliers, 'Nobody here says so, and neither does it.');
  side($('right'), c.customers, 'Nobody here says so, and neither does it.');
  $('at').textContent = c.id;
  $('at-about').textContent = [c.id === c.name ? null : c.name, c.sector].filter(Boolean).join(' · ');
  const [uses, names] = ['uses', 'names'].map((how) => c.uses.map((u) => u.id).filter((id) => chain.product(id).how === how));
  const runs = `${uses.length ? ` It says it uses ${listed(uses)}.` : ''}${names.length ? ` It ${uses.length ? 'also ' : ''}names ${listed(names)}.` : ''}`;
  const sells = c.sells.some((p) => chain.product(p.id).users.length) ? ` ${listed(c.sells.map((p) => chain.product(p.id)).filter((p) => p.users.length).map((p) => `${p.users.length} ${p.how === 'uses' ? (p.users.length === 1 ? 'says it uses' : 'say they use') : p.users.length === 1 ? 'names' : 'name'} ${p.id}`))}.` : '';
  const sides = [[c.suppliers, 'supplier'], [c.customers, 'customer']].filter(([links]) => links.length).map(([links, word]) => plural(links.length, word));
  $('story').textContent = `${sides.length ? `${listed(sides)} of ${tidy(c.name)} ${c.suppliers.length + c.customers.length === 1 ? 'turns' : 'turn'} up in yearly reports.` : `No suppliers or customers of ${tidy(c.name)} are named in the reports.`}${runs}${sells}`;
  evidence([...c.suppliers.map((link) => ({ what: `${link.id} supplies ${c.id}`, link })), ...c.customers.map((link) => ({ what: `${c.id} supplies ${link.id}`, link })), ...c.uses.map((link) => ({ what: `${c.id} ${chain.product(link.id).how} ${link.id}`, link }))]);
  const waves = chain.ripple(c.id, 2); // a third step is nearly everyone who rents a computer
  $('stop-about').textContent = waves.length ? `Say ${tidy(c.name)} couldn't deliver tomorrow. These are the companies known to buy from it, then the ones that buy from them. It says who to worry about first, not how badly they'd be hurt.` : `Nobody here is known to buy from ${tidy(c.name)}, so there's nobody to follow.`;
  $('steps').replaceChildren(...waves.map((ids, i) => {
    const li = make('li');
    const row = make('div');
    row.append(...ids.slice(0, 40).map((id) => chip(id)));
    if (ids.length > 40) row.append(make('span', `and ${ids.length - 40} more`, { class: 'bar-name' }));
    li.append(make('p', `${['First', 'Then'][i]}, ${plural(ids.length, 'company')}`), row);
    return li;
  }));
  const linked = c.id !== c.name || chain.data.companies[c.id];
  $('numbers-link').hidden = !linked;
  $('numbers-link').href = `../sieve/?at=${encodeURIComponent(c.id)}`;
}

function showProduct(p) {
  const bySector = Object.entries(Object.groupBy(p.users, (u) => chain.company(u.id).sector)).sort((a, b) => b[1].length - a[1].length);
  $('left-name').textContent = 'Made by';
  $('right-name').textContent = p.how === 'uses' ? 'Say they use it' : 'Name it';
  side($('left'), p.owner ? [{ id: p.owner }] : [], p.maker);
  side($('right'), p.users, 'Nobody here says so.');
  $('at').textContent = p.id;
  $('at-about').textContent = p.kind;
  const others = p.also.slice(0, 3).map((a) => `${a.id} (${a.count})`);
  $('story').textContent = `${plural(p.users.length, 'company')} ${p.how === 'uses' ? (p.users.length === 1 ? 'says it uses' : 'say they use') : (p.users.length === 1 ? 'names' : 'name')} ${p.id}${bySector.length ? `, ${bySector[0][1].length > p.users.length / 2 ? 'most of them' : 'most often'} in ${bySector[0][0].toLowerCase()}` : ''}.${others.length ? ` The same companies also name ${listed(others)}.` : ''}`;
  evidence(p.users.map((link) => ({ what: `${link.id} ${p.how} ${p.id}`, link })));
  $('stop-about').textContent = p.users.length ? `Say ${p.id} wasn't there tomorrow. These are the companies that ${p.how === 'uses' ? 'say they use it' : 'name it'}, by what they do.` : 'Nobody here names it.';
  $('steps').replaceChildren(...bySector.map(([name, users]) => {
    const li = make('li');
    const row = make('div');
    row.append(...users.map((u) => chip(u.id)));
    li.append(make('p', `${name}, ${users.length}`), row);
    return li;
  }));
  $('numbers-link').hidden = true;
}

function go(id, push = true) {
  const company = chain.company(id);
  const product = company ? null : chain.product(id);
  if (!company && !product) return false;
  $('find-about').textContent = '';
  $('find').value = '';
  if (company) showCompany(company); else showProduct(product);
  document.querySelectorAll('#tries button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
  wires();
  if (push) history.pushState(null, '', `?at=${encodeURIComponent(id)}`);
  return true;
}

/** The company or product in the address, however its letters are typed. */
function asked() {
  const text = new URLSearchParams(location.search).get('at');
  return [...chain.nodes.keys(), ...chain.goods.keys()].find((id) => id.toLowerCase() === text?.toLowerCase()) ?? text;
}

function compare() {
  const [a, b] = ['first', 'second'].map((box) => chain.find($(box).value));
  const [one, two] = [a, b].map((id) => id && chain.company(id));
  if (!one || !two || a === b) { $('shared').replaceChildren(make('li', a === b && one ? 'Pick two different companies.' : `I don't know ${listed([one ? null : `"${$('first').value}"`, two ? null : `"${$('second').value}"`].filter(Boolean))} as a company.`)); return; }
  const both = chain.shared(a, b);
  const parts = [['Supply both', both.suppliers], ['Buy from both', both.customers], ['Products both name', both.products]].filter(([, ids]) => ids.length);
  $('shared').replaceChildren(...(parts.length ? parts.map(([name, ids]) => {
    const li = make('li');
    const row = make('div');
    row.append(...ids.map((id) => chip(id)));
    li.append(make('p', `${name}, ${ids.length}`), row);
    return li;
  }) : [make('li', `Nothing here ties ${tidy(one.name)} to ${tidy(two.name)}. That's what their reports name, so there could still be something.`)]));
}

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('find').value.trim();
  if (!text) return;
  const id = chain.find(text);
  if (id) go(id); else $('find-about').textContent = `Nothing called "${text}" here. Try a ticker, or part of a name.`;
});
$('pair').addEventListener('submit', (e) => { e.preventDefault(); compare(); });
addEventListener('popstate', () => go(asked() ?? TRIES[0], false));

try {
  const reply = await fetch('links.json');
  if (!reply.ok) throw new Error(reply.status);
  chain = new Chain(await reply.json());
  const date = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  $('span-note').textContent = `${chain.links.length.toLocaleString('en-US')} links from ${Object.keys(chain.data.companies).length.toLocaleString('en-US')} companies' yearly reports, filed from ${date(chain.data.since)} to ${date(chain.data.until)}. It shows who's connected. It isn't advice.`;
  $('known').append(...[...chain.nodes.values()].map((n) => make('option', n.name, { value: n.id })), ...[...chain.goods.values()].map((g) => make('option', g.kind, { value: g.id })));
  for (const id of TRIES) { const b = make('button', id, { type: 'button', class: 'chip', 'data-id': id }); b.addEventListener('click', () => go(id)); $('tries').append(b); }
  const kinds = Object.groupBy([...chain.goods.values()].filter((g) => g.users.length), (g) => g.kind);
  $('all-goods').replaceChildren(...Object.entries(kinds).map(([kind, goods]) => {
    const section = make('section');
    const row = make('div');
    row.append(...goods.sort((a, b) => b.users.length - a.users.length).map((g) => chip(g.id, g.users.length)));
    section.append(make('h3', kind), row);
    return section;
  }));
  [$('first').value, $('second').value] = ['NVDA', 'AMD'];
  compare();
  const first = asked();
  if (!first || !go(first, false)) {
    go(TRIES[0], false);
    if (first) $('find-about').textContent = `No report here names ${first}, or is by it.`;
  }
  onResize($('map'), wires);
} catch (error) {
  console.error(error);
  $('story').textContent = "The links didn't load. Check your connection and try again.";
}
