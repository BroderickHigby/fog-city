// A short knock in the hand for a hit, a boost and the start. The iPhone app has the motor for it
// (ios/FogCityGame/GameController.swift); on an iPad and in a browser nothing happens.
//
//   const buzz = createBuzz(); buzz(.6);   // 0 to 1
export function createBuzz({ on = true, page = globalThis, clock = () => performance.now(), rest = 160 } = {}) {
  const app = on ? page.webkit?.messageHandlers?.fogCity : null;
  let last = -Infinity, before = 0;
  return (strength) => {
    const now = clock(), hard = Math.max(.1, Math.min(1, strength));
    if (!app || (now - last < rest && hard <= before)) return false; // (many small touches are one knock; a harder one comes through)
    last = now; before = hard;
    try { app.postMessage({ kind: 'buzz', detail: hard.toFixed(2) }); return true; } catch { return false; } // (macos/Sources/PageBridge.swift)
  };
}
