// Race Dax: the NOS bottles' HUD side (owner, 2026-11-30: "let them know to grab it and press shift to
// use it"). nos-hint.mjs decides when the hint shows; this draws it with the boost HUD, names the key
// for the device in use (Shift; "tap Boost" on a touch screen; LB with a gamepad), stores the record,
// and, for a bottle the player takes, starts the flash (fx.js) and the bottle's flight to the meter.
import { BOOST_KEY, createHint, firstCellMetre, hintText, readHint, stepHint, writeHint } from './nos-hint.mjs';

/** The device the hint names: a gamepad in use, a touch screen, or the keyboard. */
export function hintDevice(env = globalThis) {
  try {
    if ([...(env.navigator?.getGamepads?.() ?? [])].some((p) => p && p.connected)) return 'pad';
  } catch { /* (no gamepad access) */ }
  if (env.matchMedia?.('(pointer: coarse)')?.matches || env.document?.body?.classList?.contains?.('touch')) return 'touch';
  return 'keys';
}

export function createNosHint({ hud, fx, ground, storage = null }) {
  let hint = createHint(readHint(storage));
  let shown = null, device = hintDevice(), firstFor = null, first = null, lastDevice = 0;
  return {
    /** A bottle the player took ({ x, z, type }): the flash where it stood, and its flight to the meter. */
    took(t) {
      // (the bottle's middle: it stands 0.38 to 1.57 m over the road, pickups-view.js)
      const y = (ground ? ground(t.x, t.z) : 0) + .95;
      const at = fx?.pickup?.(t.x, y, t.z, t.type, true) ?? null;
      hud?.grab?.(t.type, at);
    },
    /** Per drawn frame: { racing, at (the player's course metre), cells, taken, bursts }. */
    update(dt, { racing = false, at = 0, cells = null, taken = 0, bursts = 0 } = {}) {
      if (cells !== firstFor) { firstFor = cells; first = firstCellMetre(cells); }
      // (the device is looked at again every 2 s: a gamepad can be plugged in mid race)
      lastDevice += dt;
      if (lastDevice > 2) { lastDevice = 0; device = hintDevice(); }
      const r = stepHint(hint, { racing, at, first, taken, bursts, dt });
      hint = r.hint;
      if (r.save) writeHint(storage, r.save);
      const text = r.show ? hintText(r.show, device) : null;
      if (text !== shown) { shown = text; hud?.hint?.(text); }
    },
    /** The name of the boost's button on the device in use, or null (a phone). */
    key: () => BOOST_KEY[device],
    info: () => ({ shown, device, first, saved: { ...hint.saved } }),
  };
}
