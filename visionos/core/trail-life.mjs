// The Marina trail's riders, as the web game moves and draws them (waterfront/marina-trail): the 26
// cyclists motion.mjs rides round the shared path, a lane each way, each easing to the pace it is
// safe to ride past the cab, the people on foot and the bikes ahead (riderSpeed), and the nearest
// of them handed the bikes the view pools (view.js createTrailLife `update`), each bike at the
// path's own height where its rider is (makeSections `height`) with its pedals' phase and its
// wheels' roll.
//
// What the game runs here is its own: motion.mjs (createRiderStates, riderSpeed, advanceRider,
// ridePoint) on the game's trail. What is mirrored, under the drift guard
// (tests/drift-guard.spec-node.mjs), because the game keeps it inside its page's modules: the trail's
// `at` (alignment.mjs makeMarinaTrail: the path through the game's own points, its side offset and
// heading from 1.6 m either way), the sections' `height` (view.js makeSections, over the heights the
// game's paving stands at: the street scenery capture reads them off its pieces, capture-scenery.mjs
// trailSections) and the update's riders and pool (view.js createTrailLife).
//
// The record (export-scene.mjs exportTrailLife, the scene's trailLife.core file;
// game-trail-life.mjs trailRecord): { points: the trail's [x, z], width, rows: the paving's
// [inner, outer] tops at each section }.
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { advanceRider, createRiderStates, riderSpeed } from '../../waterfront/marina-trail/motion.mjs';

/** A bike drawn: [its place in the pool, its rider's id, x, y, z, heading, the pedals' phase, the wheels' roll]. */
export const TRAIL_ROW = 8;
/** The bikes view.js pools at the game's high quality (`low ? 4 : 8`): the headset draws as the high quality does. */
export const TRAIL_POOL = 8;
/** view.js update: a rider within this of the camera is near (and may have a bike); within the second, it eases to a safe pace. */
const TRAIL_NEAR_M = 155, TRAIL_PACE_M = 160;

/** The game's trail from its own points (alignment.mjs makeMarinaTrail's return, mirrored): { length, at(s, offset) }. */
export function trailOf(points) {
  const path = makePath(points.map((p) => p[0]), points.map((p) => p[1]));
  return {
    length: path.len,
    at(s, offset = 0) {
      const p = pathPoint(path, s),
        a = pathPoint(path, Math.max(0, s - 1.6)),
        b = pathPoint(path, Math.min(path.len, s + 1.6));
      const dx = b.x - a.x,
        dz = b.z - a.z,
        len = Math.hypot(dx, dz) || 1,
        tx = dx / len,
        tz = dz / len;
      return { x: p.x - tz * offset, z: p.z + tx * offset, heading: Math.atan2(tx, -tz) };
    },
  };
}

/**
 * The paving's height under a rider (view.js makeSections `height`, mirrored) on `trail`, over the
 * record's rows ([inner, outer] tops, a row every `step` from the start, as makeSections cuts it).
 */
export function sectionsOf(trail, rows, width) {
  const count = Math.ceil(trail.length / 2.5),
    step = trail.length / count,
    half = width / 2;
  if (rows.length !== count + 1) throw new Error(`the trail's paving has ${rows.length} rows, its sections ${count + 1}`);
  return {
    count,
    step,
    height(s, offset) {
      const index = Math.min(count - 1, Math.max(0, Math.floor(s / step))),
        t = Math.min(1, Math.max(0, s / step - index));
      const a = rows[index],
        b = rows[index + 1],
        u = (offset + half) / width;
      return (a[0] + (a[1] - a[0]) * u) * (1 - t) + (b[0] + (b[1] - b[0]) * u) * t;
    },
  };
}

/**
 * The trail's riders from the record. `step(dt, car, eye, walkers)` runs view.js's update for its
 * riders and bikes (main.js frame: `trailLife.update(dt, car, camera.position, promenade?.state.people
 * ?? [])`); `packed()` the bikes drawn after it (TRAIL_ROW each, the nearest rider's first);
 * `riders` the game's own rider states.
 */
export function createTrailLife(record) {
  const trail = trailOf(record.points);
  const sections = sectionsOf(trail, record.rows, record.width);
  const riders = createRiderStates(trail);
  const nearM = TRAIL_NEAR_M, paceM = TRAIL_PACE_M;
  // (view.js: the pool fills once the bikes' models load, sent for the first time a rider is near;
  // they arrive after that update at the soonest, as here: the app has them from the start)
  let pool = [], loading = false;
  const assigned = new Map();
  let drawn = [];
  return {
    trail,
    sections,
    riders,
    step(dt, car, eye, walkers) {
      if (loading && !pool.length) pool = Array.from({ length: TRAIL_POOL }, (_, i) => ({ place: i, visible: false }));
      const nearby = [];
      for (const r of riders) {
        const distance = Math.hypot(r.x - eye.x, r.z - eye.z);
        if (distance < nearM) nearby.push({ r, distance });
        const speed = distance < paceM ? riderSpeed(r, car, walkers, riders) : r.cruise;
        r.speed +=
          Math.sign(speed - r.speed) * Math.min(Math.abs(speed - r.speed), dt * (speed < r.speed ? 3.6 : 1.2));
        advanceRider(trail, r, dt);
      }
      if (nearby.length && !loading) loading = true;
      nearby.sort((a, b) => a.distance - b.distance);
      const visible = Math.min(pool.length, nearby.length);
      const selected = nearby.slice(0, visible).map((n) => n.r);
      for (const [r, bike] of assigned)
        if (!selected.includes(r)) {
          bike.visible = false;
          assigned.delete(r);
        }
      drawn = [];
      for (const r of selected) {
        let bike = assigned.get(r);
        if (!bike) {
          bike = pool.find((b) => !b.visible);
          assigned.set(r, bike);
          bike.visible = true;
        }
        drawn.push([bike.place, r.id, r.x, sections.height(r.station, r.offset), r.z, r.heading, r.phase, r.roll]);
      }
    },
    packed() {
      const out = new Float64Array(drawn.length * TRAIL_ROW);
      drawn.forEach((row, i) => out.set(row, i * TRAIL_ROW));
      return out;
    },
    info() {
      return { metres: trail.length, cyclists: riders.length, pool: pool.length, drawn: drawn.length };
    },
  };
}
