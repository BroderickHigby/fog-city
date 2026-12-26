// The Gigs page of the Career panel (waterfront/gigs): the three open gigs as cards (size, title, a bar,
// the pay, one line of help, a waypoint where the gig has a place), the wait for the next swap, and what was done.
// Built with the panel blocks of loops/ui.js, so it reads like the other pages. The page draws itself
// again only when the gigs changed (the rules' version) or the swap's wait moved on by a minute.
import { addStyle, el, fold, money, row, rowIf, TONES } from '../loops/ui.js';
import { SIZES, SIZE_NAME, howOf, progressWords, share, titleOf } from './templates.mjs';
import { SIZE_TONE } from './tracker.js';

const CSS = `
.gigs-page .gigs-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:10px}
.gigs-page .gig-card{display:flex;flex-direction:column;gap:7px;border-top:3px solid var(--t)}
.gigs-page .gig-card.done{border-color:${TONES.mint}}
.gigs-page .gig-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.gigs-page .gig-pay{font:800 19px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.gigs-page .gig-card.done .gig-pay{color:${TONES.mint}}
.gigs-page .gig-title{margin:2px 0 1px;font:700 16px/1.25 system-ui,sans-serif}
.gigs-page .gig-prog{color:#a9b8b4;font-size:13px;font-variant-numeric:tabular-nums}
.gigs-page .gig-how{margin:0;color:#a9b8b4;font-size:13px;line-height:1.4}
.gigs-page .gig-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:5px}
.gigs-page .gig-acts .lp-btn{line-height:1.2;text-align:left}
.gigs-page .gig-acts .lp-btn.warn{border-color:${TONES.coral};color:${TONES.coral}}
.gigs-page .gigs-swap{margin:12px 0 0;font-size:14px;line-height:1.4}
.gigs-page .gigs-done{margin-top:14px}
@media (pointer:coarse){.gigs-page .gig-acts .lp-btn{min-height:44px;padding:10px 14px}}
`;

/** The wait for the next swap in whole minutes of play (sim ticks, 60 a second): 0 free now, 0.5 under a minute. */
export const waitMinutes = (ticks) => (ticks <= 0 ? 0 : ticks < 3600 ? 0.5 : Math.ceil(ticks / 3600));
/** The wait in words: "7 min", "under a minute". */
export const waitText = (ticks) => { const m = waitMinutes(ticks); return m === 0 ? '' : m < 1 ? 'under a minute' : m + ' min'; };

/**
 * The page. `gigs`: the rules (rules.mjs createGigs); `swap(size)`: trade that gig, returns the rules' answer;
 * `place(gig)`: { name, go() } when the gig has a place a waypoint can lead to (go() true when it was set), else null.
 * Returns { render(host), frame(), badge() }: render is the section's own, frame keeps an open page current.
 */
