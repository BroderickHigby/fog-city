// Live multiplayer: what the player sees of it. A panel (the room, who is in it, the driver's name,
// sign-in, starting a race), opened from the start menu and from a button beside Menu; and, over the
// drive, the race offer, the countdown, the position line, the standings and the result. Nothing here
// stops the drive: every card sits to the side and goes away by itself.
import { QUIET, createNotes } from './quiet.mjs';
import { MP, MP_KEYS, ONLINE, capacity, ordinal, raceTime } from './protocol.mjs';
import { createSay } from './say-view.js';
import { createTagView } from './tag-view.js';
import { askInline, askReason, askRules } from '../online-safety/ask.js';
import { RULES_PAGE, RULES_TEXTS, RULES_VERSION } from '../online-safety/rules.mjs';
import { hiddenDrivers, isHidden, onHiddenChange, shownName, showDriver } from '../online-safety/hidden.mjs';

import { distanceText, miles } from '../units.mjs';
import { withKey } from '../key-names.mjs';
/** The reasons a player can give for a report (protocol.mjs REPORT_WHY). */
const REPORT_REASONS = Object.freeze([{ why: 'name', label: 'Offensive name' }, { why: 'driving', label: 'Bad driving' }, { why: 'cheating', label: 'Cheating' }, { why: 'other', label: 'Other' }]);
const PRIVACY_PAGE = 'https://fogcity.fun/privacy/';
const SUPPORT_PAGE = 'https://fogcity.fun/support/';

