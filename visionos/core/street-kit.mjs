// The game's street furniture kit as the drive meets it (waterfront/street-furniture-kit/index.js,
// stood by main.js `createStreetFurniture(scene, { knocks, ground, surface, segments: routeCurbs.segments,
// sites: [...benchSites(southWaterfront.plan.benches), ...pier17BenchSites, ...pier19Racks],
// junctions: markings.junctions, shadows, leave: LAYER_KINDS })`): the benches, bins, racks,
// cabinets, planters and the bus shelter it stands by the Ferry Building, on the aprons of Piers
// 17 and 19 and along Marina Boulevard.
//
// Two things of it reach the car, as index.js has them:
// - `nearby(point)`: each standing thing within 28 m of the point gives its kind's circles (BLOCK, in
//   the thing's own frame turned by its heading); a knockable one's are tagged with its knock key, so
//   the player's car (main.js `knocks.filter`) does not meet them as solid, while a rival car, a
//   put-back and everything else that asks main.js nearbyObjects does.
// - its knockables' source (`knocks.add`): the litter bins, benches, bike racks and news racks the
//   car's body reaches are thrown as knocks.mjs throws them, drawn at knockables/pose.js
//   knockedMatrix with a half width of 0.32 m.
//
// visionos/tools/game-kit.mjs places the things as index.js does on the whole city and keeps those
// within reach of the drive's ways (the slice's `kit`: [key or null, kind, x, z, y, heading], y the
// height index.js knocks one from); visionos/tools/export-slice.mjs fails unless what this gives
// equals the game's own module's nearby and source along the ways. The lines copied here are pinned
// by visionos/tests/drift-guard.spec-node.mjs.
import { knockMass } from '../../waterfront/knockables/knocks.mjs';

/** index.js BLOCK: collision circles per kind in the model's own frame (x, z, r). */
export const KIT_BLOCK = Object.freeze({
  'bench-promenade': [[-0.8, 0, 0.42], [0, 0, 0.42], [0.8, 0, 0.42]],
  'bench-city': [[-0.55, 0, 0.4], [0.55, 0, 0.4]],
  'litter-bin': [[0, 0, 0.34]],
  'bike-rack-u': [[-0.35, 0, 0.06], [0, 0, 0.06], [0.35, 0, 0.06]],
  'bike-rack-ring': [[0, 0, 0.22]],
  'news-rack': [[0, 0, 0.3]],
  'news-rack-row': [[-0.75, 0, 0.27], [-0.25, 0, 0.27], [0.25, 0, 0.27], [0.75, 0, 0.27]],
  'planter-concrete': [[0, 0, 0.61]],
  'utility-cabinet': [[-0.25, 0, 0.3], [0.25, 0, 0.3]],
  'signal-cabinet': [[0, 0, 0.5]],
  'tree-grate': [],
  // posts on the back line (z +0.70) and the open front corners (z -0.45), plus the bench legs
  'bus-shelter': [[-2, 0.7, 0.12], [0, 0.7, 0.12], [2, 0.7, 0.12], [2, -0.45, 0.12], [-2, -0.45, 0.12], [-0.95, 0.42, 0.2], [0.95, 0.42, 0.2]],
});

export const KIT = Object.freeze({
  /** index.js nearby: the things whose middle is within this of the point. */
  nearM: 28,
  /** index.js's source: a thing is listed when within the asked reach and this on each axis. */
  listPad: 1.5,
  /** index.js place: `knockedMatrix(knocked, -it.heading, 0.32, knockPose)`, the half width a knocked thing lies at. */
  knockHalf: 0.32,
  /** The slice record's row. */
  fields: Object.freeze(['key', 'kind', 'x', 'z', 'y', 'heading']),
});

/** The kit's things from the slice's record (rows of KIT.fields), in index.js's order. */
export function kitItems(record) {
  const rows = Array.isArray(record?.items) ? record.items : [];
  return rows.filter((r) => Array.isArray(r) && typeof r[1] === 'string' && [2, 3, 5].every((k) => Number.isFinite(r[k])))
    .map(([key, kind, x, z, y, heading]) => Object.freeze({ ...(typeof key === 'string' ? { knock: key } : {}), kind, x, z, y: Number.isFinite(y) ? y : null, heading }));
}

/**
 * The kit over `items` (kitItems). `knocks` (knocks.mjs createKnocks): the drive's knockables, which
 * the kit's source joins and whose state its nearby reads. Returns { items, knockable (the knock
 * keys), nearby(point), source, near(point, reach) }.
 */
export function createStreetKit(items, { knocks = null } = {}) {
  // (index.js nearby, word for word but for `KIT_BLOCK`)
  function nearby(point) {
    const out = [];
    for (const it of items) {
      if (Math.hypot(it.x - point.x, it.z - point.z) > KIT.nearM) continue;
      if (it.knock && knocks?.knocked(it.knock)) continue;
      const c = Math.cos(-it.heading), s = Math.sin(-it.heading);
      for (const [lx, lz, r] of KIT_BLOCK[it.kind] ?? [[0, 0, 0.4]]) {
        out.push({ x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c, r, prop: it.kind, ...(it.knock && knocks ? { knock: it.knock } : {}) });
      }
    }
    return out;
  }
  // (index.js knocks.add's source; `y` is the record's, the height `it.y ?? surfaceY(it, true)` gives)
  const source = {
    near(point, reach) {
      const out = [];
      for (const it of items) {
        if (!it.knock || Math.abs(it.x - point.x) > reach + KIT.listPad || Math.abs(it.z - point.z) > reach + KIT.listPad) continue;
        out.push({ key: it.knock, kind: it.kind, x: it.x, z: it.z, y: it.y, yaw: -it.heading,
          r: Math.max(...(KIT_BLOCK[it.kind] ?? [[0, 0, 0.4]]).map(([lx, lz, r]) => Math.hypot(lx, lz) + r)), mass: knockMass(it.kind) });
      }
      return out;
    },
  };
  knocks?.add(source);
  const knockable = new Set(items.filter((it) => it.knock).map((it) => it.knock));
  return { items, knockable, nearby, source, near: source.near };
}
