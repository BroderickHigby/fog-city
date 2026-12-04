// A collision can stop the cab while the player is still driving it. Give the player a
// moment to coast or change pedals before using a parked frame to assemble distant scenery.
const KEYS = ['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright','shift',' '];
export function drivingControlHeld(keys, touch, pad) {
  return touch.active || KEYS.some(k => keys.has(k)) || Math.abs(pad?.axes?.[0] ?? 0) > .1
    || [5, 6, 7, 11].some(i => (pad?.buttons?.[i]?.value ?? 0) > .05);
}

export function parkedWorkWindow({ quietMs = 650, now = () => performance.now() } = {}) {
  let since = null;
  return (stationaryDriver, controlHeld = false) => {
    if (!stationaryDriver || controlHeld) { since = null; return false; }
    const time = now();
    since ??= time;
    return time - since >= quietMs;
  };
}
