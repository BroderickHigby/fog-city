// The player's hands: a thumb on the left half steers, the car drives forward by itself, and three buttons on the right
// boost, slide and brake. A game controller and a keyboard work as in the full game (race/input.mjs).
import { thumbTravel, touchDrivingInput } from '../touch-driving.mjs';
import { createRaceKeysState, raceKeys } from '../race/input.mjs';

const KEYS = Object.freeze({ arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'gas', w: 'gas', arrowdown: 'brake', s: 'brake', ' ': 'handbrake', shift: 'boost' });
const REST = Object.freeze({ steer: 0, throttle: 0, brake: 0 });

export function createControls({ steer, buttons, page = document }) {
  const held = {}, pedals = new Set(), fingers = new Map();
  let thumb = null, wanted = 0, before = REST, keys = createRaceKeysState(), hand = 'touch';
  const wheel = steer.querySelector('i');
  function turn(next) {
    wanted = next;
    wheel.style.transform = `translateX(${(next * 42).toFixed(1)}px)`;
  }
  steer.addEventListener('pointerdown', (e) => {
    if (thumb || e.pointerType === 'mouse') return;
    e.preventDefault(); hand = 'touch';
    thumb = { id: e.pointerId, x: e.clientX };
    steer.setPointerCapture(e.pointerId);
    const box = steer.getBoundingClientRect();
    steer.style.setProperty('--x', e.clientX - box.left + 'px'); steer.style.setProperty('--y', e.clientY - box.top + 'px');
    steer.classList.add('held'); turn(0);
  });
  steer.addEventListener('pointermove', (e) => { if (e.pointerId === thumb?.id) turn(thumbTravel(e.clientX - thumb.x, 230)); });
  const letGo = (e) => { if (e.pointerId === thumb?.id) { thumb = null; turn(0); steer.classList.remove('held'); } };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) steer.addEventListener(type, letGo);
  for (const button of buttons) {
    const pedal = button.dataset.pedal;
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault(); if (e.pointerType !== 'mouse') hand = 'touch';
      button.setPointerCapture(e.pointerId); fingers.set(e.pointerId, pedal); pedals.add(pedal); button.classList.add('held');
    });
    const up = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      if (![...fingers.values()].includes(pedal)) { pedals.delete(pedal); button.classList.remove('held'); }
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, up);
  }
  page.addEventListener('keydown', (e) => {
    const name = KEYS[e.key.toLowerCase()];
    if (!name) return;
    held[name] = true; hand = 'keys'; e.preventDefault();
  });
  page.addEventListener('keyup', (e) => { const name = KEYS[e.key.toLowerCase()]; if (name) held[name] = false; });
  const pad = () => { try { return [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null; } catch { return null; } };
  const busy = (p) => p && (Math.abs(p.axes[0] ?? 0) > .2 || p.buttons.some((b) => b.pressed || b.value > .1));
  return {
    /** 'touch', 'keys' or 'pad': what the player last used. */
    get hand() { return hand; },
    /** A controller's main button (A) and its menu button. */
    get padA() { return Boolean(pad()?.buttons[0]?.pressed); },
    get padMenu() { return Boolean(pad()?.buttons[9]?.pressed); },
    /** Nothing is held any more (a menu opens, the app goes away). */
    clear() { for (const k in held) held[k] = false; pedals.clear(); fingers.clear(); thumb = null; turn(0); before = REST; steer.classList.remove('held'); for (const b of buttons) b.classList.remove('held'); },
    /** The controls of one tick. */
    read(speed, dt) {
      const p = pad();
      if (busy(p)) hand = 'pad';
      if (hand === 'touch') {
        const o = before = touchDrivingInput(before, wanted, pedals, speed, dt, true, true);
        return { throttle: o.throttle, brake: o.brake, steer: o.steer, drift: o.drift, boost: o.boost };
      }
      const o = raceKeys(keys, held, p, speed, dt);
      keys = o.state;
      return { throttle: o.input.throttle, brake: o.input.brake, steer: o.input.steer, drift: o.input.drift, boost: o.input.boost };
    },
  };
}
