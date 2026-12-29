// The microphone button at the top right: say what you want in the game, and it becomes a GitHub issue
// (server/player-requests, docs/player-requests.md). This file is only the buttons; the panel, the recording and
// everything that talks to the server load on the first press (panel.js).
// Hook (waterfront/main.js, one call): attachVoiceRequests({ get, hush, letGo, closeMenu }).
import { inApp } from '../online-safety/accounts.mjs';
import { requestServer } from './setup.mjs';

const LABEL = 'Say what you want in the game';
const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
// The guided first race and a race on a touch screen keep a clean screen (sticky/loop-hud.mjs); so does a fare there.
// The line in the Menu is always there. On a narrow upright phone the top row is full: the button stands under it.
const CSS = `
#ask-open, #ask-intro { display: inline-grid; place-items: center; min-width: 38px; padding-inline: 9px; }
#ask-intro { position: fixed; z-index: 6; top: max(22px, env(safe-area-inset-top)); right: max(22px, env(safe-area-inset-right)); width: 44px; height: 44px; padding: 0;
  color: #f7efde; background: var(--panel, #0f1a1dde); border: 1px solid #d9d9c45c; border-radius: 6px; cursor: pointer; }
#ask-intro:hover, #ask-open:hover { border-color: var(--gold, #f7c774); }
:is(#ask-open, #ask-intro):focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
#ask-intro[aria-expanded="true"] { border-color: var(--gold, #f7c774); color: var(--gold, #f7c774); }
/* (on the start grid "Options" has the corner: style.css #intro.grid-start --right. The button stands under it.) */
body:has(#intro.grid-start:not(.grid-options)) #ask-intro { top: calc(max(5vh, env(safe-area-inset-top)) + 54px); right: max(clamp(20px, 3.6vw, 64px), env(safe-area-inset-right)); }
body:has(#intro.grid-start.choosing:not(.grid-options)) #ask-intro { right: max(clamp(24px, 6vw, 108px), env(safe-area-inset-right)); }
@media (max-height: 520px) { body:has(#intro.grid-start.choosing:not(.grid-options)) #ask-intro { right: max(22px, env(safe-area-inset-right)); } }
body.playing #ask-intro, body:has(#intro[hidden]) #ask-intro, html.loading-photo #ask-intro, body.loop-hud #ask-open { display: none; }
@media (pointer: coarse) {
  body.drive-hud #ask-open, body:has(#race-status:not([hidden])) #ask-open { display: none; }
}
@media (max-width: 999px) { body:has(#race-status:not([hidden])) #ask-open { display: none; } } /* (the race line needs the room: style.css) */
@media (pointer: coarse) and (max-width: 560px) {
  #hud nav #ask-open { position: absolute; top: 53px; right: 0; background: var(--glass); }
  body:not(.loop-hud, .drive-hud):not(:has(#race-status:not([hidden]))) #hud:has(#ask-open) :is(#hud-messages, #trip-meter) { right: calc(var(--pad-right) + 50px); }
}`;

export function attachVoiceRequests(game) {
  const server = requestServer({
    search: location.search, location, app: inApp(),
    meta: document.querySelector('meta[name="fog-city-requests"]')?.getAttribute('content'),
  });
  if (!server) return null;
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const button = (id) => {
    const b = Object.assign(document.createElement('button'), { id, type: 'button', title: LABEL, innerHTML: ICON });
    b.setAttribute('aria-label', LABEL);
    b.setAttribute('aria-expanded', 'false');
    return b;
  };
  const drive = button('ask-open'), intro = button('ask-intro');
  const line = Object.assign(document.createElement('button'), { id: 'ask-menu', type: 'button', textContent: LABEL });
  document.getElementById('menu')?.before(drive);
  document.getElementById('intro')?.after(intro);
  document.getElementById('opt-explore')?.closest('.opt-group')?.append(line);

  let panel = null, loading = false;
  async function toggle(event) {
    if (panel?.isOpen()) { panel.close(); return; }
    if (loading) return;
    loading = true;
    const from = event.currentTarget;
    try {
      panel ??= (await import('./panel.js')).createPanel({ server, game, buttons: [drive, intro] });
      game.closeMenu();
      panel.open(from === line ? drive : from);
    } catch (error) { console.warn('[voice requests]', error); } finally { loading = false; }
  }
  for (const b of [drive, intro, line]) b.addEventListener('click', toggle);
  // (one card at the top right at a time: the Menu, also from a controller, and the Multiplayer panel close this one)
  const options = document.getElementById('options');
  if (options) new MutationObserver(() => { if (!options.hidden) panel?.close(false); }).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('#mp-open, #mp-intro, #drive, #sticky-intro-race')) panel?.close(false); });
  return { server };
}
