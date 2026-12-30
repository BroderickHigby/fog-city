// The start screen's trainer row (owner, 2026-12-29: the start menu "should also have like connect your trainer and ask
// them what their desired wattage is if they connect their trainer, or what their FTP is"). Under Start race: one
// "Connect your trainer" button, and once a trainer is chosen, one question: the rider's FTP (ftp.mjs).
//
// It works before the game has loaded (the city loads behind the menu, ../menu-starts/online.js): Chrome opens its
// Bluetooth chooser only inside the press, so the press cannot wait for the game. Before the game is there this row
// asks the chooser itself and leaves the trainer in globalThis.__fcTrainerChosen; the game's trainer (index.js)
// connects it as soon as it starts, and from then on this row's button calls the game's own connectTrainer()
// (globalThis.__fcTrainer). The game tells this row how the trainer is doing with 'fc-trainer-status' events.
// The heart rate, Zwift and pedal feel buttons (index.js .trainer-start row) stay in the Options view.
// Only where the browser has Bluetooth (Chrome, Edge): Safari's menu stays Start race alone.
import { menuKey } from '../menu-clean/model.mjs';
import { bluetoothMissing, TRAINER_REQUEST } from './bluetooth.mjs';
import { focusAfterConnect } from './start.mjs';
import { FTP, readFtp, withFtp, asksFtp, startingFtp } from './ftp.mjs';
import { attachStravaFront } from './strava-front.js';

const STORE_KEY = 'fogcity.trainer.v1'; // (index.js keeps the trainer's settings under the same key)

const CSS = `
#intro .trainer-front { display: grid; gap: 8px; }
#intro.grid-options .trainer-front, #intro:not(.grid-start) .trainer-front { display: none; }
#intro .trainer-front .tf-connect { display: flex; justify-content: center; align-items: center; gap: 10px; min-height: 50px; padding: 8px 12px;
  background: #0c1b24e0; color: var(--ink, #f8f1df); border: 1px solid #faf3e650; border-radius: 6px; font: inherit; font-weight: 700; font-size: 15px; cursor: pointer; }
#intro .trainer-front .tf-connect:hover, #intro .trainer-front .tf-connect:focus-visible { background: #203844; border-color: var(--gold, #f7c774); }
#intro .trainer-front .tf-connect svg { width: 22px; height: 22px; fill: none; stroke: var(--gold, #f7c774); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
#intro .trainer-front .tf-status { margin: 0; min-height: 0; color: #e6ecea; font-size: 13px; text-shadow: 0 1px 3px #000; }
#intro .trainer-front .tf-status:empty { display: none; }
#intro .trainer-front .trainer-live-watts { color: var(--gold, #f7c774); font-size: 15px; text-shadow: 0 1px 3px #000; }
#intro .trainer-front .trainer-live-watts:empty { display: none; }
#intro .trainer-front form { display: grid; gap: 6px; padding: 10px 12px; background: #0c1b24ee; border: 1px solid var(--gold, #f7c774); border-radius: 6px; }
#intro .trainer-front form[hidden] { display: none; }
#intro .trainer-front form label { display: grid; gap: 2px; color: #f8f1df; font-size: 14px; font-weight: 700; }
#intro .trainer-front form label small { color: #d5dddb; font: 500 12px/1.4 'Avenir Next', sans-serif; }
#intro .trainer-front .tf-row { display: flex; gap: 6px; align-items: center; }
#intro .trainer-front input { width: 6.5em; height: 42px; padding: 0 10px; color: #f8f1df; background: #233337; border: 1px solid #85928c99; border-radius: 4px;
  font: inherit; font-size: 18px; font-weight: 700; }
#intro .trainer-front .tf-row span { color: #d5dddb; font-weight: 700; }
#intro .trainer-front .tf-row button { height: 42px; padding: 0 14px; border-radius: 4px; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
#intro .trainer-front .tf-save { color: #16272b; background: var(--gold, #f7c774); border: 1px solid #ffe2a8; }
#intro .trainer-front .tf-skip { color: #f8f1df; background: transparent; border: 1px solid #78898588; }
#intro .trainer-front .tf-note { margin: 0; color: #d5dddb; font-size: 12px; }
#intro .trainer-front .tf-note.bad { color: var(--gold, #f7c774); }
`;

const ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h5l3 8M10 8l2 8h6M9 5h3"/></svg>';

