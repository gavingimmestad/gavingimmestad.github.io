import { startApps } from './apps.js';
import { startFinance } from './finance.js';
import { startHero } from './hero.js';
import { startMarkets } from './markets.js';
import { startNews } from './news.js';
import { startScan } from './scan.js';
import { startTerminal } from './terminal.js';

document.documentElement.classList.add('js');

startHero(document.querySelector('.hero'));
startApps(document.getElementById('programs'));
startTerminal(document.getElementById('terminal'));
startFinance(document.getElementById('banking'));
startScan(document.getElementById('redscan'));
startMarkets(document.getElementById('markets'));
startNews(document.getElementById('news'));

// The nav gets a backdrop once the page has scrolled off the hero's top edge.
const nav = document.getElementById('nav');
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 40);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Sections fade up as they arrive.
const revealed = document.querySelectorAll('.section-head, .terminal, .features li, .gif-frame, .fin, .cards li, .about-body');
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      observer.unobserve(entry.target);
    }
  },
  { rootMargin: '0px 0px -8% 0px' },
);
for (const el of revealed) {
  const siblings = el.parentElement.children;
  if (el.tagName === 'LI') el.style.transitionDelay = `${[...siblings].indexOf(el) * 60}ms`;
  el.classList.add('reveal');
  observer.observe(el);
}

// A soft light follows the pointer across the project cards.
for (const card of document.querySelectorAll('.card')) {
  card.addEventListener('pointermove', (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
}

// The undersleep preview flashes, so it only plays when asked, and stops when asked.
const gif = document.getElementById('gif');
const gifButton = document.getElementById('gif-play');
const poster = gif.getAttribute('src');
gifButton.addEventListener('click', () => {
  gif.src = gif.dataset.gif;
  gif.parentElement.classList.add('playing');
});
gif.addEventListener('click', () => {
  if (!gif.parentElement.classList.contains('playing')) return;
  gif.src = poster;
  gif.parentElement.classList.remove('playing');
  gifButton.focus();
});
