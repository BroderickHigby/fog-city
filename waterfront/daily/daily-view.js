// S3, the daily shift's screens: the start-menu card, the shift HUD (fare clock, combo, arrow), the
// end card with the board, the board panel (today and yesterday), the 30-day history row and the
// streak toast. DOM only: index.js owns the state and calls these with plain data. Keyboard (arrow
// keys and Enter), gamepad (index.js polls it, menu-nav.mjs moves the focus) and one thumb at 390 px.
import { stepMenuFocus } from '../menu-nav.mjs';
import { shownName } from '../online-safety/hidden.mjs';
import { cardStep, menuCardKey, focusIndexAfter } from './menu-card.mjs';
import { STAKE_WARNING, stakeText } from './stake.mjs';

import { distanceText } from '../units.mjs';
const CSS = `
#daily-layer{position:fixed;inset:0;pointer-events:none;z-index:34;font:500 14px/1.35 'Avenir Next','Trebuchet MS',system-ui,sans-serif;color:#f8f1df}
#daily-layer button,.daily-card button{pointer-events:auto;font:inherit;cursor:pointer;border-radius:999px;border:1px solid #f7c77499;background:rgba(17,31,35,.92);color:#f8f1df;padding:10px 18px;min-height:44px}
#daily-layer button:hover,.daily-card button:hover{border-color:#f7c774}
#daily-layer button.go,.daily-card button.go{background:linear-gradient(180deg,#ffd68b,#eab45a);color:#15262a;font-weight:800;border-color:#ffe2a6;box-shadow:0 4px 18px rgba(247,199,116,.28)}
#daily-layer :is(button,[tabindex]):focus-visible,.daily-card :is(button,[tabindex]):focus-visible{outline:3px solid #fff3cf;outline-offset:2px}
.daily-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 6px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:.02em;background:#20363b;border:1px solid #6f8b8a66;color:#e9f1ec;white-space:nowrap}
.daily-chip svg{width:18px;height:18px;flex:none}
.daily-chip.fog{background:#2b3b40;color:#dfe7e7}.daily-chip.night{background:#1d2347;border-color:#7d87d466;color:#dfe2ff}.daily-chip.clear{background:#2f3a22;border-color:#c9d97a55;color:#f1f6d8}
.daily-streak{display:inline-flex;align-items:center;gap:5px;font-weight:800;color:#ffcf7c}
.daily-streak svg{width:18px;height:18px}
.daily-steps{display:flex;align-items:center;gap:0;margin:10px 0 2px}
.daily-steps i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#1b2e33;border:1.5px solid #f7c77477;font-style:normal;font-size:12px;font-weight:800;color:#f7c774}
.daily-steps i.done{background:#f7c774;color:#15262a;border-color:#f7c774}.daily-steps i.now{box-shadow:0 0 0 4px #f7c77433;border-color:#ffe2a6;color:#fff3cf}
.daily-steps i svg{width:16px;height:16px}
.daily-steps b{flex:1;height:2px;min-width:10px;background:linear-gradient(90deg,#f7c77466,#f7c77422)}
.daily-hist{display:grid;grid-template-columns:repeat(30,1fr);gap:3px;margin:6px 0 2px}
.daily-hist span{aspect-ratio:1/1.6;border-radius:3px;border:1px solid #6d817f66;background:transparent}
.daily-hist span.played{background:linear-gradient(180deg,#ffd68b,#d99d44);border-color:#ffd68b}
.daily-hist span.today{outline:2px solid #fff3cf;outline-offset:1px}
.daily-hist-legend{display:flex;justify-content:space-between;font-size:11px;color:#9fb0ac}

/* the start-menu card */
.daily-card{position:relative;margin:0 0 14px;padding:14px 14px 12px;border-radius:10px;overflow:hidden;
  background:radial-gradient(120% 140% at 100% 0%,#f7c77426 0%,transparent 55%),linear-gradient(135deg,#1d3439,#16282c);border:1px solid #f7c77455;box-shadow:inset 0 1px 0 #ffffff14}
.daily-card .top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.daily-card .kick{font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#f7c774;font-weight:800}
.daily-card h2{margin:4px 0 6px;font:800 24px/1.1 'Avenir Next','Trebuchet MS',sans-serif;letter-spacing:-.01em}
.daily-card .meta{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;font-size:13px;color:#d6dfdb}
.daily-card .meta .best b{color:#96f3d1}
.daily-card .row{display:flex;gap:8px;align-items:center;margin-top:10px}
.daily-card .row .go{flex:1;font-size:16px}
.daily-card .row .small{min-height:44px;padding:0 14px;font-size:13px;background:#1a2c30}
.daily-card .stake{margin-top:8px;font-size:12px;color:#ffcf7c}
.daily-sheet .sub .stake.lost{color:#ff9a86;font-weight:700}.daily-sheet .sub .stake.won{color:#96f3d1;font-weight:700}
.daily-card .until{margin-top:8px;font-size:12px;color:#9fb0ac;display:flex;justify-content:space-between}
.daily-card .until b{font:700 12px ui-monospace,Menlo,monospace;color:#d6dfdb}

/* the HUD */
#daily-hud{position:absolute;right:16px;top:132px;width:min(310px,calc(100vw - 32px));background:rgba(13,25,28,.9);border-radius:14px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.35);border-top:3px solid #f7c774}
#daily-hud .row{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
#daily-hud small{color:#a9b6b3;text-transform:uppercase;letter-spacing:.1em;font-size:11px}
#daily-hud .clock{font:700 34px/1 ui-monospace,Menlo,monospace}#daily-hud .clock.word{font:800 20px/1.6 'Avenir Next',sans-serif}#daily-hud .clock.urgent{color:#ff7a62}
#daily-hud .combo{font:800 26px/1 system-ui;color:#f7c774}#daily-hud .combo.x1{color:#8b9a9a}
#daily-hud .mood{margin-top:6px;font-style:italic;color:#e9dcc0;font-size:13px}
#daily-hud .daily-steps{margin:8px 0 4px}#daily-hud .daily-steps i{width:24px;height:24px;font-size:11px}
#daily-arrow{position:absolute;left:50%;top:78px;width:64px;height:64px;margin-left:-32px}
#daily-arrow svg{width:100%;height:100%;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
#daily-arrow span{position:absolute;top:66px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(13,25,28,.85);padding:2px 10px;border-radius:999px;font-size:13px}
#daily-toast{position:absolute;left:50%;top:200px;transform:translateX(-50%);text-align:center;background:rgba(13,25,28,.9);padding:10px 22px;border-radius:14px;border-left:4px solid #f7c774;transition:opacity .35s;opacity:0;max-width:calc(100vw - 32px)}
#daily-toast b{display:block;font-size:22px}#daily-toast small{color:#f7c774;font-size:12px;text-transform:uppercase;letter-spacing:.12em}
#daily-toast.reward{border-left-color:#96f3d1;background:linear-gradient(135deg,rgba(18,48,44,.95),rgba(13,25,28,.95))}
#daily-toast.reward small{color:#96f3d1}
#daily-layer:has(.daily-sheet) #daily-toast{top:16px}

/* the end card and the board panel */
.daily-sheet{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(460px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;
  background:linear-gradient(160deg,rgba(24,44,49,.98),rgba(13,25,28,.98));border-radius:18px;padding:20px 20px 16px;box-shadow:0 18px 60px rgba(0,0,0,.6);pointer-events:auto;border:1px solid #f7c77455;border-top:4px solid #f7c774}
.daily-sheet .kick{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#f7c774;font-weight:800;display:flex;justify-content:space-between;gap:8px;align-items:center}
.daily-sheet h2{margin:8px 0 0;font:800 44px/1 'Avenir Next','Trebuchet MS',sans-serif;letter-spacing:-.02em}
.daily-sheet .sub{display:flex;flex-wrap:wrap;gap:4px 14px;color:#c9d2cf;margin:6px 0 12px;font-size:14px}
.daily-sheet .sub b{color:#f8f1df}.daily-sheet .sub .new{color:#96f3d1;font-weight:800}
.daily-sheet .parts{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:0 0 12px}
.daily-sheet .parts div{background:#ffffff0d;border-radius:8px;padding:6px 4px;text-align:center;font-size:11px;color:#9fb0ac;text-transform:uppercase;letter-spacing:.06em}
.daily-sheet .parts div b{display:block;font:700 15px ui-monospace,Menlo,monospace;color:#f8f1df;text-transform:none;letter-spacing:0}
.daily-sheet .rank{display:flex;align-items:baseline;gap:10px;margin:2px 0 6px}
.daily-sheet .rank b{font:800 28px/1 'Avenir Next',sans-serif;color:#f7c774}.daily-sheet .rank span{color:#c9d2cf}
.daily-sheet ol{list-style:none;margin:4px 0 12px;padding:0}
.daily-sheet li{display:grid;grid-template-columns:30px 1fr auto;gap:8px;padding:6px 8px;border-radius:8px;font-size:14px}
.daily-sheet li:nth-child(odd){background:#ffffff07}
.daily-sheet li .n{color:#9fb0ac;font-weight:700}.daily-sheet li .t{font:700 14px ui-monospace,Menlo,monospace}
.daily-sheet li.you{background:linear-gradient(90deg,#f7c77438,#f7c77412);color:#ffe2a6;box-shadow:inset 3px 0 0 #f7c774}
.daily-sheet .note{margin:4px 0 12px;padding:10px 12px;border-radius:10px;background:#ffffff0a;color:#c9d2cf;font-size:13px;display:flex;gap:8px;align-items:center}
.daily-sheet .note svg{width:18px;height:18px;flex:none;color:#96f3d1}
.daily-sheet .choices{display:flex;gap:8px;margin-top:12px}.daily-sheet .choices button{flex:1}
.daily-sheet .tabs{display:flex;gap:6px;margin:10px 0 6px}.daily-sheet .tabs button{flex:1;min-height:38px;padding:0 10px;font-size:13px}
.daily-sheet .tabs button[aria-selected=true]{background:#f7c774;color:#15262a;font-weight:800}
.daily-sheet .live{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:#96f3d1;letter-spacing:.1em}
.daily-sheet .live::before{content:'';width:7px;height:7px;border-radius:50%;background:#96f3d1;box-shadow:0 0 0 3px #96f3d133}
.daily-sheet .empty{color:#9fb0ac;font-size:13px;padding:10px 8px}
.daily-sheet li.m1 .n,.daily-sheet li.m2 .n,.daily-sheet li.m3 .n{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;color:#15262a;font-size:12px}
.daily-sheet li.m1 .n{background:radial-gradient(circle at 35% 30%,#fff1c4,#e6b04a)}.daily-sheet li.m2 .n{background:radial-gradient(circle at 35% 30%,#ffffff,#a9b4b8)}.daily-sheet li.m3 .n{background:radial-gradient(circle at 35% 30%,#ffd9b8,#c07a45)}
.daily-flame{display:flex;flex-direction:column;align-items:center;gap:2px;flex:none;color:#ff9f43;margin-top:-4px}
.daily-flame .f{position:relative;width:64px;height:64px;display:grid;place-items:center}
.daily-flame .f svg{position:absolute;left:-14px;top:-12px;width:92px;height:92px;filter:drop-shadow(0 4px 10px rgba(255,140,40,.35))}
.daily-flame b{position:relative;top:10px;font:900 26px/1 'Avenir Next',sans-serif;color:#fff;text-shadow:0 1px 2px #b4530f}
.daily-flame small{font-size:10px;letter-spacing:.12em;color:#ffcf7c;text-transform:uppercase;font-weight:800;white-space:nowrap}
.daily-sheet .head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
body.daily-on #sticky-next,body.daily-on #sticky-race,body.daily-on #sticky-fare,body.daily-on #sticky-arrow{display:none!important}
body.daily-on .sticky-card[data-kind="sticky-finish"]{display:none!important}
body.daily-end #race-card{display:none!important}
@media (max-width:640px){
  #daily-hud{top:auto;bottom:150px;right:8px;left:8px;width:auto;padding:10px 12px}
  #daily-hud .clock{font-size:28px}
  .daily-sheet{top:auto;bottom:max(8px,env(safe-area-inset-bottom));transform:translateX(-50%);padding:16px 14px 12px;border-radius:16px}
  .daily-sheet h2{font-size:38px}
  .daily-sheet li{padding:5px 6px}
  .daily-card h2{font-size:21px}
}
`;

