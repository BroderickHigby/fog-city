// The race's own effects as the web game makes them (waterfront/race/fx.js, "Race Dax: the race's own
// effects"): the tyre smoke a drifting or spinning car leaves (race/tyre-smoke.mjs), the rubber a
// drift lays on the road for a minute (drift-visuals/skid-marks.mjs), the sparks off the side that
// met a wall or a car, and the boost's flames at the rear bumpers of the player's car and Dax's.
// fx.js is a render module (each part one three.js draw); its update keeps the pure parts' state
// and decides, each drawn frame, which car smokes, lays rubber, throws sparks or shows its flames.
// That glue is mirrored here, line for line, and run once a tick after the car's step on the tick's
// own clock (visionos/tests/drift-guard.spec-node.mjs holds the lines it copies); the game's own
// tyre-smoke.mjs and skid-marks.mjs make and move the smoke and the marks as they are.
//
// What the app draws comes out packed: each puff's place and look (tyre-smoke.mjs look(): its size,
// width and alpha now, its middle's height), the marks laid since the last read, the live sparks
// and the two flames. The smoke view's own work (tyre-smoke-view.js write: each puff an upright
// quad facing the camera, thinned near the camera, round the player's car and far off) is the
// app's, for the head that sees it (FogCityDriveKit RaceSmoke, tested against the game's view).
//
// The headset is not a phone: fx.js's FULL (pageQuality not 'low'), so a hit sparks in any phase of
// a race and a car that slides with no drift state smokes by its slip.
//
// Not carried: the camera's cue (its FOV push, swing, slide and shake: the headset's view is the
// player's own head), the speed lines and the road's grit at speed (screen layers), the body's lean in
// a drift (it would roll the cockpit round the player), the wet road's spray (the drive is dry), the
// bottle's flash, which only a trailer's test hook calls (race/index.js `test({ nosFlash })`), the
// small pieces off a hard hit (car-finish/bits-view.js), the dust off turf and sand (car-finish/dust.mjs:
// the race hands no tyre patches here), a landing's dust and sparks (fx.js thump, from main.js's
// touchdown) and the burst's first push drawn (fx.js ignite: its sparks are made here, so the
// effects' generator runs on as the game's, and kept, not drawn); and the effects outside a race
// (fx.js runs in free driving too: the slide's smoke, a hit's sparks).
import { createSmoke, emitTyres, stepSmoke, stopTyres, look } from '../../waterfront/race/tyre-smoke.mjs';
import { createSkids, layMarks } from '../../waterfront/drift-visuals/skid-marks.mjs';
import { FX } from '../../waterfront/race/fx.js';
import { BOOST, firing } from '../../waterfront/race/boost.mjs';
import { daxPoseAt } from '../../waterfront/race/rival-driver.mjs';

/** fx.js: `const FULL = pageQuality.level !== 'low';` (the headset is not a phone) */
const FULL = true;
/** fx.js update's `carVel`: the car's way at its speed, level (`carVel.set(Math.sin(car.heading ?? 0) * v, 0, -Math.cos(car.heading ?? 0) * v)`). */
const velocityOf = (car) => { const v = car.speed ?? 0; return { x: Math.sin(car.heading ?? 0) * v, z: -Math.cos(car.heading ?? 0) * v }; };

