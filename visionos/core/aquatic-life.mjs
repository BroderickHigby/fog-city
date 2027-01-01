// The people at Aquatic Park as the web game's waterfront/aquatic-park/life.js keeps them: about forty
// park-life figures who sit on the bleachers and the beach steps, walk both promenades there and back,
// sit and lie on towels on the sand, stand at the water's edge and row the club boats. The game hands
// them to park-life/near-crowd.js livingCrowd (`livingCrowd(group, figures, people, { centre: [-2660,
// -1240], radius: 230 })`) inside the site's detail group (marina-landmarks/index.js: `sites['aquatic-park']
// .detail.add(life.group)`), so on a computer they are drawn at their places of the start from the time
// the site's detail shows (within its detail range of the cove), live while the camera is within 230 m of
// the cove, and left as they stand when it goes. Those within 70 m are persons the car can knock over.
//
// Word for word (the drift guard pins the lines): life.js lifeSpots, paceOf and the cast and people(t) of
// aquaticLife; near-crowd.js livingCrowd's step; marina-landmarks/index.js's site and its detail's rule.
// The eye is the cab's, as everywhere here. The nearest are chosen for the game's skinned bodies as
// near-crowd.js chooses them on a computer (core/crowd-bodies.mjs: bodies()), those sitting and lying too.
// Not carried: the contact shadows (the bodies cast the system's).
import { lie, sit, sitBench, stand, walk } from '../../waterfront/park-life/moves.mjs';
import { seatingBanks, standPoint, standTop } from '../../waterfront/aquatic-park/stands-site.mjs';
import { STEPS, beachY, lowerWalkY, shoreAt } from '../../waterfront/aquatic-park/site.mjs';
import { BOATS, TOWELS, stream, towelSpot, waterEdge } from '../../waterfront/aquatic-park/life-geometry.js';
import { crowdMember, alive, thereAndBack, crowdIds, createCrowdMeeting, drawFigure, restLayout, packFigures, NEAR_CROWD } from './near-crowd.mjs';
import { partRecorder } from './park-life.mjs';
import { createCrowdBodies } from './crowd-bodies.mjs';

/**
 * life.js `livingCrowd(group, figures, people, { centre: [-2660, -1240], radius: 230 })`; marina-landmarks/index.js
 * `'aquatic-park': { centre: [-2660, -1250], radius: 235, detailRange: 215 }` and its BUDGET's `near: 420`.
 */
export const AQUATIC_LIFE = Object.freeze({
  centre: [-2660, -1240], radius: 230, site: Object.freeze({ centre: [-2660, -1250], radius: 235, detailRange: 215 }), near: 420,
  group: 9002, activity: 'aquatic-park', venue: 'cove',
});
/** park-life/index.js: `const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;` (the headset's spacing here starts at near-crowd.js's FOLKS_M) */
const LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;

const face = (fx, fz) => Math.atan2(fx, -fz);
/** The shore's direction (east along the beach) at x. */
function along(x) {
  const a = shoreAt(x - 1), b = shoreAt(x + 1), dx = 2, dz = b.z - a.z, l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
}

