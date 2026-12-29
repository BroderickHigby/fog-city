// A game window that nobody uses rests: after REST_AFTER_MS without the keyboard it draws REST_FPS pictures a second. A second
// window of the game that was left open worked as hard as the one in use (his Mac, 2026-12-24). Not with a pad.
//
//   const unused = createUnusedWindow({ rest: () => cityReady });
//   if (unused.skip(ms)) return; // (at the top of a frame)

export const REST_AFTER_MS = 10_000, REST_FPS = 12;

/** Whether a window without the keyboard since `since` (null: it has it) leaves this frame out (pure, for the spec). */
export const restsNow = ({ since, now, drawnAt, pad }) => since !== null && !pad && now - since >= REST_AFTER_MS && now - drawnAt < 1000 / REST_FPS;

export function createUnusedWindow({ rest = () => true, view = window } = {}) {
  let since = null, drawnAt = 0;
  const padOn = () => [...(view.navigator.getGamepads?.() ?? [])].some(Boolean);
  view.addEventListener('blur', () => { since ??= view.performance.now(); });
  view.addEventListener('focus', () => { since = null; });
  return {
    resting: () => since !== null && view.performance.now() - since >= REST_AFTER_MS && !padOn() && rest(),
    /** Whether the frame at `now` (the time of requestAnimationFrame) is left out. */
    skip(now) {
      if (since === null || !rest()) return false; // (the usual frame asks nothing more)
      if (restsNow({ since, now, drawnAt, pad: padOn() })) return true;
      drawnAt = now;
      return false;
    },
  };
}