const STYLE = `
#mp-panel { position: fixed; top: 70px; right: 22px; width: 340px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 88px); overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 10px; padding: 14px; color: #e9ecdf; background: #0e181bfa; border: 1px solid #d9d9c445; border-radius: 10px;
  box-shadow: 0 10px 40px #02080a8c; z-index: 41; font-size: 13px; pointer-events: auto; }
#mp-panel[hidden], #mp-panel [hidden] { display: none; }
#mp-panel h2 { margin: 0; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--gold, #f7c774); display: flex; justify-content: space-between; align-items: center; }
#mp-panel h3 { margin: 6px 0 0; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #9fb0ab; font-weight: 600; }
#mp-panel .row { display: flex; gap: 6px; align-items: center; }
#mp-panel input[type=text], #mp-panel select { flex: 1; min-width: 0; height: 36px; padding: 0 8px; color: #f8f1df; background: #233337; border: 1px solid #85928c77; border-radius: 4px; font: inherit; }
#mp-panel input.code { text-transform: uppercase; letter-spacing: .18em; font-family: Menlo, monospace; }
#mp-panel button { min-height: 36px; padding: 0 12px; color: #f7efde; background: #1c2b2f; border: 1px solid #d9d9c45c; border-radius: 6px; font: inherit; cursor: pointer; }
#mp-panel button.main { color: #222d30; background: var(--gold, #f7c774); border-color: var(--gold, #f7c774); font-weight: 700; }
#mp-panel button.wide { flex: 1; }
#mp-panel button.link { min-height: 0; padding: 0; background: none; border: none; color: #a9c4c0; text-decoration: underline; font-size: 12px; }
#mp-panel button:disabled { opacity: .5; cursor: default; }
#mp-panel button.x { min-height: 26px; padding: 0 8px; border: none; background: none; color: #9fb0ab; font-size: 16px; }
#mp-panel .note { margin: 0; min-height: 1.2em; color: var(--gold, #f7c774); font: 12px/1.4 Menlo, monospace; }
#mp-panel .note.bad { color: #ffb3a1; }
#mp-panel .quiet-text { margin: 0; color: #a9b8b3; font-size: 12px; line-height: 1.45; }
#mp-panel ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
#mp-panel li { display: grid; grid-template-columns: 12px 1fr auto auto; gap: 8px; align-items: center; font-size: 13px; }
#mp-panel li .acts { display: flex; gap: 4px; }
#mp-panel li .acts button { min-height: 28px; padding: 0 8px; font-size: 11px; }
#mp-panel li.hidden-driver span { color: #8d9c98; font-style: italic; }
#mp-panel .hidden-list summary { cursor: pointer; color: #a9c4c0; font-size: 12px; }
#mp-panel .hidden-list ul { margin-top: 6px; }
#mp-panel .hidden-list li { grid-template-columns: 1fr auto; }
#mp-panel button.danger { min-height: 0; padding: 0; background: none; border: none; color: #e9a99b; text-decoration: underline; font-size: 12px; align-self: flex-start; }
#mp-panel .links { display: flex; gap: 12px; font-size: 12px; }
#mp-panel .links a { color: #a9c4c0; }
#mp-panel li i { width: 10px; height: 10px; border-radius: 50%; }
#mp-panel li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#mp-panel li small { color: #9fb0ab; font: 11px Menlo, monospace; }
#mp-panel .code-line { font: 700 22px/1 Menlo, monospace; letter-spacing: .2em; color: #fff4d7; }
#mp-panel :is(input, button, select):focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
#mp-open b { color: var(--gold, #f7c774); font-weight: 600; }
#mp-intro { margin-top: 10px; min-height: 44px; padding: 0 22px; border-radius: 4px; color: var(--ink, #f8f1df); background: #18272886; border: 1px solid #e7dac077; font-weight: 700; }
#mp-intro b { color: var(--gold, #f7c774); }
.mp-card { position: absolute; right: 18px; top: 74px; width: min(320px, 78vw); padding: 12px 14px 14px; background: var(--panel, rgba(15,26,29,.87)); border-left: 3px solid #58c7ff; z-index: 6; pointer-events: auto; }
.mp-card[hidden] { display: none; }
.mp-card small { display: block; color: #8fd8ff; font-size: 11px; letter-spacing: .14em; font-weight: 700; }
.mp-card p { margin: 6px 0 8px; font-size: 14px; line-height: 1.4; color: #fff4d7; }
.mp-card .row { display: flex; gap: 6px; }
.mp-card button { min-height: 34px; padding: 0 12px; color: #f7efde; background: #1c2b2f; border: 1px solid #d9d9c45c; border-radius: 6px; font: inherit; font-size: 13px; }
.mp-card button.main { color: #222d30; background: var(--gold, #f7c774); border-color: var(--gold, #f7c774); font-weight: 700; }
.mp-card ol { margin: 6px 0 0; padding: 0; list-style: none; font: 13px/1.8 Menlo, monospace; }
.mp-card ol li { display: grid; grid-template-columns: 2.6em 1fr auto; gap: 8px; }
.mp-card ol li.me { color: var(--gold, #f7c774); }
.mp-card ol li span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#mp-status { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); display: flex; align-items: baseline; gap: 12px; padding: 6px 14px;
  background: var(--panel, rgba(15,26,29,.87)); border-bottom: 2px solid #58c7ff; border-radius: 4px; font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none; }
#mp-status[hidden] { display: none; }
#mp-status b { font: 700 26px/1 'Avenir Next', sans-serif; color: var(--gold, #f7c774); }
#mp-status span { font-size: 14px; color: #fff4d7; }
#mp-status time { font: 600 13px/1 Menlo, monospace; color: #c3d1c2; }
#mp-count { position: absolute; top: 34%; left: 50%; transform: translate(-50%, -50%); pointer-events: none; text-align: center; text-shadow: 0 3px 18px rgba(0,0,0,.75);
  font: 800 120px/1 'Avenir Next', sans-serif; color: var(--gold, #f7c774); }
#mp-count.go { color: #9cf27a; letter-spacing: .04em; }
#mp-count.wait { font: 700 24px/1.3 'Avenir Next', sans-serif; color: #fff4d7; padding: 10px 20px; background: var(--panel, rgba(15,26,29,.87)); border-radius: 6px; }
#mp-count[hidden] { display: none; }
#mp-standings { position: absolute; left: 26px; top: 132px; min-width: 190px; margin: 0; padding: 6px 10px; list-style: none; background: var(--panel, rgba(15,26,29,.87)); border-radius: 4px;
  font: 12px/1.75 Menlo, monospace; pointer-events: none; }
#mp-standings[hidden] { display: none; }
#mp-standings li { display: grid; grid-template-columns: 1.6em 10px 1fr auto; gap: 7px; align-items: center; color: #dfe6dc; }
#mp-standings li.me { color: var(--gold, #f7c774); font-weight: 700; }
#mp-standings li i { width: 8px; height: 8px; border-radius: 50%; }
#mp-standings li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 150px; }
#mp-toasts { position: absolute; left: 26px; bottom: 300px; display: flex; flex-direction: column; gap: 4px; pointer-events: none; z-index: 4; }
#mp-toasts div { padding: 5px 10px; background: var(--panel, rgba(15,26,29,.87)); border-left: 2px solid #58c7ff; border-radius: 3px; font-size: 13px; color: #eef2e6; animation: mp-toast 5s forwards; }
@keyframes mp-toast { 0% { opacity: 0; transform: translateY(6px); } 6% { opacity: 1; transform: none; } 85% { opacity: 1; } 100% { opacity: 0; } }
body:is(${QUIET.map((name) => '.' + name).join(', ')}) :is(#mp-open, #mp-offer, #mp-tag-card, #mp-toasts) { display: none; }
@media (max-width: 720px) { #mp-standings { top: 104px; left: 10px; } #mp-toasts { left: 10px; bottom: 250px; } #mp-count { font-size: 78px; } #mp-panel { top: 56px; right: 12px; } }
`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
const stats = (s) => (s?.races ? s.races + (s.races === 1 ? ' race' : ' races') + ' · ' + s.wins + (s.wins === 1 ? ' win' : ' wins') : 'No races yet');

