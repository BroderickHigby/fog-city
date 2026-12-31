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
// Since Dec 25 the view rides cyclists in the northbound Embarcadero's green bike lane too (lane.mjs, main.js
// `lane:makeBikeLane(routeCurbs.segments),laneTop:curbTop`): one way along the lane's painted line, slowing for what
// is ahead of them (the cab among them, one more rider only wider) and riding up onto the sidewalk when the cab comes
// into the lane (stepLaneRider, the game's own), on the same pool of bikes as the trail's riders, at the road's
// height or eased up to the kerb's stone top. Mirrored here (view.js update, under the drift guard): the cab's place
// in the lane, who is ahead, and the height a lane rider is drawn at.
//
// The record (export-scene.mjs exportTrailLife, the scene's trailLife.core file;
// game-trail-life.mjs trailRecord): { points: the trail's [x, z], width, rows: the paving's
// [inner, outer] tops at each section }.
//
// The view makes two kite fliers on the lawn beside the trail too (view.js createKites): each
// stands on the game's ground watching a kite over their head on its line, the kite swinging on
// the trail's own clock, drawn within 160 m of the camera; they are among the crowd's guests
// (main.js `guests`), drawn and given way to as the game's people are. Their places, their kites'
// swing and lines are mirrored here under the drift guard and held to the game's own createKites
// (tools/game-trail-life.mjs; tests/trail-life.spec-node.mjs); the kites' shapes and finishes are
// the game's, exported (export-scene.mjs exportTrailLife, trail-kites.fcm).
//
// Since Dec 29 each drawn rider is a person the crowd's tumble may throw off the bicycle (view.js: `r.person ??= {
// id: 907000 + r.id, type: 'cyclist', knockable: true, rides: true, v: 0 }`, main.js `promenade.state.others =
// runClub.people().concat(trailLife.cyclists(), ...)`; promenade/crowd.mjs meetPlayer: the car that touches the bicycle
// throws its rider, tumble.mjs knockOver). A fallen rider stops with their bike, keeps it while within sight, and the
// bike draws the fall (bikes.js `fallen`) until they have walked back to it and ride on. Mirrored here (view.js update,
// under the drift guard); the bike's own lines run on a skeleton made from the record's bodies (core/trail-falls.mjs).
// The record's `bodies` (export-scene.mjs since Dec 31): each rider body's joints, their rests and its pedalling keys.
import { Euler, Matrix4 } from 'three';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { advanceRider, createRiderStates, riderSpeed } from '../../waterfront/marina-trail/motion.mjs';
import { createLaneRiders, stepLaneRider } from '../../waterfront/marina-trail/lane.mjs';
import { cordBasis } from './cords.mjs';
import { createTrailFalls } from './trail-falls.mjs';

/** A bike drawn: [its place in the pool, its rider's id, x, y, z, heading, the pedals' phase, the wheels' roll]. */
export const TRAIL_ROW = 8;
/** The bikes view.js pools at the game's high quality (`low ? 4 : 8`): the headset draws as the high quality does. */
export const TRAIL_POOL = 8;
/** view.js update: a rider within this of the camera is near (and may have a bike); within the second, it eases to a safe pace. */
const TRAIL_NEAR_M = 155, TRAIL_PACE_M = 160;
/**
 * view.js createKites: where the two kite fliers stand (x, z), the first one's id (the second's is
 * the next), and how near the camera must be for their kites and lines to be drawn.
 */
export const TRAIL_KITES = Object.freeze({ spots: Object.freeze([[-3897, -1235], [-4150, -1217]]), firstId: 906201, viewM: 160 });
/** The kinds a piece of the kites names (each flier's kite, a piece of a line) and the numbers a piece takes, as core/kites.mjs packs them. */
export const TRAIL_KITE_KINDS = Object.freeze(['kite-0', 'kite-1', 'line']);
export const TRAIL_KITE_PART = 14;
/** The points a kite's line runs through (view.js: a line of three points, from the flier's hands by its middle to the kite). */
export const TRAIL_KITE_POINTS = 3;

/**
 * The kite fliers as view.js createKites makes them, among the crowd's guests: on `ground` (main.js
 * `ground`) at their spots, facing a little west of north, still, watching their kites; people the
 * crowd's tumble can knock over, as today's game marks them.
 */
export function trailFliers(ground) {
  return TRAIL_KITES.spots.map(([x, z], i) => {
    const y = ground(x, z) + 0.05,
      person = {
        id: TRAIL_KITES.firstId + i,
        x,
        y,
        z,
        heading: -0.25,
        v: 0,
        visible: true,
        activity: 'watching',
        role: 'kite flier',
        // (a person of another module the crowd's tumble may knock over, promenade/tumble.mjs; crowd.mjs
        // takes none without it)
        knockable: true,
      };
    return person;
  });
}

