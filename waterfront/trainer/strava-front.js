// "Connect your Strava" on the start menu's first page, under "Connect your trainer" (owner, 2026-12-30: "on the
// homepage on the first place of the menu. It should be connect your Strava"). It works before the game has loaded:
// it signs in through the same Strava code the game uses (strava.mjs, the same local storage), so the game finds the
// connection when it starts. Where no Strava app is known yet (typed in once, or set on the Strava Worker), the press
// opens the one-time setup (strava-setup.mjs) in place of a dead end. Once the app is known, connecting is one press.
import { createStrava, KEY, AUTH_KEY } from './strava.mjs';
import { setupMarkup, setupCss, wireSetup } from './strava-setup.mjs';

const CSS = `
#intro .trainer-front .strava-front-status { margin: 0; color: #e6ecea; font-size: 13px; text-shadow: 0 1px 3px #000; }
#intro .trainer-front .strava-front-status:empty { display: none; }
#intro .trainer-front .strava-setup { max-height: 46vh; overflow: auto; }
${setupCss('#intro .trainer-front')}
`;

const ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V4M7 9l5-5 5 5M5 14v5h14v-5"/></svg>';

/** Puts the Strava button at the end of the start menu's trainer row. */
export function attachStravaFront({ row, doc = globalThis.document, win = globalThis, strava } = {}) {
  if (!row || doc.getElementById('strava-front-connect')) return null;
  let storage;
  try { storage = win.localStorage; storage.getItem(KEY); } catch { return null; }
  strava ??= createStrava();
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
  strava.askApp();

  // (true once a late Worker answer came after the press: the next press opens the sign-in in its own window)
  let late = false;
  function refresh() {
    const v = strava.view();
    label.textContent = v.connected ? (v.athlete ? 'Strava: ' + v.athlete : 'Strava connected') : late ? 'Open Strava sign-in' : 'Connect your Strava';
    if (v.message && !v.connected) say(v.message);
    if (v.connected) { panel.hidden = true; if (!status.textContent || status.textContent.startsWith('Sign in')) say('Your trainer rides go to Strava by themselves.'); }
  }

  async function signIn() {
    // (opened on the press itself, so no pop-up blocker stops it; the address follows)
    const w = win.open?.('', 'fogcity-strava', 'width=560,height=780');
    const url = await strava.authorizeUrl(win.location.href);
    if (!url) { w?.close(); return false; }
    if (!w) { say('The browser blocked Strava’s window. Allow pop-ups for this site, then press again.'); return true; }
    say('Sign in to Strava in the new window and press Authorize.');
    w.location.href = url;
    return true;
  }
  function openSetup() {
    panel.hidden = false;
    say('');
    setup.focus();
  }

  button.addEventListener('click', async () => {
    if (strava.view().connected) { say('Strava is connected. Disconnect it in Menu → Trainer → Strava.'); return; }
    const known = strava.knownApp();
    if (known === false) { openSetup(); return; }
    if (known === true) { late = false; if (!(await signIn())) openSetup(); refresh(); return; }
    // (the Worker has not answered yet: no window until it has. The press is then too old for a window, and the
    // start menu's tab must never leave (a race may have started meanwhile): a second press opens it)
    say('Checking Strava…');
    await strava.askApp();
    if (!strava.knownApp()) { openSetup(); return; }
    late = true;
    refresh();
    say('Strava is ready. Press “Open Strava sign-in”.');
    button.focus?.({ preventScroll: true });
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
  // (attribute reads only, no layout; it stops for good once the drive starts and the menu goes)
  const intro = box.closest('#intro');
  const timer = setInterval(() => {
    if (intro?.hidden) { clearInterval(timer); return; }
    if (!panel.hidden || !strava.view().connected) refresh();
  }, 1000);
  timer?.unref?.();
  refresh();
  return { box, refresh };
}
