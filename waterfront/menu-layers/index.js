// The pause menu in layers (issue 724; the plan is model.mjs). The menu's parts stay where other modules put them, as children of
// #options, so their own code (trainer/menu.js inserts before Settings, menu-clean folds buttons on each open) keeps working; this
// file only marks each part with its tab and shows one tab at a time. Above the tabs: the driver name and Quit.
// Also here: the key names in the menu follow what the player holds (F → Y with a controller), and the quit step, which ends a
// trainer ride and sends it to Strava before the game goes back to the start screen.
// main.js: const layers = attachMenuLayers({ $, trainer, board: profile?.client }); in menuPad: if (layers?.pad(...)) return true.
import { TABS, tabFor, stepTab, keyLabel, quitLabel, quitPlan, savedLine, padAction } from './model.mjs';
import { createSettingsSync } from './sync.mjs';
import { holding } from '../key-names.mjs';
import { nameKeeper } from '../menu-clean/name.mjs';
import { whenAsked } from '../menu-starts/asked.mjs';

const CSS = `
#options.ml { top: 64px; left: 50%; right: auto; transform: translateX(-50%); width: min(760px, calc(100vw - 24px));
  display: grid; grid-template-columns: 1fr 1fr; align-items: start; gap: 12px 14px; }
#options.ml > * { min-width: 0; }
#options.ml > .ml-head, #options.ml > .ml-tabs, #options.ml > .ml-quit, #options.ml > .mc-time { grid-column: 1 / -1; }
#options.ml > .ml-head { order: -3; display: flex; align-items: end; gap: 10px; }
#options.ml > .ml-tabs { order: -2; }
#options.ml > .mc-time { order: -1; }
#options.ml > .ml-off { display: none !important; }
#options.ml.ml-confirming > :not(.ml-head, .ml-quit) { display: none !important; }
#options.ml.ml-confirming > .ml-head > :not(.ml-who) { visibility: hidden; }
#options.ml > .ml-wide { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; align-items: end; }
#options.ml > .ml-wide > :is(h2, h3, p, div, ul, details, .opt-note) { grid-column: 1 / -1; }
@media (max-width: 640px) { #options.ml > .ml-wide { grid-template-columns: 1fr; } }
#options .ml-who { flex: 1 1 auto; min-width: 0; }
#options .ml-who .mc-pause-name { gap: 4px; }
#options .ml-who .mc-pause-name .opt-field span { font: 600 11px/1.3 'SF Mono', Menlo, monospace; letter-spacing: .16em; text-transform: uppercase; color: var(--gold, #f7c774); }
#options .ml-head > button.ml-quit-btn { flex: 0 0 auto; width: auto; min-width: 116px; justify-content: center; font-weight: 700; color: #ffd9d0; border-color: #ff9c8a77; background: #ff6a5a1f; margin-bottom: 18px; }
#options .ml-head > button.ml-quit-btn:hover:not(:disabled) { background-color: #ff6a5a33; border-color: #ff9c8aaa; }
#options .ml-tabs { display: grid; grid-template-columns: repeat(var(--ml-n, 4), 1fr); gap: 6px; padding-bottom: 4px; border-bottom: 1px solid #d9d9c433; }
#options .ml-tabs > button { justify-content: center; text-align: center; font-weight: 700; letter-spacing: .02em; }
#options .ml-tabs > button[aria-selected="true"] { color: #16272b; background: var(--gold, #f7c774); border-color: #ffe2a8; box-shadow: none; }
#options .ml-tabs .ml-bumper { font: 600 10px/1 'SF Mono', Menlo, monospace; opacity: .7; padding: 0 4px; }
#options .ml-tabs:not(.ml-pad) .ml-bumper { display: none; }
#options .ml-quit { display: grid; gap: 10px; padding: 6px 2px; }
#options .ml-quit h2 { font-size: 13px; }
#options .ml-quit p { margin: 0; color: #f7efde; font-size: 15px; line-height: 1.45; }
#options .ml-quit .ml-quit-go { color: #16272b; background: var(--gold, #f7c774); border-color: #ffe2a8; font-weight: 800; justify-content: center; }
#options .ml-quit .ml-quit-stay { justify-content: center; }
#options .ml-quit .ml-quit-note { min-height: 1.2em; color: var(--gold, #f7c774); font: 13px/1.4 Menlo, monospace; }
@media (max-width: 640px) {
  #options.ml { grid-template-columns: 1fr; left: 12px; right: 12px; transform: none; width: auto; }
  #options.ml > .ml-head { flex-wrap: wrap; }
}
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const OWN = ['ml-head', 'ml-tabs', 'ml-quit'];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * $: getElementById; trainer: createTrainer()'s object (endRide, saveRide, strava: PR 715; any of them may be missing); board: the
 * leaderboard client or null; leave(): what Quit does last (the start screen: a fresh page).
 */
export function attachMenuLayers({ $ = (id) => document.getElementById(id), trainer = null, board = null, leave = () => location.reload() } = {}) {
  const options = $('options');
  if (!options || options.classList.contains('ml')) return null;
  document.head.append(el('style', { id: 'menu-layers-css', textContent: CSS }));
  options.classList.add('ml');

  // ------------------------------------------------------------ the header: driver name and Quit
  const who = el('div', { className: 'ml-who' });
  const quitBtn = el('button', { type: 'button', className: 'ml-quit-btn', textContent: 'Quit' });
  quitBtn.setAttribute('aria-keyshortcuts', 'Q');
  const head = el('div', { className: 'ml-head' }, who, quitBtn);

  // ------------------------------------------------------------ the tabs
  let tab = 'drive';
  const tabs = el('div', { className: 'ml-tabs', role: 'tablist', ariaLabel: 'Menu' });
  const tabButtons = new Map(TABS.map(([id, label]) => {
    const b = el('button', { type: 'button', role: 'tab' }, el('span', { className: 'ml-bumper', textContent: id === 'drive' ? 'LB' : '' }), label, el('span', { className: 'ml-bumper', textContent: '' }));
    b.dataset.tab = id;
    b.onclick = () => show(id);
    tabs.append(b);
    return [id, b];
  }));
  // (LB on the first tab, RB on the last: the bumpers step between them, so each end names the way on)
  const ends = () => {
    const visible = [...tabButtons.values()].filter((b) => !b.hidden);
    for (const b of visible) for (const s of b.querySelectorAll('.ml-bumper')) s.textContent = '';
    if (visible.length) { visible[0].firstChild.textContent = 'LB'; visible.at(-1).lastChild.textContent = 'RB'; }
    tabs.style.setProperty('--ml-n', String(visible.length));
  };

  // ------------------------------------------------------------ the quit step
  const quitTitle = el('h2', { textContent: 'Quit this drive?' });
  const quitLine = el('p');
  const go = el('button', { type: 'button', className: 'ml-quit-go', textContent: 'Quit' });
  const stay = el('button', { type: 'button', className: 'ml-quit-stay', textContent: 'Keep driving' });
  const note = el('p', { className: 'ml-quit-note', role: 'status' });
  const quitBox = el('section', { className: 'ml-quit opt-group', hidden: true, ariaLabel: 'Quit' }, quitTitle, quitLine, go, stay, note);
  options.prepend(head, tabs, quitBox);

  // ------------------------------------------------------------ which part is in which tab
  const partOf = (n) => ({ id: n.id, labelledBy: n.getAttribute('aria-labelledby') ?? '', classes: [...n.classList] });
  function mark() {
    const count = new Map();
    for (const n of options.children) {
      if (OWN.some((c) => n.classList.contains(c))) continue;
      const t = tabFor(partOf(n));
      n.dataset.mlTab = t;
      n.classList.toggle('ml-off', t !== tab);
      // (a part with nothing to show does not keep its tab: an empty Trainer tab is hidden)
      const shows = !n.hidden && !n.classList.contains('mc-empty');
      if (shows) count.set(t, (count.get(t) ?? 0) + 1);
    }
    for (const [id, b] of tabButtons) b.hidden = !count.get(id) && id !== 'drive' && id !== 'settings';
    if (tabButtons.get(tab)?.hidden) show('drive');
    ends();
  }
  function show(id, focus = false) {
    tab = id;
    for (const [k, b] of tabButtons) b.setAttribute('aria-selected', String(k === id));
    const shown = [];
    for (const n of options.children) if (n.dataset.mlTab) { n.classList.toggle('ml-off', n.dataset.mlTab !== id); if (n.dataset.mlTab === id && !n.hidden && !n.classList.contains('mc-empty')) shown.push(n); }
    // (a tab of one long part, the trainer's: its buttons and lists side by side, so the tab needs no scrolling)
    for (const n of options.children) n.classList.toggle('ml-wide', shown.length === 1 && n === shown[0] && n.tagName === 'SECTION');
    options.scrollTop = 0;
    if (focus) tabButtons.get(id)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ the driver name moves up (menu-clean makes the row, maybe later)
  function takeName() {
    const row = options.querySelector('.mc-pause-name');
    if (row && row.parentElement !== who) who.append(row);
  }

  // ------------------------------------------------------------ key names follow what the player holds
  let device = null;
  function names() {
    const now = holding();
    if (now === device) return;
    device = now;
    for (const span of options.querySelectorAll('.key-name')) {
      span.dataset.key ??= span.textContent.replace(/^[\s\u00a0]*·\s*/, '').trim();
      const name = keyLabel(span.dataset.key, device);
      span.textContent = name ? '\u00a0· ' + name : '';
    }
    quitBtn.textContent = quitLabel(device);
    tabs.classList.toggle('ml-pad', device === 'pad');
    if (confirming) fillQuit();
  }

  // ------------------------------------------------------------ quitting
  let confirming = false, quitting = false;
  const ride = () => {
    try {
      const s = trainer?.strava?.();
      return s ? { recording: Boolean(s.current), connected: Boolean(s.connected), athlete: s.athlete ?? null } : null;
    } catch { return null; }
  };
  function fillQuit() {
    const plan = quitPlan(ride(), device ?? holding());
    quitTitle.textContent = plan.title; quitLine.textContent = plan.line; go.textContent = plan.go; stay.textContent = plan.stay;
  }
  function openQuit(open) {
    if (quitting) return;
    confirming = open;
    options.classList.toggle('ml-confirming', open);
    quitBox.hidden = !open;
    note.textContent = '';
    if (open) { fillQuit(); go.focus({ preventScroll: true }); }
    else quitBtn.focus({ preventScroll: true });
  }
  async function quit() {
    if (quitting) return;
    quitting = true;
    go.disabled = stay.disabled = true;
    const r = ride();
    let saved = null;
    try {
      if (r?.recording && trainer?.saveRide) {
        note.textContent = r.connected ? 'Sending your ride to Strava…' : 'Saving your ride…';
        saved = await Promise.race([trainer.saveRide(), wait(12_000).then(() => ({ connected: r.connected, waiting: 1 }))]);
      } else if (r?.recording) trainer?.endRide?.();
    } catch (e) { console.warn('quit: the ride', e); }
    // (the menu's settings go up before the page goes)
    try { await Promise.race([sync.flush(), wait(3000)]); } catch { /* offline: they stay here */ }
    note.textContent = savedLine(saved ?? (r?.recording ? { ride: true, connected: r.connected } : null));
    await wait(saved?.sent ? 1400 : r?.recording ? 2200 : 500);
    leave();
  }
  quitBtn.onclick = () => openQuit(true);
  stay.onclick = () => openQuit(false);
  go.onclick = () => quit();
  // (at a keyboard: Q quits from the menu, Escape leaves the quit step; elsewhere Q stays the rear view)
  options.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const k = e.key.toLowerCase();
    if (k === 'q' && !confirming) { e.preventDefault(); e.stopPropagation(); openQuit(true); }
    else if (k === 'escape' && confirming) { e.preventDefault(); e.stopPropagation(); openQuit(false); }
    else if ((k === 'arrowleft' || k === 'arrowright') && e.target?.parentElement === tabs) { e.preventDefault(); e.stopPropagation(); show(stepTab(tab, k === 'arrowright' ? 1 : -1, visibleTabs()), true); }
  });
  const visibleTabs = () => [...tabButtons].filter(([, b]) => !b.hidden).map(([id]) => id);

  // ------------------------------------------------------------ each time the menu opens
  let ticker = null;
  function opened() {
    const open = !options.hidden;
    clearInterval(ticker); ticker = null;
    if (!open) { if (confirming) openQuit(false); return; }
    takeName(); mark(); show('drive'); device = null; names();
    // (what the player holds can change while the menu is up: a look twice a second, only while it is open)
    ticker = setInterval(names, 500);
  }
  new MutationObserver(opened).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  // (a part added later, the trainer's, takes its tab at once)
  new MutationObserver(() => { takeName(); mark(); }).observe(options, { childList: true });
  takeName(); mark(); show('drive');

  // ------------------------------------------------------------ the settings, online
  const sync = createSettingsSync({ client: board, storage: (() => { try { return localStorage; } catch { return null; } })() });
  whenAsked(() => { // (the first page may have begun the game: no server hears of somebody who only looks)
    board?.signIn?.().then(() => sync.start()).catch(() => {});
    setInterval(() => { if (!document.hidden) sync.poll().catch(() => {}); }, 5000);
  });
  try {
    const keeper = nameKeeper();
    keeper.useClient?.(board);
    // (a saved name can make the board's player: then the rest of the settings go up too)
    keeper.on(() => { setTimeout(() => sync.flush().catch(() => {}), 500); });
  } catch { /* the name keeper is optional */ }

  const api = {
    /** The controller in the open menu, this frame's presses (edges). true: the press was the menu's. */
    pad(e) {
      if (options.hidden || quitting) return Boolean(quitting);
      const act = padAction(e, { confirming });
      if (!act) return false;
      if (act.step) show(stepTab(tab, act.step, visibleTabs()), true);
      else if (act.quit === 'open') openQuit(true);
      else if (act.quit === 'stay') openQuit(false);
      return true;
    },
    confirming: () => confirming,
    info: () => ({ tab, tabs: visibleTabs(), confirming, device, quit: quitBtn.textContent, name: who.querySelector('input')?.value ?? null,
      parts: [...options.children].filter((n) => n.dataset.mlTab).map((n) => [n.id || n.getAttribute('aria-labelledby') || n.className, n.dataset.mlTab]),
      sync: sync.state.last }),
    show, openQuit, sync,
  };
  globalThis.__fogMenu = api; // (tests and QA: info(), show(), openQuit())
  return api;
}