/**
 * A flier's kite and line at the trail's clock `t` (view.js createKites `update`, mirrored): the
 * kite's place, its turn (three's Euler, x then y then z, as the group's rotation is set) and the
 * line's three points.
 */
export function trailKitePose(flier, i, t) {
  const { x, y, z } = flier;
  const a = t * 0.49 + i * 3;
  const kite = [
    x + 3 + 1.7 * Math.sin(a),
    y + 6.4 + 0.65 * Math.sin(a + 0.7),
    z - 6 - 0.8 * Math.cos(a * 0.7),
  ];
  const turn = [-0.27, 0.12, 0.21 * Math.sin(a)];
  const line = [
    [x + 0.18, y + 1, z - 0.18],
    [(x + kite[0]) / 2, y + 3.35, z - 3.1],
    [kite[0], kite[1], kite[2]],
  ];
  return { kite, turn, line };
}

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
 * The paving's height under a rider (sections.mjs makeSections `height`, mirrored) on `trail`, over the
 * record's rows ([inner, outer] tops, a row every `step` from the start, as makeSections cuts it):
 * since Dec 30 on the two triangles paving.mjs draws a piece as (sections.mjs TRIANGLES and `weights`).
 */
/** sections.mjs: how much each of a piece's four corners counts at (u, t), 0 to 1 from the inner to the outer edge and from this section to the next. */
const weights = (u, t) => (u + t <= 1 ? [1 - u - t, u, t, 0] : [0, 1 - t, 1 - u, u + t - 1]);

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
        [w0, w1, w2, w3] = weights((offset + half) / width, t);
      return a[0] * w0 + a[1] * w1 + b[0] * w2 + b[1] * w3;
    },
  };
}

/** view.js update: the bike lane's riders within this of the camera are seen (they slow for the end of the lane, and meet the cab). */
const LANE_SEEN_M = 170;

/**
 * The trail's riders from the record. `step(dt, car, eye, walkers)` runs view.js's update for its
 * riders and bikes (main.js frame: `trailLife.update(dt, car, camera.position, promenade?.state.people
 * ?? [])`); `packed()` the bikes drawn after it (TRAIL_ROW each, the nearest rider's first);
 * `riders` the game's own rider states. With `ground` (main.js `ground`) the kite fliers stand on
 * it (`fliers`, the crowd's guests) and their kites fly on the trail's clock (`kitesPacked()`);
 * without it there are none. With `lane` (lane.mjs makeBikeLane) and `ground`, the bike lane's riders
 * ride too (`laneRiders`), up onto `laneTop` (main.js `curbTop`) as they make way. `cyclists()` the
 * drawn riders as people the crowd's tumble may throw off; with the record's `bodies`, a thrown one's
 * joints as drawn (`pointsNow`) and their bike's fall (`fallsPacked()`, core/trail-falls.mjs).
 */
