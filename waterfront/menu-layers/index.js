// The pause menu in layers (issue 724; the plan is model.mjs). The menu's parts stay where other modules put them, as children of
// #options, so their own code (trainer/menu.js inserts before Settings, menu-clean folds buttons on each open) keeps working; this
// file only marks each part with its tab and shows one tab at a time. Above the tabs: the driver name and Quit.
// Also here: the key names in the menu follow what the player holds (F → Y with a controller), and the quit step, which ends a
// trainer ride and sends it to Strava before the game goes back to the start screen.
// main.js: const layers = attachMenuLayers({ $, trainer, board: profile?.client }); in menuPad: if (layers?.pad(...)) return true.
import { TABS, tabFor, stepTab, keyLabel, quitLabel, quitPlan, labelParts, savedLine, padAction, driveFront, nameLabel, resumeLabel, switchLabel, onOffPicker } from './model.mjs';
import { createSettingsSync } from './sync.mjs';
import { holding } from '../key-names.mjs';
import { buttonCap } from '../control-hints/button-cap.js';
import { nameKeeper } from '../menu-clean/name.mjs';
import { onlineRace } from '../multiplayer/online-store.mjs';
import { whenAsked } from '../menu-starts/asked.mjs';

const CSS = `
#options.ml { top: 64px; left: 50%; right: auto; transform: translateX(-50%); width: min(760px, calc(100vw - 24px));
  display: grid; grid-template-columns: 1fr 1fr; align-items: start; gap: 12px 14px; }
#options.ml > * { min-width: 0; }
#options.ml > .ml-head, #options.ml > .ml-bumpers, #options.ml > .ml-tabs, #options.ml > .ml-quit, #options.ml > .mc-time { grid-column: 1 / -1; }
#options.ml > .ml-head { order: -3; display: flex; align-items: end; gap: 10px; }
#options.ml > .ml-bumpers, #options.ml > .ml-tabs { order: -2; }
#options.ml > .mc-time { order: -1; }
#options.ml > .ml-off { display: none !important; }
#options.ml.ml-confirming > :not(.ml-head, .ml-quit) { display: none !important; }
#options.ml.ml-confirming > .ml-head > :not(.ml-who) { visibility: hidden; }
#options.ml > .ml-wide { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; align-items: end; }
#options.ml > .ml-wide > :is(h2, h3, p, div, ul, details, .opt-note) { grid-column: 1 / -1; }
@media (max-width: 640px) { #options.ml > .ml-wide { grid-template-columns: 1fr; } }
#options.ml > .ml-head { align-items: center; }
#options .ml-who { flex: 1 1 auto; min-width: 0; display: grid; gap: 2px; }
#options .ml-who small { font: 600 10px/1.2 'SF Mono', Menlo, monospace; letter-spacing: .16em; text-transform: uppercase; color: #d9d9c499; }
#options .ml-who strong { font-size: 17px; line-height: 1.2; color: #f7efde; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#options .ml-head > button { flex: 0 0 auto; width: auto; min-width: 116px; justify-content: center; font-weight: 700; }
#options .ml-head > button.ml-resume-btn { color: #16272b; background: var(--gold, #f7c774); border-color: #ffe2a8; }
#options .ml-head > button.ml-resume-btn:hover { background-color: #ffd68e; }
#options .ml-head > button.ml-quit-btn { color: #ffd9d0; border-color: #ff9c8a77; background: #ff6a5a1f; }
#options.ml .ml-gone { display: none !important; }
#options.ml button.ml-switch { --ml-fs: 14px; display: flex; align-items: center; gap: 10px; font-size: 0; text-align: left; }
#options.ml button.ml-switch::before { content: attr(data-ml-label); flex: 1 1 auto; font-size: var(--ml-fs); line-height: 1.25; }
#options.ml button.ml-switch > .key-name { flex: 0 0 auto; margin-left: 0; font-size: 11px; }
#options.ml button.ml-switch::after { content: ''; flex: 0 0 auto; width: 38px; height: 22px; border-radius: 11px; box-sizing: border-box;
  border: 1px solid #d9d9c455; background: #0b1a1e radial-gradient(circle at 10px 50%, #d9d9c4 7px, transparent 7.5px); transition: background .15s ease; }
#options.ml button.ml-switch[aria-pressed="true"]::after { border-color: #ffe2a8; background: var(--gold, #f7c774) radial-gradient(circle at 26px 50%, #16272b 7px, transparent 7.5px); }
#options.ml button.ml-switch[aria-pressed="true"]:not(:disabled) { border-color: #85928c55; box-shadow: none; }
#options.ml > section.ml-settings { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; align-items: end; }
#options.ml > section.ml-settings > :is(h2, .opt-note, p) { grid-column: 1 / -1; }
@media (max-width: 480px) { #options.ml > section.ml-settings { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { #options.ml button.ml-switch::after { transition: none; } }
#options.ml .key-name { margin-left: auto; padding: 2px 6px; min-width: 1.6em; text-align: center; border: 1px solid #d9d9c444; border-radius: 5px;
  font: 600 11px/1.3 'SF Mono', Menlo, monospace; color: #d9d9c4cc; white-space: nowrap; }
#options.ml .key-name:empty { display: none; }
#options.ml button:has(> .key-name) { display: flex; align-items: center; gap: 10px; }
#options .ml-head > button.ml-quit-btn:hover:not(:disabled) { background-color: #ff6a5a33; border-color: #ff9c8aaa; }
#options .ml-tabs { display: grid; grid-template-columns: repeat(var(--ml-n, 4), 1fr); gap: 6px; padding-bottom: 4px; border-bottom: 1px solid #d9d9c433; }
#options .ml-tabs > button { justify-content: center; text-align: center; font-weight: 700; letter-spacing: .02em; }
#options .ml-tabs > button[aria-selected="true"] { color: #16272b; background: var(--gold, #f7c774); border-color: #ffe2a8; box-shadow: none; }
/* (owner, 2026-12-30: LB and RB "should probably be above buttons ... maybe they're an orange color"; shown only with a controller) */
#options .ml-bumpers { display: flex; align-items: center; justify-content: space-between; margin-bottom: -6px; color: #d9d9c4cc;
  font: 700 12px/1 'Avenir Next', system-ui, sans-serif; letter-spacing: .02em; }
#options .ml-bumpers[hidden] { display: none; }
#options .ml-bumpers > span { display: inline-flex; align-items: center; gap: 6px; }
#options .ml-bumpers .btn-cap.pad { background: #ff8a2a; color: #1a1406; font-size: 13px; box-shadow: inset 0 0 0 1.5px #ffc38f, 0 2px 0 rgba(0,0,0,.5); }
#options .ml-bumpers .ml-bump-mid { font-weight: 600; opacity: .75; }
#options.ml .ml-sep { display: none; }
#options.ml button > .btn-cap { margin-left: 8px; font-size: 13px; }
#options.ml .key-name:has(> .btn-cap) { border: 0; padding: 0; min-width: 0; }
#options.ml .key-name > .btn-cap { font-size: 13px; }
#options .ml-quit { display: grid; gap: 10px; padding: 6px 2px; }
#options .ml-quit h2 { font-size: 13px; }
#options .ml-quit p { margin: 0; color: #f7efde; font-size: 15px; line-height: 1.45; }
#options .ml-quit .ml-quit-go { color: #16272b; background: var(--gold, #f7c774); border-color: #ffe2a8; font-weight: 800; justify-content: center; }
#options .ml-quit .ml-quit-stay { justify-content: center; }
#options .ml-quit .ml-quit-ways { display: grid; gap: 8px; }
#options .ml-quit .ml-quit-ways[hidden] { display: none; }
#options .ml-quit .ml-quit-strava { justify-content: center; }
#options .ml-quit .ml-quit-upload { color: var(--gold, #f7c774); font-size: 14px; font-weight: 700; text-align: center; }
#options .ml-quit .ml-quit-note { min-height: 1.2em; color: var(--gold, #f7c774); font: 13px/1.4 Menlo, monospace; }
@media (max-width: 640px) {
  #options.ml { grid-template-columns: 1fr; left: 12px; right: 12px; transform: none; width: auto; }
}
/* (a phone held sideways, 390 px tall: the header, the tabs and the Drive tab's front fit with no scrolling) */
@media (max-height: 520px) {
  #options.ml { top: max(8px, env(safe-area-inset-top)); max-height: calc(100dvh - 16px); gap: 8px 12px; padding-top: 10px; padding-bottom: 10px; }
  #options.ml button, #options.ml select { min-height: 34px; padding-top: 5px; padding-bottom: 5px; }
  #options.ml .opt-group { gap: 6px; }
  #options.ml .opt-group h2 { margin-bottom: 2px; }
  #options.ml > section:has(> #opt-drive) > h2 { display: none; }
  #options .ml-who small { display: none; }
  #options .ml-who strong { font-size: 15px; }
  #options .ml-tabs { padding-bottom: 2px; }
  #options .ml-head > button { min-width: 96px; }
  #options.ml > section.ml-settings > h2 { display: none; }
  #options.ml .mc-pause-name > label { display: none; }
  #options.ml .mc-pause-name input { height: 34px; }
  #options.ml .mc-pause-name .opt-note:empty { display: none; }
  #options.ml > section.ml-settings label.opt-field { gap: 2px; }
}
/* (a finger needs 44 px: on a touch screen the rows keep their size, and held sideways the Drive tab's rows stand in two columns, so that they all still fit) */
@media (max-height: 520px) and (pointer: coarse) {
  #options.ml { gap: 6px 12px; padding-top: 8px; padding-bottom: 8px; }
  #options.ml button, #options.ml select, #options.ml .mc-pause-name input { min-height: 44px; }
}
@media (max-height: 520px) and (min-width: 541px) and (pointer: coarse) {
  #options.ml { grid-template-columns: 1fr 1fr; }
  #options.ml > section:has(> #opt-drive) { display: contents; }
  #options.ml > .mc-pause-more[open] { grid-column: 1 / -1; }
}
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const OWN = ['ml-head', 'ml-bumpers', 'ml-tabs', 'ml-quit'];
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

  // ------------------------------------------------------------ the header: the driver's name, Resume and Quit
  // (the name stays at the top as a plain label, as the owner asked; it is changed in Settings, where menu-clean keeps its field)
  const whoName = el('strong', { textContent: 'Driver' });
  const who = el('div', { className: 'ml-who' }, el('small', { textContent: 'Driver' }), whoName);
  const resumeBtn = el('button', { type: 'button', className: 'ml-resume-btn', textContent: 'Resume' });
  resumeBtn.setAttribute('aria-keyshortcuts', 'Escape');
  resumeBtn.onclick = () => { if (!options.hidden) $('menu')?.click(); };
  const quitBtn = el('button', { type: 'button', className: 'ml-quit-btn', textContent: 'Quit' });
  quitBtn.setAttribute('aria-keyshortcuts', 'Q');
  const head = el('div', { className: 'ml-head' }, who, resumeBtn, quitBtn);

  // ------------------------------------------------------------ the tabs
  let tab = 'drive';
  const tabs = el('div', { className: 'ml-tabs', role: 'tablist', ariaLabel: 'Menu' });
  const tabButtons = new Map(TABS.map(([id, label]) => {
    const b = el('button', { type: 'button', role: 'tab' }, label);
    b.dataset.tab = id;
    b.onclick = () => show(id);
    tabs.append(b);
    return [id, b];
  }));
  const ends = () => tabs.style.setProperty('--ml-n', String([...tabButtons.values()].filter((b) => !b.hidden).length));
  // (above the tabs, with a controller in hand: LB at the left end, RB at the right, as orange bumper caps)
  const bumpers = el('div', { className: 'ml-bumpers', hidden: true },
    el('span', {}, '◀', buttonCap(document, 'LB', 'pad')), el('span', { className: 'ml-bump-mid', textContent: 'Change tab' }),
    el('span', {}, buttonCap(document, 'RB', 'pad'), '▶'));
  bumpers.setAttribute('aria-hidden', 'true');
  // (a label with its button drawn as the button: "Quit" and an X cap; the text stays "Quit · X" for readers)
  const capped = (btn, text, dev) => {
    const [label, name] = labelParts(text);
    btn.replaceChildren(label);
    if (name) btn.append(el('span', { className: 'ml-sep', textContent: ' · ' }), buttonCap(document, name, dev === 'pad' ? 'pad' : 'keys'));
  };

  // ------------------------------------------------------------ the quit step
  const quitTitle = el('h2', { textContent: 'Quit this drive?' });
  const quitLine = el('p');
  const go = el('button', { type: 'button', className: 'ml-quit-go', textContent: 'Quit' });
  const stay = el('button', { type: 'button', className: 'ml-quit-stay', textContent: 'Keep driving' });
  const note = el('p', { className: 'ml-quit-note', role: 'status' });
  // (a ride waiting for Strava: both ways to get it there, owner 2026-12-30 at the save-ride step, "so fix Strava")
  const rideConnect = el('button', { type: 'button', className: 'ml-quit-strava', textContent: 'Connect Strava now' });
  const rideFile = el('button', { type: 'button', className: 'ml-quit-strava', textContent: 'Save this ride as a file' });
  const rideUpload = el('a', { className: 'ml-quit-upload', href: 'https://www.strava.com/upload/select', target: '_blank', rel: 'noopener noreferrer',
    textContent: 'Then upload the file at strava.com/upload' });
  const rideWays = el('div', { className: 'ml-quit-ways', hidden: true }, rideConnect, rideFile, rideUpload);
  const quitBox = el('section', { className: 'ml-quit opt-group', hidden: true, ariaLabel: 'Quit' }, quitTitle, quitLine, rideWays, go, stay, note);
  options.prepend(head, bumpers, tabs, quitBox);
  // (a part that opened below the menu's edge, "More" on a small phone, showed nothing but its minus sign: it comes into view)
  const under = (part) => part.getBoundingClientRect().bottom - options.getBoundingClientRect().bottom + 8;
  options.addEventListener('toggle', ({ target: part }) => {
    if (part.open && under(part) > 0) options.scrollTop += Math.min(under(part), part.getBoundingClientRect().top - options.getBoundingClientRect().top - 8);
  }, true);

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

  // ------------------------------------------------------------ the driver's name in the header
  let keeper = null;
  try { keeper = nameKeeper(); } catch { /* the name keeper is optional */ }
  function takeName() {
    let name = null;
    try { name = keeper?.get?.() ?? null; } catch { /* no storage */ }
    whoName.textContent = nameLabel(name);
  }
  keeper?.on?.(() => takeName());

  // ------------------------------------------------------------ the Drive tab: what fits the moment, the rest under More
  let seen = 0;
  let watched = null;
  function arrangeDrive() {
    const section = $('opt-drive')?.parentElement, more = options.querySelector('.mc-pause-more');
    if (!section) return;
    // (a module that adds its button later, the career's or the story's, gets its place at once, also while the menu is up)
    if (watched !== section) {
      watched = section;
      new MutationObserver((changes) => {
        if (changes.some((c) => [...c.addedNodes].some((n) => n.nodeType === 1 && n.dataset.mlOrder === undefined && (n.tagName === 'BUTTON' || n.tagName === 'A')))) arrangeDrive();
      }).observe(section, { childList: true });
    }
    // (back home first, in the order they came, so the plan starts from the section as its modules made it)
    for (const n of options.querySelectorAll('[data-ml-moved]')) { delete n.dataset.mlMoved; section.append(n); }
    const buttons = [...section.children].filter((n) => n.tagName === 'BUTTON' || n.tagName === 'A');
    for (const n of buttons) { n.dataset.mlOrder ??= String(seen++); n.classList.remove('ml-gone'); }
    buttons.sort((a, b) => Number(a.dataset.mlOrder) - Number(b.dataset.mlOrder));
    for (const n of buttons) section.append(n);
    const racing = Boolean($('race-status') && !$('race-status').hidden) || onlineRace();
    const plan = driveFront(buttons.filter((n) => n.id).map((n) => ({ id: n.id, shown: !n.hidden && getComputedStyle(n).display !== 'none', disabled: Boolean(n.disabled) })), { racing });
    for (const id of plan.front) section.append($(id));
    for (const id of plan.off) $(id)?.classList.add('ml-gone');
    if (more) {
      const after = more.querySelector('summary');
      for (const id of [...plan.more].reverse()) { const n = $(id); if (!n) continue; n.dataset.mlMoved = '1'; after ? after.after(n) : more.prepend(n); }
    }
  }

  // ------------------------------------------------------------ Settings and Radio: a setting that is on or off is a switch row
  // (review, 2026-12-29: "Sound on" drawn as a button; the Weather picker said again what the time-and-weather row says)
  const named = new WeakSet();
  const nameIt = (b) => { const t = [...b.childNodes].filter((c) => !(c.nodeType === 1 && c.classList.contains('key-name'))).map((c) => c.textContent).join(''); b.dataset.mlLabel = switchLabel(t); };
  function dressSettings() {
    for (const part of options.children) {
      if (part.dataset.mlTab !== 'settings' && part.dataset.mlTab !== 'radio') continue;
      for (const b of part.querySelectorAll('button[aria-pressed]')) {
        if (b.closest('.mc-time-row') || b.classList.contains('ml-proxy')) continue;
        b.classList.add('ml-switch');
        nameIt(b);
        // (its own module writes "Sound off" on a press: the row's name follows, the switch shows the state)
        if (!named.has(b)) { named.add(b); new MutationObserver(() => nameIt(b)).observe(b, { childList: true, characterData: true, subtree: true }); }
      }
      for (const select of part.querySelectorAll('select')) {
        const label = select.closest('label');
        const pick = onOffPicker([...select.options].map((o) => [o.value, o.textContent]));
        if (!pick || !label || label.previousElementSibling?.classList.contains('ml-proxy')) continue;
        const proxy = el('button', { type: 'button', className: 'ml-switch ml-proxy' });
        proxy.dataset.mlLabel = switchLabel(label.querySelector('span')?.textContent ?? select.getAttribute('aria-label') ?? '');
        proxy.title = select.title || '';
        const sync = () => proxy.setAttribute('aria-pressed', String(select.value === pick.on));
        proxy.onclick = () => { select.value = select.value === pick.on ? pick.off : pick.on; select.dispatchEvent(new Event('change', { bubbles: true })); sync(); };
        select.addEventListener('change', sync);
        sync();
        label.before(proxy);
        label.classList.add('ml-gone');
      }
    }
    $('opt-settings')?.parentElement?.classList.add('ml-settings');
    // (the time-and-weather row has a button for every weather: the picker stays for the V key, out of sight)
    const weatherLabel = $('weather')?.closest('label');
    if (weatherLabel) weatherLabel.classList.toggle('ml-gone', Boolean(options.querySelector('.mc-time-row button')));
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
      span.replaceChildren(name && device === 'pad' ? buttonCap(document, name, 'pad') : name);
    }
    capped(quitBtn, quitLabel(device), device);
    capped(resumeBtn, resumeLabel(device), device);
    tabs.classList.toggle('ml-pad', device === 'pad');
    bumpers.hidden = device !== 'pad';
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
    quitTitle.textContent = plan.title; quitLine.textContent = plan.line; capped(go, plan.go, device ?? holding()); capped(stay, plan.stay, device ?? holding());
    const r = ride();
    rideWays.hidden = !(r?.recording && !r.connected);
    rideConnect.hidden = !trainer?.connectStrava;
    rideFile.hidden = !trainer?.downloadRide;
  }
  rideConnect.onclick = async () => {
    // (no Strava app known yet: the Trainer tab's Strava setup takes over, strava-setup.mjs)
    const r = await trainer.connectStrava();
    if (r === 'ready') { rideConnect.textContent = 'Sign in to Strava now'; note.textContent = 'Strava is ready. Press “Sign in to Strava now”.'; rideConnect.focus(); return; }
    if (r === 'blocked') { note.textContent = 'The browser blocked Strava’s window. Allow pop-ups for this site, then press again.'; return; }
    rideConnect.textContent = 'Connect Strava now';
    if (r !== false) { note.textContent = 'Sign in to Strava in the new window. The ride goes there once it connects.'; return; }
    openQuit(false);
    show('trainer');
    const own = document.getElementById('strava-own');
    if (own) { own.open = true; own.scrollIntoView?.({ block: 'center' }); document.getElementById('strava-menu-open')?.focus({ preventScroll: true }); }
  };
  rideFile.onclick = () => {
    note.textContent = trainer.downloadRide('current') ? 'Saved to your Downloads. Upload it at strava.com/upload.' : 'There is no ride to save yet.';
  };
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
    // (after menu-clean's own fold on this open, which watches the same attribute)
    setTimeout(() => {
      if (options.hidden) return;
      arrangeDrive(); mark(); dressSettings(); show(tab);
      // (a "More" that was left open and lies below the edge now would only close at the next tap)
      const more = options.querySelector('.mc-pause-more');
      if (more && under(more) > 0) more.open = false;
    }, 0);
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
    info: () => ({ tab, tabs: visibleTabs(), confirming, device, bumpers: !bumpers.hidden, quit: quitBtn.textContent, resume: resumeBtn.textContent, name: whoName.textContent,
      drive: [...($('opt-drive')?.parentElement?.children ?? [])].filter((n) => n.id && n.tagName !== 'H2' && !n.classList.contains('ml-gone') && !n.hidden).map((n) => n.id),
      parts: [...options.children].filter((n) => n.dataset.mlTab).map((n) => [n.id || n.getAttribute('aria-labelledby') || n.className, n.dataset.mlTab]),
      switches: [...options.querySelectorAll('button.ml-switch')].map((b) => [b.id || b.dataset.mlLabel, b.dataset.mlLabel, b.getAttribute('aria-pressed') === 'true']),
      sync: sync.state.last }),
    show, openQuit, sync,
  };
  globalThis.__fogMenu = api; // (tests and QA: info(), show(), openQuit())
  return api;
}
