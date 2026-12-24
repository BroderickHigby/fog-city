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
//   .lp-say     the page's one short line of help            .lp-fold    a closed block with a line to open it
//   .lp-item    one thing in a list, with one button         .lp-list    a list of them (two columns where they fit)
// A page says little: the panel's bar has its title already, so it has no heading of its own; one short sentence at most,
// what there is to know more goes under howItWorks(); a number that is still zero is not shown (rowIf()); a long list is
// folded (fold()); a thing to go to or to buy is one row with one button (item()).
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

/**
 * Does a value say that something was done? Its first number is over zero: "3 of 50", "$670", 2, "8 drafts" do;
 * "0 of 50", "$0", "None yet", "—", null do not.
 */
export function says(value) {
  if (typeof value === 'number') return value > 0;
  const n = /\d[\d,]*(\.\d+)?/.exec(typeof value === 'string' ? value : '');
  return Boolean(n) && Number(n[0].replaceAll(',', '')) > 0;
}

/** A label and its value on one line (.lp-row). */
export const row = (label, value) => el('div', { class: 'lp-row' }, el('span', { text: label }), el('b', { text: typeof value === 'number' ? count(value) : value }));
/** The same, or null while the value says nothing yet: zero, "$0", null (el() leaves a null out). */
export const rowIf = (label, value) => (says(value) ? row(label, value) : null);

/**
 * A closed block with a line to open it (.lp-fold): `label`, at the line's right end `end` (a count, while it says
 * something), then `kids`. `memo` with `key`: an object of the page's that keeps it open or closed when the page is
 * drawn again.
 */
export function fold(label, kids, { end = null, open = false, memo = null, key = label, data = {} } = {}) {
  const node = el('details', { class: 'lp-fold', open: memo?.[key] ?? open, data }, el('summary', null, el('span', { text: label }), says(end) ? el('b', { text: end }) : null), kids);
  if (memo) node.addEventListener('toggle', () => { memo[key] = node.open; });
  return node;
}
/** What there is to know more about the page's activity, in short paragraphs: folded. */
export const howItWorks = (lines, memo = null) => fold('How it works', lines.filter(Boolean).map((text) => el('p', { class: 'lp-say', text })), { memo, key: 'how' });

/**
 * One thing in a list (.lp-item): its `title`, a `small` word beside it in its `tone`, one `line` under it, and its one
 * button (`action`) at the right. `done`: a frame in its tone. Anything `more` goes under the row.
 */
export function item(title, { small = null, line = null, action = null, tone = null, done = false, data = {} } = {}, ...more) {
  return el('div', { class: 'lp-card lp-item' + (done ? ' done' : ''), style: tone ? { '--t': tone } : null, data },
    el('div', { class: 'lp-line' }, el('div', null, el('h3', null, title, small ? el('small', { text: small }) : null), line ? el('p', { text: line }) : null), action), more);
}

/** The button that leads to a place: `go()` sets the waypoint, and says true when it was set. `where`: the place's name, for a screen reader. */
export function wayBtn(go, { text = 'Set waypoint', where = null } = {}) {
  const button = el('button', { class: 'lp-btn', type: 'button' });
  const say = (words) => { button.textContent = words; if (where) button.setAttribute('aria-label', words + ': ' + where); };
  say(text);
  button.addEventListener('click', () => {
    let ok = false;
    try { ok = Boolean(go()); } catch { ok = false; }
    say(ok ? 'Waypoint set' : 'No way there now');
    button.disabled = true;
  });
  return button;
}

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
.lp-say{margin:0 0 12px;color:#a9b8b4;font-size:14px;line-height:1.45}
.lp-fold{margin-top:6px}
.lp-fold>summary{display:flex;align-items:center;gap:8px;min-height:44px;list-style:none;color:#c9d3cf;font:600 15px/1.25 system-ui,sans-serif;cursor:pointer}
.lp-fold>summary::-webkit-details-marker{display:none}
.lp-fold>summary::before{content:"+";flex:none;width:14px;color:#f7c774;font-size:18px}
.lp-fold[open]>summary::before{content:"–"}
.lp-fold>summary b{margin-left:auto;color:#a9b8b4;font-weight:600;font-size:14px;font-variant-numeric:tabular-nums}
.lp-fold>.lp-say:last-child{margin-bottom:4px}
.lp-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:8px}
.lp-line{display:flex;align-items:center;gap:12px}
.lp-line>div{flex:1;min-width:0}
.lp-line h3{margin:0;color:#f8f1df;font:700 16px/1.25 system-ui,sans-serif;overflow-wrap:anywhere}
.lp-line h3 small{margin-left:7px;color:var(--t,#f7c774);font:650 12.5px/1.2 system-ui,sans-serif;white-space:nowrap}
.lp-line p{margin:2px 0 0;color:#a9b8b4;font-size:13.5px;line-height:1.4}
.lp-line .lp-btn{flex:none;white-space:nowrap}
`;
