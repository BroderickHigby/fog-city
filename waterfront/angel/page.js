// The Portfolio page of the Career panel (waterfront/angel): the cash to hand, the stakes open (their headlines, the
// paper value, the buzz), the startups raising now (pitch, round, district, price, a Stake button and its confirm),
// the exits and folds, and the totals. A calm page: cards and rows from loops/ui.js, no motion, no lights.
// It draws itself again when the record changed (this tab or another) or the cash moved.
import { addStyle, el, money, TONES } from '../loops/ui.js';
import { BUZZ_MAX, LEN, ROUNDS, multText } from './deals.mjs';
import { MAX_STAKES, REASONS, paperOf, toldOf } from './rules.mjs';

const CSS = `
.angel-page .angel-lead{margin:0 0 12px;color:#a9b8b4;font-size:14px;line-height:1.45}
.angel-page .angel-sums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 4px}
.angel-page .angel-sum{padding:9px 11px;border-radius:10px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.07)}
.angel-page .angel-sum small{display:block;color:#a9b8b4;font:600 11px/1.3 system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase}
.angel-page .angel-sum b{display:block;margin-top:3px;font:750 18px/1.15 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.angel-page .angel-sum span{display:block;color:#a9b8b4;font-size:12px;line-height:1.3}
.angel-page .angel-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.angel-page .angel-card{display:flex;flex-direction:column;gap:6px;border-top:3px solid var(--t)}
.angel-page .angel-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.angel-page .angel-top .lp-pill{flex:none;white-space:nowrap;background:var(--t)}
.angel-page .angel-price{font:800 19px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.angel-page .angel-when{color:#a9b8b4;font-size:12.5px;line-height:1.3;text-align:right;font-variant-numeric:tabular-nums}
.angel-page .angel-name{margin:2px 0 0;font:700 17px/1.2 system-ui,sans-serif;overflow-wrap:anywhere}
.angel-page .angel-pitch{margin:0;color:#d9e0dc;font-size:13.5px;line-height:1.4}
.angel-page .angel-meta{color:#a9b8b4;font-size:12.5px;line-height:1.35}
.angel-page .angel-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:4px}
.angel-page .angel-acts .lp-btn{line-height:1.2}
.angel-page .angel-acts .angel-yes{border-color:${TONES.mint};color:${TONES.mint}}
.angel-page .angel-ask{margin:2px 0 0;font-size:13.5px;line-height:1.4}
.angel-page .angel-said{margin:0;color:${TONES.mint};font-size:13px}
.angel-page .angel-said.no{color:${TONES.coral}}
.angel-page .angel-nums{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;color:#a9b8b4}
.angel-page .angel-nums b{color:#f8f1df;font-variant-numeric:tabular-nums}
.angel-page .angel-nums .up{color:${TONES.mint}}
.angel-page .angel-nums .down{color:${TONES.coral}}
.angel-page .angel-dots{letter-spacing:2px;color:${TONES.gold}}
.angel-page .angel-log{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.angel-page .angel-log li{padding:6px 0 0;border-top:1px solid rgba(255,255,255,.07);font-size:13px;line-height:1.35}
.angel-page .angel-log small{color:#a9b8b4;font-weight:600;margin-right:6px}
.angel-page .angel-log b{font-weight:650}
.angel-page .angel-log span{display:block;color:#a9b8b4}
.angel-page .angel-hint{margin:2px 0 0;color:#a9b8b4;font-size:12.5px;line-height:1.35}
.angel-page .lp-row small{display:block;color:#a9b8b4;font:500 12px/1.3 system-ui,sans-serif}
.angel-page .lp-row .up{color:${TONES.mint}}
.angel-page .lp-row .gone{color:${TONES.coral};font-weight:600}
.angel-page .angel-foot{margin:16px 0 0;color:#8d9c98;font-size:12.5px;line-height:1.4}
@media (max-width:520px){.angel-page .angel-sums{gap:6px}.angel-page .angel-sum{padding:8px 9px}.angel-page .angel-sum b{font-size:16px}.angel-page .angel-sum small{letter-spacing:.03em}}
@media (pointer:coarse){.angel-page .angel-acts .lp-btn{min-height:44px;padding:10px 16px}}
`;

