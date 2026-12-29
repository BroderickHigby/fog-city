// The player's hands: a thumb on the left half steers, and the other one has all the pedals under it as one joined control
// (pedals.mjs): it slides from Gas to Brake or Boost without lifting, and to Rocket while one is loaded. With "Automatic gas" the
// car drives by itself, and Boost takes the middle. A game controller and a keyboard work as in the full game (race/input.mjs);
// X on the keys and Y on a controller fire a rocket: for these hands Rocket's part is all that shows, with its key under it.
import { thumbTravel } from '../touch-driving.mjs';
import { createRaceKeysState, raceKeys } from '../race/input.mjs';
import { createPedals, POD, pedalAt, podMiddle, stepPedals } from './pedals.mjs';

const KEYS = Object.freeze({ arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'gas', w: 'gas', arrowdown: 'brake', s: 'brake', ' ': 'handbrake', shift: 'boost', x: 'rocket' });
const SVG = 'http://www.w3.org/2000/svg', RAD = Math.PI / 180, UNIT = 100; // (UNIT: a radius of Gas in the drawing's units; letters smaller than a pixel go wrong in some browsers)

/** The outline of a part of the ring, with round corners; y goes down, as in a picture. */
function arcPath([from, to], [inner, outer] = POD.ring.map((r) => r * UNIT), round = .13 * UNIT) {
  const at = (r, degrees) => `${(Math.cos(degrees * RAD) * r).toFixed(1)} ${(-Math.sin(degrees * RAD) * r).toFixed(1)}`, by = (r) => round / r / RAD;
  return `M${at(outer, from + by(outer))} A${outer} ${outer} 0 0 0 ${at(outer, to - by(outer))} Q${at(outer, to)} ${at(outer - round, to)} L${at(inner + round, to)} Q${at(inner, to)} ${at(inner, to - by(inner))} `
    + `A${inner} ${inner} 0 0 1 ${at(inner, from + by(inner))} Q${at(inner, from)} ${at(inner + round, from)} L${at(outer - round, from)} Q${at(outer, from)} ${at(outer, from + by(outer))}Z`;
}

/** A rocket, seen from the side, nose up; 0, 0 is its middle. (A picture says it at once, and there is no room for a word.) */
const ROCKET = 'M0-33C10-24 13.5-12 13.5 1V15H-13.5V1C-13.5-12-10-24 0-33ZM0-13A5.5 5.5 0 1 0 .01-13ZM-13.5 0-24 13V25L-13.5 18ZM13.5 0 24 13V25L13.5 18ZM-8 19H8L0 37Z';