function kept() { try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') ?? {}; } catch { return {}; } }
function keep(state) { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch { return false; } }

/**
 * Puts the row after `after` (the start menu's Start race box). Returns null where the browser has no Bluetooth.
 * `win`: the window (events, the hand-over to the game).
 */
export function attachTrainerFront({ after, doc = globalThis.document, nav = globalThis.navigator, win = globalThis } = {}) {
  if (!after || bluetoothMissing(nav) || doc.querySelector('.trainer-front')) return null;
  doc.head.append(Object.assign(doc.createElement('style'), { id: 'trainer-front-css', textContent: CSS }));
  const row = doc.createElement('div');
  row.className = 'trainer-front';
  row.innerHTML = `<button type="button" class="tf-connect" id="trainer-front-connect">${ICON}<span>Connect your trainer</span></button>
    <p class="tf-status" id="trainer-front-status" role="status" aria-live="polite"></p>
    <b class="trainer-live-watts"></b>
    <form class="tf-ftp" id="trainer-front-ftp" hidden>
      <label for="trainer-front-watts">Your FTP<small>The watts you can hold hard for an hour. Your speed follows your effort against it.</small></label>
      <div class="tf-row"><input id="trainer-front-watts" inputmode="numeric" autocomplete="off" aria-describedby="trainer-front-note"><span>W</span>
        <button type="submit" class="tf-save">Save</button><button type="button" class="tf-skip">Skip</button></div>
      <p class="tf-note" id="trainer-front-note">Not sure? ${FTP.guess} W is a fair start. You can change it in Menu → Trainer.</p>
    </form>`;
  after.after(row);
  const button = row.querySelector('.tf-connect'), label = button.querySelector('span');
  const status = row.querySelector('.tf-status'), form = row.querySelector('form');
  const input = form.querySelector('input'), note = form.querySelector('.tf-note');
  // (typing a number never reaches the game's keys or the menu's Enter-to-start; Escape and the arrows up and down still do: menu-clean)
  for (const type of ['keydown', 'keyup', 'keypress']) input.addEventListener(type, (e) => { if (!menuKey(e)) e.stopPropagation(); });

  let chosenName = '', skipped = false, connectedNow = false;
  function askFtp() {
    if (skipped || !asksFtp(kept())) { form.hidden = true; return; }
    if (form.hidden) { input.value = String(startingFtp(kept())); form.hidden = false; }
  }
  function say(text) { status.textContent = text; }
  // (after the question, Enter or A goes to Start race again, not to this row's button)
  // (once early-race is gone, the menu's own first button has its place)
  const startButton = () => doc.getElementById('early-race') ?? doc.querySelector('#intro .mc-front .mc-go') ?? button;
  const backToStart = () => startButton().focus({ preventScroll: true });
  // (a trainer is chosen: on to the FTP question's Save, or to Start race. Left on this row's button, A asked for a trainer
  // again; in the number box A does nothing)
  const moveOn = () => focusAfterConnect({ active: doc.activeElement, button, body: doc.body, next: form.hidden ? startButton() : form.querySelector('.tf-save') })?.focus({ preventScroll: true });

  async function connect() {
    // the game is there: its own connect (its failures show in its words, here and in Options)
    const game = win.__fcTrainer;
    const NONE = 'No trainer chosen. Pedal to wake it, close Zwift or the Wahoo app, then try again.';
    say('Choose your trainer in the Bluetooth list…');
    if (game?.connect) {
      await game.connect();
      // (the game's own row is hidden on the front: what it said comes here by 'fc-trainer-status'; a cancelled chooser
      //  may say nothing at all, so this row says it)
      if (status.textContent.startsWith('Choose')) say(NONE);
      if (connectedNow) moveOn();
      return;
    }
    let device;
    try { device = await nav.bluetooth.requestDevice(TRAINER_REQUEST); }
    catch (e) {
      say(e?.name === 'NotFoundError' ? NONE : String(e?.message ?? e));
      return;
    }
    // (the game may have started while the chooser was open: it takes the trainer now)
    if (win.__fcTrainer?.adopt) win.__fcTrainer.adopt(device);
    else { win.__fcTrainerChosen = device; win.dispatchEvent?.(new CustomEvent('fc-trainer-chosen')); }
    chosenName = device.name || 'Trainer';
    label.textContent = 'Trainer: ' + chosenName;
    say('Connects as the city finishes loading. Pedal to start.');
    askFtp();
    moveOn();
  }
  button.addEventListener('click', () => { connect(); });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const got = readFtp(input.value);
    if (got.error) { note.textContent = got.error; note.classList.add('bad'); input.focus(); return; }
    keep(withFtp(kept(), got.watts));
    win.dispatchEvent?.(new CustomEvent('fc-trainer-ftp', { detail: { watts: got.watts } }));
    form.hidden = true;
    say(`FTP ${got.watts} W saved. Pedal to start.`);
    backToStart();
  });
  form.querySelector('.tf-skip').addEventListener('click', () => { skipped = true; form.hidden = true; backToStart(); });

  // the game's trainer says how it is doing (index.js showStart)
  win.addEventListener?.('fc-trainer-status', (e) => {
    const { connected = false, name = '', text = '' } = e.detail ?? {};
    connectedNow = connected;
    if (connected) { chosenName = name || chosenName || 'Trainer'; label.textContent = 'Trainer: ' + chosenName; askFtp(); }
    else if (!chosenName) label.textContent = 'Connect your trainer';
    if (text) say(text);
  });
  // (owner, 2026-12-30: "Connect your Strava" on the menu's first page, under the trainer)
  attachStravaFront({ row, doc, win });
  return { row, connect };
}
