// The index section: a small tree to add to and take from, drawn page by page.
import { random } from '../js/random.js';
import { Tree } from './tree.js';

const NS = 'http://www.w3.org/2000/svg';
const [CELL, TALL, GAP, RISE] = [30, 26, 10, 64];
const MOST = 60; // numbers that still fit on the page

function pagesOf(tree) {
  const all = new Set();
  const walk = (page) => { all.add(page); page.kids?.forEach(walk); };
  walk(tree.root);
  return all;
}
/** The pages read on the way to a number. */
function pathTo(tree, n) {
  const path = [tree.root];
  for (let page = tree.root; page.kids;) {
    page = page.kids[Math.max(0, page.keys.findLastIndex((k) => k <= n))];
    path.push(page);
  }
  return path;
}

function draw(root, { tree, lit = new Set(), key }) {
  const svg = document.createElementNS(NS, 'svg');
  const el = (parent, tag, attrs, text = '') => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.textContent = text;
    parent.append(e);
    return e;
  };
  const lines = el(svg, 'g', { class: 'links' });
  let x = 2;
  // the bottom pages sit side by side, and each page above goes over the middle of its own
  const place = (page, depth) => {
    const wide = Math.max(1, page.keys.length) * CELL;
    const y = depth * RISE + 2;
    let left = x;
    if (page.kids) {
      const under = page.kids.map((kid) => place(kid, depth + 1));
      left = Math.max(2, (under[0] + under.at(-1)) / 2 - wide / 2);
      under.forEach((to, i) => {
        const from = left + (i + 0.5) * CELL;
        el(lines, 'path', { d: `M${from},${y + TALL}C${from},${y + TALL + 22} ${to},${y + RISE - 22} ${to},${y + RISE}`, class: lit.has(page) && lit.has(page.kids[i]) ? 'lit' : '' });
      });
    } else x += wide + GAP;
    const g = el(svg, 'g', { class: lit.has(page) ? 'lit' : lit.size ? 'dim' : '' });
    el(g, 'rect', { x: left, y, width: wide, height: TALL, rx: 6 });
    page.keys.forEach((k, i) => el(g, 'text', { x: left + (i + 0.5) * CELL, y: y + 17.5, 'text-anchor': 'middle', class: k === key && !page.kids ? 'key' : '' }, k));
    return left + wide / 2;
  };
  place(tree.root, 0);
  svg.setAttribute('viewBox', `0 0 ${x} ${(tree.depth - 1) * RISE + TALL + 6}`);
  Object.assign(svg.style, { minWidth: `${x * 0.86}px`, maxWidth: `${x * 1.3}px` });
  root.replaceChildren(svg);
  root.setAttribute('aria-label', `A tree of ${tree.size} numbers, ${tree.depth} pages deep: ${tree.all().join(', ')}`);
}

export function startTree() {
  const $ = (id) => document.getElementById(id);
  const rand = random(4);
  const unused = (tree) => { const free = Array.from({ length: 100 }, (_, n) => n).filter((n) => !tree.all().includes(n)); return free[Math.floor(rand() * free.length)]; };
  let tree = new Tree((a, b) => a - b, 4);
  for (let i = 0; i < 22; i++) tree = tree.add(unused(tree));
  const versions = [{ tree, says: 'Twenty-two numbers to start with.' }];

  const say = (text) => { $('tree-says').textContent = text; };
  const show = (i) => {
    draw($('tree-view'), versions[i]);
    say(versions[i].says);
    const back = versions.length - 1 - i;
    $('tree-when').max = versions.length - 1;
    $('tree-when').value = i;
    $('tree-version').textContent = back ? `${back} back` : 'now';
  };
  const change = (next, says, key) => {
    const before = pagesOf(tree);
    const after = pagesOf(next);
    const lit = new Set([...after].filter((page) => !before.has(page)));
    const shared = after.size - lit.size;
    tree = next;
    versions.push({ tree, key, lit, says: `${says} That made ${lit.size} new page${lit.size === 1 ? '' : 's'}, lit up here. The other ${shared} ${shared === 1 ? 'is' : 'are'} shared with the tree before.` });
    show(versions.length - 1);
  };

  const acts = {
    add(n) {
      if (tree.all().includes(n)) { say(`${n} is already in there.`); return; }
      const next = tree.add(n);
      change(next, `Added ${n}.${next.depth > tree.depth ? ' The top page was full, so the tree grew a level.' : ''}`, n);
    },
    remove(n) {
      if (tree.all().includes(n)) change(tree.remove(n), `Took out ${n}.`); else say(`${n} isn't in there.`);
    },
    find(n) {
      const path = pathTo(tree, n);
      const there = path.at(-1).keys.includes(n);
      show(versions.length - 1);
      draw($('tree-view'), { tree, lit: new Set(path), key: n });
      say(`${there ? `Found ${n} by reading` : `${n} isn't there, and it took reading`} ${path.length} pages out of ${pagesOf(tree).size}${there ? '' : ' to be sure'}.`);
    },
    ten() {
      const room = Math.min(10, MOST - tree.size);
      let next = tree;
      for (let i = 0; i < room; i++) next = next.add(unused(next));
      change(next, `Added ${room} more.`);
    },
  };
  const act = (name) => {
    const { value } = $('tree-number');
    if (name !== 'ten' && !/^\d{1,3}$/.test(value)) say('That needs a whole number from 0 to 999.');
    else if ((name === 'ten' || name === 'add') && tree.size >= MOST) say("That's as many as fit on the page. Take some out first.");
    else acts[name](Number(value));
  };
  $('tree-form').addEventListener('submit', (e) => { e.preventDefault(); act('add'); });
  for (const b of $('tree-form').querySelectorAll('[data-do]')) b.onclick = () => act(b.dataset.do);
  $('tree-when').oninput = (e) => show(Number(e.target.value));
  show(0);
}
