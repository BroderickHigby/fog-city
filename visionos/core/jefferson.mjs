// Jefferson Street, Hyde to Powell, as the web game's waterfront/wharf-west/jefferson.js meets a car:
// the crab stands at Taylor, which a car knocks loose (knockables/knocks.mjs, since Dec 30 the last source of
// the knockables: wharf/index.js `if (knocks) west.street.loosen(knocks);`, the wharf built after main.js's own), and the wayfinding
// pylons, planters, lamp banners and bollards, which stand. The game asks them through the Hyde pier's
// `nearby` (wharf-west/index.js wraps it: `hydePier.nearby = (p) => [...own(p), ...street.nearby(p)]`),
// so the core's places do too (place-contacts.mjs `street`). Their places come from the game's own
// site module (wharf-west/jefferson-site.mjs), their sizes from jefferson.js's drawing functions, word
// for word (the drift guard pins those lines); the Fisherman's Wharf sprint drives this street.
// Drawn: the scenery pack holds the street's near props, each stand's triangles held apart under its
// knock key (capture-scenery.mjs), which the app lifts out and moves as the drive's "knock" events say.
import { streetPoint, CRAB_STANDS, PYLONS, PLANTERS, PLANTER_R, BOLLARDS, BANNERS } from '../../waterfront/wharf-west/jefferson-site.mjs';
import { footprint, weightOf } from '../../waterfront/knockables/weights.mjs';

/** A crab stand as an object a car moves (jefferson.js crabItem): its place, turn and size. */
export function crabItem(s, i, ground) {
  const [x, z, h] = streetPoint(s.x, s.off), [, height, depth] = weightOf('crab-stand').size;
  return { key: 'crab-stand:' + i, kind: 'crab-stand', x, z, y: ground(x, z), yaw: Math.PI / 2 - h, size: [s.len, height, depth] };
}

/**
 * Jefferson Street's props over `ground(x, z)` (wharf-west/index.js: `meshGroundHeight(world, x, z)`).
 * `nearby(p)` is jefferson.js's; `loosen(knocks)` makes the stands the knocks' source, as the game's.
 */
export function createJefferson(ground) {
  // (addJefferson, the near level: `for (const s of PYLONS) { const o = pylon(...); if (near) obstacles.push(o); }`, then the
  // planters, the banners (near only) and the bollards; pylon() `return {x: px, z: pz, r: .4};`, planter() `{x: px, z: pz, r: R + .05}`,
  // banner() `{x: px, z: pz, r: .12}`, a bollard `obstacles.push({x: px, z: pz, r: .14})`)
  const obstacles = [];
  const at = (s, r) => { const [px, pz] = streetPoint(s.x, s.off); obstacles.push({ x: px, z: pz, r }); };
  for (const s of PYLONS) at(s, .4);
  for (const s of PLANTERS) at(s, PLANTER_R + .05);
  for (const s of BANNERS) at(s, .12);
  for (const s of BOLLARDS) at(s, .14);
  const stands = CRAB_STANDS.map((s, i) => crabItem(s, i, ground));
  const all = obstacles.map((o) => ({ ...o, person: false }));
  let knocks = null;
  return {
    stands, obstacles,
    nearby(p) {
      if (p.x < -2400 || p.x > -1640 || p.z < -1480 || p.z > -1320) return [];
      const close = (o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6;
      return [...all.filter(close), ...stands.filter((it) => close(it) && !knocks?.knocked(it.key))
        .flatMap((it) => footprint(it.x, it.z, it.yaw, it.size).map((c) => ({ ...c, person: false, ...(knocks ? { knock: it.key } : {}) })))];
    },
    /** From here on a car moves the stands (knockables/knocks.mjs). */
    loosen(k) {
      knocks = k;
      k.add({ near: (p, reach) => stands.filter((it) => Math.abs(it.x - p.x) < reach + 2 && Math.abs(it.z - p.z) < reach + 2) });
    },
  };
}
