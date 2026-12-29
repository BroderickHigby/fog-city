// What stands on the race street although nothing should: in the big game a planted median divides Marina Boulevard, with
// lamps, signals and shrubs, and cars drove by while the street was captured. The race has the whole street between the curbs.
// A thing goes as a whole: when its foot stands between the curbs, and when it hangs on something that goes (the glass of a
// lamp, the head of a signal, the crown of a palm). Pure, so it is tested in node.
const STANDS = 1.2, REACH = 4, ONE_THING = 16; // metres

/**
 * things: [{ lo: [x, y, z], hi: [x, y, z], foot: [x, z], up }], `foot` the middle of its lowest part, `up` how high that is
 * above the ground. inside(x, z): between the curbs. Gives two sets of places in the list: `off`, what goes, and `long`, what
 * is no single thing (a whole median in one shape): of that goes what lies between the curbs.
 */
export function offTheRoad(things, inside) {
  const wide = (it) => Math.max(it.hi[0] - it.lo[0], it.hi[2] - it.lo[2]), single = things.map((it) => wide(it) < ONE_THING), stands = things.map((it, i) => single[i] && it.up < STANDS), gone = new Set();
  things.forEach((it, i) => { if (stands[i] && inside(...it.foot)) gone.add(i); });
  // (from the middle of what hangs to the box of what stands)
  const outside = (v, lo, hi) => Math.max(0, lo - v, v - hi), away = (it, x, z) => Math.hypot(outside(x, it.lo[0], it.hi[0]), outside(z, it.lo[2], it.hi[2])) + .01 * Math.hypot(it.foot[0] - x, it.foot[1] - z);
  things.forEach((it, i) => {
    if (!single[i] || stands[i]) return;
    const x = (it.lo[0] + it.hi[0]) / 2, z = (it.lo[2] + it.hi[2]) / 2; let best = REACH, on = -1;
    things.forEach((other, k) => { if (!stands[k] || other.hi[1] < it.lo[1] - .8) return; const d = away(other, x, z); if (d < best) { best = d; on = k; } });
    if (on >= 0 ? gone.has(on) : inside(x, z) && it.up < 4) gone.add(i);
  });
  return { off: gone, long: new Set(things.keys().filter((i) => !single[i])) };
}
