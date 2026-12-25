// The eyes of the scenario online-two: where the car of another player is drawn, picture by picture.
// pt.other.watch(name) begins, pt.other.end() gives [[ms of this page, x, z], ...], one entry for each picture in which it moved.
// pt.other.now(name): { loaded, shown, tag, x, z } of that car as this page draws it, or null.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  let name = null, seen = [], hooked = null;
  const car = (who) => globalThis.__fogMultiplayer?.info().cars.find((c) => c.name === who) ?? null;
  pt.other = {
    now: car,
    watch(who) {
      const { renderer } = window.__fcFrameTest;
      name = who; seen = [];
      if (hooked === renderer) return true;
      // (the car's place is worked out just before the picture is drawn: the first drawing of a new place is its time)
      const real = renderer.render;
      hooked = renderer;
      renderer.render = function (...a) {
        const c = name && car(name), last = seen.at(-1);
        if (c?.shown && (last?.[1] !== c.x || last?.[2] !== c.z)) seen.push([performance.now(), c.x, c.z]);
        return real.apply(this, a);
      };
      return true;
    },
    end() { const out = seen; name = null; seen = []; return out; },
  };
}
