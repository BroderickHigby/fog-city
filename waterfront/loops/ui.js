// Small shared pieces for the loops' own views (waterfront/career, gigs, flow, streets-driven, relics):
// one way to make an element, one money format, the tones, and the building blocks of a Career panel
// section, so five modules written apart look like one game.
//
//   import { el, addStyle, money, TONES } from '../loops/ui.js';
//   host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Streets driven' }), el('b', { text: '212 of 2,438' })));
//
// Section blocks (the classes below work inside the Career panel, on its dark sheet):
//   .lp-h       a small heading over a group                 .lp-muted   quiet text
//   .lp-row     a label on the left, a value on the right    .lp-pill    a small rounded tag (set --t for its tone)
//   .lp-bar     a progress bar: <div class="lp-bar"><i style="width:40%"></i></div> (set --t for its tone)
//   .lp-card    a boxed item (a gig, a relic, a district)    .lp-grid    a grid of cards (auto-fill, 180px columns)
//   .lp-btn     a button in the panel                        .lp-big     one large number
// Colours: text #f8f1df, quiet text #a9b8b4, sheet rgba(15,26,29,.94), tones as TONES.

export const TONES = Object.freeze({ gold: '#f7c774', mint: '#96f3d1', violet: '#b99bff', blue: '#62b8ff', coral: '#ff8a6b', pink: '#ff5fb4' });

/**
 * Make an element. props: { class, text, html: never (text only), id, hidden, title, style: {…} or string,
 * data: {…}, on: { click: fn }, attrs: { 'aria-label': … } }; any other key is set as a property.
 * Children: nodes or strings; null and false are skipped.
 */
export function el(tag, props = null, ...kids) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'style') { if (typeof v === 'string') node.style.cssText = v; else for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) node.style.setProperty(p, x); else node.style[p] = x; } }
      else if (k === 'data') for (const [p, x] of Object.entries(v)) node.dataset[p] = x;
      else if (k === 'on') for (const [p, x] of Object.entries(v)) node.addEventListener(p, x);
      else if (k === 'attrs') for (const [p, x] of Object.entries(v)) node.setAttribute(p, x);
      else node[k] = v;
    }
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
}

/** Add a stylesheet once (by id). */
export function addStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.append(style);
}

const groups = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Cents as money: whole dollars have no cents ("$1,250"), others have two digits ("$12.50"). */
export function money(cents) {
  const c = Math.round(cents ?? 0), sign = c < 0 ? '-' : '', a = Math.abs(c);
  return sign + '$' + groups(Math.floor(a / 100)) + (a % 100 ? '.' + String(a % 100).padStart(2, '0') : '');
}
/** A count with thousands separators ("2,438"). */
export const count = (n) => groups(Math.round(n ?? 0));

export const PANEL_BLOCKS_CSS = `
.lp-h{margin:18px 0 8px;color:#a9b8b4;font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
.lp-h:first-child{margin-top:0}
.lp-muted{color:#a9b8b4}
.lp-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.07)}
.lp-row b{font-weight:700;font-variant-numeric:tabular-nums;text-align:right}
.lp-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}
.lp-bar>i{display:block;height:100%;border-radius:3px;background:var(--t,#f7c774);transition:width .3s}
.lp-card{background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:11px 13px}
.lp-card.done{border-color:var(--t,#96f3d1)}
.lp-card.dim{opacity:.55}
.lp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.lp-pill{display:inline-block;padding:2px 8px;border-radius:999px;background:var(--t,#f7c774);color:#16272b;font:700 11px/1.5 system-ui,sans-serif}
.lp-big{font:800 34px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.lp-btn{appearance:none;border:1px solid rgba(255,255,255,.22);border-radius:9px;background:rgba(255,255,255,.08);color:#f8f1df;font:600 13px/1 system-ui,sans-serif;padding:8px 12px;cursor:pointer}
.lp-btn:hover,.lp-btn:focus-visible{background:rgba(255,255,255,.16)}
.lp-btn[disabled]{opacity:.45;cursor:default}
`;
