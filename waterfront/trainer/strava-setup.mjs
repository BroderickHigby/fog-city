// The one-time Strava setup, shown where "Connect Strava" cannot work yet (owner, 2026-12-30, after pressing Connect:
// "I can't connect my Strava ... It says Strava's not set up yet ... needs to be fixed"). Strava lets a game sign a
// rider in only through an app made in a Strava account (strava.com/settings/api), and only that account's owner can
// make it. So in place of a dead end the game says what to do there, with the exact values, and takes the app's
// Client ID and Secret right here. Used by the start menu (strava-front.js) and Menu → Trainer → Strava (menu.js).

export const STRAVA_API_PAGE = 'https://www.strava.com/settings/api';

/** What Strava's "My API Application" form asks for, in its order. */
export const STRAVA_APP = [
  ['Application Name', 'Fog City'],
  ['Category', 'Virtual Ride'],
  ['Website', 'https://fogcity.fun'],
  ['Authorization Callback Domain', 'fogcity.fun'],
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The setup's markup; `p` prefixes every id so it can appear in two places. */
export function setupMarkup(p) {
  const rows = STRAVA_APP.map(([k, v]) => `<li><span>${esc(k)}:</span> <b>${esc(v)}</b></li>`).join('');
  return `<div class="strava-setup" id="${p}-setup">
    <p class="ss-lead">Strava needs a free app in your own Strava account first. It takes two minutes, once.</p>
    <ol class="ss-steps">
      <li><a class="ss-open" id="${p}-open" href="${STRAVA_API_PAGE}" target="_blank" rel="noopener noreferrer">Open Strava's API page</a>, signed in as you.</li>
      <li>Create an app with:<ul class="ss-values">${rows}</ul>Tick Strava's agreement, and upload any picture if it asks for an icon.</li>
      <li>Paste its Client ID and Client Secret (press Show on Strava's page) here:</li>
    </ol>
    <label class="ss-field"><span>Client ID</span><input id="${p}-id" inputmode="numeric" autocomplete="off" spellcheck="false"></label>
    <label class="ss-field"><span>Client Secret</span><input id="${p}-secret" type="password" autocomplete="off" spellcheck="false"></label>
    <button type="button" class="ss-save" id="${p}-save">Save and connect Strava</button>
    <p class="ss-note" id="${p}-note" role="status" aria-live="polite">Kept in this browser only. Do this once on each computer.</p>
  </div>`;
}

/** Checks what was pasted: the Client ID is a number, the secret 40 hex characters. */
export function readApp(id, secret) {
  const i = String(id ?? '').trim(), s = String(secret ?? '').trim();
  if (!/^\d{1,12}$/.test(i)) return { error: 'The Client ID is the number at the top of Strava\'s API page.' };
  if (!/^[0-9a-f]{40}$/i.test(s)) return { error: 'The Client Secret is 40 letters and numbers: press Show beside it on Strava\'s page and copy all of it.' };
  return { id: i, secret: s };
}

/**
 * Wires the setup in `root`. `save(id, secret)` stores the app and starts the sign-in; it runs inside the click, so the
 * sign-in window may open. Typing never reaches the game's keys or the menu's Enter-to-start (Escape still does).
 */
export function wireSetup(root, p, { save }) {
  const $ = (s) => root.querySelector('#' + p + '-' + s);
  const id = $('id'), secret = $('secret'), note = $('note');
  for (const input of [id, secret]) {
    for (const type of ['keydown', 'keyup', 'keypress']) input.addEventListener(type, (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  }
  $('save').addEventListener('click', () => {
    const got = readApp(id.value, secret.value);
    if (got.error) { note.textContent = got.error; note.classList.add('bad'); return; }
    note.classList.remove('bad');
    secret.value = '';
    save(got.id, got.secret);
  });
  return { focus: () => $('open').focus({ preventScroll: true }), say: (t) => { note.textContent = t; } };
}
