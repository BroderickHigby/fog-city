// The touch player's pure parts: from the bot's driving input ({ throttle, brake, reverse, steer }) to the
// two thumbsticks and the buttons of the game's touch layout (waterfront/touch-driving.mjs), and the
// layout rules a thumb control must keep. touch.mjs sends the touches; touch.page.js reads the page.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The steering stick's value that gives the bot's wheel. touch-driving.mjs shapes the stick at speed:
 * target = t * (1 - .58 * road * (1 - |t|)), road = |speed| / 16 (at most 1). This solves that for t.
 */
export function steerStick(steer, speed) {
  const s = clamp(Number(steer) || 0, -1, 1), a = Math.abs(s);
  if (!a) return 0;
  const k = .58 * clamp(Math.abs(speed) / 16, 0, 1);
  const t = k < 1e-6 ? a : (-(1 - k) + Math.sqrt((1 - k) ** 2 + 4 * k * a)) / (2 * k);
  return Math.sign(s) * clamp(t, 0, 1);
}

/**
 * On foot the left stick walks and turns with one thumb: how far across and how far up it goes for a turn and a walk.
 * touch-driving.mjs thumbWalk takes a lean of up to a fifth of the way up off the turn, and turns slowly for a small
 * one: turn = t * (.35 + .65 * t). This solves that for t.
 */
export function walkStick(steer, forward) {
  const s = clamp(Number(steer) || 0, -1, 1), up = clamp(Number(forward) || 0, -1, 1), lean = Math.abs(up) * .2;
  const t = (-.35 + Math.sqrt(.35 ** 2 + 4 * .65 * Math.abs(s))) / (2 * .65);
  return { across: s ? Math.sign(s) * (lean + t * (1 - lean)) : 0, up };
}

/**
 * The drive stick (up: gas, down: brake, then reverse) and the held buttons for one input in a car.
 * race: the race's auto gas is on (the game gives full gas with no thumb; a pull brakes).
 * tune: the race tune drives (its Drift button drifts and does not hold the car).
 * Returns { drive (-1 to 1), buttons: ['drift', 'shift', 'rocket'] }. The right thumb presses one of them at a time.
 */
export function driveStick(input, speed, { race = false, tune = false } = {}) {
  if (!input || input.foot) return { drive: 0, buttons: [] };
  const throttle = clamp(Number(input.throttle) || 0, 0, 1), brake = clamp(Number(input.brake) || 0, 0, 1), reverse = clamp(Number(input.reverse) || 0, 0, 1);
  if (reverse > 0) return { drive: -Math.max(.35, reverse), buttons: [] };
  // (a pull at a standstill is reverse: to stand still the thumb lets go and holds Drift, the hand brake)
  if (brake > 0 && speed > .5) return { drive: -Math.max(.3, brake), buttons: [] };
  if (brake > 0) return { drive: 0, buttons: tune ? [] : ['drift'] };
  if (race) return { drive: 0, buttons: input.rocket ? ['rocket'] : input.boost ? ['shift'] : input.drift && tune ? ['drift'] : [] };
  // (Boost on the street is full gas by itself; without it the touch gas holds 70 mph)
  if (input.boost) return { drive: 0, buttons: ['shift'] };
  // The touch gas is a cruise control (70 mph, and less in a bend): a thumb pushes it up all the way, or half
  // way for a creep.
  return { drive: throttle > .02 ? (throttle < .15 ? .5 : 1) : 0, buttons: [] };
}

/** The thumb's travel in pixels from where it landed for a stick value (touch-driving.mjs thumbTravel, solved). */
export function stickPixels(value, size) {
  const v = clamp(Number(value) || 0, -1, 1);
  if (!v) return 0;
  const travel = Math.max(24, size * .34);
  return Math.sign(v) * (3 + Math.abs(v) * (travel - 3) + .5);
}

/**
 * The touch points for a want. rects: { steer, drive, buttons: { key: rect } } (null when hidden).
 * held: the fingers down now ({ id: { x, y, at } }). Returns { id: { x, y } } for every finger that must be down.
 * A stick's finger lands at the stick's middle and stays down while it drives; its value moves it.
 */
export function fingersFor(want, rects, { speed = 0, race = false, tune = false, starts = {} } = {}) {
  const out = {};
  if (!want) return out;
  const steer = steerStick(want.steer, speed), { drive, buttons } = driveStick(want, speed, { race, tune });
  const mid = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  // (a finger already down moves from where the game saw it land, by the size the game took then)
  const st = starts.steer, dr = starts.drive;
  if (rects.steer) {
    const m = st ?? mid(rects.steer), { across, up } = want.foot ? walkStick(want.steer, want.forward) : { across: steer, up: 0 };
    out.steer = { x: m.x + stickPixels(across, st?.size ?? rects.steer.width), y: m.y - stickPixels(up, st?.height ?? rects.steer.height),
      land: mid(rects.steer), value: across, ...(want.foot ? { up } : {}) };
  }
  // (on foot the drive stick is away)
  if (rects.drive && !want.foot) { const m = dr ?? mid(rects.drive); out.drive = { x: m.x, y: m.y - stickPixels(drive, dr?.size ?? rects.drive.height), land: mid(rects.drive), value: drive }; }
  for (const key of buttons) if (rects.buttons?.[key]) out['key:' + key] = mid(rects.buttons[key]);
  return out;
}