const PACE_M = 14;
/** life.js lifeSpots, word for word: every person: { x, y, z, heading, pose(d), seed, height, walk? }. walk(s): the place s metres along the walk. */
export function lifeSpots() {
  const r = stream(90210), spots = [];
  const add = (x, y, z, heading, pose, extra = {}) => spots.push({ x, y, z, heading, pose, seed: Math.floor(r() * 1e9), height: 1.58 + r() * .3, build: r() * 2 - 1, ...extra });
  const stair = STEPS.count * STEPS.run;
  // The bleachers, facing the bay: a seat on one tier, the feet on the tier below.
  for (const [bank, n] of [[seatingBanks[1], 5], [seatingBanks[2], 4], [seatingBanks[0], 1]]) {
    for (let i = 0; i < n; i++) {
      const s = .06 + .88 * r(), row = 1 + Math.floor(r() * (bank.rows - 2));
      const t = (row + .2) / bank.rows, [x, z] = standPoint(bank, s, t), [fx, fz] = standPoint(bank, s, 0);
      const [bx, bz] = standPoint(bank, s, 1);
      add(x, standTop(bank, row), z, face(fx - bx, fz - bz), (d) => sitBench(d, { seat: bank.rise, bend: .1 + r() * .1 }));
    }
  }
  // The upper and lower promenades, people walking both ways.
  for (let i = 0; i < 6; i++) {
    const x = -2790 + r() * 300, s = shoreAt(x), [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r(), off = 1.2 + r() * (s.walk - 2);
    const at = (m) => { const q = shoreAt(x + ux * dir * m); return [x + ux * dir * m, q.y, q.z + Math.min(off, q.walk - .6)]; };
    add(x, s.y, s.z + off, face(ux * dir, uz * dir), (d, m = 0) => walk(d, ph + m / (1.16 * d.H / 1.72)), { walk: at });
  }
  for (let i = 0; i < 5; i++) {
    const x = -2750 + r() * 250, s = shoreAt(x);
    if (s.lower < 1.5) continue;
    const [ux, uz] = along(x), dir = r() < .5 ? 1 : -1, ph = r();
    const part = .3 + .4 * r();
    const at = (m) => { const q = shoreAt(x + ux * dir * m); return [x + ux * dir * m, lowerWalkY(q), q.z - stair - q.lower * part]; };
    add(x, lowerWalkY(s), s.z - stair - s.lower * part, face(ux * dir, uz * dir), (d, m = 0) => walk(d, ph + m / (1.16 * d.H / 1.72)), { walk: at });
  }
  // Sitting on the beach steps, looking out over the cove.
  for (let i = 0; i < 4; i++) {
    // Seat on tread j near its edge, feet on tread j + 1 below.
    const x = -2740 + r() * 200, s = shoreAt(x), j = Math.floor(r() * 3), [ux, uz] = along(x);
    add(x, s.y - (j + 2) * STEPS.rise, s.z - (j + 1) * STEPS.run + .25, face(uz, -ux), (d) => sitBench(d, { seat: STEPS.rise }));
  }
  // On the towels, and at the water's edge.
  for (const [k, t] of TOWELS.entries()) {
    const { x, z, turn, section, d } = towelSpot(t);
    const y = beachY(section, d);
    const pose = k % 3 === 0 ? (dd) => lie(dd, 'back') : k % 3 === 1 ? (dd) => sit(dd, 'knees') : (dd) => sit(dd, 'legs');
    add(x, y, z, turn + Math.PI / 2 + (k % 3 === 0 ? 0 : Math.PI), pose, { swim: true });
  }
  for (let i = 0; i < 3; i++) {
    const x = -2720 + r() * 200, s = shoreAt(x), z = waterEdge(x) + 1.5 + r() * 2;
    add(x, beachY(s, z - s.z), z, face(-.2 + r() * .4, -1), (d) => stand(d), { swim: i % 2 === 0 });
  }
  // The rowers, facing the stern.
  for (const b of BOATS) for (const seat of b.rowers) {
    const hx = Math.sin(b.heading), hz = -Math.cos(b.heading);
    add(b.x + hx * seat, .02, b.z + hz * seat, b.heading + Math.PI, (d) => ({ ...sitBench(d, { seat: .2, bend: .25 }), handL: undefined, handR: undefined }), { sport: true });
  }
  return spots;
}

/** life.js paceOf: how far a walker gets before the walk ends or gets too narrow (m). */
function paceOf(p) {
  let m = 0;
  for (; m < PACE_M; m++) {
    const [ax, ay, az] = p.walk(m), [bx, by, bz] = p.walk(m + 1);
    if (Math.hypot(bx - ax, bz - az) > 1.3 || Math.abs(by - ay) > .12) break;
  }
  return m;
}

/**
 * The cove's people for the drive: `floorAt(x, z)` the height the fallen lie on (main.js stepCrowds's floor),
 * `ids` the drive's persons' numbers (near-crowd.mjs crowdIds). step(seconds, eye, car) once a frame on the
 * game's clock (main.js `stepCrowds(camera, seconds, ...)`), with the camera's eye and the car the site's detail
 * goes by; folks() the persons the next tick's crowd may throw; group() and packed() the people as a park group.
 * With `lazy` (the headset's budget, not the game's): beyond 70 m of the eye a figure is posed again every third
 * frame, beyond 110 m every fifth, and stands as last posed between.
 */
export function createAquaticLife({ floorAt = null, ids = crowdIds(), lazy = true } = {}) {
  const recorder = partRecorder(), meeting = createCrowdMeeting({ ids, floorAt }), bodies = createCrowdBodies({ group: AQUATIC_LIFE.group });
  const { centre, radius, site } = AQUATIC_LIFE;
  // (life.js aquaticLife: the cast, and each frame's places and poses)
  const cast = lifeSpots().map((p, slot) => {
    const m = crowdMember(p.seed, { slot, height: p.height, build: p.build }), pose = p.pose(m.d);
    return { m, p, still: pose, pace: p.walk ? paceOf(p) : 0, wx: p.x, wy: p.y + .01, wz: p.z, wh: p.heading, pose };
  });
  const people = (t) => {
    for (const e of cast) {
      const { p, m } = e;
      if (e.pace < 3) { e.pose = alive(p.walk ? stand(m.d) : e.still, t, p.seed); continue; }
      const go = thereAndBack(t + p.seed % 31, e.pace, 1.15), [x, y, z] = p.walk(go.s), [ax, , az] = p.walk(go.s + .5);
      e.wx = x; e.wy = y + .01; e.wz = z;
      e.wh = face(ax - x, az - z) + go.turn;
      e.pose = go.moving ? p.pose(m.d, go.metres) : alive(stand(m.d), t, p.seed);
    }
    return cast;
  };
  const layout = { origin: [centre[0], 0, centre[1]], members: restLayout(recorder, cast.map((e) => e.m), stand) };
  let drawnParts, posedAt = cast.map(() => 0), close = false, shown = false, version = 0, frame = 0;
  // (livingCrowd: `if (far) figures.group.visible = false; else crowd.draw(people(0), null, 0);`, drawn with no camera)
  drawnParts = people(0).map((e) => drawFigure(recorder, e));

  function step(seconds, eye, car = eye) {
    frame++;
    // (marina-landmarks/index.js visible(car): `const d = Math.max(0, Math.hypot(car.x - s.centre[0], car.z - s.centre[1]) - s.radius);`
    // `s.detail.visible = d < Math.min(s.detailRange ?? Infinity, budget.near);`)
    const d = Math.max(0, Math.hypot(car.x - site.centre[0], car.z - site.centre[1]) - site.radius);
    const detail = d < Math.min(site.detailRange ?? Infinity, AQUATIC_LIFE.near);
    if (detail !== shown) { shown = detail; version++; }
    // (livingCrowd's step)
    let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;
    here = here && detail;
    if (here) {
      // (near-crowd.js draw with a camera: each entry's distance from the eye, then meet(), then its figure)
      // (all posed on the first frame live: until then they stood as drawn with no camera)
      meeting.begin(); bodies.begin();
      const entries = people(seconds), parts = drawnParts.slice(), fresh = !close;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);
        const flat = Math.hypot(e.wx - eye.x, e.wz - eye.z), every = flat > FARTHER_M ? FARTHER_EVERY : LAZY_EVERY;
        if (lazy && !fresh && flat > NEAR_CROWD.folksM && (frame + i) % every && frame - posedAt[i] < every) {
          if (e.m.person) e.m.person.fall = null;
          continue;
        }
        posedAt[i] = frame;
        const met = meeting.meet(e, 0);
        parts[i] = drawFigure(recorder, met);
        bodies.add(met, i);
      }
      bodies.end(eye);
      drawnParts = parts;
    } else if (close) {
      // (`else if (close) { crowd.rest(); if (!far) crowd.draw(people(t), null, 0); }`)
      meeting.rest(); bodies.clear();
      drawnParts = people(seconds).map((e) => drawFigure(recorder, e));
    }
    close = here;
  }

  return {
    step,
    /** The persons the car can knock over, as the last frame met them. */
    folks: () => meeting.folks(),
    /** How many are drawn now. */
    count: () => (shown ? cast.length : 0),
    /** Whether they are live (the camera within 230 m of the cove). */
    live: () => close,
    get version() { return version; },
    get cast() { return cast; },
    /** The people as a park group (core/park-life.mjs info()), while the site's detail shows; else null. */
    group: () => (shown ? { id: AQUATIC_LIFE.group, activity: AQUATIC_LIFE.activity, venue: AQUATIC_LIFE.venue, origin: layout.origin, members: layout.members } : null),
    /** This frame's parts, as core/park-life.mjs packed() writes a group's. */
    packed: (out = [], from = 0) => (shown ? packFigures(out, from, layout.members, drawnParts, layout.origin) : out),
    /** The parts of this frame's figures in the world, [shape, X, Y, Z, P, colour] each, in the cast's order: for tests. */
    parts: () => drawnParts,
    /** This frame's people in bodies (core/crowd-bodies.mjs rows: `bodyOf(file)` the scene's near body of a crowd file). */
    bodies: (bodyOf) => bodies.rows(bodyOf),
    /** The files of those bodies, nearest first: for tests. */
    bodyFiles: () => bodies.files(),
  };
}