/** While the page is open it looks for a change this often (ms), and reads the record again from storage this often. */
const LOOK_MS = 400, READ_MS = 5_000;
const toneOf = (round) => TONES[ROUNDS[round]?.tone] ?? TONES.gold;
const dots = (n) => '●'.repeat(n) + '○'.repeat(Math.max(0, BUZZ_MAX - n));
/** How long a deal stays open, as a player reads it (`left`: game days after today). */
export function openText(left) {
  if (left <= 0) return 'last day today';
  if (left === 1) return 'open until tomorrow';
  return 'open ' + left + ' more days';
}
/** Where a stake is in its story. */
export function dayText(s) {
  if (s.state === 'pending') return 'Staking…';
  if (s.age <= 0) return 'Staked today · news tomorrow';
  const left = s.len - s.age;
  return 'Day ' + s.age + ' of ' + s.len + (left === 1 ? ' · ends tomorrow' : ' · ends in ' + left + ' days');
}
/** The Stake button's words when a stake cannot be made now. */
export function whyText(why) {
  if (why.reason === 'money') return 'Need ' + money(why.short) + ' more';
  if (why.reason === 'full') return MAX_STAKES + ' stakes open';
  if (why.reason === 'debt') return 'Race debt first';
  return REASONS[why.reason] ?? 'Not now';
}

/**
 * The page. `view()`: the record (portfolio.mjs view()); `version()`: goes up when it changed; `refresh()`: read it
 * again from storage; `balance()`: the cash (cents); `available()`: the cash a new stake may use; `canStake(id, cash)`:
 * rules.mjs canStake's answer for that cash;
 * `stake(id)`: resolves to { ok, reason, short }; `touch()`: a touch screen. Returns { render, frame, badge, isOpen }.
 */
