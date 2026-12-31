// The clean start menu (owner, 2026-12-01: "only have the things that someone would actually need to
// select"). The front shows one big first choice (Race, else Take the wheel), a short row of fields
// (where to start, car, quality) and three small buttons (Garage, Album, More). Everything else that
// other builds put in the menu (today's shift, Ride along, Fly around, weather, QA ride, the controls
// guide, the leaderboard panel with its optional email) moves into the "More" view. Nothing is deleted
// and every element keeps its own listeners: this file only moves nodes (see model.mjs for the plan).
// Also here: the driver-name row for the race result card, the name field in the pause menu, and
// arrow-key and gamepad focus in the start menu.
import { arrangeMenu, cardPress, cardQuiet, CHOICE_CARDS, composing, LABELS, messageButton, PAUSE_NAME_PASS, PAUSE_TIMES, padEdges, skyChoices, staysInField, stepIndex } from './model.mjs';
import { nameKeeper } from './name.mjs';
import { flightAvailable } from '../flight-access.mjs';
import { openingHintNow } from '../race/opening-prize.mjs';
import { onTouch } from '../key-names.mjs';

const CSS = `
#intro .mc-front { display: grid; gap: 12px; }
#intro .mc-primary { display: grid; gap: 6px; }
#intro button.mc-go { min-height: 60px; font-size: 20px; font-weight: 800; letter-spacing: .02em; color: #16272b; background: var(--gold, #f7c774);
  border: 1px solid #ffe2a8; border-radius: 6px; box-shadow: 0 6px 22px #f7c77433; }
#intro button.mc-go:not(:disabled):hover { filter: brightness(1.06); }
#intro button.mc-go:disabled { opacity: .55; }
#intro .mc-hint { margin: 0; color: #d5dddb; font-size: 12px; text-align: center; }
#intro button.mc-alt { min-height: 40px; font-size: 14px; background: #27383c; border: 1px solid #78898588; }
#intro .mc-fields { grid-template-columns: 1.4fr 1fr 1fr; }
#intro .mc-shortcuts { display: flex; flex-wrap: wrap; gap: 8px; }
#intro .mc-shortcuts button { flex: 1 1 auto; min-height: 40px; padding: 4px 12px; font-size: 13px; background: #27383c; border: 1px solid #78898588; color: #f7efde;
  text-decoration: none; border-radius: 4px; }
#intro .mc-shortcuts .mc-more-btn::after { content: ' ›'; color: var(--gold, #f7c774); }
#intro .entry:empty, #intro .start-fields:empty { display: none; }
#intro .mc-more { display: grid; gap: 12px; }
#intro .mc-more[hidden] { display: none; }
#intro .mc-more .mc-more-head { display: flex; align-items: center; gap: 12px; }
#intro .mc-more .mc-more-head h2 { margin: 0; font-size: 15px; letter-spacing: .08em; text-transform: uppercase; color: var(--gold, #f7c774); }
#intro .mc-more .mc-more-head button { min-height: 36px; padding: 0 12px; font-size: 13px; background: #27383c; border: 1px solid #78898588; }
#intro .mc-more-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
#intro .mc-more-modes button { min-height: 42px; font-size: 14px; color: #f7efde; background: #27383c; border: 1px solid #78898588; }
#intro .mc-more-modes:empty { display: none; }
#intro .mc-more-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
#intro .mc-more-fields label { display: grid; gap: 5px; color: #d5dddb; font-size: 11px; font-weight: 600; }
#intro .mc-more-fields select { width: 100%; height: 41px; padding: 0 18px 0 8px; color: var(--ink); background: #233337; border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 13px; font-weight: 600; }
#intro .mc-more-fields:empty { display: none; }
#intro .mc-more .daily-card { margin: 0; }
#intro .mc-more .board-panel { margin-top: 0; }
#intro.mc-in-more .itinerary, #intro.mc-in-more .mc-front, #intro.mc-in-more .quick-keys, #intro.mc-in-more .touch-guide { display: none; }
#intro :is(input):focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
@media (max-width: 545px) {
  #intro .mc-fields { grid-template-columns: 1fr 1fr; }
  #intro .mc-fields > label:first-child { grid-column: 1 / -1; }
  #intro button.mc-go { min-height: 64px; font-size: 22px; }
  #intro h1 { font-size: 50px; }
}
body.sticky-finish #act-hint { display: none; } /* (the one-time F hint never covers the name card) */
.mc-name { display: grid; gap: 6px; margin: 4px 0 12px; text-align: left; }
.mc-name label { display: grid; gap: 4px; font-size: 12px; color: #d5dddb; }
.mc-name .row { display: flex; gap: 8px; }
.mc-name input { flex: 1; min-width: 0; height: 42px; padding: 0 10px; color: #f8f1df; background: #233337; border: 1px solid #85928c99; border-radius: 4px; font: inherit; font-size: 16px; font-weight: 600; }
.mc-name button { min-width: 84px; }
.mc-name .note { margin: 0; min-height: 1em; color: var(--gold, #f7c774); font: 12px/1.4 Menlo, monospace; }
.mc-name.done .row { display: none; }
#options .mc-pause-name { display: grid; gap: 6px; }
#options .mc-pause-name .row { display: flex; gap: 6px; }
#options .mc-pause-name .row > button { flex: 0 0 auto; width: auto; padding: 0 14px; }
#options .mc-pause-name input { flex: 1 1 auto; width: auto; min-width: 0; height: 42px; padding: 0 10px; color: #f8f1df; background: #233337; border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 15px; font-weight: 600; }
#options .mc-pause-name .opt-note { margin: 0; min-height: 1em; }
#options .mc-time-row { display: grid; grid-template-columns: repeat(var(--mc-n, 5), 1fr); gap: 6px; }
@media (max-width: 560px) { #options .mc-time-row { grid-template-columns: repeat(4, 1fr); } }
#options .mc-time-row button { justify-content: center; padding: 0 4px; font-size: 13px; }
#options .mc-time-row button[aria-pressed="true"] { box-shadow: inset 0 -3px 0 var(--gold, #f7c774); }
#options .mc-fold { gap: 6px; }
#options .mc-fold[open] > summary { margin-bottom: 6px; }
#options .mc-fold > :not(summary) { margin-bottom: 6px; }
#options .opt-group.mc-empty { display: none; }
@media (pointer: coarse) { /* (a finger needs 44 px) */
  #intro :is(#start-options, button.mc-alt, .mc-shortcuts button, .mc-more .mc-more-head button, .mc-more-modes button, .mc-more-fields select), .mc-name input, #options .mc-pause-name input { min-height: 44px; }
}
/* The race grid keeps the road clear: the name box waits under Options there, with the other start fields. */
#intro.grid-start:not(.grid-options) .mc-start-name { display: none; }
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
// (typing a name never reaches the game's key handlers)
// (`pass`: the keys that still reach the game: Escape closes; in the pause menu up and down move the focus)
const quietKeys = (node, pass = ['Escape']) => { for (const t of ['keydown', 'keyup', 'keypress']) node.addEventListener(t, (e) => { if (composing(e) || !pass.includes(e.key)) e.stopPropagation(); }); };
const STATIC = new Set(['load-status', 'load-bar', 'load-slow', 'load-retry']);
const STATIC_CLASSES = ['quick-keys', 'touch-guide', 'sight-links', 'start-fields', 'entry', 'trainer-start', 'mc-start-name']; // (trainer-start: the smart trainer's connect row, trainer/index.js; mc-start-name: attachStartName)

/** The items now in the start menu, keyed as model.mjs names them. */
function collect(panel) {
  const items = new Map();
  const add = (key, node) => { if (node && !items.has(key)) items.set(key, node); };
  for (const b of panel.querySelectorAll('.entry > button, .sight-links > button:not(#next-sight), .mc-primary > button, .mc-shortcuts > button:not(.mc-more-btn), .mc-more-modes > button')) add(b.id || 'button-' + b.textContent.trim(), b);
  for (const s of panel.querySelectorAll('select')) {
    if (s.closest('.daily-card, .board-panel, #help, .mc-more-other, .trainer-start')) continue; // (the trainer row keeps its Pedal feel beside its buttons)
    add(s.id || 'select-' + items.size, s.closest('label') ?? s);
  }
  add('daily-card', panel.querySelector('.daily-card'));
  add('board-panel', panel.querySelector('.board-panel'));
  add('help', panel.querySelector('#help'));
  for (const id of ['next-sight', 'sight-street-view']) add(id, panel.querySelector('#' + id));
  // anything else a later build puts straight into the panel
  for (const child of panel.children) {
    if (child.classList.contains('mc-front') || child.classList.contains('mc-more') || STATIC.has(child.id) || STATIC_CLASSES.some((c) => child.classList.contains(c))) continue;
    if ([...items.values()].includes(child)) continue;
    add('other-' + (child.id || child.className || items.size), child);
  }
  for (const child of panel.querySelector('.mc-more-other')?.children ?? []) if (![...items.values()].includes(child)) add('other-' + (child.id || child.className || items.size), child);
  return items;
}

export function attachMenuClean({ $ = (id) => document.getElementById(id) } = {}) {
  const intro = $('intro'), panel = intro?.querySelector('.start-panel');
  if (!panel || intro.dataset.menuClean) return null;
  intro.dataset.menuClean = '1';
  const showFlight = flightAvailable(new URLSearchParams(location.search));
  for (const id of ['fly-start', 'fly-drive']) {
    const button = $(id);
    if (button) button.hidden = !showFlight;
  }
  document.head.append(el('style', { id: 'menu-clean-css', textContent: CSS }));

  // ------------------------------------------------------------ the skeleton
  const hint = el('p', { className: 'mc-hint' });
  const primaryBox = el('div', { className: 'mc-primary' });
  const fields = el('div', { className: 'start-fields mc-fields' });
  const moreBtn = el('button', { type: 'button', className: 'mc-more-btn', textContent: 'More' });
  moreBtn.setAttribute('aria-expanded', 'false');
  const shortcuts = el('div', { className: 'mc-shortcuts', role: 'group', ariaLabel: 'Garage, album and more' }, moreBtn);
  const front = el('div', { className: 'mc-front' }, primaryBox, fields, shortcuts);
  const back = el('button', { type: 'button', textContent: '‹ Back' });
  const moreModes = el('div', { className: 'mc-more-modes', role: 'group', ariaLabel: 'Other ways to play' });
  const moreFields = el('div', { className: 'mc-more-fields' });
  const moreOther = el('div', { className: 'mc-more-other' });
  const more = el('section', { className: 'mc-more', hidden: true, ariaLabel: 'More' },
    el('div', { className: 'mc-more-head' }, back, el('h2', { textContent: 'More' })), moreModes, moreFields, moreOther);
  const status = $('load-status');
  const options = $('start-options');
  function openOptions(open) {
    if (!more.hidden) showMore(false);
    intro.classList.toggle('grid-options', open);
    options.setAttribute('aria-expanded', String(open));
    options.textContent = open ? 'Back to grid' : 'Options';
    intro.scrollTop = 0;
    if (open) $('intro-location')?.focus({ preventScroll: true });
    else focusPrimary();
  }
  options.onclick = () => openOptions(!intro.classList.contains('grid-options'));
  panel.prepend(front);
  (status ?? panel.lastChild).before(more);

  // ------------------------------------------------------------ arrange (again whenever a build adds an item)
  let observer = null;
  function arrange() {
    observer?.disconnect();
    const items = collect(panel);
    const plan = arrangeMenu([...items.keys()]);
    if (plan.primary === 'sticky-intro-race') intro.classList.add('grid-start');
    for (const b of [...items.values()]) b.classList?.remove('mc-go', 'mc-alt');
    if (plan.primary) {
      const p = items.get(plan.primary);
      p.classList.add('mc-go'); p.classList.remove('quiet');
      primaryBox.replaceChildren(p);
      const touchHint = globalThis.matchMedia?.('(pointer: coarse)').matches;
      hint.textContent = plan.primary === 'sticky-intro-race' ? openingHintNow()
        // (a touch screen has no E key; its button by the map says what it does: "Pick up rider" beside one, else "Find a fare")
        : touchHint ? 'Drive anywhere.' : 'Drive anywhere. Pick up fares with E.';
      primaryBox.append(hint);
      if (plan.alt) { const a = items.get(plan.alt); a.classList.add('mc-alt'); a.classList.remove('quiet'); primaryBox.append(a); }
    }
    for (const k of plan.fields) {
      const node = items.get(k); fields.append(node);
      const label = node.tagName === 'LABEL' ? node.firstChild : null;
      if (label?.nodeType === 3 && LABELS[k]) label.textContent = LABELS[k];
    }
    for (const k of plan.shortcuts) moreBtn.before(items.get(k));
    for (const k of plan.context) panel.querySelector('.sight-links')?.append(items.get(k));
    for (const k of plan.more) {
      const node = items.get(k);
      if (node.tagName === 'BUTTON') { node.classList.add('quiet'); moreModes.append(node); }
      else if (node.tagName === 'LABEL') moreFields.append(node);
      else moreOther.append(node);
    }
    moreBtn.textContent = 'More';
    moreBtn.title = 'Today\'s shift, other ways to play, weather, controls' + (plan.more.includes('board-panel') ? ', leaderboard' : '');
    observer?.observe(panel, { childList: true, subtree: true });
    return plan;
  }

  // ------------------------------------------------------------ the More view
  function showMore(open) {
    more.hidden = !open;
    intro.classList.toggle('mc-in-more', open);
    moreBtn.setAttribute('aria-expanded', String(open));
    (open ? back : moreBtn).focus({ preventScroll: true });
    intro.scrollTop = 0;
  }
  moreBtn.onclick = () => showMore(true);
  back.onclick = () => showMore(false);

  // ------------------------------------------------------------ focus: arrow keys and the gamepad
  const focusables = () => [...intro.querySelectorAll('button, select, input, summary, a[href]')].filter((n) =>
    !n.disabled && !n.closest('[hidden]') && n.getClientRects().length > 0 && !(n.closest('details:not([open])') && n.tagName !== 'SUMMARY'));
  function step(direction, root = intro) {
    const list = root === intro ? focusables() : [...root.querySelectorAll('button, input')].filter((n) => !n.disabled && n.getClientRects().length > 0);
    const next = list[stepIndex(list.length, list.indexOf(document.activeElement), direction)];
    next?.focus({ preventScroll: false });
    return next;
  }
  function turnSelect(s, direction) {
    const n = s.options.length;
    if (!n) return;
    s.selectedIndex = (s.selectedIndex + direction + n) % n;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
  intro.addEventListener('keydown', (e) => {
    if (composing(e)) return; // (an accent or a word still being put together: the keys are the box's)
    const t = e.target;
    if (t instanceof HTMLInputElement && staysInField(e.key, t.type)) return;
    if (e.key === 'ArrowUp' && t.id === 'sticky-intro-race' && !intro.classList.contains('grid-options')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); step(e.key === 'ArrowDown' ? 1 : -1); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && t instanceof HTMLSelectElement) { e.preventDefault(); e.stopPropagation(); turnSelect(t, e.key === 'ArrowRight' ? 1 : -1); }
    else if (e.key === 'Escape' && !more.hidden) { e.preventDefault(); e.stopPropagation(); showMore(false); }
    else if (e.key === 'Escape' && intro.classList.contains('grid-options')) { e.preventDefault(); openOptions(false); }
  });
  const held = {};
  let quiet = null, quietCard = null, quietMessage = null;
  // (a live list: a search of the page in every frame took 3 ms of each second)
  const cards = document.getElementsByClassName('sticky-card');
  const choiceCard = () => { for (const card of cards) if (CHOICE_CARDS.includes(card.dataset.kind)) return card; return null; };
  function padLoop() {
    requestAnimationFrame(padLoop);
    const pad = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
    if (!pad) return;
    const e = padEdges(pad, held);
    // (a message over the game has the controller to itself)
    const message = messageButton(document);
    const { since: stood, takes: takesMessage } = message ? cardQuiet(quietMessage, performance.now(), e.a) : { since: null, takes: false };
    quietMessage = stood;
    if (message !== undefined) { if (e.a && takesMessage) message.click(); return; }
    const active = document.activeElement;
    // (the race result card with the name row: the d-pad moves, A chooses)
    const card = active?.closest?.('.sticky-card'), choice = choiceCard();
    if ((choice ?? card ?? null) !== quietCard) { quietCard = choice ?? card ?? null; quiet = null; }
    const { since, takes } = quietCard ? cardQuiet(quiet, performance.now(), e.a || e.b) : { since: null, takes: true };
    quiet = since;
    if (card && card.querySelector('.mc-name')) {
      if (e.up || e.down || e.left || e.right) step(e.down || e.right ? 1 : -1, card);
      if (e.a && takes && !(active instanceof HTMLInputElement)) active.click();
      return;
    }
    // (the run's results, sticky/presidio-run.mjs, and the shift's total: the d-pad moves, A chooses, B is "Keep driving" or "Drive free".
    // The card holds the focus even when the player clicked the road, so a pad can always leave it)
    if (choice) {
      const buttons = [...choice.querySelectorAll('button')];
      if (!choice.contains(active)) buttons[0]?.focus({ preventScroll: true });
      const press = cardPress(e, { count: buttons.length, at: Math.max(0, buttons.indexOf(document.activeElement)), takes });
      buttons[press?.focus ?? -1]?.focus({ preventScroll: true });
      buttons[press?.click ?? -1]?.click();
      return;
    }
    if (intro.hidden) return;
    // (another screen over the menu, the garage or the album, keeps its own focus)
    if (active && active !== document.body && active.id !== 'world' && !intro.contains(active)) return;
    if (e.up || e.down) step(e.down ? 1 : -1);
    if ((e.left || e.right) && active instanceof HTMLSelectElement) turnSelect(active, e.right ? 1 : -1);
    if (e.a && intro.contains(active)) active.click();
    if (e.b && !more.hidden) showMore(false);
    else if (e.b && intro.classList.contains('grid-options')) openOptions(false);
  }
  requestAnimationFrame(padLoop);

  // Back to grid can happen on either side of the first frame.
  const focusPrimary = () => {
    if (intro.hidden || !more.hidden || intro.classList.contains('grid-options')) return;
    const button = $('early-race') ?? primaryBox.querySelector('button');
    button?.focus({ preventScroll: true });
  };
  const nobody = (n) => !n || n === document.body || n.id === 'world';
  // Do not steal focus if the player already moved to another control. The loading photo hides the menu until body.city-shown
  // (menu-starts/loading-photo.mjs), and a hidden button takes no focus: then the next frames try again. (It began at the first
  // frame, body.city-ready, until 2026-12-25: the photo then stayed longer than the tries, and A and Enter did nothing after it.)
  const firstFocus = (tries = 90) => {
    const a = document.activeElement;
    if (!nobody(a) && a.id !== 'fly-start') return;
    focusPrimary();
    if (nobody(document.activeElement) && !intro.hidden && tries > 0) requestAnimationFrame(() => firstFocus(tries - 1));
  };
  // Nothing has the focus, for example after a click on the picture: the down arrow gives it to the first choice. The up arrow
  // stays the gas, which starts the race (main.js).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' || intro.hidden || !nobody(e.target) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (intro.classList.contains('grid-options') || !more.hidden) step(1);
    else focusPrimary();
  });
  const ready = new MutationObserver(() => { if (document.body.classList.contains('city-shown')) { ready.disconnect(); firstFocus(); } });
  ready.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // (re-arrange only when a build adds an item to the menu, not on every text update such as a clock)
  const added = (n) => n.nodeType === 1 && n.parentElement && (n.parentElement === panel || front.contains(n)
    || n.parentElement.classList.contains('entry') || n.parentElement.classList.contains('start-fields'));
  observer = new MutationObserver((records) => { if (records.some((r) => [...r.addedNodes].some(added))) arrange(); });
  attachStartName(panel);
  const plan = arrange();
  attachPauseName($);
  attachPauseTidy($);
  return { arrange, showMore, plan, info: () => ({ plan: arrange(), inMore: !more.hidden, focused: document.activeElement?.id || document.activeElement?.textContent?.trim().slice(0, 30) }) };
}

// ------------------------------------------------------------ the name on the result card
/**
 * The row that asks for the driver's name on a race result card. keeper: nameKeeper(); after: the
 * button to focus when done; onSaved(name): the card updates its own lines. Returns the element.
 */
export function nameRow({ keeper = nameKeeper(), after = null, onSaved = () => {} } = {}) {
  const shown = keeper.get() ?? '';
  const input = el('input', { type: 'text', value: shown, maxLength: 20, autocomplete: 'nickname', spellcheck: false, enterKeyHint: 'done' });
  input.setAttribute('aria-label', 'Your name on the board');
  const go = el('button', { type: 'button', className: 'go', textContent: 'Keep' });
  const note = el('p', { className: 'note', role: 'status' });
  const box = el('div', { className: 'mc-name' }, el('label', {}, 'Your name on the board', el('div', { className: 'row' }, input, go)), note);
  quietKeys(box);
  input.addEventListener('input', () => { go.textContent = input.value.trim() === shown ? 'Keep' : 'Save'; });
  async function save() {
    go.disabled = true;
    const r = await keeper.set(input.value);
    go.disabled = false;
    if (!r.ok) { note.textContent = r.note; input.focus(); return; }
    note.textContent = r.name + ' · ' + r.note;
    box.classList.add('done');
    onSaved(r.name);
    after?.focus?.();
  }
  go.onclick = save;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); save(); } });
  box.focusFirst = () => go.focus({ preventScroll: true });
  return box;
}

// ------------------------------------------------------------ the name on the start screen
/**
 * "Your name", on the start screen above the trainer and keys rows: optional, the drive starts without it (owner,
 * 2026-12-29: "we should allow them to put their names in"). The one name of the game (name.mjs): over the car and on
 * the map online, and on the boards. Typing in it never drives the car.
 */
export function attachStartName(panel, keeper = nameKeeper()) {
  if (!panel || panel.querySelector('.mc-start-name')) return null;
  const input = el('input', { type: 'text', maxLength: 20, autocomplete: 'nickname', spellcheck: false, id: 'start-name', placeholder: 'Optional', enterKeyHint: 'done' });
  input.value = keeper.asked() ? keeper.get() ?? '' : '';
  const save = el('button', { type: 'button', textContent: 'Save' });
  const note = el('p', { className: 'note', role: 'status' });
  const box = el('div', { className: 'mc-name mc-start-name' }, el('label', { htmlFor: 'start-name' }, 'Your name · shown over your car online', el('div', { className: 'row' }, input, save)), note);
  quietKeys(box, PAUSE_NAME_PASS);
  // (Save is never disabled while a name is on its way: the down arrow has just given it the focus, and a disabled button takes none)
  let saving = null;
  async function go(entered = false) {
    const name = input.value;
    if (!name.trim()) { note.textContent = ''; return; }
    if (name === saving) return;
    saving = name;
    const r = await keeper.set(name);
    if (saving !== name) return; // (a newer name is on its way, and its own answer comes)
    saving = null;
    note.textContent = r.ok ? r.name + ' · saved' : r.note;
    if (r.ok && entered && input.value === name) input.blur(); // (Enter gives the keys back to the car)
  }
  // (after a click with the mouse or a finger the keys are the car's again, as after Enter; who came with the arrows stays at the button)
  save.onclick = (e) => { if (e.detail > 0) save.blur(); void go(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); void go(true); } });
  // (leaving the box keeps what was typed: nobody has to find the button)
  input.addEventListener('change', () => { if (input.value.trim() && input.value.trim() !== keeper.get()) void go(); });
  keeper.on((name) => { if (document.activeElement !== input) input.value = name; });
  const before = panel.querySelector('.trainer-start') ?? panel.querySelector('.quick-keys');
  if (before) before.before(box); else panel.append(box);
  return box;
}

// ------------------------------------------------------------ the name in the pause menu
function attachPauseName($) {
  const settings = $('opt-settings')?.parentElement;
  if (!settings || settings.querySelector('.mc-pause-name')) return null;
  const keeper = nameKeeper();
  const input = el('input', { type: 'text', maxLength: 20, autocomplete: 'nickname', spellcheck: false, id: 'driver-name' });
  input.setAttribute('aria-label', 'Driver name');
  const save = el('button', { type: 'button', textContent: 'Save name' });
  const note = el('p', { className: 'opt-note', role: 'status' });
  const box = el('div', { className: 'mc-pause-name' }, el('label', { className: 'opt-field', htmlFor: 'driver-name' }, el('span', { textContent: 'Driver name' })), el('div', { className: 'row' }, input, save), note);
  quietKeys(box, PAUSE_NAME_PASS);
  const fill = () => { if (document.activeElement !== input) input.value = keeper.get() ?? ''; };
  // (the name shows fresh each time the menu opens)
  new MutationObserver(fill).observe($('options'), { attributes: true, attributeFilter: ['hidden'] });
  keeper.on(() => fill());
  save.onclick = async () => { const r = await keeper.set(input.value); note.textContent = r.ok ? r.note : r.note; if (r.ok) fill(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); save.click(); } });
  settings.insertBefore(box, $('opt-settings').nextSibling);
  fill();
  return box;
}

// ------------------------------------------------------------ the short pause menu
/**
 * The pause menu, short (owner, 2026-12-03: "there's too many buttons", "I want it to be daytime"): the time
 * of day is one tap at the top (Morning, Day, Golden, Dusk, Night: the game's own Weather choice, which stays under
 * Settings with the rest), Drive keeps the four things a driver reaches for, and everything else folds into
 * "More", "Radio host" and "Controls". Nothing is deleted and every node keeps its listeners: this only moves
 * nodes, again each time the menu opens, so a button another module adds later is folded too.
 */
export { PAUSE_TIMES, skyChoices };
/** Stays on the front of the pause menu, by id; MORE folds away in this order. */
export const PAUSE_MORE = Object.freeze(['ride', 'recover', 'restart', 'waterfront-route', 'fly-drive', 'album-menu', 'album-menu-photo', 'qa-ride-menu', 'street-view']);
export const PAUSE_RADIO_FOLD = Object.freeze(['host-voice', 'radio-host']);
function attachPauseTidy($) {
  const options = $('options'), weather = $('weather');
  if (!options || options.querySelector('.mc-time')) return null;
  const fold = (title, cls) => el('details', { className: 'opt-group mc-fold ' + cls }, el('summary', { textContent: title }));
  const row = el('div', { className: 'mc-time-row', role: 'group', ariaLabel: 'Time and weather' });
  // (one button per choice of the game's own Weather picker, so the picker itself need not show: menu-layers hides it)
  let buttons = [], built = '';
  const build = () => {
    const ids = weather ? [...weather.options].map((o) => o.value) : [];
    const key = ids.join('|');
    if (key === built) return;
    built = key;
    buttons = skyChoices(weather ? [...weather.options].map((o) => [o.value, o.textContent]) : []).map(([id, label]) => {
      const b = el('button', { type: 'button', textContent: label });
      b.dataset.weather = id;
      b.onclick = () => {
        if (!weather || weather.disabled || ![...weather.options].some((o) => o.value === id)) return;
        weather.value = id;
        weather.onchange?.(); // (main.js chooseWeather; the picker has no other listener)
        mark();
      };
      return b;
    });
    row.replaceChildren(...buttons);
    row.style.setProperty('--mc-n', String(Math.max(1, buttons.length)));
  };
  const mark = () => { build(); for (const b of buttons) { b.setAttribute('aria-pressed', String(weather?.value === b.dataset.weather)); b.disabled = Boolean(weather?.disabled); } };
  const time = el('section', { className: 'opt-group mc-time' }, el('h2', { textContent: 'Time and weather' }), row);
  options.prepend(time);
  const more = fold('More', 'mc-pause-more'), host = fold('Radio host', 'mc-pause-host'), keys = fold(onTouch() ? 'Controller' : 'Controls', 'mc-pause-keys');
  const whole = (n) => (n?.parentElement?.tagName === 'LABEL' ? n.parentElement : n);
  function tidy() {
    const drive = $('opt-drive')?.parentElement, radio = $('opt-radio')?.parentElement, controls = $('opt-controls')?.parentElement;
    if (drive && !more.isConnected) drive.after(more);
    if (radio && !host.isConnected) radio.append(host);
    if (controls && !keys.isConnected) { controls.after(keys); keys.append($('pause-keys')); }
    for (const id of PAUSE_MORE) { const n = whole($(id)); if (n && n.parentElement !== more) more.append(n); }
    for (const id of PAUSE_RADIO_FOLD) { const n = whole($(id)); if (n && n.parentElement !== host) host.append(n); }
    // (a group left with only its heading is not shown)
    for (const g of options.querySelectorAll('section.opt-group')) g.classList.toggle('mc-empty', ![...g.children].some((c) => c.tagName !== 'H2' && !(c.id === 'pause-keys')) || g === controls);
    // (a touch screen with no controller has no guide)
    keys.hidden = !$('pause-keys')?.childElementCount;
    mark();
  }
  new MutationObserver(tidy).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  weather?.addEventListener('change', mark);
  tidy();
  return { tidy, info: () => ({ time: buttons.map((b) => [b.dataset.weather, b.getAttribute('aria-pressed') === 'true']), more: [...more.children].map((c) => c.id || c.querySelector?.('select')?.id || c.tagName) }) };
}
