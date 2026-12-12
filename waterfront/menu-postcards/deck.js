// The loading screen's postcards: while the city loads, still pictures of the postcard views (made from
// the game by scripts/qa/waterfront/menu-stills.mjs) slide in one by one onto a small pile, like printed
// postcards dropped on a table, each with its place name. The pile fades away when the city is ready
// (body.city-ready, set by start-menu.js). One picture is fetched at a time, at low priority, so the
// pile never competes with the city for the network.
// Hook (waterfront/index.html, before main.js): <script type="module" src="./menu-postcards/deck.js"></script>
import postcards from './postcards.json' with { type: 'json' };

export const STEP_MS = 3600; // a new card every 3.6 s
const PILE = 3;              // cards kept on the pile

const params = new URLSearchParams(globalThis.location?.search ?? "");
const review = globalThis.document?.getElementById('intro')?.classList.contains('grid-start') || ['perf', 'postcard', 'reviewCamera', 'sight', 'photo', 'buildingId'].some(k => params.has(k));
const cards = postcards.views.filter(v => v.still);
// The stills by file name. A URL built from a variable is invisible to the build, which then leaves the
// pictures out of the release (they 404ed on fogcity.fun), so the build is shown every still here.
// (import.meta.env is set only under Vite; Node, which runs this file's tests, has no import.meta.glob)
const STILL_URLS = import.meta.env
  ? import.meta.glob('./stills/*.webp', { eager: true, query: '?url', import: 'default' })
  : {};
// The Node fallback sits behind import.meta.env so the build folds it away rather than ship a path it cannot see.
const stillUrl = (name) => STILL_URLS['./stills/' + name]
  ?? (import.meta.env ? undefined : new URL('./stills/' + name, import.meta.url).href);

/** A card's resting tilt and offset, the same on every load (no Math.random in pictures). */
export function restingPlace(n) {
  const tilt = [-5.5, 3.8, -2.2, 6.1, -4.4, 1.9, -6.4, 4.6][n % 8];
  return { tilt, dx: ((n * 37) % 23) - 11, dy: ((n * 53) % 17) - 8 };
}

function start() {
  if (review || !cards.length || document.body.classList.contains('city-ready')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./menu.css', import.meta.url).href;
  link.dataset.menuPostcards = '';
  const deck = document.createElement('div');
  deck.id = 'menu-postcards';
  deck.setAttribute('aria-hidden', 'true');
  const intro = document.getElementById('intro');
  intro ? intro.before(deck) : document.body.append(deck);
  link.onload = () => deck.classList.add('styled');
  document.head.append(link);

  let n = 0, timer = 0, next = null;
  const load = (k) => {
    const view = cards[k % cards.length], img = new Image();
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.alt = '';
    img.src = stillUrl(view.still);
    return { view, img, ready: img.decode().then(() => true, () => false) };
  };
  next = load(0);

  async function drop() {
    const { view, img, ready } = next;
    if (!(await ready) || done) { if (!done) { next = load(++n); timer = setTimeout(drop, 400); } return; }
    const card = document.createElement('figure');
    card.className = 'postcard';
    const { tilt, dx, dy } = restingPlace(n);
    card.style.setProperty('--tilt', tilt + 'deg');
    card.style.setProperty('--dx', dx + 'px');
    card.style.setProperty('--dy', dy + 'px');
    const caption = document.createElement('figcaption');
    caption.innerHTML = '<strong></strong><span></span>';
    caption.querySelector('strong').textContent = view.name;
    caption.querySelector('span').textContent = view.place;
    const stamp = document.createElement('i');
    stamp.className = 'stamp';
    stamp.textContent = 'SF';
    card.append(img, caption, stamp);
    deck.append(card);
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('landed')));
    const pile = deck.querySelectorAll('.postcard:not(.leaving)');
    for (let i = 0; i < pile.length - PILE; i++) {
      pile[i].classList.add('leaving');
      setTimeout(() => pile[i].remove(), 1200);
    }
    next = load(++n);
    timer = setTimeout(drop, n === 1 ? 1200 : STEP_MS);
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    deck.classList.add('gone');
    setTimeout(() => deck.remove(), 1000);
  };
  new MutationObserver((_, watch) => {
    if (document.body.classList.contains('city-ready') || document.body.classList.contains('playing')) { watch.disconnect(); finish(); }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  drop();
}

if (typeof document !== 'undefined') start();