/** A puff in raceFxPacked(): the player's own (1) or another car's, smoke (0) or spray (1), where it is (x, its middle's height y, z), its look now (size: m tall, width m, alpha), its turn, its shape in the atlas (0..3), mirrored or not, and the way its trail runs (dirx, dirz). */
export const SMOKE_ROW = Object.freeze(['own', 'kind', 'x', 'y', 'z', 'size', 'width', 'alpha', 'rot', 'shape', 'flip', 'dirx', 'dirz']);
/** raceFxPacked()'s head: how many puffs, new marks and sparks follow; whether the marks' ring was emptied before these marks (a new race); the effects' clock now (s), which a mark's `born` is on. */
export const FX_HEAD = Object.freeze(['puffs', 'marks', 'sparks', 'cleared', 'now']);
/** A mark laid since the last read (skid-marks.mjs layMarks): its middle, the unit vector along it, its length and width (m), how dark (0..1), when it was laid (the effects' clock). */
export const SKID_ROW = Object.freeze(['x', 'y', 'z', 'ax', 'ay', 'az', 'len', 'width', 'strength', 'born']);
/** A live spark: where it is, its velocity (m/s), its age and life (s), its width's factor (fx.js `k.wide ?? 1`). */
export const SPARK_ROW = Object.freeze(['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'wide']);
/** A flame pair (the player's, then Dax's): shown (0, 1 while a burst fires, 2 in its first punch), the car's place and heading, and the flicker now. */
export const FLAME_ROW = Object.freeze(['on', 'x', 'y', 'z', 'heading', 'flicker']);

/**
 * `ground(x, z)`: the road's height (main.js `ground`, which the race hands fx.js); `surface(x, z)`:
 * the driving surface's kind (main.js `surface.kind`: marks only on 'pavement').
 */
export function createSliceRaceFx({ ground = null, surface = null } = {}) {
  const K = FX.sparks, U = FX.burst, G = FX.grab;
  // (fx.js createRaceFx: `createSmoke(11)`, `createSkids()`, its own spark list and generator, seeded 11)
  let smokeSim = createSmoke(11), skids = createSkids();
  let sparkList = [], burstList = [];
  let seconds = 0, rng = 11, lastContact = 0, lit = false;
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  let laid = [], cleared = true;
  const flames = { player: null, dax: null };
  // (the road's puddles: the drive is dry, so spray is never thrown and they are never asked)
  const puddleAt = null;

  /** Rubber from a drifting car's wheels (none on grass; darker on a hard slide). */
  function marksFrom(key, car, drifting, dt, level = 0, wet = 0) {
    for (const k of layMarks(skids, key, car, { drifting: Boolean(drifting) && car.x !== undefined, level, wet, now: seconds, ground, surface })) laid.push(k);
  }
  /** Sparks off the side that met the wall (where the body was touched, when the hit says: scuffs.mjs hitBetween). */
  function sparksFrom(car, hit) {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
    const side = hit.side || 1, v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
    const n = Math.min(K.perHit, Math.round(8 + hit.speed * 2.5));
    const hx = hit.x !== undefined ? hit.x : side * .95, hz = hit.x !== undefined ? -hit.z : 0;
    const len = Math.hypot(hx, hz) || 1, ox = (rx * hx + fx * hz) / len, oz = (rz * hx + fz * hz) / len;
    // (fx.js: `bits?.burst(...)`, the small pieces: not carried; they draw on their own generator)
    for (let i = 0; i < n; i++) {
      const along = hz + (rand() - .5) * 1.1;
      const x = car.x + fx * along + rx * hx, z = car.z + fz * along + rz * hx;
      const s = K.speed * (.4 + rand()), back = -(.3 + rand() * .5);
      if (sparkList.length >= K.count) sparkList.shift();
      sparkList.push({ x, y: (car.y ?? 0) + .25 + rand() * .3, z, floor: (car.y ?? 0) + .02, vx: fx * (v * .5 + back * s) + ox * s * .5, vz: fz * (v * .5 + back * s) + oz * s * .5, vy: 1 + rand() * 3, age: 0, life: K.life * (.6 + rand() * .8) });
    }
  }
  /**
   * fx.js ignite, the first hard push of a burst: sparks from the two exhausts and vapour (its flash,
   * puffs and screen edge are the page's). Made here so the effects' generator runs on as the game's;
   * the sparks are kept (`bursts`), not drawn.
   */
  function ignite(car, carVel) {
    const fx0 = Math.sin(car.heading), fz0 = -Math.cos(car.heading), y = (car.y ?? 0) + .45;
    for (const side of [-1, 1]) {
      const x = car.x - fx0 * 2.4 - fz0 * .42 * side, z = car.z - fz0 * 2.4 + fx0 * .42 * side;
      for (let i = 0; i < U.sparks; i++) {
        if (burstList.length >= U.pool) burstList.shift();
        const back = 5 + rand() * 13, out = (rand() - .5) * 5, hot = rand();
        burstList.push({ x, y, z, vx: carVel.x * U.carry - fx0 * back - fz0 * out, vy: .4 + rand() * 3, vz: carVel.z * U.carry - fz0 * back + fx0 * out, age: 0, life: U.life * (.6 + rand() * .6),
          r: hot > .6 ? 1 : .5, g: hot > .6 ? .75 : .85, b: hot > .6 ? .35 : 1 });
      }
    }
    // (the vapour's three puffs: two draws for where each starts, two for its drift)
    for (let n = 0; n < U.puffs; n++) { rand(); rand(); rand(); rand(); }
  }
  /** fx.js placeFlame: shown while the burst fires, at the car, its flicker by the effects' clock. */
  function placeFlame(name, pose, on) {
    if (!(on && pose)) { flames[name] = null; return; }
    const flicker = .8 + .35 * Math.sin(seconds * 47 + pose.x) * Math.sin(seconds * 31) + .15 * Math.sin(seconds * 91);
    flames[name] = { on, x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, flicker };
  }
  /** A car's tyres this frame: smoke while it drifts (or spins), spray on a wet road. */
  function tyres(key, pose, drifting, loose, wet, dt, level = 0, burn = 0) {
    if (!drifting && !loose && !(burn > 0) && wet < .2) { stopTyres(smokeSim, key); return; }
    emitTyres(smokeSim, key, pose, { smoking: drifting || loose || burn > 0, loose, wet, ground, puddleAt, dt, level, burn });
  }
  // (a trailer launch burn-out, race test launchBurn: each car's burn while it is still slower than `top` m/s; never in a race of the game's own)
  const burnOf = (s, pose) => (s.burn > 0 && pose && Math.hypot(pose.speed ?? 0, pose.lateral ?? 0) < (s.burnTop ?? 14) ? s.burn : 0);

  /**
   * fx.js update, its smoke, marks, sparks and flames, once a tick. s: { car (the player's car),
   * drift (its race car's drift), boost (0, 1, 2), dax (his pose or null), daxBoost, daxDrift,
   * daxLoose, others [{ key, pose, drift, loose }], wet, hit ({ speed, side } or null) }; `camera`:
   * where the view stands ({ position: { x, z } }), for the field's smoke past FX.smokeFar m.
   */
  function update(dt, s, camera = null) {
    seconds += dt;
    const car = s.car;
    const wet = s.wet ?? 0;
    const playerDrift = car && s.drift?.phase === 'drift' && Math.hypot(car.speed ?? 0, car.lateral ?? 0) > 8;
    if (car) {
      const lvl = s.drift?.level ?? 0;
      // (fx.js: outside a race the car slides by its tyres alone, with no drift state: its slip says so)
      const freeSlide = !s.racing && FULL && Math.abs(car.speed ?? 0) > 11 ? Math.min(1, Math.max(0, (Math.abs(car.lateral ?? 0) - 1.6) / 2.6)) : 0;
      // (rubber smokes on pavement only: with both rear tires on turf or sand it is dust)
      const onSoft = FULL && [2, 3].every((i) => (s.tires?.[i]?.surface ?? 'pavement') !== 'pavement');
      tyres('player', car, !onSoft && (playerDrift || freeSlide > 0), false, wet, dt, lvl, onSoft ? 0 : Math.max(burnOf(s, car), freeSlide));
      marksFrom('player', car, playerDrift || burnOf(s, car) > .3, dt, lvl, wet);
      if (s.hit && (s.racing || FULL) && s.hit.speed > 1.2 && seconds - lastContact > .05) { sparksFrom(car, s.hit); lastContact = seconds; }
    }
    const dax = s.dax, daxDrift = dax && s.daxDrift?.phase === 'drift' && Math.hypot(dax.speed ?? 0, dax.lateral ?? 0) > 8;
    if (dax) {
      tyres('dax', dax, daxDrift, Boolean(s.daxLoose), wet, dt, s.daxDrift?.level ?? 0, burnOf(s, dax));
      marksFrom('dax', dax, daxDrift || s.daxLoose || burnOf(s, dax) > .3, dt, s.daxDrift?.level ?? 0, wet);
    } else marksFrom('dax', {}, false, dt);
    // The rest of the field: smoke and marks of their own (none from a car past FX.smokeFar m from the camera).
    for (const o of s.others ?? []) {
      const p0 = o.pose, ov = Math.hypot(p0.speed ?? 0, p0.lateral ?? 0), od = o.drift?.phase === 'drift' && ov > 8;
      const far = camera ? Math.hypot(p0.x - camera.position.x, p0.z - camera.position.z) > FX.smokeFar : false;
      if (far) stopTyres(smokeSim, o.key); else tyres(o.key, p0, od, Boolean(o.loose), wet, dt, o.drift?.level ?? 0, burnOf(s, p0));
      marksFrom(o.key, p0, od || o.loose || burnOf(s, p0) > .3, dt, o.drift?.level ?? 0, wet);
    }
    // The smoke and spray: they age, swell, thin and drift.
    stepSmoke(smokeSim, dt);
    // Sparks: fly, fall, die.
    for (let i = sparkList.length - 1; i >= 0; i--) { const k = sparkList[i]; k.age += dt; if (k.age >= k.life) sparkList.splice(i, 1); }
    for (const k of sparkList) {
      k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.vy -= 9.8 * dt;
      // (they bounce off the floor they were struck over)
      if (k.road) k.floor = ground(k.x, k.z) + k.road;
      if (k.y < k.floor && (k.road || k.vy < 0)) { k.y = k.floor; k.vy = Math.abs(k.vy) * .35; k.vx *= .7; k.vz *= .7; }
    }
    // (fx.js: a car thrown over by a rocket turns in the air; the headset's cars are never thrown over)
    const own = car;
    if (own && s.boost > 1 && !lit) ignite(own, velocityOf(own));
    lit = s.boost > 1;
    placeFlame('player', own, s.boost);
    placeFlame('dax', s.dax, s.daxBoost);
    // (the burst's sparks, as fx.js ages them after the flames, on the grab's clock: they die)
    const gdt = Math.min(dt, G.step);
    for (let i = burstList.length - 1; i >= 0; i--) { const k = burstList[i]; k.age += gdt; if (k.age >= k.life) burstList.splice(i, 1); }
  }

  /** A new race (main.js's restart makes the race's effects anew with the page): nothing smokes, no rubber, no sparks. */
  function reset() {
    smokeSim = createSmoke(11); skids = createSkids(); sparkList = []; burstList = [];
    seconds = 0; rng = 11; lastContact = 0; lit = false;
    laid = []; cleared = true;
    flames.player = flames.dax = null;
  }

  return {
    update, reset,
    /**
     * All of it in one array (read once a tick while a race runs): FX_HEAD, then the puffs now
     * (SMOKE_ROW each, in the smoke's own order), the marks laid since the last read (SKID_ROW each;
     * reading takes them), the live sparks (SPARK_ROW each) and the player's flames, then Dax's
     * (FLAME_ROW each, all 0 while hidden).
     */
    packed() {
      const list = smokeSim.list, H = FX_HEAD.length, S = SMOKE_ROW.length, M = SKID_ROW.length, P = SPARK_ROW.length, F = FLAME_ROW.length;
      const out = new Float64Array(H + list.length * S + laid.length * M + sparkList.length * P + 2 * F);
      out[0] = list.length; out[1] = laid.length; out[2] = sparkList.length; out[3] = cleared ? 1 : 0; out[4] = seconds;
      let o = H;
      for (const p of list) {
        const L = look(p);
        out[o] = p.owner === 'player' ? 1 : 0; out[o + 1] = p.kind === 'spray' ? 1 : 0;
        out[o + 2] = p.x; out[o + 3] = p.floor + L.mid; out[o + 4] = p.z;
        out[o + 5] = L.size; out[o + 6] = L.width; out[o + 7] = L.alpha;
        out[o + 8] = p.rot ?? 0; out[o + 9] = p.shape; out[o + 10] = p.flip ? 1 : 0; out[o + 11] = p.dirx; out[o + 12] = p.dirz;
        o += S;
      }
      for (const k of laid) { for (let j = 0; j < M; j++) out[o + j] = k[SKID_ROW[j]]; o += M; }
      for (const k of sparkList) { for (let j = 0; j < P; j++) out[o + j] = k[SPARK_ROW[j]] ?? 1; o += P; }
      for (const f of [flames.player, flames.dax]) { if (f) for (let j = 0; j < F; j++) out[o + j] = f[FLAME_ROW[j]]; o += F; }
      laid = []; cleared = false;
      return out;
    },
    /** How much there is (for the tests and the log). */
    info: () => ({ seconds, puffs: smokeSim.list.length, own: smokeSim.list.filter((p) => p.owner === 'player').length, marks: skids.laid, refused: skids.refused,
      sparks: sparkList.length, bursts: burstList.length, flame: Boolean(flames.player), daxFlame: Boolean(flames.dax) }),
    /** The tests' view of the state the game's own code keeps: the smoke's particles, the skids, the sparks. */
    get sim() { return smokeSim; },
    get skids() { return skids; },
    get sparks() { return sparkList; },
    get bursts() { return burstList; },
    get seconds() { return seconds; },
  };
}

/**
 * What race/index.js's frame hands fx.update, from a race (core/race-session.mjs): the player's car
 * and its race car's drift and burst, Dax (the field's first, drawn apart from the rest) and the
 * others, each at its tick's pose (alpha 1), and a hit the last tick met.
 */
export function raceFxInput(car, raceCar, rivals, hit, racing = true) {
  const b = raceCar.boost;
  const it = rivals.find((r) => r.key === 'race:dax') ?? null, dax = it ? it.d : null;
  // (race/index.js frame: `(staged ? staged.others : dax || afterField ? others : [])`, each `pose: daxPoseAt(it.d, alpha)`;
  // none is ever knocked loose here, loose-cars.mjs `placed`: no rockets)
  const fieldPoses = (dax ? rivals.filter((r) => r !== it) : []).map((r) => ({ key: r.key, pose: daxPoseAt(r.d, 1), drift: r.d.rc.drift, loose: Boolean(r.d.loose), placed: false }));
  return {
    racing, car, drift: raceCar.drift, boost: firing(b) ? (b.fresh && b.t < BOOST.punchSeconds ? 2 : 1) : 0,
    dax: dax ? daxPoseAt(dax, 1) : null, daxBoost: dax && !dax.susp?.tumble && firing(dax.rc.boost) ? 1 : 0, daxDrift: dax?.rc.drift ?? null, daxLoose: Boolean(dax?.loose),
    others: nearestTo(fieldPoses, car).map((o) => ({ key: o.key, pose: o.pose, drift: o.drift, loose: o.loose })),
    // (race/index.js hands the player's four tyre patches, `tires`: not here, so no dust off turf: see the head)
    wet: 0, tires: null, hit: car ? hit : null,
  };
}

/** race/index.js: `const FX_CARS = handheld ? 5 : 8;` the field's cars that smoke and lay rubber (the headset is not handheld). */
export const FX_CARS = 8;
/** (race/index.js nearestTo: the field's cars nearest the viewer, not those knocked loose, when there are more than FX_CARS) */
function nearestTo(poses, viewer) {
    const on = poses.filter((o) => !o.placed);
    if (on.length <= FX_CARS || !viewer) return on;
    const far = (o) => (o.pose.x - viewer.x) ** 2 + (o.pose.z - viewer.z) ** 2;
    return on.sort((a, b) => far(a) - far(b)).slice(0, FX_CARS);
}
