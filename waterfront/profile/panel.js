// The start-menu panel: the driver name, rename, the fastest times (other players' names can be
// hidden or reported there), optional update email with an unticked consent box, and "Delete my
// online data". It sits inside the start menu (#intro .start-panel).
import { whenAsked } from '../menu-starts/asked.mjs';
import { CONSENT_TEXTS, CURRENT_CONSENT } from './consent.mjs';
import { formatTime } from './watch.mjs';
import { deleteOnlineData, deleteSummary } from '../online-safety/accounts.mjs';
import { askInline, askReason, askRules } from '../online-safety/ask.js';
import { HIDDEN_NAME, hideDriver, isHidden, onHiddenChange, showDriver } from '../online-safety/hidden.mjs';
import { RULES_PAGE, RULES_TEXTS, RULES_VERSION, agreeToRules, needsRules, onRulesAgreed } from '../online-safety/rules.mjs';
import { menuKey } from '../menu-clean/model.mjs';

/** The reasons a player can give for reporting a name on the list (server/leaderboard/app.mjs REPORT_WHY). */
export const REPORT_REASONS = Object.freeze([{ why: 'name', label: 'Offensive name' }, { why: 'cheating', label: 'Cheating' }, { why: 'other', label: 'Other' }]);

const STYLE = `
.board-panel { margin-top: 12px; border-top: 1px solid #9eae9b50; padding-top: 10px; color: #e5e7dc; font-size: 12px; }
.board-panel summary { cursor: pointer; font-size: 13px; font-weight: 600; padding: 4px 0; }
.board-panel summary b { color: var(--gold, #f7c774); }
.board-panel .row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.board-panel input[type=text], .board-panel input[type=email] { flex: 1; min-width: 0; height: 34px; padding: 0 8px; color: #f8f1df;
  background: #233337; border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 13px; }
.board-panel button { min-height: 34px; padding: 0 10px; font-size: 12px; }
.board-panel .consent { display: flex; gap: 8px; align-items: flex-start; margin-top: 8px; line-height: 1.4; color: #d5dddb; }
.board-panel .consent input { margin-top: 3px; }
.board-panel .note { margin: 8px 0 0; color: var(--gold, #f7c774); min-height: 1em; font: 12px/1.4 Menlo, monospace; }
.board-panel .danger { background: transparent; border: none; color: #e9a99b; text-decoration: underline; padding: 0; margin-top: 8px; }
.board-panel select { flex: 1; min-width: 0; height: 34px; padding: 0 6px; color: #f8f1df; background: #233337;
  border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 13px; }
.board-panel ol { margin: 8px 0 0; padding: 0; list-style: none; max-height: 196px; overflow-y: auto; font: 12px/1.7 Menlo, monospace; }
.board-panel li { display: grid; grid-template-columns: 2.4em minmax(0, 1fr) auto auto; gap: 6px; align-items: center; min-height: 28px; }
.board-panel li + li { margin-top: 2px; }
.board-panel [hidden] { display: none; }
.board-panel li.me { color: var(--gold, #f7c774); }
.board-panel li span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.board-panel li.hidden-name span:nth-child(2) { color: #8d9c98; font-style: italic; }
.board-panel li .acts { display: flex; gap: 4px; }
.board-panel li .acts button { min-height: 28px; padding: 0 8px; color: #e5e7dc; background: #1c2b2f; border: 1px solid #d9d9c45c; border-radius: 4px;
  font: 500 11px/1 'Avenir Next', 'Trebuchet MS', sans-serif; }
.board-panel :is(input,button,summary,select):focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * `email` false hides the update-email rows (a board with no mail service). `courses` is
 * [{ id, name }] for the top-times list; with none, the list is left out.
 */
export function createProfilePanel({ client, email: withEmail = true, courses = [], host = document.querySelector('#intro .start-panel') }) {
  if (!host) return null;
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);

  const name = el('b', { textContent: '…' });
  const summary = el('summary', {}, 'Leaderboard · ', name);
  const nameInput = el('input', { type: 'text', maxLength: 20, autocomplete: 'off', spellcheck: false, ariaLabel: 'New driver name', placeholder: 'New driver name' });
  const renameBtn = el('button', { type: 'button', className: 'quiet', textContent: 'Rename' });
  const emailInput = el('input', { type: 'email', maxLength: 254, autocomplete: 'email', ariaLabel: 'Email for updates (optional)', placeholder: 'Email for updates (optional)' });
  const consentBox = el('input', { type: 'checkbox', checked: false, id: 'board-consent' });
  const consentLabel = el('label', { className: 'consent', htmlFor: 'board-consent' }, consentBox, el('span', { textContent: CONSENT_TEXTS[CURRENT_CONSENT] }));
  const emailBtn = el('button', { type: 'button', className: 'quiet', textContent: 'Get updates', disabled: true });
  const removeEmailBtn = el('button', { type: 'button', className: 'danger', textContent: 'Remove my email', hidden: true });
  // ("Delete my online data": the leaderboard player and the multiplayer account; online-safety/accounts.mjs)
  const deleteBtn = el('button', { type: 'button', className: 'danger', textContent: 'Delete my online data' });
  const deleteAsk = el('div', {}); // (its question, under the buttons)
  const joinBtn = el('button', { type: 'button', className: 'quiet', textContent: 'Join the leaderboard', hidden: true });
  const rulesAsk = el('div', {}); // (inside the apps: the rules for online play, asked under the buttons before the first player)
  const note = el('p', { className: 'note', role: 'status' });
  const courseSelect = el('select', { ariaLabel: 'Race course' }, ...courses.map((c) => el('option', { value: c.id, textContent: c.name })));
  const topList = el('ol', { ariaLabel: 'Fastest times' });
  const listAsk = el('div', {}); // (why a name is reported, asked under the list)
  const emailRow = el('div', { className: 'row' }, emailInput, emailBtn);
  emailRow.hidden = consentLabel.hidden = !withEmail;
  const panel = el('details', { className: 'board-panel' }, summary,
    ...(courses.length ? [el('div', { className: 'row' }, courseSelect), topList, listAsk] : []),
    el('div', { className: 'row' }, nameInput, renameBtn),
    emailRow, consentLabel,
    el('div', { className: 'row' }, removeEmailBtn, deleteBtn, joinBtn), rulesAsk, deleteAsk, note);
  // (typing in the panel never reaches the game's key handlers; the arrows and Escape go on to the start menu, which walks through it)
  for (const type of ['keydown', 'keyup']) panel.addEventListener(type, (e) => { if (!menuKey(e)) e.stopPropagation(); });
  host.append(panel);

  const say = (text) => { note.textContent = text; };
  const online = () => client.online !== false;
  let retryDelete = false; // (the last delete left an account on a server: the button stays, so "try again" works here)
  function show(profile, offline, off = false) {
    name.textContent = off ? 'not joined' : profile?.name ?? 'fastest times';
    const email = withEmail ? profile?.email : null;
    removeEmailBtn.hidden = !email;
    joinBtn.hidden = !off;
    deleteBtn.hidden = off && !retryDelete;
    for (const n of [renameBtn, nameInput, emailInput, consentBox]) n.disabled = Boolean(offline || off);
    syncEmailButton();
    if (off) say('You are not on the leaderboard. Times are saved on this device only.');
    else if (offline) say('Board offline. Times are saved on this device.');
    else if (email?.status === 'pending') say(`Check ${email.address} to confirm update emails.`);
    else if (email?.status === 'confirmed') say(`Update emails go to ${email.address}.`);
    else say('');
  }
  function syncEmailButton() { emailBtn.disabled = !online() || client.off || !consentBox.checked || !emailInput.value.trim(); }
  consentBox.addEventListener('change', syncEmailButton);
  emailInput.addEventListener('input', syncEmailButton);

  const line = (...cells) => el('li', {}, ...cells.map((textContent) => el('span', { textContent })));
  let drawn = null; // (the list drawn last, { id, r }: a name hidden or shown again redraws it without asking the board)
  /** The fastest times of the chosen course. */
  async function showTop() {
    if (!courses.length) return;
    const id = courseSelect.value;
    const r = await client.top(id);
    // (the player chose another course while this one loaded, or closed the panel: opening it again loads the list afresh)
    if (id !== courseSelect.value || !panel.open) return;
    drawn = { id, r };
    drawTop();
  }
  function drawTop() {
    if (!drawn) return;
    const { id, r } = drawn;
    if (!r.ok) { topList.replaceChildren(line('', r.offline ? 'Board offline.' : 'No list now.', '')); return; }
    if (!r.data.entries.length) { topList.replaceChildren(line('', 'No times yet. Be the first.', '')); return; }
    topList.replaceChildren(...r.data.entries.map((e) => entryRow(e, id)));
  }
  /** One time on the list. The player's own row is marked; another player's has Hide (or Show, once hidden) and Report. */
  function entryRow(e, courseId) {
    const own = e.name === client.name, hidden = !own && isHidden({ name: e.name });
    const li = line('#' + e.rank, hidden ? HIDDEN_NAME : e.name, formatTime(e.ms));
    if (own) { li.className = 'me'; return li; }
    const act = (textContent, title, onclick) => el('button', { type: 'button', textContent, title, onclick });
    const acts = el('span', { className: 'acts' });
    if (hidden) {
      li.className = 'hidden-name';
      acts.append(act('Show', 'Show this name again', () => { showDriver({ name: e.name }); say(e.name + ' is shown again.'); }));
    } else {
      acts.append(act('Hide', 'Stop seeing this name', () => { hideDriver({ name: e.name }); say(e.name + ' is hidden.'); }),
        act('Report', 'Tell us about this name', () => report(e.name, courseId)));
    }
    li.append(acts);
    return li;
  }
  // (the list follows the hidden drivers, whichever panel hid or showed one)
  onHiddenChange(drawTop);
  courseSelect.addEventListener('change', showTop);

  /** Report a name on the list: the reason is asked under the list, and the name is hidden once the board has the report. */
  async function report(reported, courseId) {
    topList.after(listAsk); // (the ghost choice, waterfront/ghost, hangs its row under the list too: the question goes above it)
    const why = await askReason(listAsk, { text: 'Report ' + reported + '. Why?', reasons: REPORT_REASONS });
    if (!why) return;
    say('Sending the report…');
    const r = await client.report(reported, why, courseId);
    if (r.ok) { hideDriver({ name: reported }); say('Thanks. We aim to review every report within one day. You will not see this name again.'); return; }
    say(r.offline ? 'Board offline. Try again later.' : r.message);
    if (r.error === 'unknown_player') void showTop(); // (the name changed since the list loaded)
  }

  let retries = 3; // (the first call can land while the city is still loading: try again a few times)
  let joined = false; // (the player is made when the panel is first opened, not when the page loads)
  async function refresh() {
    const r = await (joined ? client.ensurePlayer() : client.signIn());
    if (r.offline && retries-- > 0) setTimeout(refresh, 10_000);
    show(r.data, r.offline, r.off);
    if (!r.ok && !r.offline && !r.off) say(r.message ?? 'The leaderboard did not answer. Times are saved on this device.');
    // (the list loads with the profile, so a retry after a slow start fills it too)
    if (panel.open) showTop();
    return r;
  }

  renameBtn.onclick = async () => {
    const r = await client.rename(nameInput.value.trim());
    if (r.ok) { nameInput.value = ''; show(r.data); say('Name saved.'); void showTop(); } else say(r.offline ? 'Board offline. Try again later.' : r.message);
  };
  emailBtn.onclick = async () => {
    if (!consentBox.checked) return;
    const r = await client.setEmail(emailInput.value.trim(), CURRENT_CONSENT, CONSENT_TEXTS[CURRENT_CONSENT]);
    if (r.ok) { emailInput.value = ''; consentBox.checked = false; show(r.data); } else say(r.offline ? 'Board offline. Try again later.' : r.message);
  };
  removeEmailBtn.onclick = async () => {
    const r = await client.removeEmail();
    if (r.ok) { await refresh(); say('Email removed.'); } else say(r.offline ? 'Board offline. Try again later.' : r.message);
  };
  // (asked in the panel, never with window.confirm: the apps' web view answers that with "no")
  deleteBtn.onclick = async () => {
    const yes = await askInline(deleteAsk, { text: 'Delete your online data from the game servers: your leaderboard name, times, ghosts and email, and your multiplayer account? This cannot be undone.', yes: 'Delete my data' });
    if (!yes) return;
    deleteBtn.disabled = true;
    say('Deleting…');
    try {
      const r = await deleteOnlineData();
      retryDelete = !r.ok;
      await refresh();
      say(deleteSummary(r));
    } finally { deleteBtn.disabled = false; }
  };
  joinBtn.onclick = async () => {
    // (inside the apps the player agrees to the rules for online play first: online-safety/rules.mjs)
    if (needsRules()) {
      if (!(await askRules(rulesAsk, { text: RULES_TEXTS[RULES_VERSION], page: RULES_PAGE }))) return;
      client.join();
      agreeToRules();
    } else client.join();
    retryDelete = false;
    await refresh();
  };
  // (the player agreed in the Multiplayer panel: this panel shows the player, made once the panel was opened)
  onRulesAgreed(() => { refresh().catch((error) => console.warn('leaderboard:', error)); });

  panel.addEventListener('toggle', () => {
    if (!panel.open) return;
    joined = true;
    refresh();
  });

  whenAsked(refresh); // (not for somebody who only looks at the first page, which may have begun the game)
  return { element: panel, refresh, showTop };
}