export function createPage({ view, version, refresh = () => {}, balance, available = balance, canStake, stake, touch = () => false }) {
  addStyle('angel-page-css', CSS);
  // (cash: the balance as drawn; free: what a new stake may use, less the stakes on their way to the wallet)
  let host = null, drawn = -1, cash = null, free = null, asking = null, busy = null, said = null, looked = 0, read = 0;

  function sums(rec) {
    const open = rec.stakes.reduce((s, x) => s + x.price, 0);
    const t = rec.totals;
    return el('div', { class: 'angel-sums' },
      el('div', { class: 'angel-sum' }, el('small', { text: 'Cash' }), el('b', { text: money(cash) })),
      el('div', { class: 'angel-sum' }, el('small', { text: 'Staked now' }), el('b', { text: money(open) }), el('span', { text: rec.stakes.length + ' of ' + MAX_STAKES + ' stakes' })),
      el('div', { class: 'angel-sum' }, el('small', { text: 'Back so far' }), el('b', { text: money(t.out) }), el('span', { text: 'of ' + money(t.in) + ' put in' })));
  }

  function stakeCard(s, rec) {
    const tone = toneOf(s.round);
    const paper = paperOf(s);
    const move = paper > s.price ? 'up' : paper < s.price ? 'down' : '';
    const log = toldOf(s);
    return el('article', { class: 'lp-card angel-card angel-stake', style: { '--t': tone }, data: { deal: s.id } },
      el('div', { class: 'angel-top' }, el('span', { class: 'lp-pill', text: ROUNDS[s.round].label }), el('span', { class: 'angel-when', text: dayText(s) })),
      el('h3', { class: 'angel-name', text: s.name }),
      el('div', { class: 'angel-nums' },
        el('span', null, 'Staked ', el('b', { text: money(s.price) })),
        el('span', null, 'On paper ', el('b', { class: move, text: money(paper) })),
        el('span', { attrs: { 'aria-label': 'Buzz ' + s.buzz + ' of ' + BUZZ_MAX } }, 'Buzz ', el('b', { class: 'angel-dots', text: dots(s.buzz) }))),
      log.length ? el('ol', { class: 'angel-log' }, log.map((x) => el('li', null, el('small', { text: 'Day ' + x.day }), el('b', { text: x.title }), el('span', { text: x.line })))) : null,
      s.buzz < BUZZ_MAX && s.state === 'open'
        ? el('p', { class: 'angel-hint', text: s.buzzDay === rec.day ? 'Riders talked it up today. More buzz tomorrow.' : 'Rides that end in ' + s.short + ' talk it up: one buzz a day, ' + BUZZ_MAX + ' at most.' })
        : null);
  }

  function dealCard(d, rec) {
    const tone = toneOf(d.round);
    const why = canStake(d.id, free);
    const acts = el('div', { class: 'angel-acts' });
    const mine = said?.deal === d.id ? said : null;
    if (asking === d.id && why.ok) {
      acts.append(
        el('button', { class: 'lp-btn angel-yes', type: 'button', text: busy === d.id ? 'Staking…' : 'Stake ' + money(d.price), data: { key: 'yes-' + d.id },
          attrs: { 'aria-label': 'Yes, stake ' + money(d.price) + ' in ' + d.name, 'aria-busy': String(busy === d.id) }, on: { click: () => go(d) } }),
        el('button', { class: 'lp-btn', type: 'button', text: 'Cancel', data: { key: 'no-' + d.id }, on: { click: () => { if (busy) return; asking = null; draw(true, 'stake-' + d.id); } } }));
    } else {
      acts.append(el('button', { class: 'lp-btn', type: 'button', text: why.ok ? 'Stake ' + money(d.price) : whyText(why), disabled: !why.ok, data: { key: 'stake-' + d.id },
        attrs: { 'aria-label': (why.ok ? 'Stake ' + money(d.price) + ' in ' : whyText(why) + ': ') + d.name },
        on: { click: () => { asking = d.id; said = null; draw(true, 'yes-' + d.id); } } }));
    }
    return el('article', { class: 'lp-card angel-card angel-deal', style: { '--t': tone }, data: { deal: d.id } },
      el('div', { class: 'angel-top' }, el('span', { class: 'lp-pill', text: ROUNDS[d.round].label }), el('b', { class: 'angel-price', text: money(d.price) })),
      el('h3', { class: 'angel-name', text: d.name }),
      el('p', { class: 'angel-pitch', text: d.pitch }),
      el('div', { class: 'angel-meta', text: d.place + ' · ' + openText(d.closes - rec.day) }),
      asking === d.id && why.ok ? el('p', { class: 'angel-ask', text: 'Stake ' + money(d.price) + ' in ' + d.name + '? In ' + LEN.min + ' to ' + LEN.max + ' days it pays out, or folds.' }) : null,
      mine ? el('p', { class: 'angel-said' + (mine.ok ? '' : ' no'), text: mine.text }) : null,
      acts);
  }

  function pastRow(p) {
    const back = p.cents > 0;
    const mult = p.cents / p.price;
    return el('div', { class: 'lp-row' },
      el('span', null, p.name, el('small', { text: ROUNDS[p.round].label + ' · ' + p.title + '. ' + p.line })),
      back ? el('b', { class: mult >= 1 ? 'up' : '', text: '+' + money(p.cents) + ' · ' + multText(mult) + (p.paid ? '' : ' · paying') }) : el('b', { class: 'gone', text: 'Folded' }));
  }

  async function go(d) {
    if (busy) return;
    busy = d.id;
    draw(true, 'yes-' + d.id);
    let out;
    try { out = await stake(d.id); } catch { out = { ok: false, reason: 'failed' }; }
    busy = null; asking = null;
    const day = view().day;
    said = out?.ok
      ? { deal: null, day, ok: true, text: 'Staked ' + money(d.price) + ' in ' + d.name + '. The first news comes tomorrow.' }
      : { deal: d.id, day, ok: false, text: out?.reason === 'money' ? 'Not enough cash: ' + money(out.short) + ' short.' : (REASONS[out?.reason] ?? 'The stake did not go through') + '.' };
    draw(true, out?.ok ? null : 'stake-' + d.id);
  }

  function draw(keepFocus = false, focusKey = null) {
    if (!host) return;
    const doc = host.ownerDocument;
    // (the focus stays on the same button after a redraw; when that button is gone, on the next Stake button)
    const had = keepFocus && host.contains(doc.activeElement);
    const key = focusKey ?? (had ? doc.activeElement?.dataset?.key ?? null : null);
    const rec = view();
    cash = balance();
    free = available();
    if (said && said.day !== rec.day) said = null;
    const stakes = [...rec.stakes].sort((a, b) => b.staked - a.staked || b.n - a.n);
    const deals = [...rec.deals].sort((a, b) => a.closes - b.closes || a.price - b.price);
    host.replaceChildren(el('div', { class: 'angel-page' },
      el('p', { class: 'angel-lead', text: 'Back a startup with cash from your fares. In ' + LEN.min + ' to ' + LEN.max + ' days it pays out, or folds. Most fold; a few pay many times over. Up to ' + MAX_STAKES + ' stakes at a time.' }),
      sums(rec),
      said && !said.deal ? el('p', { class: 'angel-said', text: said.text, style: 'margin:10px 0 0' }) : null,
      stakes.length ? el('div', { class: 'lp-h', text: 'My stakes' }) : null,
      stakes.length ? el('div', { class: 'angel-cards' }, stakes.map((s) => stakeCard(s, rec))) : null,
      el('div', { class: 'lp-h', text: 'Raising now' }),
      deals.length ? el('div', { class: 'angel-cards' }, deals.map((d) => dealCard(d, rec))) : el('p', { class: 'lp-muted', text: 'No startups are raising today. New ones come tomorrow.' }),
      rec.past.length ? el('div', { class: 'lp-h', text: 'Exits and folds' }) : null,
      rec.past.map(pastRow),
      rec.totals.best?.mult > 1 ? el('div', { class: 'lp-row' }, el('span', { text: 'Best exit' }), el('b', { class: 'up', text: rec.totals.best.name + ' · ' + multText(rec.totals.best.mult) })) : null,
      el('p', { class: 'angel-foot', text: 'Game cash from your fares, nothing else: no real money, ever. The valuations are not real either.' })));
    drawn = version();
    if (key || had) {
      const buttons = [...host.querySelectorAll('button')].filter((b) => !b.disabled);
      const again = buttons.find((b) => b.dataset.key === key) ?? buttons.find((b) => b.dataset.key?.startsWith('stake-')) ?? buttons[0] ?? null;
      try { again?.focus({ preventScroll: true }); } catch { /* the focus stays where the browser put it */ }
    }
  }

  return {
    /** The section's render: fill `target`; the function returned is called when the page is left. */
    render(target) {
      host = target; asking = null; said = null; busy = null;
      refresh();
      draw();
      return () => { if (host === target) host = null; };
    },
    /** Once a drawn frame (`ms`: performance.now()): while the page is open, follow the record (this tab or another) and the cash. */
    frame(ms = 0) {
      if (!host || ms - looked < LOOK_MS) return;
      looked = ms;
      if (!host.isConnected) { host = null; return; }
      if (ms - read >= READ_MS) { read = ms; refresh(); }
      if (version() !== drawn || balance() !== cash) draw(true);
    },
    badge() {
      const rec = view();
      const news = rec.news.filter((x) => x.day === rec.day).length;
      if (news) return news + ' new';
      return rec.stakes.length ? rec.stakes.length + ' of ' + MAX_STAKES : null;
    },
    isOpen: () => Boolean(host),
    /** The page as drawn (tests and pictures). */
    info: () => ({ open: Boolean(host), asking, said: said?.text ?? null, cards: host ? host.querySelectorAll('.angel-card').length : 0 }),
  };
}