/** A coarse key for a want: a new key means new touches. */
export function wantKey(want, speed, { race = false, tune = false } = {}) {
  if (!want) return 'none';
  const q = (v, step) => Math.round((Number(v) || 0) / step);
  const { drive, buttons } = driveStick(want, speed, { race, tune });
  return [q(steerStick(want.steer, speed), .04), q(drive, .1), buttons.join('+'), want.foot ? 'foot' + q(want.forward, .1) : 'car', race ? 'race' : '', tune ? 'tune' : ''].join('|');
}

/**
 * The thumb rules for the controls on screen. controls: [{ label, rect, hit (elementFromPoint at its
 * middle is it or in it), tap (the size of the area that presses it, where its box is small), cut (text that
 * does not fit), instrument (a HUD panel), inside (labels of the entries that hold it) }],
 * viewport: { width, height }, safe: { top, right, bottom, left }.
 * Returns a list of problems: { label, rule, detail }.
 */
export function layoutProblems(controls, viewport, safe = { top: 0, right: 0, bottom: 0, left: 0 }, { min = 44 } = {}) {
  const out = [];
  const inner = { left: safe.left, top: safe.top, right: viewport.width - safe.right, bottom: viewport.height - safe.bottom };
  for (const c of controls) {
    const r = c.rect;
    if (r.x + r.width <= 0 || r.y + r.height <= 0 || r.x >= viewport.width || r.y >= viewport.height) { out.push({ label: c.label, rule: 'off-screen', detail: box(r) }); continue; }
    if (r.x < inner.left - .5 || r.y < inner.top - .5 || r.x + r.width > inner.right + .5 || r.y + r.height > inner.bottom + .5) out.push({ label: c.label, rule: 'outside-safe-area', detail: box(r) });
    if (c.instrument) continue; // (a HUD panel: only where it is and what it overlaps)
    const w = Math.max(r.width, c.tap?.width ?? 0), h = Math.max(r.height, c.tap?.height ?? 0);
    if (w < min - .5 || h < min - .5) out.push({ label: c.label, rule: 'too-small', detail: `${Math.round(w)} x ${Math.round(h)} px` });
    if (c.hit === false) out.push({ label: c.label, rule: 'covered', detail: c.cover ?? 'another element' });
    if (c.cut) out.push({ label: c.label, rule: 'text-cut', detail: c.cut });
  }
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    if (controls[i].instrument && controls[j].instrument) continue;
    const a = controls[i].rect, b = controls[j].rect;
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    if (w > .5 && h > .5 && !controls[i].inside?.includes(controls[j].label) && !controls[j].inside?.includes(controls[i].label)) out.push({ label: controls[i].label, rule: 'overlap', detail: `${controls[j].label} (${Math.round(w)} x ${Math.round(h)} px)` });
  }
  return out;
}
const box = (r) => `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;

/** The devices: viewport, safe area (CSS px) and the browser context Playwright makes for them. */
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
export const DEVICES = {
  'phone-landscape': { label: 'iPhone landscape', viewport: { width: 844, height: 390 }, safe: { top: 0, right: 47, bottom: 21, left: 47 }, ua: IPHONE_UA },
  'phone-portrait': { label: 'iPhone portrait', viewport: { width: 390, height: 844 }, safe: { top: 47, right: 0, bottom: 34, left: 0 }, ua: IPHONE_UA },
  'ipad-landscape': { label: 'iPad landscape', viewport: { width: 1024, height: 768 }, safe: { top: 24, right: 0, bottom: 20, left: 0 }, ua: IPAD_UA },
  'ipad-portrait': { label: 'iPad portrait', viewport: { width: 768, height: 1024 }, safe: { top: 24, right: 0, bottom: 20, left: 0 }, ua: IPAD_UA },
  // (Chrome on Android, sizes of a Pixel 7 and a Pixel 5: its address bar stays over a page that does not scroll, so a phone
  // on its side leaves the game 293 to 360 px of height)
  'android-landscape': { label: 'Android phone landscape', viewport: { width: 863, height: 360 }, safe: NO_INSETS, ua: ANDROID_UA },
  'android-low-landscape': { label: 'small Android phone landscape', viewport: { width: 802, height: 293 }, safe: NO_INSETS, ua: ANDROID_UA },
  'android-portrait': { label: 'Android phone portrait', viewport: { width: 412, height: 839 }, safe: NO_INSETS, ua: ANDROID_UA },
};
export function contextFor(device) {
  const d = DEVICES[device];
  return { hasTouch: true, isMobile: true, userAgent: d.ua, deviceScaleFactor: 1 };
}