/** Draws the joined control into `pod` (an svg of index.html). Returns its parts by the names of the pedals. */
function drawPod(pod, page) {
  const add = (to, name, set, text = '') => { const it = page.createElementNS(SVG, name); for (const k in set) it.setAttribute(k, set[k]); it.textContent = text; to.append(it); return it; };
  const [, outer] = POD.ring, edge = .04, box = [-outer - edge, -outer - edge, outer + 1 + 2 * edge, outer + 1 + 2 * edge]; pod.setAttribute('viewBox', box.map((it) => it * UNIT).join(' '));
  const paint = add(add(pod, 'defs', {}), 'linearGradient', { id: 'hot', x1: 0, y1: 0, x2: .5, y2: 1 }); add(paint, 'stop', { offset: 0, 'stop-color': '#ffb703' }); add(paint, 'stop', { offset: 1, 'stop-color': '#ff5a1f' });
  const parts = {};
  for (const [pedal, words, key] of [['gas', ['Gas'], '↑'], ['brake', ['Brake', 'Drift'], '↓ Space'], ['shift', ['Boost'], 'Shift'], ['rocket', [], 'X']]) {
    const part = parts[pedal] = add(pod, 'g', { class: pedal }), { x, y } = podMiddle(pedal), arc = POD.arcs[pedal];
    if (arc) add(part, 'path', { d: arcPath(arc), 'data-pedal': pedal }); if (pedal === 'gas' || pedal === 'shift') add(part, 'circle', { r: UNIT, 'data-pedal': pedal }); // (Boost has two shapes: its arc, and the middle with the automatic gas)
    const label = add(part, 'g', { class: 'label', style: `--x:${(x * UNIT).toFixed(1)}px;--y:${(-y * UNIT).toFixed(1)}px` });
    words.forEach((word, i) => add(label, 'text', { class: `word w${i}`, y: words.length > 1 ? i * 30 - 15 : 0 }, word)); add(label, 'text', { class: 'key', y: words.length > 1 ? 46 : words.length ? 44 : 35 }, key);
    if (pedal === 'rocket') { const cap = add(label, 'g', { class: 'cap' }); add(cap, 'rect', { x: -27, y: 58, width: 54, height: 54, rx: 11 }); for (const [hand, name] of [['keys', key], ['pad', 'Y']]) add(cap, 'text', { class: hand, y: 86 }, name); part.style.transformOrigin = `${(x * UNIT).toFixed(1)}px ${(-y * UNIT).toFixed(1)}px`; add(label, 'path', { class: 'icon', d: ROCKET, 'fill-rule': 'evenodd' }); }
    if (pedal === 'shift') { const pips = add(label, 'g', { id: 'pips' }); for (const i of [-1, 0, 1]) add(pips, 'rect', { x: i * 30 - 12, y: 17, width: 24, height: 10, rx: 5 }); }
  }
  return parts;
}

