// Keep the first real gesture while the street is being built. Only carry gas
// across the handoff if the key is still physically down, or the player tapped.
import { bindRaceClick } from '../touch-driving.mjs';
import { countedLead, earlyChimeDue } from './early-count.mjs';

import {  } from '../units.mjs';
/** `count` (optional): { eta(): seconds to the first frame or null, chime(n): show and sound step n, clear(handOver), intervalMs, hz }. */
export function earlyRace({ $, play, pause, online, count = null }) {
  const intro = $('intro');
  const button = document.createElement('button');
  button.id = 'early-race';
  button.className = 'mc-go';
  button.type = 'button';
  button.setAttribute('aria-keyshortcuts', 'Enter Space W ArrowUp');
  const guide = intro.querySelector('.touch-guide');
  if (guide) guide.textContent = 'Tap to race with auto gas. Steer with the left stick. Pull the right stick down to brake.';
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
  function active() {
    return !document.hidden && !intro.hidden && !intro.classList.contains('grid-options')
      && intro.classList.contains('grid-start') && !$('game-recovery').open;
  }
  function show() {
    hint.textContent = pending ? (count ? 'Get ready' : 'Countdown starts when the street is ready') : 'Earn $1,000';
    button.textContent = pending ? 'Cancel start' : online ? 'Play Online' : 'Start race';
    online?.choose(!pending);
    button.classList.toggle('waiting', Boolean(pending));
  }
  // The countdown's first chimes while the street is built (./early-count.mjs).
  let counted = 0, lastChime = 0, ticking = null;
  function stopCount(handOver = false) {
    if (ticking !== null) clearInterval(ticking);
    ticking = null;
    counted = 0;
    count?.clear(handOver);
  }
  function tick() {
    const now = performance.now();
    let etaS = null;
    try { etaS = count.eta(); } catch { etaS = null; }
    if (!pending || !active() || !earlyChimeDue({ counted, lastAt: lastChime, now, etaS, intervalMs: count.intervalMs })) return;
    count.chime(counted++);
    lastChime = now;
  }
  function cancel() {
    if (!pending) return;
    stopCount();
    pause();
    pending = null;
    held.clear();
    show();
  }
  function arm(tapped) {
    if (!active() || pending) return;
    pending = { tapped };
    show();
    play();
    if (count && ticking === null) ticking = setInterval(tick, 50);
  }

  bindRaceClick(button, tapped => pending ? cancel() : arm(tapped));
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
    if (!gas && pending && e.target === button) cancel();
    else arm(false);
  }, { capture: true, signal });
  window.addEventListener('keyup', e => held.delete(e.key.toLowerCase()), { capture: true, signal });
  window.addEventListener('blur', () => held.clear(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
  $('start-options').addEventListener('click', cancel, { signal });
  show();
  if (document.activeElement === document.body) button.focus({ preventScroll: true });
  return {
    cancel,
    finish(start) {
      controller.abort();
      box.remove();
      const lead = count ? countedLead({ counted, sinceLastMs: performance.now() - lastChime, intervalMs: count.intervalMs, hz: count.hz }) : null;
      const started = Boolean(pending) && active() && start(pending.tapped, held, lead);
      if (pending && !started) cancel();
      stopCount(started); // (a started race takes the digit over: it stays until the race shows its own)
      online?.done();
      pending = null;
      held.clear();
    },
  };
}
