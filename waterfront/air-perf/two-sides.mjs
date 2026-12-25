// See-through things that show both sides (air-perf, 2026-12-25).
//
// three.js draws them twice, the back and then the front, and each side has a program of its own. The shader gate asks only
// about the program of the side that was drawn last. Two seconds after the loading photo went away, the page stopped 0.4 s for
// the other one (Mac, first visit). Here both sides wait until every program of the material is linked.

/** Nothing is left out for longer than this. */
export const SIDES_WAIT_MS = 4000;
export const twoPasses = (material) => material.transparent === true && material.forceSinglePass === false;

/** programsOf(material): all its programs; isDrawn, ready, may, first: as in mirror-first-draws.mjs. */
export function createSidesGate({ programsOf, isDrawn, ready, may, first, now = () => performance.now(), waitMs = SIDES_WAIT_MS }) {
  const waits = new WeakMap(); // material -> since when
  const stats = { held: 0, made: 0 };
  return {
    stats,
    /** May this material be drawn now? */
    lets(material) {
      if (!twoPasses(material)) return true;
      const news = [...programsOf(material)].filter((p) => !isDrawn(p));
      if (news.length === 0) { waits.delete(material); return true; }
      if (!waits.has(material)) waits.set(material, now());
      const late = now() - waits.get(material) >= waitMs;
      for (const p of news) {
        if (!late && !(ready(p) && may())) { stats.held++; return false; }
        first(p); stats.made++;
      }
      waits.delete(material);
      return true;
    },
  };
}
