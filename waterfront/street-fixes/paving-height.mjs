// Where a street tree, a sign, a signal or a hydrant stands: on the raised sidewalk when there is one, else on the
// ground. The survey gives a place and no height, and the sidewalk's top is 0.38 m above the terrain, so an object
// put on the terrain stood 0.38 m deep in the concrete (a hydrant was half gone).
//
// The sidewalks of the guided route are all known at the start; those of the side streets are made in chunks near
// the cab, so an object farther off asks for the planned chunk (neighborhood-curbs.mjs plannedStoneTop).

import { decodeJunction, patchHeight } from '../../src/render/street-markings.ts';
import { runSteps } from '../air-perf/steps.mjs';

/** Places kept: a palm asks for its height again each time its distance tier changes. */
const KEPT = 20000;

/**
 * `tops`: functions (x, z) => a paved surface's height or null; the highest one is what is seen.
 * Returns (x, z) => the height of the paving an object stands on, or null on bare ground. Its refresh() forgets the
 * answers so far: one of the surfaces has changed.
 */
export function createPaving(tops) {
  const kept = new Map();
  const paving = (x, z) => {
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
  paving.refresh = () => kept.clear();
  return paving;
}

/** Distance from a junction's middle to the farthest point of its outline. */
function reachOf(ring) {
  // (Math.hypot is slow and there are 170,000 points: it is asked only for the points that are farthest by their squares)
  let far = 0, r = 0;
  for (let i = 0; i + 1 < ring.length; i += 2) { const d = ring[i] * ring[i] + ring[i + 1] * ring[i + 1]; if (d > far) far = d; }
  far *= 1 - 1e-9;
  for (let i = 0; i + 1 < ring.length; i += 2) if (ring[i] * ring[i] + ring[i + 1] * ring[i + 1] >= far) r = Math.max(r, Math.hypot(ring[i], ring[i + 1]));
  return r;
}

/**
 * (x, z) => the top of the junction asphalt drawn there, or null: a signal can stand on it.
 * `junctions`: the records of street-markings.json. Its refresh() reads the list again, in steps (air-perf/steps.mjs): it has more records now, the whole city is in.
 */
export function createJunctionTop(junctions, ground) {
  const CELL = 64;
  let cells;
  function* refresh() {
    const next = new Map();
    let n = 0;
    for (const j of junctions) {
      const r = reachOf(j.ring), entry = { j, r, height: null };
      for (let a = Math.floor((j.x - r) / CELL); a <= Math.floor((j.x + r) / CELL); a++) for (let b = Math.floor((j.z - r) / CELL); b <= Math.floor((j.z + r) / CELL); b++) {
        const key = a + ',' + b;
        if (next.has(key)) next.get(key).push(entry); else next.set(key, [entry]);
      }
      if (++n % 1000 === 0) yield;
    }
    cells = next;
  }
  runSteps(refresh());
  const junctionHeight = (record) => { const j = decodeJunction(record); return j ? patchHeight(j, ground) : () => -Infinity; };
  const junctionTop = (x, z) => {
    let top = -Infinity;
    for (const e of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      if (Math.hypot(x - e.j.x, z - e.j.z) <= e.r) top = Math.max(top, (e.height ??= junctionHeight(e.j))(x, z));
    }
    return top === -Infinity ? null : top;
  };
  junctionTop.refresh = refresh;
  return junctionTop;
}

/** (x, z) => the top of the harbor's own sidewalk or lot drawn there, or null. `harborGrade`: createHarborGrade's. */
export function harborTop({ model, drawnGround }) {
  return (x, z) => (model.deckAt(x, z) || model.lotAt(x, z) ? drawnGround(x, z) : null);
}