/**
 * The drivers online the panel lists (online-store.mjs driversOnline): those with an account (a pid) who are not
 * in the player's room (`room`: as setRoom has it, or null), by name. `max` is the most drivers the maps show, so each
 * name on a map has its Hide and Report here. Returns { rows, more (how many were cut) }.
 */
export function onlineRows(list, room, max = ONLINE.max) {
  const inRoom = new Set([...(room?.players.values() ?? [])].map((p) => p.pid).filter(Boolean));
  const out = list.filter((d) => d.pid && !inRoom.has(d.pid)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { rows: out.slice(0, max), more: Math.max(0, out.length - max) };
}

/**
 * courses: [{ id, name, km, laps }]. on: { quick(), newRoom() -> { link, asks, enter() }, goTo(slot), say(id), join(code), leave(), rename(name), google(credential),
 * signOut(), propose(courseId), answer('in' | 'out'), cancel(), quit(), invite() -> the link, report(slot, why), hide(slot),
 * reportOnline({ pid, name }, why), hideOnline({ pid, name }), deleteAll() } (each may return a promise of { ok, message }).
 */
export function createUi({ $, courses, on, slotColour, app = false }) {
  document.head.append(el('style', { textContent: STYLE }));
  const hud = $('hud');

  // ---------------------------------------------------------------------------------------- the panel
  const note = el('p', { className: 'note', role: 'status' });
  const say = (text, bad = false) => { note.textContent = text ?? ''; note.classList.toggle('bad', bad); };
  const run = async (button, action) => {
    button.disabled = true;
    try { const r = await action(); if (r?.message) say(r.message, r.ok === false); } catch (error) { say(String(error?.message ?? error), true); } finally { button.disabled = false; }
  };

  const nameLine = el('b', { textContent: '…' }), statLine = el('small', { textContent: '' });
  const nameInput = el('input', { type: 'text', maxLength: 20, autocomplete: 'off', spellcheck: false, ariaLabel: 'Driver name', placeholder: 'New driver name' });
  const renameBtn = el('button', { type: 'button', textContent: 'Rename' });
  renameBtn.onclick = () => run(renameBtn, async () => { const r = await on.rename(nameInput.value.trim()); if (r?.ok) nameInput.value = ''; return r; });
  const googleSlot = el('div', { className: 'row' });
  const signOutBtn = el('button', { type: 'button', className: 'link', textContent: 'Sign out on this device', hidden: true });
  signOutBtn.onclick = () => run(signOutBtn, on.signOut);
  const accountNote = el('p', { className: 'quiet-text' });
  // (drivers this player hid: shown again from here; online-safety/hidden.mjs keeps the list on this device)
  const hiddenCount = el('span', {}), hiddenItems = el('ul', { ariaLabel: 'Hidden drivers' });
  const hiddenBox = el('details', { className: 'hidden-list' }, el('summary', {}, hiddenCount), hiddenItems);
  function showHidden() {
    const list = hiddenDrivers();
    hiddenBox.hidden = !list.length;
    hiddenCount.textContent = 'Hidden drivers (' + list.length + ')';
    hiddenItems.replaceChildren(...list.map((d) => {
      const back = el('button', { type: 'button', textContent: 'Show' });
      back.onclick = () => { showDriver(d); say(d.name + ' is shown again.'); };
      return el('li', {}, el('span', { textContent: d.name }), back);
    }));
  }
  // ("Delete my online data": the multiplayer account and the leaderboard player; online-safety/accounts.mjs)
  const deleteBtn = el('button', { type: 'button', className: 'danger', textContent: 'Delete my online data' });
  const deleteBox = el('div', {});
  deleteBtn.onclick = async () => {
    const yes = await askInline(deleteBox, { text: 'Delete your online data from the game servers: your multiplayer account, driver names, race results and leaderboard times? This cannot be undone.', yes: 'Delete my data' });
    if (yes) await run(deleteBtn, on.deleteAll);
  };
  const links = el('p', { className: 'links' }, el('a', { href: PRIVACY_PAGE, target: '_blank', rel: 'noopener', textContent: 'Privacy' }),
    el('a', { href: SUPPORT_PAGE, target: '_blank', rel: 'noopener', textContent: 'Report a problem' }));
  const account = el('div', {}, el('h3', { textContent: 'Driver' }), el('div', { className: 'row' }, el('span', {}, nameLine, ' ', statLine)),
    el('div', { className: 'row' }, nameInput, renameBtn), googleSlot, accountNote, signOutBtn, hiddenBox, deleteBtn, deleteBox, links);
  account.style.cssText = 'display:flex;flex-direction:column;gap:6px';
  showHidden();

  // (not in a room)
  const quickBtn = el('button', { type: 'button', className: 'main wide', textContent: 'Join the lobby' });
  quickBtn.onclick = () => run(quickBtn, on.quick);
  const createBtn = el('button', { type: 'button', className: 'wide', textContent: 'Invite friends to a private room' });
  createBtn.onclick = () => run(createBtn, async () => {
    const made = on.newRoom(), shared = made.asks ? null : share(made.link);
    const r = await made.enter();
    return r.ok ? { ok: true, message: await (shared ?? share(made.link)) } : r;
  });
  const codeInput = el('input', { type: 'text', className: 'code', maxLength: 8, autocomplete: 'off', spellcheck: false, ariaLabel: 'Room code', placeholder: 'ROOM CODE' });
  const joinBtn = el('button', { type: 'button', textContent: 'Join' });
  joinBtn.onclick = () => run(joinBtn, () => on.join(codeInput.value));
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinBtn.click(); });
  /** Hands an invite link over: the phone's own share sheet, else the clipboard. Resolves to what to tell the player. */
  async function share(link) {
    if (matchMedia('(pointer: coarse)').matches && navigator.share) {
      try { await navigator.share({ title: 'Fog City', text: 'Drive San Francisco with me', url: link }); return 'Invite sent. Friends who open it start beside you.'; } catch (error) { if (error?.name === 'AbortError') return 'Your room is ready. Share its link when you like.'; }
    }
    try { await navigator.clipboard.writeText(link); return 'Invite link copied. Friends who open it start beside you.'; } catch { return link; }
  }
  // (inside the apps, the rules for online play are asked here before the first account: online-safety/rules.mjs)
  const rulesBox = el('div', {});
  const lobby = el('div', {}, el('p', { className: 'quiet-text', textContent: 'Everyone driving is in the lobby: their cars and names are in your streets, and you can race them. A private room holds up to ' + MP.maxPlayers + ' friends.' }),
    el('div', { className: 'row' }, quickBtn), el('div', { className: 'row' }, createBtn), el('div', { className: 'row' }, codeInput, joinBtn), rulesBox);
  lobby.style.cssText = 'display:flex;flex-direction:column;gap:8px';

  // (in a room)
  const codeLine = el('span', { className: 'code-line' }), roomKind = el('small', {});
  const inviteBtn = el('button', { type: 'button', textContent: 'Invite friends' });
  inviteBtn.onclick = async () => say(await share(on.invite()));
  const leaveBtn = el('button', { type: 'button', textContent: 'Leave room' });
  leaveBtn.onclick = () => on.leave();
  const players = el('ul', { ariaLabel: 'Drivers in this room' });
  // (lastRoom is set by setRoom below; the strip asks when it opens)
  const sayStrip = createSay({ hud, onSay: (id) => { const r = on.say(id); if (r?.message) say(r.message, r.ok === false); },
    audience: () => (lastRoom ? [...lastRoom.players].filter(([slot, p]) => slot !== lastRoom.me && !isHidden(p)).map(([, p]) => p.name) : []) });
  const tagView = createTagView({ hud, on: on.tag, say });
  const askBox = el('div', {});
  const courseSelect = el('select', { ariaLabel: 'Race course' }, ...courses.map((c) => el('option', { value: c.id, textContent: c.name + ' · ' + miles(c.km * 1000) + ' mi' + (c.laps > 1 ? ' · ' + c.laps + ' laps' : '') })));
  const raceBtn = el('button', { type: 'button', className: 'main', textContent: 'Start a race' });
  raceBtn.onclick = () => { const r = on.propose(courseSelect.value); if (r?.message) say(r.message, r.ok === false); else close(); };
  const raceLine = el('p', { className: 'quiet-text' });
  const quitBtn = el('button', { type: 'button', textContent: 'Leave the race', hidden: true });
  quitBtn.onclick = () => on.quit();
  const room = el('div', { hidden: true }, el('div', { className: 'row' }, codeLine, roomKind), el('div', { className: 'row' }, inviteBtn, leaveBtn),
    el('h3', { textContent: 'Drivers' }), players, askBox, el('h3', { textContent: 'Say · ' + MP_KEYS.say.toUpperCase() }), sayStrip.buttons(() => close()), el('h3', { textContent: 'Race' }), el('div', { className: 'row' }, courseSelect, raceBtn), raceLine, quitBtn, ...tagView.panel);
  room.style.cssText = 'display:flex;flex-direction:column;gap:8px';

  // (lobby and room: the drivers online outside the player's room, as on the maps, each with Hide and Report:
  // App Store Review Guideline 1.2 asks for both beside what other players show)
  const onlineCount = el('span', {}), onlineItems = el('ul', { ariaLabel: 'Drivers online' });
  const onlineMore = el('p', { className: 'quiet-text', hidden: true }), onlineAsk = el('div', {});
  const onlineBox = el('details', { className: 'hidden-list', hidden: true }, el('summary', {}, onlineCount), onlineItems, onlineMore, onlineAsk);
  let online = [], shownOnline = null;
  function onlineRow(d) {
    const hidden = isHidden(d), acts = el('span', { className: 'acts' });
    const toggle = el('button', { type: 'button', textContent: hidden ? 'Show' : 'Hide', title: hidden ? 'Show this driver\'s name again' : 'Stop seeing this driver\'s name' });
    toggle.onclick = hidden ? () => showDriver(d) : () => { on.hideOnline(d); say(d.name + ' is hidden. Hidden drivers below shows them again.'); };
    const flag = el('button', { type: 'button', textContent: 'Report', title: 'Tell us about this driver' });
    flag.onclick = async () => {
      const why = await askReason(onlineAsk, { text: 'Report ' + shownName(d) + '. Why?', reasons: REPORT_REASONS });
      if (!why) return;
      say('Sending the report…');
      await run(flag, () => on.reportOnline({ pid: d.pid, name: d.name }, why));
    };
    acts.append(toggle, flag);
    return el('li', { className: hidden ? 'hidden-driver' : '' }, el('span', { textContent: shownName(d) }), acts);
  }
  function showOnline() {
    if (panel.hidden) { shownOnline = null; return; } // (drawn when the panel opens)
    const { rows, more } = onlineRows(online, lastRoom);
    const key = rows.map((d) => d.pid + ':' + d.name + ':' + isHidden(d)).join('|') + '|' + more;
    if (key === shownOnline) return;
    shownOnline = key;
    onlineBox.hidden = !rows.length;
    onlineCount.textContent = 'Drivers online (' + (rows.length + more) + ')';
    onlineItems.replaceChildren(...rows.map(onlineRow));
    onlineMore.hidden = !more;
    onlineMore.textContent = 'and ' + more + ' more';
  }

  const closeBtn = el('button', { type: 'button', className: 'x', ariaLabel: 'Close', textContent: '×' });
  const panel = el('section', { id: 'mp-panel', hidden: true, ariaLabel: 'Multiplayer' }, el('h2', {}, el('span', { textContent: app ? 'Multiplayer' : 'Multiplayer · test build' }), closeBtn), lobby, room, onlineBox, note, account);
  document.body.append(panel);
  // (typing a name or a code must not drive the car)
  for (const type of ['keydown', 'keyup']) panel.addEventListener(type, (e) => { if (e.key === 'Escape') { close(); return; } if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) e.stopPropagation(); });

  const openBtn = el('button', { id: 'mp-open', type: 'button', title: 'Multiplayer (' + MP_KEYS.panel.toUpperCase() + ')' }, 'Multiplayer');
  openBtn.setAttribute('aria-expanded', 'false');
  $('menu')?.before(openBtn);
  const introBtn = el('button', { id: 'mp-intro', type: 'button' }, 'Play with friends');
  document.querySelector('#intro .entry')?.after(introBtn);
  function open() {
    // (one card at the top right at a time: the drive menu closes)
    const menu = $('menu');
    if (menu?.getAttribute('aria-expanded') === 'true') menu.click();
    panel.hidden = false;
    openBtn.setAttribute('aria-expanded', 'true');
    showOnline();
  }
  function close() {
    panel.hidden = true;
    openBtn.setAttribute('aria-expanded', 'false');
    // (a closed panel answers no question: the rules are asked again on the next Join)
    rulesBox.querySelector(':scope > .fc-ask')?.dispatchEvent(new Event('fc-cancel'));
  }
  const toggle = () => (panel.hidden ? open() : close());
  openBtn.onclick = toggle; introBtn.onclick = toggle; closeBtn.onclick = close;
  $('menu')?.addEventListener('click', close);

  // ---------------------------------------------------------------------------------- over the drive
  const offerTitle = el('small', { textContent: 'RACE' }), offerText = el('p', {});
  const inBtn = el('button', { type: 'button', className: 'main', textContent: withKey('Join', 'Y') }), outBtn = el('button', { type: 'button', textContent: withKey('Skip', 'N') });
  const cancelBtn = el('button', { type: 'button', textContent: 'Call it off' });
  inBtn.onclick = () => on.answer('in'); outBtn.onclick = () => on.answer('out'); cancelBtn.onclick = () => on.cancel();
  const offer = el('div', { className: 'mp-card', id: 'mp-offer', hidden: true, role: 'status' }, offerTitle, offerText, el('div', { className: 'row' }, inBtn, outBtn, cancelBtn));
  const resultTitle = el('small', { textContent: 'RESULT' }), resultText = el('p', {}), resultList = el('ol', {});
  const resultClose = el('button', { type: 'button', textContent: 'Close' });
  const againBtn = el('button', { type: 'button', className: 'main', textContent: 'Race again' }), nextBtn = el('button', { type: 'button' });
  let resultCourse = null;
  const nextCourse = () => courses[(courses.findIndex((c) => c.id === resultCourse) + 1) % courses.length];
  const raceFrom = (id) => { const r = on.propose(id); if (r?.ok === false) resultText.textContent = r.message; };
  againBtn.onclick = () => raceFrom(resultCourse); nextBtn.onclick = () => raceFrom(nextCourse().id);
  const result = el('div', { className: 'mp-card', id: 'mp-result', hidden: true, role: 'status' }, resultTitle, resultText, resultList,
    el('div', { className: 'row', style: 'margin-top:8px;flex-wrap:wrap' }, againBtn, nextBtn, resultClose));
  resultClose.onclick = () => { result.hidden = true; };
  const statusPlace = el('b', {}), statusOf = el('span', {}), statusClock = el('time', {});
  const status = el('div', { id: 'mp-status', hidden: true }, statusPlace, statusOf, statusClock);
  const count = el('div', { id: 'mp-count', hidden: true, ariaLive: 'assertive' });
  const standings = el('ol', { id: 'mp-standings', hidden: true, ariaLabel: 'Race order' });
  const toasts = el('div', { id: 'mp-toasts', ariaLive: 'polite' });
  hud?.append(offer, result, status, count, standings, toasts);
  let waiting = null; // (the timer that looks whether held notes may show)
  const notes = createNotes({
    isQuiet: () => QUIET.some((name) => document.body.classList.contains(name)),
    show(text) {
      const item = el('div', { textContent: text });
      toasts.append(item);
      while (toasts.childElementCount > 4) toasts.firstElementChild.remove();
      setTimeout(() => item.remove(), 5200);
    },
  });

  let shownCount = null, shownStandings = '', shownStatus = '', shownOffer = '', shownResult = null, lastRoom = null, lastLink = 'open';
  const names = (list, ctx) => list.map((i) => (ctx.nameOf ? ctx.nameOf(i) : ctx.players.get(i)?.name)).filter(Boolean);
  // (the lists follow the hidden drivers, whichever panel hid or showed one)
  onHiddenChange(() => { showHidden(); showOnline(); if (lastRoom) api.setRoom(lastRoom, lastLink); });

  /** One driver in the room's list: their colour and name, and for the others Hide (or Show) and Report. */
  function driverRow(r, slot, p) {
    const dot = el('i'); dot.style.background = slotColour(slot);
    const own = slot === r.me, hidden = !own && isHidden(p);
    const acts = el('span', { className: 'acts' });
    if (!own && hidden) {
      const back = el('button', { type: 'button', textContent: 'Show', title: 'Show this driver\'s name again' });
      back.onclick = () => showDriver(p);
      acts.append(back);
    } else if (!own) {
      const hide = el('button', { type: 'button', textContent: 'Hide', title: 'Stop seeing this driver\'s name and what they do' });
      hide.onclick = () => { on.hide(slot); say(p.name + ' is hidden. Hidden drivers below shows them again.'); };
      const flag = el('button', { type: 'button', textContent: 'Report', title: 'Tell us about this driver' });
      flag.onclick = async () => {
        const why = await askReason(askBox, { text: 'Report ' + p.name + '. Why?', reasons: REPORT_REASONS });
        if (!why) return;
        const r2 = on.report(slot, why);
        if (r2?.message) say(r2.message, r2.ok === false);
      };
      const go = el('button', { type: 'button', textContent: 'Go to', title: 'Put your car on the street beside ' + p.name });
      go.onclick = () => { const a = on.goTo(slot); if (a.ok) close(); else say(a.message, true); };
      acts.append(go, hide, flag);
    }
    return el('li', { className: hidden ? 'hidden-driver' : '' }, dot, el('span', { textContent: (hidden ? shownName(p) : p.name) + (own ? ' (you)' : '') }), el('small', { textContent: p.member && !hidden ? 'signed in' : '' }), acts);
  }

  const api = {
    panel, open, close, toggle,
    tag: tagView,
    toggleSay: sayStrip.toggle, sayKey: sayStrip.key,
    isOpen: () => !panel.hidden,
    say,
    /** The rules for online play, asked under the lobby buttons: resolves true when the player agrees. */
    askRules() {
      const answer = askRules(rulesBox, { text: RULES_TEXTS[RULES_VERSION], page: RULES_PAGE });
      // (a short screen, such as a phone on its side: the panel scrolls down to the question's buttons)
      const box = rulesBox.lastElementChild;
      if (box) panel.scrollTop = Math.max(panel.scrollTop, box.offsetTop + box.offsetHeight + 12 - panel.clientHeight);
      return answer;
    },
    /**
     * The account: { name, signedIn, stats } or null; `googleClientId` shows Google's button for a guest (never in
     * the apps); off: the player deleted their online data on this device and has not joined again; rules: inside
     * the apps, the player has not agreed to the rules for online play yet (no account is made until they do).
     */
    setAccount(a, { googleClientId = null, offline = false, off = false, rules = false, app: inApp = app } = {}) {
      nameLine.textContent = off || rules ? 'Online play is off' : a?.name ?? (offline ? 'Offline' : '…');
      statLine.textContent = a && !off && !rules ? ' · ' + stats(a.stats) : '';
      signOutBtn.hidden = !a?.signedIn || off || rules;
      nameInput.disabled = renameBtn.disabled = off || rules || Boolean(a?.nameLocked);
      deleteBtn.hidden = off;
      accountNote.textContent = off ? 'You deleted your online data on this device. Join the lobby or a room to play online again.'
        : rules ? 'Online play starts when you join the lobby or a room and agree to the rules for online play.'
        : a?.nameLocked ? 'Other drivers reported your names too often, so your driver name stays as it is.'
          : a?.signedIn ? 'Signed in with Google: your races are kept on your account.'
            : googleClientId ? 'Sign in to keep your races on your account and find them on another device.'
              : inApp ? 'Playing as a guest: your races are kept on this device.' : 'Playing as a guest: your races are kept for this browser. Sign-in with Google comes next.';
      googleSlot.hidden = Boolean(a?.signedIn) || !googleClientId || off || rules;
      if (!googleSlot.hidden && !googleSlot.dataset.made) {
        googleSlot.dataset.made = '1';
        // (Google's own button, from Google's script: loaded only when sign-in is on and the panel wants it)
        const script = el('script', { src: 'https://accounts.google.com/gsi/client', async: true });
        script.onload = () => {
          try {
            globalThis.google.accounts.id.initialize({ client_id: googleClientId, callback: (r) => { void Promise.resolve(on.google(r.credential)).then((x) => { if (x?.message) say(x.message, x.ok === false); }); } });
            globalThis.google.accounts.id.renderButton(googleSlot, { theme: 'filled_black', size: 'medium', text: 'signin_with', shape: 'rectangular' });
          } catch (error) { console.warn('multiplayer: Google sign-in unavailable', error); googleSlot.hidden = true; }
        };
        script.onerror = () => { googleSlot.hidden = true; };
        document.head.append(script);
      }
    },
    /** The room: null, or { code, open, me, players: Map(slot -> { name, member }) }; `link`: 'open' | 'connecting' | 'closed'. */
    setRoom(r, link = 'open') {
      lastRoom = r; lastLink = link;
      lobby.hidden = Boolean(r); room.hidden = !r;
      if (!r) sayStrip.close();
      const n = r ? r.players.size : 0;
      openBtn.replaceChildren(...(r ? (r.open ? ['Lobby · ', el('b', { textContent: String(n) })] : ['Room ', el('b', { textContent: r.code }), ' · ' + n]) : ['Multiplayer']));
      introBtn.replaceChildren(...(r ? (r.open ? ['In the lobby · ', el('b', { textContent: String(n) }), n === 1 ? ' driver' : ' drivers'] : ['In room ', el('b', { textContent: r.code }), ' · ' + n + (n === 1 ? ' driver' : ' drivers')]) : ['Play with friends']));
      showOnline();
      if (!r) return;
      codeLine.textContent = r.code;
      roomKind.textContent = (r.open ? 'the lobby' : 'private room') + ' · ' + n + '/' + capacity(r.code) + (link === 'open' ? '' : ' · reconnecting…');
      inviteBtn.hidden = false;
      players.replaceChildren(...[...r.players].sort((a, b) => a[0] - b[0]).map(([slot, p]) => driverRow(r, slot, p)));
    },
    /**
     * The room's race as the panel and the offer card show it. view: the room's race message;
     * ctx: { me, players: Map, courseName(id), blocked (why this player cannot race now, or null), now (the room's clock) }.
     */
    setRace(view, ctx) {
      const phase = view.phase, name = ctx.courseName(view.course) ?? view.course;
      const mine = (view.entrants ?? view.in ?? []).includes(ctx.me);
      raceBtn.disabled = !(phase === 'idle' || phase === 'result') || Boolean(ctx.blocked);
      courseSelect.disabled = raceBtn.disabled;
      quitBtn.hidden = !(mine && (phase === 'grid' || phase === 'countdown' || phase === 'racing'));
      const byName = view.by !== undefined && ctx.nameOf && ctx.players.has(view.by) ? ctx.nameOf(view.by) : shownName({ name: view.byName });
      raceLine.textContent = phase === 'idle' || phase === 'result' ? (ctx.blocked ?? 'Everyone in the room is asked to join. With fewer than four, computer drivers fill the grid.')
        : phase === 'gather' ? byName + ' is starting ' + name + '.'
          : phase === 'racing' || phase === 'countdown' ? 'Racing ' + name + ': ' + names(view.entrants, ctx).join(', ') + '.' : 'On the grid: ' + name + '.';
      // the offer card
      let text = '', kind = '';
      if (phase === 'gather') {
        const left = Math.max(0, Math.ceil((view.until - ctx.now) / 1000));
        const answered = view.in.includes(ctx.me) || view.out.includes(ctx.me);
        if (view.by === ctx.me) { kind = 'mine'; text = 'Waiting for the others to answer: ' + name + '. In so far: ' + (names(view.in, ctx).join(', ') || 'nobody') + '. Starts in ' + left + ' s.'; }
        else if (!answered) { kind = ctx.blocked ? 'blocked' : 'ask'; text = byName + ' is starting a race: ' + name + '. ' + (ctx.blocked ? ctx.blocked : 'Join? ' + left + ' s.'); }
        else if (view.in.includes(ctx.me)) { kind = 'in'; text = 'You are in: ' + name + '. Starts in ' + left + ' s.'; }
      }
      const key = kind + '|' + text;
      if (key !== shownOffer) {
        shownOffer = key;
        offer.hidden = !kind;
        offerText.textContent = text;
        inBtn.hidden = outBtn.hidden = kind !== 'ask';
        cancelBtn.hidden = kind !== 'mine';
      }
    },
    /** The countdown: a number of seconds to the green light, 'GO', a waiting line, or null. */
    count(value) {
      if (value === shownCount) return;
      shownCount = value;
      count.hidden = value === null;
      if (value === null) return;
      count.className = value === 'GO' ? 'go' : typeof value === 'string' ? 'wait' : '';
      count.textContent = String(value);
    },
    /** The position line: { place, of, seconds, finished } or null. */
    status(s) {
      const key = s ? s.place + '/' + s.of + '/' + s.seconds.toFixed(1) + (s.finished ? 'f' : '') : '';
      if (key === shownStatus) return;
      shownStatus = key;
      status.hidden = !s;
      if (!s) return;
      statusPlace.textContent = ordinal(s.place);
      statusOf.textContent = 'of ' + s.of + (s.finished ? ' · finished' : '');
      statusClock.textContent = raceTime(s.seconds * 1000).slice(0, -1);
    },
    /** The standings: rows [{ i, name, place, ms, gapM, me }] or null. */
    standings(rows) {
      const key = rows ? rows.map((r) => r.i + ':' + (r.ms ?? Math.round(r.gapM ?? 0))).join(',') : '';
      if (key === shownStandings) return;
      shownStandings = key;
      standings.hidden = !rows;
      if (!rows) return;
      standings.replaceChildren(...rows.map((r) => {
        const dot = el('i'); dot.style.background = slotColour(r.i);
        return el('li', { className: r.me ? 'me' : '' }, el('b', { textContent: String(r.place) }), dot, el('span', { textContent: r.name }),
          el('small', { textContent: r.ms !== null ? raceTime(r.ms) : r.place === 1 ? '' : '+' + distanceText(r.gapM ?? 0) }));
      }));
    },
    /** The result card: { id, courseName, rows: [{ i, name, place, ms }], me } or null. It closes by itself with the room's result. */
    result(r) {
      const key = r ? r.id : null;
      if (key === shownResult) return;
      shownResult = key;
      result.hidden = !r;
      if (!r) return;
      resultCourse = r.course;
      nextBtn.textContent = 'Next: ' + (nextCourse()?.name ?? '');
      const own = r.rows.find((row) => row.i === r.me);
      resultTitle.textContent = 'RESULT · ' + r.courseName.toUpperCase();
      resultText.textContent = own ? (own.ms !== null ? 'You finished ' + ordinal(own.place) + (r.rows.length > 1 ? ' of ' + r.rows.length : '') + ' in ' + raceTime(own.ms) + '.' : 'You did not finish.') : 'The race is over.';
      resultList.replaceChildren(...r.rows.map((row) => el('li', { className: row.i === r.me ? 'me' : '' }, el('span', { textContent: ordinal(row.place) }), el('span', { textContent: row.name }),
        el('span', { textContent: row.ms !== null ? raceTime(row.ms) : 'out' }))));
    },
    /** The drivers online (online-store.mjs driversOnline: [{ id, name, pid }]); the panel lists those outside the room. */
    setOnline(list) { online = list; showOnline(); },
    /** A note at the edge of the screen. passing: not worth showing later (quiet.mjs). */
    toast(text, options) {
      notes.add(text, options);
      if (!notes.flush()) waiting ??= setInterval(() => { if (notes.flush()) { clearInterval(waiting); waiting = null; } }, 1000);
    },
    info: () => ({ open: !panel.hidden, note: note.textContent, offer: offer.hidden ? null : offerText.textContent, count: count.hidden ? null : count.textContent, status: status.hidden ? null : status.textContent,
      standings: standings.hidden ? null : [...standings.children].map((li) => li.textContent), result: result.hidden ? null : [...resultList.children].map((li) => li.textContent), button: openBtn.textContent, tag: tagView.info(),
      drivers: [...players.children].map((li) => li.querySelector('span')?.textContent ?? ''), hidden: hiddenDrivers().map((d) => d.name),
      online: onlineBox.hidden ? [] : [...onlineItems.children].map((li) => li.querySelector('span')?.textContent ?? '') }),
  };
  return api;
}