export function createTrailLife(record, { ground = null, lane = null, laneTop = null } = {}) {
  const trail = trailOf(record.points);
  const sections = sectionsOf(trail, record.rows, record.width);
  const riders = createRiderStates(trail);
  // (view.js: `laneRiders = lane && !low ? createLaneRiders(lane) : [], onLane = [], cab = {}`: the headset is not low)
  const laneRiders = lane && ground ? createLaneRiders(lane) : [], onLane = [], cab = {};
  const nearM = TRAIL_NEAR_M, paceM = TRAIL_PACE_M;
  const fliers = ground ? trailFliers(ground) : [];
  // (view.js update: `clock += dt;` and then `kites.forEach((k) => k.update(clock, camera));`, each
  // kite and its line drawn while the camera is within 160 m of its flier)
  let clock = 0;
  const kites = fliers.map(() => ({ visible: false, pose: null }));
  const euler = new Euler(), matrix = new Matrix4();
  // (view.js: the pool fills once the bikes' models load, sent for the first time a rider is near;
  // they arrive after that update at the soonest, as here: the app has them from the start)
  let pool = [], loading = false;
  const assigned = new Map();
  let drawn = [], fallen = [];
  // (bikes.js createBicycle: each bike's `points` and `fallen`, on its own skeleton; none without the record's bodies)
  const falls = record.bodies?.length ? createTrailFalls(record.bodies) : null;
  const pointsOf = Array.from({ length: TRAIL_POOL }, (_, place) => () => falls.points(place));
  return {
    trail,
    sections,
    riders,
    laneRiders,
    fliers,
    step(dt, car, eye, walkers) {
      clock += dt;
      fliers.forEach((f, i) => {
        const k = kites[i];
        k.visible = Math.hypot(eye.x - f.x, eye.z - f.z) < TRAIL_KITES.viewM;
        if (!k.visible) return;
        k.pose = trailKitePose(f, i, clock);
      });
      if (loading && !pool.length) pool = Array.from({ length: TRAIL_POOL }, (_, i) => ({ place: i, visible: false }));
      const nearby = [];
      for (const r of riders) {
        if (r.person?.fall) { r.speed = 0; if (Math.hypot(r.x - eye.x, r.z - eye.z) < nearM) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }
        const distance = Math.hypot(r.x - eye.x, r.z - eye.z);
        if (distance < nearM) nearby.push({ r, distance });
        const speed = distance < paceM ? riderSpeed(r, car, walkers, riders) : r.cruise;
        r.speed +=
          Math.sign(speed - r.speed) * Math.min(Math.abs(speed - r.speed), dt * (speed < r.speed ? 3.6 : 1.2));
        advanceRider(trail, r, dt);
      }
      if (laneRiders.length) {
        // (the car takes a place in the lane like one more rider, only wider)
        Object.assign(cab, { x: car.x, z: car.z, heading: car.heading, speed: car.speed, reach: 1.7 });
        onLane.length = 0;
        for (const r of laneRiders) if (Math.hypot(r.x - eye.x, r.z - eye.z) < LANE_SEEN_M) onLane.push(r);
        const ahead = [cab, ...onLane];
        for (const r of laneRiders) {
          const distance = Math.hypot(r.x - eye.x, r.z - eye.z), seen = distance < LANE_SEEN_M;
          if (r.person?.fall) { r.speed = 0; if (seen) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }
          if (distance < nearM) nearby.push({ r, distance });
          stepLaneRider(lane, r, dt, { car: seen ? car : null, seen, safe: seen ? riderSpeed(r, null, walkers, ahead, 0.85) : r.cruise });
        }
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
        let y;
        if (r.lane) {
          const road = ground(r.x, r.z);
          y = road + ((r.up > 0.3 ? laneTop?.(r.x, r.z) ?? road : road) - road) * Math.min(1, Math.max(0, (r.up - 0.3) / 0.2));
        } else y = sections.height(r.station, r.offset);
        drawn.push([bike.place, r.id, r.x, y, r.z, r.heading, r.phase, r.roll]);
        // The rider for promenade/tumble.mjs: thrown off when the car touches the bicycle.
        const w = (r.person ??= { id: 907000 + r.id, type: 'cyclist', knockable: true, rides: true, v: 0 });
        w.pointsNow = falls ? pointsOf[bike.place] : undefined;
        if (w.fall) { falls?.fallen(bike.place, w, r.x, y, r.z, r.heading, r.phase, dt); continue; }
        w.x = r.x; w.y = y; w.z = r.z; w.heading = r.heading;
        falls?.riding(bike.place, r.x, y, r.z, r.heading, r.phase);
      }
      fallen = [];
      if (falls) for (const row of drawn) falls.pack(row[0], fallen);
    },
    /** The cyclists as drawn, for promenade/tumble.mjs (view.js `cyclists`). */
    cyclists: () => [...assigned.keys()].map((r) => r.person).filter(Boolean),
    /** The fallen bikes drawn after the last step (core/trail-falls.mjs TRAIL_FALL_HEAD and TRAIL_FALL_JOINT a joint each), or none. */
    fallsPacked: () => Float64Array.from(fallen),
    packed() {
      const out = new Float64Array(drawn.length * TRAIL_ROW);
      drawn.forEach((row, i) => out.set(row, i * TRAIL_ROW));
      return out;
    },
    /**
     * The kites drawn after the last step, TRAIL_KITE_PART numbers a piece as core/kites.mjs packs
     * them ([kind, tint, basis columns X, Y, Z, place]): each kite shown, then its line's two pieces.
     */
    kitesPacked() {
      const out = [];
      const put = (kind, X, Y, Z, P) => out.push(kind, 0, ...X, ...Y, ...Z, ...P);
      const line = TRAIL_KITE_KINDS.indexOf('line');
      kites.forEach((k, i) => {
        if (!k.visible) return;
        const e = matrix.makeRotationFromEuler(euler.set(...k.pose.turn)).elements;
        put(TRAIL_KITE_KINDS.indexOf(`kite-${i}`), [e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]], k.pose.kite);
        for (let j = 0; j + 1 < TRAIL_KITE_POINTS; j++) {
          const [X, Y, Z] = cordBasis(k.pose.line[j], k.pose.line[j + 1]);
          put(line, X, Y, Z, k.pose.line[j]);
        }
      });
      return Float64Array.from(out);
    },
    /** The kites as the last step left them, for the tests: each one's showing, place, turn and line. */
    kitesFrame: () => kites.map((k) => ({ visible: k.visible, ...(k.visible ? k.pose : {}) })),
    info() {
      return { metres: trail.length, cyclists: riders.length, laneCyclists: laneRiders.length, laneMetres: lane && laneRiders.length ? lane.length : 0, pool: pool.length, drawn: drawn.length, kiteFliers: fliers.length,
        kites: kites.filter((k) => k.visible).length, fallen: [...assigned.keys()].filter((r) => r.person?.fall).length };
    },
  };
}
