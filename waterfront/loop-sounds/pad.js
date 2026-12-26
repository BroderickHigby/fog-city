// The gamepad, found and felt: which pad is the player's, whether they play with it now, and the pulses
// (pad.mjs has the rules and the pulses). main.js's own impact rumble does the same for curbs and crashes;
// its variables are not ours, so this file watches the pad itself: a look every 20 ticks while a pad is
// connected and the player is at the wheel or on foot (navigator.getGamepads makes a small array each time),
// and a key or a touch put the pad down.
import { PULSES, createPadWatch, padActive } from './pad.mjs';

/** Ticks between two looks at the pad. */
const EVERY = 20;

export function createPad({ nav = globalThis.navigator, target = globalThis, now = () => performance.now() } = {}) {
  const watch = createPadWatch();
  let connected = false, wait = 0, pulses = 0, last = null, refused = 0;
  function first() {
    let list = null;
    try { list = nav?.getGamepads?.() ?? null; } catch { list = null; }
    if (!list) return null;
    for (let i = 0; i < list.length; i++) if (list[i]?.connected) return list[i];
    return null;
  }
  // (a pad the game used before the loops started is already there; a new one says so)
  connected = Boolean(first());
  const opts = { capture: true, passive: true };
  target.addEventListener?.('gamepadconnected', () => { connected = true; wait = 0; });
  target.addEventListener?.('gamepaddisconnected', () => { connected = Boolean(first()); });
  target.addEventListener?.('keydown', () => watch.other(now()), opts);
  target.addEventListener?.('pointerdown', (e) => { if (e.pointerType === 'touch') watch.other(now()); }, opts);

  /** Once a frame: `playing` the player is at the wheel or on foot. */
  function frame(ticks, playing) {
    if (!connected || !playing || (wait -= ticks) > 0) return;
    wait = EVERY;
    const pad = first();
    if (!pad) { connected = false; return; }
    if (padActive(pad)) watch.pad(now());
  }

  /** The pulse for `id` (PULSES), when the player plays with a pad that can rumble. True when it went. */
  function pulse(id) {
    const list = PULSES[id];
    if (!list || !connected || !watch.driving(now())) return false;
    const act = first()?.vibrationActuator;
    if (!act?.playEffect || (Array.isArray(act.effects) && !act.effects.includes('dual-rumble'))) { refused++; return false; }
    for (const p of list) {
      const go = () => {
        try { Promise.resolve(act.playEffect('dual-rumble', { startDelay: 0, duration: p.ms, strongMagnitude: p.strong, weakMagnitude: p.weak })).catch(() => {}); }
        catch { /* a pad that cannot: no pulse */ }
      };
      if (p.at > 0) setTimeout(go, p.at * 1000); else go();
    }
    pulses++; last = id;
    return true;
  }

  return { frame, pulse, info: () => ({ connected, driving: watch.driving(now()), pulses, last, refused, ...watch.info(now()) }) };
}
