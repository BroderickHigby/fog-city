// "Connect your Strava" on the start menu's first page, under "Connect your trainer" (owner, 2026-12-30: "on the
// homepage on the first place of the menu. It should be connect your Strava"). It works before the game has loaded:
// it signs in through the same Strava code the game uses (strava.mjs, the same local storage), so the game finds the
// connection when it starts. Where no Strava app is known yet (typed in once, or set on the Strava Worker), the press
// opens the one-time setup (strava-setup.mjs) in place of a dead end. Once the app is known, connecting is one press.
import { createStrava, KEY, AUTH_KEY, WORKER } from './strava.mjs';
import { setupMarkup, wireSetup } from './strava-setup.mjs';

const CSS = `
#intro .trainer-front .strava-front-status { margin: 0; color: #e6ecea; font-size: 13px; text-shadow: 0 1px 3px #000; }
#intro .trainer-front .strava-front-status:empty { display: none; }
#intro .trainer-front .strava-setup { display: grid; gap: 6px; max-height: 46vh; overflow: auto; padding: 10px 12px; background: #0c1b24ee; border: 1px solid var(--gold, #f7c774);
  border-radius: 6px; color: #f8f1df; font-size: 13px; line-height: 1.4; }
#intro .trainer-front .strava-setup[hidden] { display: none; }
#intro .trainer-front .strava-setup p, #intro .trainer-front .strava-setup ol { margin: 0; }
#intro .trainer-front .strava-setup ol { padding-left: 1.3em; display: grid; gap: 4px; }
#intro .trainer-front .strava-setup ul { margin: 3px 0; padding-left: 1em; }
#intro .trainer-front .strava-setup b { color: var(--gold, #f7c774); user-select: all; }
#intro .trainer-front .strava-setup a { color: var(--gold, #f7c774); font-weight: 700; }
#intro .trainer-front .strava-setup .ss-field { display: grid; gap: 2px; font-weight: 700; }
#intro .trainer-front .strava-setup input { width: 100%; box-sizing: border-box; height: 38px; padding: 0 10px; color: #f8f1df; background: #233337;
  border: 1px solid #85928c99; border-radius: 4px; font: inherit; font-size: 15px; }
#intro .trainer-front .strava-setup .ss-save { height: 42px; color: #16272b; background: var(--gold, #f7c774); border: 1px solid #ffe2a8;
  border-radius: 4px; font: inherit; font-weight: 700; cursor: pointer; }
#intro .trainer-front .strava-setup .ss-note { color: #d5dddb; font-size: 12px; }
#intro .trainer-front .strava-setup .ss-note.bad { color: var(--gold, #f7c774); }
`;

const ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V4M7 9l5-5 5 5M5 14v5h14v-5"/></svg>';

/** Puts the Strava button at the end of the start menu's trainer row. */
export function attachStravaFront({ row, doc = globalThis.document, win = globalThis, strava, fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  if (!row || doc.getElementById('strava-front-connect')) return null;
  let storage;
  try { storage = win.localStorage; storage.getItem(KEY); } catch { return null; }
  strava ??= createStrava({ fetchImpl });
  doc.head.append(Object.assign(doc.createElement('style'), { id: 'strava-front-css', textContent: CSS }));
  const box = doc.createElement('div');
  box.className = 'strava-front';
  box.style.cssText = 'display:grid;gap:8px';
  box.innerHTML = `<button type="button" class="tf-connect" id="strava-front-connect">${ICON}<span>Connect your Strava</span></button>
    <p class="strava-front-status" id="strava-front-status" role="status" aria-live="polite"></p>
    ${setupMarkup('strava-front')}`;
  row.append(box);
  const button = box.querySelector('#strava-front-connect'), label = button.querySelector('span');
  const status = box.querySelector('#strava-front-status'), panel = box.querySelector('#strava-front-setup');
  panel.hidden = true;
  const say = (t) => { status.textContent = t; };

  // The Worker's own app (set once for every computer), asked for ahead of the press: Strava's window must open
  // inside the click, before any answer could come back.
  let workerId = null;
  fetchImpl(WORKER + '/config').then((r) => (r.ok ? r.json() : {})).then((c) => { workerId = c?.clientId || ''; }, () => { workerId = ''; });
  const known = () => strava.view().hasOwnApp || Boolean(workerId);

  function refresh() {
    const v = strava.view();
    label.textContent = v.connected ? (v.athlete ? 'Strava: ' + v.athlete : 'Strava connected') : 'Connect your Strava';
    if (v.message && !v.connected) say(v.message);
    if (v.connected) { panel.hidden = true; if (!status.textContent || status.textContent.startsWith('Sign in')) say('Your trainer rides go to Strava by themselves.'); }
  }

  async function signIn() {
    // (opened on the press itself, so no pop-up blocker stops it; the address follows)
    const w = win.open?.('', 'fogcity-strava', 'width=560,height=780');
    const url = await strava.authorizeUrl(win.location.href);
    if (!url) { w?.close(); return false; }
    say('Sign in to Strava in the new window and press Authorize.');
    if (w) w.location.href = url;
    else win.location.assign(url);
    return true;
  }
  function openSetup() {
    panel.hidden = false;
    say('');
    setup.focus();
  }

  button.addEventListener('click', async () => {
    if (strava.view().connected) { say('Strava is connected. Disconnect it in Menu → Trainer → Strava.'); return; }
    if (workerId === null || known()) { if (!(await signIn())) openSetup(); return; }
    openSetup();
  });
  const setup = wireSetup(box, 'strava-front', {
    save: (id, secret) => {
      strava.setCredentials(id, secret);
      setup.say('Saved in this browser.');
      signIn();
    },
  });

  // Strava's answer comes back through local storage (strava/index.html). Once the game runs, it takes it (index.js);
  // before that, this row does.
  const take = () => { if (!win.__fcTrainer) strava.completeAuth().then(refresh, refresh); };
  win.addEventListener?.('storage', (e) => { if (e.key === AUTH_KEY && e.newValue) take(); else if (e.key === KEY) refresh(); });
  win.addEventListener?.('message', (e) => { if (e.origin === win.location.origin && e.data?.fogcityStrava) take(); });
  win.addEventListener?.('focus', refresh);
  // (the game's own sign-in writes the same storage in this window, which raises no event: a light look while the
  //  menu shows, one storage read a second)
  const timer = setInterval(() => { if (box.getClientRects().length) refresh(); }, 1000);
  timer?.unref?.();
  refresh();
  return { box, refresh };
}