export function createPage({ gigs, swap, place = () => null }) {
  addStyle('gigs-page-css', CSS);
  let host = null, drawn = -1, waited = -1, asking = null, note = null;
  const memo = {};

  function card(size) {
    const g = gigs.slot(size);
    const tone = SIZE_TONE[size];
    const top = (pay) => el('div', { class: 'gig-top' }, el('span', { class: 'lp-pill', text: SIZE_NAME[size], style: { '--t': tone } }), pay);
    if (!g) {
      return el('article', { class: 'lp-card gig-card dim', style: { '--t': tone }, data: { size } }, top(null),
        el('p', { class: 'gig-how', text: 'Nothing right now.' }));
    }
    const title = titleOf(g), how = howOf(g);
    const words = g.done ? 'Done' : g.have > 0 ? progressWords(g) : null;
    const bar = el('div', { class: 'lp-bar', style: { '--t': g.done ? TONES.mint : tone }, attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round((g.done ? 1 : share(g)) * 100)), 'aria-label': title } },
      el('i', { style: { width: ((g.done ? 1 : share(g)) * 100).toFixed(1) + '%' } }));
    const acts = el('div', { class: 'gig-acts' });
    if (!g.done) {
      const spot = place(g);
      if (spot) {
        const told = note?.n === g.n ? note.text : null;
        acts.append(el('button', { class: 'lp-btn', type: 'button', text: told ?? 'Set waypoint · ' + spot.name, data: { key: 'way-' + size }, on: { click: () => {
          asking = null;
          let ok = false;
          try { ok = Boolean(spot.go()); } catch { ok = false; }
          note = { n: g.n, text: ok ? 'Waypoint set · ' + spot.name : 'No way there right now' };
          draw(true);
        } } }));
      }
      const free = gigs.swapIn() <= 0, sure = asking === g.n;
      acts.append(el('button', { class: 'lp-btn' + (sure ? ' warn' : ''), type: 'button', disabled: !free, data: { key: 'swap-' + size },
        text: sure ? 'Swap and lose ' + (progressWords(g) || 'the progress') + '?' : 'Swap',
        attrs: { 'aria-label': sure ? 'Swap and lose the progress of: ' + title : 'Swap this gig: ' + title },
        on: { click: () => {
          // (a gig with progress asks once more: a swap throws the progress away)
          if (g.have > 0 && !sure) { asking = g.n; draw(true); return; }
          asking = null; note = null;
          const out = swap(size);
          if (!out?.ok) note = { n: g.n, text: null, swap: out?.why === 'wait' ? 'The swap is not ready yet.' : 'Nothing else is on offer right now.' };
          draw(true);
        } } }));
    }
    return el('article', { class: 'lp-card gig-card' + (g.done ? ' done' : ''), style: { '--t': tone }, data: { size } },
      top(el('b', { class: 'gig-pay', text: (g.done ? '+' : '') + money(g.cents) })),
      el('h3', { class: 'gig-title', text: title }), bar, words ? el('div', { class: 'gig-prog', text: words }) : null,
      how && !g.done ? el('p', { class: 'gig-how', text: how }) : null, acts.childNodes.length ? acts : null);
  }

  /** (one swap for every ten minutes of play; while one is ready the cards' own buttons say so) */
  function swapLine() {
    const wait = gigs.swapIn(), text = note?.swap ?? (wait > 0 ? 'Next swap in ' + waitText(wait) : null);
    return text ? el('p', { class: 'gigs-swap lp-muted', text }) : null;
  }

  function draw(keepFocus = false) {
    if (!host) return;
    // (the page is built again: the focus goes back to the button that had it)
    const key = keepFocus ? host.ownerDocument.activeElement?.dataset?.key ?? null : null;
    const totals = gigs.totals(), log = gigs.log();
    host.replaceChildren(el('div', { class: 'gigs-page' },
      el('div', { class: 'gigs-cards' }, SIZES.map(card)),
      swapLine(),
      el('div', { class: 'gigs-done' }, rowIf('Gigs done', totals.done), rowIf('Cash earned', money(totals.paidCents))),
      log.length ? fold('Last gigs', log.slice(0, 5).map((l) => row(l.title, '+' + money(l.cents))), { memo }) : null));
    drawn = gigs.version();
    waited = waitMinutes(gigs.swapIn());
    if (key) {
      const again = [...host.querySelectorAll('button')].find((b) => b.dataset.key === key && !b.disabled) ?? host.querySelector('button:not([disabled])');
      try { again?.focus({ preventScroll: true }); } catch { /* the focus stays where the browser put it */ }
    }
  }

  return {
    /** The section's render: fill `target`; the function returned is called when the page is left. */
    render(target) {
      host = target; asking = null; note = null;
      draw();
      return () => { if (host === target) host = null; };
    },
    /** Once a drawn frame: an open page follows the gigs (a gig moved, the swap came free). Cheap when nothing changed. */
    frame() {
      if (!host) return;
      if (!host.isConnected) { host = null; return; }
      if (gigs.version() !== drawn) { draw(true); return; }
      // (the wait is told in minutes: it changes once a minute at most)
      if (waitMinutes(gigs.swapIn()) !== waited) draw(true);
    },
    badge: () => { const n = gigs.totals().done; return n > 0 ? n + ' done' : null; },
    isOpen: () => Boolean(host),
  };
}