/** `gas`: who gives gas (createGas in pedals.mjs); `corner`: (top) => cornerAt(…), for the brake button. */
export function createControls({ steer, hands, gas, corner = null, page = document }) {
  const held = {}, fingers = new Map(), early = new Set(), pod = hands.querySelector('svg'), parts = drawPod(pod, page);
  let thumb = null, wanted = 0, pedals = createPedals(), keys = createRaceKeysState(), hand = 'touch', loaded = false, fired = false, tapped = false; // (tapped: Rocket was pressed since the last tick. In a long frame a tap came and went, and nothing flew.)
  const wheel = steer.querySelector('i');
  function turn(next) {
    wanted = next;
    wheel.style.transform = `translateX(${(next * 42).toFixed(1)}px)`;
  }
  const grip = (e) => {
    thumb = { id: e.pointerId, x: e.clientX };
    const box = steer.getBoundingClientRect();
    steer.style.setProperty('--x', e.clientX - box.left + 'px'); steer.style.setProperty('--y', e.clientY - box.top + 'px');
    steer.classList.add('held'); turn(0);
  };
  steer.addEventListener('pointerdown', (e) => {
    if (thumb || e.pointerType === 'mouse') return;
    e.preventDefault(); hand = 'touch'; steer.setPointerCapture(e.pointerId); grip(e);
  });
  // (a thumb that stayed on the glass from one race to the next has not come down again: its next move says that it is there)
  steer.addEventListener('pointermove', (e) => { if (!thumb && steer.hasPointerCapture(e.pointerId)) grip(e); if (e.pointerId === thumb?.id) turn(thumbTravel(e.clientX - thumb.x, 230)); });
  const letGo = (e) => { if (e.pointerId === thumb?.id) { thumb = null; turn(0); steer.classList.remove('held'); } };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) steer.addEventListener(type, letGo);

  // The pedals: the finger is measured from the middle of the control, in its radii, so it may come down anywhere on this side.
  const held_ = () => new Set(fingers.values());
  const show = () => { const now = held_(); for (const [pedal, part] of Object.entries(parts)) part.classList.toggle('held', now.has(pedal)); };
  // (`early`: a finger that was on Rocket's place before one was loaded, or when a menu opened. It fires none by itself: it has to come there anew.)
  const put = (e, was) => {
    const { left, right, bottom, width } = (gas.auto ? parts.shift : parts.gas).querySelector('circle').getBoundingClientRect(), r = width / 2 || 1, id = e.pointerId;
    const on = (rocket) => pedalAt((e.clientX - (left + right) / 2) / r, (bottom - r - e.clientY) / r, was, gas.auto ? 'shift' : 'gas', rocket);
    if (on(true) !== 'rocket') early.delete(id); else if (!loaded) early.add(id);
    const pedal = on(loaded && !early.has(id)); if (pedal === 'rocket' && fingers.get(id) !== pedal) tapped = true;
    if (pedal) fingers.set(id, pedal); else fingers.delete(id); show();
  };
  hands.addEventListener('pointerdown', (e) => {
    e.preventDefault(); if (e.pointerType !== 'mouse') hand = 'touch';
    hands.setPointerCapture(e.pointerId); put(e, gas.auto ? null : 'gas');
  });
  hands.addEventListener('pointermove', (e) => { if (hands.hasPointerCapture(e.pointerId)) put(e, fingers.get(e.pointerId) ?? (gas.auto ? null : 'gas')); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) hands.addEventListener(type, (e) => { early.delete(e.pointerId); if (fingers.delete(e.pointerId)) show(); });

  page.addEventListener('keydown', (e) => {
    const name = KEYS[e.key.toLowerCase()];
    if (!name) return;
    held[name] = true; hand = 'keys'; e.preventDefault(); if (name === 'rocket' && !e.repeat) tapped = true;
  });
  page.addEventListener('keyup', (e) => { const name = KEYS[e.key.toLowerCase()]; if (name) held[name] = false; });
  const pad = () => { try { return [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null; } catch { return null; } };
  const busy = (p) => p && (Math.abs(p.axes[0] ?? 0) > .2 || p.buttons.some((b) => b.pressed || b.value > .1));
  return {
    /** 'touch', 'keys' or 'pad': what the player last used. */
    get hand() { return hand; },
    /** A finger is on the glass, or a key or a button is held. */
    get busy() { return Boolean(thumb || fingers.size || Object.values(held).some(Boolean) || busy(pad())); },
    /** The pedals under the fingers. */
    get held() { return held_(); },
    /** A controller's main button (A) and its menu button. */
    get padA() { return Boolean(pad()?.buttons[0]?.pressed); },
    get padMenu() { return Boolean(pad()?.buttons[9]?.pressed); },
    /** Nothing is held any more (a menu opens, the app goes away). */
    clear() { for (const k in held) held[k] = false; for (const id of fingers.keys()) early.add(id); fingers.clear(); tapped = false; show(); thumb = null; turn(0); pedals = createPedals(); steer.classList.remove('held'); },
    /** Rocket's part of the control: it is there only while one is loaded (`on`), and hot while a car is in its reach (`aim`). */
    launcher(on, aim) {
      const { classList } = parts.rocket; if (classList.contains('aim') !== aim) classList.toggle('aim', aim); if (on === loaded) return;
      loaded = on; classList.toggle('there', on);
      if (!on) { for (const [id, pedal] of fingers) if (pedal === 'rocket') { early.add(id); if (gas.auto) fingers.delete(id); else fingers.set(id, 'gas'); } show(); } // (it is on its way: the thumb is on Gas again)
    },
    /** The controls of one tick. */
    read(speed, dt) {
      const p = pad();
      if (busy(p)) hand = 'pad';
      const tap = tapped; tapped = false;
      if (hand === 'touch') { const now = held_(); if (tap) now.add('rocket'); const got = stepPedals(pedals, wanted, now, speed, dt, { auto: gas.auto, corner }); pedals = got.state; return got.input; }
      const o = raceKeys(keys, held, p, speed, dt), fires = Boolean(held.rocket || tap || p?.buttons[3]?.pressed), rocket = fires && !fired;
      keys = o.state; fired = fires;
      return { throttle: o.input.throttle, brake: o.input.brake, steer: o.input.steer, drift: o.input.drift, boost: o.input.boost, rocket };
    },
  };
}
