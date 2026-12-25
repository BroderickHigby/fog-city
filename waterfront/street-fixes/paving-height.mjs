// Where a street tree, a sign, a signal or a hydrant stands: on the raised sidewalk when there is one, else on the
// ground. The survey gives a place and no height, and the sidewalk's top is 0.38 m above the terrain, so an object
// put on the terrain stood 0.38 m deep in the concrete (a hydrant was half gone).
//
// The sidewalks of the guided route are all known at the start; those of the side streets are made in chunks near
// the cab, so an object farther off asks for the planned chunk (neighborhood-curbs.mjs plannedStoneTop).

import { decodeJunction, patchHeight } from '../../src/render/street-markings.ts';

/** Places kept: a palm asks for its height again each time its distance tier changes. */
const KEPT = 20000;

/**
 * `tops`: functions (x, z) => a paved surface's height or null; the highest one is what is seen.
 * Returns (x, z) => the height of the paving an object stands on, or null on bare ground.
 */
export function createPaving(tops) {
  const kept = new Map();
  return (x, z) => {
    const key = x + ',' + z;
    let top = kept.get(key);
    if (top === undefined) {
      top = null;
      for (const read of tops) { const y = read(x, z) ?? null; if (y !== null && (top === null || y > top)) top = y; }
      if (kept.size >= KEPT) kept.clear();
      kept.set(key, top);
    }
    return top;
  };
}

/**
 * (x, z) => the top of the junction asphalt drawn there, or null: a signal can stand on it.
 * `junctions`: the records of street-markings.json.
 */
export function createJunctionTop(junctions, ground) {
  const CELL = 64, cells = new Map();
  for (const j of junctions) {
    let r = 0;
    for (let i = 0; i + 1 < j.ring.length; i += 2) r = Math.max(r, Math.hypot(j.ring[i], j.ring[i + 1]));
    const entry = { j, r, height: null };
    for (let a = Math.floor((j.x - r) / CELL); a <= Math.floor((j.x + r) / CELL); a++) for (let b = Math.floor((j.z - r) / CELL); b <= Math.floor((j.z + r) / CELL); b++) {
      const key = a + ',' + b;
      if (cells.has(key)) cells.get(key).push(entry); else cells.set(key, [entry]);
    }
  }
  const junctionHeight = (record) => { const j = decodeJunction(record); return j ? patchHeight(j, ground) : () => -Infinity; };
  return (x, z) => {
    let top = -Infinity;
    for (const e of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      if (Math.hypot(x - e.j.x, z - e.j.z) <= e.r) top = Math.max(top, (e.height ??= junctionHeight(e.j))(x, z));
    }
    return top === -Infinity ? null : top;
  };
}

/** (x, z) => the top of the harbor's own sidewalk or lot drawn there, or null. `harborGrade`: createHarborGrade's. */
export function harborTop({ model, drawnGround }) {
  return (x, z) => (model.deckAt(x, z) || model.lotAt(x, z) ? drawnGround(x, z) : null);
}

/** The asphalt is drawn this far over the ground it lies on, metres. */
const ASPHALT_M = 0.15;
/** (x, z) => the top of the asphalt of the street or the paved footpath drawn there, or null: some signs and trees of the survey stand in a path. */
export function createRoadTop(roads, ground) {
  const CELL = 32, cells = new Map();
  for (const e of roads.edges) if (!e.gradeSeparated && e.kind !== 'freeway' && e.kind !== 'ramp') for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], half = (e.widthM ?? 0) / 2, piece = [ax, az, bx - ax, bz - az, half];
    for (let a = Math.floor((Math.min(ax, bx) - half) / CELL); a <= Math.floor((Math.max(ax, bx) + half) / CELL); a++) for (let b = Math.floor((Math.min(az, bz) - half) / CELL); b <= Math.floor((Math.max(az, bz) + half) / CELL); b++) {
      const key = a + ',' + b;
      if (cells.has(key)) cells.get(key).push(piece); else cells.set(key, [piece]);
    }
  }
  return (x, z) => {
    for (const [ax, az, dx, dz, half] of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= half) return ground(x, z) + ASPHALT_M;
    }
    return null;
  };
}