export const ICONS = {
  fog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9h12M7 13h13M3 17h11M9 5h8"/></svg>',
  night: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',
  clear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></svg>',
  flame: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c1 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.4-4.2 2.6-5.6.3 1.7 1 2.6 2 3C11 7.6 11.3 4.6 12 2z"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 2h2v20H5zM8 3h11l-2.5 4L19 11H8z"/></svg>',
  device: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18h3"/></svg>',
};

export const money = (cents) => '$' + String(Math.round((cents ?? 0) / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const moneyCents = (cents) => '$' + ((cents ?? 0) / 100).toFixed(2);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return n; };
const svg = (html, cls = '') => { const s = el('span', { className: cls }); s.innerHTML = html; return s.firstChild; };
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const dateText = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function ruleChip(rule) {
  return el('span', { className: 'daily-chip ' + rule.id }, svg(ICONS[rule.id] ?? ICONS.clear), 'Today: ' + rule.name.replace(/^./, (c) => c.toLowerCase()));
}
export function streakBadge(n) {
  return el('span', { className: 'daily-streak', title: n ? n + ' days in a row' : 'Play today to start a streak' }, svg(ICONS.flame), n ? 'Day ' + n : 'Start a streak');
}
/** The 4 steps: 3 fares and the race. done: how many are done; now: the one in play (or -1). */
export function steps(done = 0, now = -1) {
  const box = el('div', { className: 'daily-steps', role: 'img', ariaLabel: '3 fares and a race' });
  for (let i = 0; i < 4; i++) {
    if (i) box.append(el('b'));
    const dot = el('i', { className: i < done ? 'done' : i === now ? 'now' : '' });
    if (i === 3) dot.append(svg(ICONS.flag)); else dot.textContent = String(i + 1);
    box.append(dot);
  }
  return box;
}
export function historyStrip(rows) {
  const strip = el('div', { className: 'daily-hist', role: 'img', ariaLabel: rows.filter((r) => r.played).length + ' of the last 30 days played' });
  rows.forEach((r, i) => strip.append(el('span', { className: (r.played ? 'played' : '') + (i === rows.length - 1 ? ' today' : ''), title: r.day + (r.played ? ' · best ' + money(r.best) + (r.rank ? ' · #' + r.rank : '') : ' · missed') })));
  return el('div', {}, strip, el('div', { className: 'daily-hist-legend' }, el('span', { textContent: '30 days ago' }), el('span', { textContent: rows.filter((r) => r.played).length + ' played' }), el('span', { textContent: 'Today' })));
}
function boardList(entries, you, limit) {
  if (!entries?.length) return el('div', { className: 'empty', textContent: 'No one has finished this shift yet. Be the first.' });
  return el('ol', {}, ...entries.slice(0, limit).map((e) => el('li', { className: (e.name === you ? 'you ' : '') + (e.rank <= 3 ? 'm' + e.rank : '') },
    el('span', { className: 'n', textContent: String(e.rank) }), el('span', { textContent: e.name === you ? e.name + ' (you)' : shownName({ name: e.name }) }), el('span', { className: 't', textContent: money(e.total) }))));
}

/** Keyboard focus inside an open sheet: the arrows move it, Escape closes the sheet. */
function navigable(root, close) {
  root.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); stepMenuFocus(root, e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1); }
    else if (e.key === 'Escape' && close) { e.preventDefault(); e.stopPropagation(); close(); }
  });
}

