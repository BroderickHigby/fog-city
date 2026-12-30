// Keep the first real gesture while the street is being built. Only carry gas
// across the handoff if the key is still physically down, or the player tapped.
// The city loads behind this menu from the start (online.js, owner 2026-12-29: "it should be loading in the
// background while they have the menu going"). Pressed before its first picture, the start waits for it (the loading
// photo shows). After that (finish) the button stays where it is, and a press starts the race: at once in a complete
// city, or behind the loading photo until it is complete.
import { bindRaceClick } from '../touch-driving.mjs';
import { openingHintNow } from '../race/opening-prize.mjs';
import { inLoadingPhoto } from './loading-photo.mjs';

export function earlyRace({ $, play, pause, online }) {
  const intro = $('intro');
  const button = document.createElement('button');
  button.id = 'early-race';
  button.className = 'mc-go';
  button.type = 'button';
  button.setAttribute('aria-keyshortcuts', 'Enter Space W ArrowUp');
  const guide = intro.querySelector('.touch-guide');
  if (guide) guide.textContent = 'Gas is automatic. Steer with the left stick.';
  const hint = document.createElement('p');
  hint.className = 'mc-hint';
  hint.setAttribute('role', 'status');
  const box = document.createElement('div');
  box.className = 'grid-early';
  box.append(hint, button);
  online?.mount(box);
  intro.querySelector('.mc-front').prepend(box);

  const controller = new AbortController();
  const { signal } = controller;
  const held = new Set();
  let pending = null;
  let ready = null; // (the game's start, once the city stands behind the menu and nobody had pressed yet)
  function active() {
    return !document.hidden && !intro.hidden && !intro.classList.contains('grid-options')
      && intro.classList.contains('grid-start') && !$('game-recovery').open;
  }
  function show() {
    hint.textContent = pending ? 'Get ready' : openingHintNow();
    button.textContent = pending ? 'Cancel start' : 'Start race';
    online?.choose(!pending);
    button.classList.toggle('waiting', Boolean(pending));
  }
  function cancel() {
    if (!pending) return;
    pause();
    pending = null;
    held.clear();
    show();
  }
  function arm(tapped) {
    if (!active() || pending) return;
    if (ready) { go(tapped); return; }
    pending = { tapped };
    show();
    play();
  }

  /** A press on the button while the start is on its way. Behind the loading photo nobody sees "Cancel start" on it: that press is haste.
   *  (Safari and Firefox leave the focus on a button that cannot be seen any more.) */
  const again = () => { if (!inLoadingPhoto()) cancel(); };
  bindRaceClick(button, tapped => pending ? again() : arm(tapped));
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.key === 'Meta') held.clear();
    if (!active() || e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || e.isComposing) return;
    const key = e.key.toLowerCase();
    if (pending && key === 'escape') { cancel(); return; }
    if (![document.body, $('world'), button].includes(e.target)) return;
    const gas = key === 'w' || key === 'arrowup';
    if (!gas && key !== ' ' && key !== 'enter') return;
    e.preventDefault();
    e.stopPropagation(); // ArrowUp normally moves focus through the intro menu.
    if (e.repeat) return;
    if (gas) held.add(key);
    if (!gas && pending && e.target === button) again();
    else arm(false);
  }, { capture: true, signal });
  window.addEventListener('keyup', e => held.delete(e.key.toLowerCase()), { capture: true, signal });
  window.addEventListener('blur', () => held.clear(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
  $('start-options').addEventListener('click', cancel, { signal });
  show();
  if (document.activeElement === document.body) button.focus({ preventScroll: true });
  function close() {
    controller.abort();
    box.remove();
    online?.done();
    pending = null;
    ready = null;
    held.clear();
  }
  // (the city stands: the same start as a press that waited for it. First the photo, where it is not complete yet: online.js load)
  function go(tapped) {
    online?.choose(false);
    play();
    if (ready(tapped, held)) close();
    else { held.clear(); online?.choose(true); }
  }
  return {
    cancel,
    /** The player starts in another way (main.js): the page asks for the game as Start race does. */
    ask() { online?.ask(); },
    finish(start) {
      if (!pending) { ready = start; return; } // (the menu stays as it is: the next press starts)
      const started = active() && start(pending.tapped, held);
      if (!started) { cancel(); ready = start; return; }
      close();
    },
  };
}
