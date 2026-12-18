// The start-menu panel: the driver name, rename, optional update email with an unticked consent
// box, and "Delete my data". It sits inside the start menu (#intro .start-panel).
import { CONSENT_TEXTS, CURRENT_CONSENT } from './consent.mjs';
import { formatTime } from './watch.mjs';

const STYLE = `
.board-panel { margin-top: 12px; border-top: 1px solid #9eae9b50; padding-top: 10px; color: #e5e7dc; font-size: 12px; }
.board-panel summary { cursor: pointer; font-size: 13px; font-weight: 600; padding: 4px 0; }
.board-panel summary b { color: var(--gold, #f7c774); }
.board-panel .row { display: flex; gap: 6px; margin-top: 8px; }
.board-panel input[type=text], .board-panel input[type=email] { flex: 1; min-width: 0; height: 34px; padding: 0 8px; color: #f8f1df;
  background: #233337; border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 13px; }
.board-panel button { min-height: 34px; padding: 0 10px; font-size: 12px; }
.board-panel .consent { display: flex; gap: 8px; align-items: flex-start; margin-top: 8px; line-height: 1.4; color: #d5dddb; }
.board-panel .consent input { margin-top: 3px; }
.board-panel .note { margin: 8px 0 0; color: var(--gold, #f7c774); min-height: 1em; font: 12px/1.4 Menlo, monospace; }
.board-panel .danger { background: transparent; border: none; color: #e9a99b; text-decoration: underline; padding: 0; margin-top: 8px; }
.board-panel select { flex: 1; min-width: 0; height: 34px; padding: 0 6px; color: #f8f1df; background: #233337;
  border: 1px solid #85928c77; border-radius: 4px; font: inherit; font-size: 13px; }
.board-panel ol { margin: 8px 0 0; padding: 0; list-style: none; max-height: 168px; overflow-y: auto; font: 12px/1.7 Menlo, monospace; }
.board-panel li { display: grid; grid-template-columns: 2.4em 1fr auto; gap: 8px; }
.board-panel [hidden] { display: none; }
.board-panel li.me { color: var(--gold, #f7c774); }
.board-panel li span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
export function createProfilePanel({ client, email: withEmail = true, courses = [], host = document.querySelector('#intro .start-panel'), confirm = (m) => window.confirm(m) }) {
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
  const deleteBtn = el('button', { type: 'button', className: 'danger', textContent: 'Delete my data' });
  const joinBtn = el('button', { type: 'button', className: 'quiet', textContent: 'Join the leaderboard', hidden: true });
  const note = el('p', { className: 'note', role: 'status' });
  const courseSelect = el('select', { ariaLabel: 'Race course' }, ...courses.map((c) => el('option', { value: c.id, textContent: c.name })));
  const topList = el('ol', { ariaLabel: 'Fastest times' });
  const emailRow = el('div', { className: 'row' }, emailInput, emailBtn);
  emailRow.hidden = consentLabel.hidden = !withEmail;
  const panel = el('details', { className: 'board-panel' }, summary,
    ...(courses.length ? [el('div', { className: 'row' }, courseSelect), topList] : []),
    el('div', { className: 'row' }, nameInput, renameBtn),
    emailRow, consentLabel,
    el('div', { className: 'row' }, removeEmailBtn, deleteBtn, joinBtn), note);
  // (typing in the panel never reaches the game's key handlers)
  for (const type of ['keydown', 'keyup']) panel.addEventListener(type, (e) => e.stopPropagation());
  host.append(panel);

  const say = (text) => { note.textContent = text; };
  const online = () => client.online !== false;
  function show(profile, offline, off = false) {
    name.textContent = off ? 'not joined' : profile?.name ?? 'fastest times';
    const email = withEmail ? profile?.email : null;
    removeEmailBtn.hidden = !email;
    joinBtn.hidden = !off;
    deleteBtn.hidden = off;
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

  /** The fastest times of the chosen course. The player's own row is marked. */
  async function showTop() {
    if (!courses.length) return;
    const id = courseSelect.value;
    const r = await client.top(id);
    if (id !== courseSelect.value) return; // (the player chose another course while this one loaded)
    const line = (...cells) => el('li', {}, ...cells.map((textContent) => el('span', { textContent })));
    if (!r.ok) { topList.replaceChildren(line('', r.offline ? 'Board offline.' : 'No list now.', '')); return; }
    if (!r.data.entries.length) { topList.replaceChildren(line('', 'No times yet. Be the first.', '')); return; }
    topList.replaceChildren(...r.data.entries.map((e) => {
      const li = line('#' + e.rank, e.name, formatTime(e.ms));
      if (e.name === client.name) li.className = 'me';
      return li;
    }));
  }
  courseSelect.addEventListener('change', showTop);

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
  deleteBtn.onclick = async () => {
    if (!confirm('Delete your driver name, race times and email from the leaderboard? This cannot be undone.')) return;
    const r = await client.deleteData();
    if (!r.ok) { say(r.offline ? 'Board offline. Nothing was deleted. Try again later.' : r.message); return; }
    await refresh();
    say('Your data is deleted. Times now stay on this device only.');
  };
  joinBtn.onclick = async () => { client.join(); await refresh(); };

  panel.addEventListener('toggle', () => {
    if (!panel.open) return;
    joined = true;
    refresh();
  });

  refresh();
  return { element: panel, refresh, showTop };
}