export function createDailyView({ $ = (id) => document.getElementById(id) } = {}) {
  document.head.append(el('style', { id: 'daily-css', textContent: CSS }));
  const layer = el('div', { id: 'daily-layer' });
  document.body.append(layer);
  const hudBox = el('div', { id: 'daily-hud', hidden: true });
  const arrow = el('div', { id: 'daily-arrow', hidden: true });
  arrow.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 L54 46 L32 36 L10 46 Z" fill="#f7c774" stroke="#16272b" stroke-width="3" stroke-linejoin="round"/></svg><span></span>';
  const toastBox = el('div', { id: 'daily-toast', role: 'status' });
  layer.append(hudBox, arrow, toastBox);
  let sheet = null, openedFrom = null, toastUntil = 0;
  const pad = new Map();

  // ------------------------------------------------------------ the start-menu card
  let menuCard = null;
  function menuCardView(d, handlers) {
    const card = el('section', { className: 'daily-card', ariaLabel: "Today's shift" });
    const start = el('button', { className: 'go', textContent: d.running ? 'Back to today\'s shift' : d.best ? 'Play again' : "Start today's shift", disabled: !d.ready });
    start.onclick = handlers.start;
    const board = el('button', { className: 'small', textContent: 'Board' });
    board.onclick = handlers.board;
    const until = el('b', { textContent: d.until });
    card.append(
      el('div', { className: 'top' }, el('span', { className: 'kick', textContent: "Today's shift · " + dateText(d.day) }), streakBadge(d.streak)),
      el('h2', { textContent: '3 fares and a race' }),
      el('div', { className: 'meta' }, ruleChip(d.rule), el('span', { className: 'best' }, d.best ? el('span', {}, "Today's best ", el('b', { textContent: money(d.best) })) : 'Same shift for every driver today')),
      el('div', { className: 'stake', textContent: STAKE_WARNING }),
      steps(d.stepsDone ?? 0, -1),
      el('div', { className: 'row' }, start, board),
      el('div', { className: 'until' }, el('span', { textContent: 'New shift in ' }, until), el('span', { textContent: d.online ? 'Board online' : d.boardOn ? 'Board offline · saved on this device' : 'Saved on this device' })));
    card.dataset.until = '1';
    card.addEventListener('keydown', (e) => {
      const step = cardStep(e.key);
      if (step) { e.preventDefault(); e.stopPropagation(); stepMenuFocus(card, step); }
    });
    return { card, until, start };
  }
  function showMenuCard(d, handlers) {
    const host = document.querySelector('#intro .start-panel');
    if (!host) return null;
    // (each second only the countdown changes: its text, so the keyboard or pad focus stays on the card: menu-card.mjs)
    const key = menuCardKey(d);
    if (menuCard?.card.isConnected && menuCard.key === key) { menuCard.until.textContent = d.until; return menuCard; }
    const next = menuCardView(d, handlers);
    next.key = key;
    const old = menuCard ? [...menuCard.card.querySelectorAll('button')] : [];
    const focused = old.indexOf(document.activeElement);
    if (menuCard) menuCard.card.replaceWith(next.card); else host.prepend(next.card);
    menuCard = next;
    const buttons = [...next.card.querySelectorAll('button')], at = focusIndexAfter(focused, buttons.length);
    if (at >= 0) buttons[at].focus({ preventScroll: true });
    return next;
  }

  // ------------------------------------------------------------ the HUD
  function hud(d) {
    if (!d) { hudBox.hidden = true; arrow.hidden = true; return; }
    hudBox.hidden = false;
    const key = JSON.stringify([d.stepsDone, d.now, d.clock === null ? null : Math.ceil(d.clock), d.multiplier, d.cents, d.mood, d.note, d.label]);
    if (hudBox.dataset.key !== key) {
      hudBox.dataset.key = key;
      hudBox.replaceChildren(
        el('div', { className: 'row' }, el('small', { textContent: "Today's shift · " + d.label }), el('small', { textContent: money(d.cents) })),
        steps(d.stepsDone, d.now),
        el('div', { className: 'row' },
          el('span', { className: 'clock' + (d.clock !== null && d.clock < 12 ? ' urgent' : '') + (d.clock === null ? ' word' : ''), textContent: d.clock === null ? d.word : clock(d.clock) }),
          el('span', { className: 'combo x' + d.multiplier, textContent: '×' + d.multiplier })),
        ...(d.note ? [el('div', { className: 'mood', textContent: d.note })] : []));
    }
    arrow.hidden = !d.target;
    if (d.target) {
      arrow.querySelector('svg').style.transform = 'rotate(' + (d.target.bearing * 180 / Math.PI).toFixed(1) + 'deg)';
      arrow.querySelector('span').textContent = d.target.label + ' ' + distanceText(d.target.metres);
    }
  }
  const clock = (s) => { const t = Math.max(0, Math.ceil(s)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

  function toast(title, line, kicker, seconds = 4, reward = false) {
    toastBox.className = reward ? 'reward' : '';
    toastBox.replaceChildren(el('small', { textContent: kicker }), el('b', { textContent: title }), document.createTextNode(line ?? ''));
    toastBox.style.opacity = '1';
    toastUntil = performance.now() + seconds * 1000;
  }

  // ------------------------------------------------------------ sheets: the end card and the board
  function openSheet(kind, kids, close) {
    const from = sheet ? openedFrom : document.activeElement; // (a sheet is drawn again while it is open: a new tab, new times)
    sheet?.remove();
    openedFrom = from;
    for (const button of [0, 1]) pad.set(button, true); // (the A that opened it is no press in it)
    sheet = el('section', { className: 'daily-sheet', role: 'dialog', ariaModal: 'true' }, ...kids);
    sheet.dataset.kind = kind;
    layer.append(sheet);
    navigable(sheet, close);
    sheet.querySelector('button.go, .choices button')?.focus({ preventScroll: true });
    return sheet;
  }
  function closeSheet() {
    if (!sheet) return;
    sheet.remove(); sheet = null;
    openedFrom?.focus?.({ preventScroll: true }); // (back to the button that opened it)
    openedFrom = null;
  }

  /** d: { day, total, best, isBest, fares: [cents x3], purse, position, streak, rank, players, top, you, online, boardOn, history, rule } */
  function endCard(d, handlers) {
    const again = el('button', { className: 'go', textContent: 'Again' }), free = el('button', { textContent: 'Free drive' });
    again.onclick = handlers.again; free.onclick = handlers.free;
    const kids = [
      el('div', { className: 'kick' }, el('span', { textContent: "Today's shift · " + dateText(d.day) }), el('span', { textContent: d.rule ? (d.rule === 'clear' ? 'Clear day' : d.rule === 'fog' ? 'Fog day' : 'Night shift') : '' })),
      el('div', { className: 'head' }, el('h2', { textContent: money(d.total) }),
        el('div', { className: 'daily-flame', title: d.streak + ' days in a row' }, el('div', { className: 'f' }, svg(ICONS.flame), el('b', { textContent: String(d.streak) })), el('small', { textContent: 'day streak' }))),
      el('div', { className: 'sub' }, el('span', {}, "Today's best ", el('b', { textContent: money(d.best) })), d.isBest ? el('span', { className: 'new', textContent: 'New best' }) : null,
        el('span', { textContent: d.position ? ordinal(d.position) + ' in the race' : 'Race not finished' }),
        stakeText(d.stake) ? el('span', { className: 'stake ' + (d.stake > 0 ? 'won' : 'lost'), textContent: stakeText(d.stake) }) : null),
      el('div', { className: 'parts' }, ...d.fares.map((c, i) => el('div', {}, 'Fare ' + (i + 1), el('b', { textContent: money(c) }))), el('div', {}, 'Purse', el('b', { textContent: money(d.purse) }))),
    ];
    const boardBox = el('div', { className: 'daily-board' });
    kids.push(boardBox);
    kids.push(el('div', { className: 'kick', textContent: 'Last 30 days' }), historyStrip(d.history));
    kids.push(el('div', { className: 'choices' }, again, free));
    openSheet('end', kids, handlers.free);
    fillBoard(boardBox, d);
    return { update: (more) => fillBoard(boardBox, { ...d, ...more }) };
  }
  function fillBoard(box, d) {
    const note = d.boardNote ? el('div', { className: 'note' }, svg(ICONS.device), el('span', { textContent: d.boardNote })) : null;
    if (d.top) {
      box.replaceChildren(...[note,
        el('div', { className: 'rank' }, el('b', { textContent: d.rank ? '#' + d.rank : 'Not ranked' }), el('span', { textContent: d.rank && d.players ? 'of ' + d.players + ' drivers today' : '' }), el('span', { className: 'live', textContent: 'LIVE' })),
        boardList(d.top, d.you, 10)].filter(Boolean));
    } else {
      const note = el('div', { className: 'note' }, svg(ICONS.device), el('span', { textContent: d.boardOn ? 'Board offline. Saved on this device.' : 'Saved on this device.' }));
      box.replaceChildren(note);
    }
  }

  /** The board panel: today's top 20 and yesterday's. d: { today, yesterday, you, tab, entries, rank, players, online } */
  function boardPanel(d, handlers) {
    const tabs = ['today', 'yesterday'].map((t) => {
      const b = el('button', { textContent: t === 'today' ? 'Today' : 'Yesterday', role: 'tab' });
      b.setAttribute('aria-selected', String(d.tab === t));
      b.onclick = () => handlers.tab(t);
      return b;
    });
    const close = el('button', { className: 'go', textContent: 'Close' });
    close.onclick = handlers.close;
    const body = d.entries ? boardList(d.entries, d.you, 20)
      : el('div', { className: 'note' }, svg(ICONS.device), el('span', { textContent: d.boardOn ? 'Board offline. Your days are saved on this device.' : 'The shared board is off. Your days are saved on this device.' }));
    const s = openSheet('board', [
      el('div', { className: 'kick' }, el('span', { textContent: 'Board · ' + dateText(d.tab === 'today' ? d.today : d.yesterday) }), d.entries && d.tab === 'today' ? el('span', { className: 'live', textContent: 'LIVE' }) : null),
      el('div', { className: 'tabs', role: 'tablist' }, ...tabs),
      body,
      el('div', { className: 'kick', textContent: 'Your last 30 days' }), historyStrip(d.history),
      el('div', { className: 'choices' }, close)], handlers.close);
    (s.querySelector('[aria-selected=true]') ?? close).focus({ preventScroll: true });
  }

  /**
   * The gamepad in an open sheet: d-pad moves the focus, A presses, B closes. Called each frame. In the start menu's card only left and
   * right are read here, as with the keys (cardStep): the start menu itself moves up and down and presses (menu-clean/index.js).
   */
  function gamepad(closeFn) {
    const p = navigator.getGamepads?.()?.find?.((g) => g);
    if (!p) return;
    const edge = (i) => { const on = Boolean(p.buttons[i]?.pressed), was = pad.get(i); pad.set(i, on); return on && !was; };
    const up = edge(12), down = edge(13), left = edge(14), right = edge(15), a = edge(0), b = edge(1);
    if (!sheet) {
      if ((left || right) && menuCard?.card.contains(document.activeElement)) stepMenuFocus(menuCard.card, right ? 1 : -1);
      return;
    }
    if (up || left) stepMenuFocus(sheet, -1);
    if (down || right) stepMenuFocus(sheet, 1);
    if (a && sheet.contains(document.activeElement)) document.activeElement.click();
    if (b) closeFn?.();
  }

  return {
    layer, showMenuCard, hud, toast, endCard, boardPanel, closeSheet, gamepad,
    get sheet() { return sheet?.dataset.kind ?? null; },
    get menuCard() { return menuCard; },
    tick(now) { if (now > toastUntil) toastBox.style.opacity = '0'; },
  };
}
