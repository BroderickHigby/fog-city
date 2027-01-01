// Jefferson Street's sidewalk crowd, Hyde to Powell, as the web game's waterfront/wharf-west/crowd.js
// keeps it: 84 visitors walking both sidewalks, people queueing at the six crab stands and a group
// photographing the crab wheel's sign, all on the game's clock (wharf/index.js `Object.assign(west.street.crowd,
// { clock: () => time.now, floor })`, `time.now` main.js's `seconds`) and drawn while the camera is within LIVE_M of them. The game draws them through
// park-life/near-crowd.js createNearCrowd: on a computer the nearest as real bodies and everyone within
// 70 m one the player's car can knock over (their persons join `promenade.state.others` through
// crowdFolks(), so the crowd's tumble throws them and draw() shows them where it has them); the rest
// as the park's figures. Here every one is a figure, written by the game's own figures.js through the
// park life's part recorder, so the app draws the crowd as it draws a park group; and those within
// 70 m of the cab are persons the core's crowd tumbles, as on a computer.
//
// The plan, the poses and the persons are the game's word for word (the drift guard pins the lines):
// crowd.js crowdPlan and draw, near-crowd.js crowdMember, alive and the draw's meet. The eye is the
// cab's, as everywhere here. The nearest are chosen for the game's skinned bodies as near-crowd.js
// chooses them on a computer (core/crowd-bodies.mjs: bodies()), the app drawing them in their bodies
// and not as figures. Not carried: the phones in the photographers' hands (a computer's: with no phones drawn their arms are the game's
// own for a phone or tablet, hands held out empty), the contact shadows.
import { walk, stand, side } from '../../waterfront/park-life/moves.mjs';
import { rand } from '../../waterfront/park-life/rig.mjs';
import { streetPoint, STREET, LANES, CRAB_STANDS } from '../../waterfront/wharf-west/jefferson-site.mjs';
import { partRecorder } from './park-life.mjs';
import { crowdMember, alive, crowdIds, createCrowdMeeting, drawFigure, restLayout, packFigures, NEAR_CROWD } from './near-crowd.mjs';
import { createCrowdBodies } from './crowd-bodies.mjs';

/** crowd.js: `export const LIVE_M = 230; const LIFT = .02;`; near-crowd.js: `const FOLKS_M = 70;` and `let nextId = 8e6`. */
export const JEFFERSON_CROWD = Object.freeze({ liveM: 230, lift: 0.02, folksM: NEAR_CROWD.folksM, firstId: NEAR_CROWD.firstId, group: 9001, activity: 'jefferson-street', venue: 'street' });
const LIVE_M = JEFFERSON_CROWD.liveM, LIFT = JEFFERSON_CROWD.lift, FOLKS_M = JEFFERSON_CROWD.folksM;
/** park-life/index.js: `const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;` (the headset's spacing here starts at FOLKS_M) */
const LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;
/** pier45/wharf-wheels.js (a page module): `export const SIGN = {x:-1937.98,z:-1423.65,heading:-Math.atan2(.565,.825)};` */
const SIGN = {x:-1937.98,z:-1423.65,heading:-Math.atan2(.565,.825)};

export { crowdMember, alive };

/** crowd.js crowdPlan, word for word: the walkers of both sidewalks, the queues at the crab stands, the sign's photographers. */
export function crowdPlan(count = 84) {
  const people = [];
  const span = STREET.east - STREET.west;
  for (let i = 0; i < count; i++) {
    const [off, dir] = LANES[i % LANES.length];
    people.push({
      kind: 'walk', seed: 7100 + i, off: off + (rand(i, 3) - .5) * .5, dir,
      x0: STREET.west + 6 + rand(i, 1) * (span - 12), speed: 1.05 + rand(i, 2) * .45,
      height: 1.55 + rand(i, 4) * .35, build: rand(i, 5) * 1.4 - .6,
    });
  }
  // Queues at the crab stands, facing the counter (north).
  for (const [k, s] of CRAB_STANDS.entries()) for (let j = 0; j < (k % 2 ? 2 : 3); j++) {
    const n = people.length;
    people.push({kind: 'stand', seed: 8300 + n, x: s.x + (j - 1) * .75 + (rand(n, 1) - .5) * .3, off: s.off - .95 - (j % 2) * .45,
      face: 0, height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: false});
  }
  // A group photographing the crab wheel from the sidewalk south-east of it.
  for (let j = 0; j < 6; j++) {
    const n = people.length;
    people.push({kind: 'stand', seed: 9100 + n, x: -1935 + j * 1.3 - 3, off: 6.8 + (j % 2) * .8, face: .4 - j * .1,
      height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: j % 3 === 0, sign: true});
  }
  return people;
}

/**
 * The crowd over `ground(x, z)` (wharf-west/index.js: `meshGroundHeight(world, x, z)`), standing on
 * `floor(x, z)` where the paving stands above it (wharf/index.js `floor`, main.js's `floor: sidewalk`,
 * null off it) and fallen on `floor ?? road` (main.js `stepCrowds(camera, seconds, (x, z) =>
 * sidewalk(x, z) ?? ground(x, z))`, main.js's ground the road's: `roadGround(world, x, z)`). `grounded(x, z)`: whether the slice holds the ground there (a
 * person beyond it is not drawn). step(seconds, eye) once a frame on the game's clock; folks() the
 * persons the next tick's crowd may throw; info() and packed() the crowd as one park group.
 */
export function createJeffersonCrowd({ ground, floor = null, road = ground, grounded = () => true, lazy = true, ids = crowdIds() } = {}) {
  const recorder = partRecorder();
  const floorAt = (x, z) => floor?.(x, z) ?? road(x, z), meeting = createCrowdMeeting({ ids, floorAt });
  const bodies = createCrowdBodies({ group: JEFFERSON_CROWD.group });
  let plan, drawnParts, posedAt, layout, live, version = 0, drawn = 0, frame = 0;
  function start() {
    // (crowd.js addCrowd: `const plan = crowdPlan().map((p, slot) => { const m = crowdMember(p.seed, {slot, height: p.height, build: p.build}); return {...p, m, d: m.d, entry: {m}}; });`)
    plan = crowdPlan().map((p, slot) => {
      const m = crowdMember(p.seed, {slot, height: p.height, build: p.build});
      return {...p, m, d: m.d, entry: {m}};
    });
    meeting.begin(); bodies.clear(); drawnParts = plan.map(() => null); posedAt = plan.map(() => 0); live = false; drawn = 0;
    const [ox, oz] = streetPoint((STREET.west + STREET.east) / 2, 0);
    layout = { origin: [ox, ground(ox, oz), oz], members: restLayout(recorder, plan.map((p) => p.m), stand) };
  }
  start();

  /**
   * One frame of crowd.js draw and near-crowd.js draw: `seconds` the game's clock, `eye` the camera ({ x, y, z }).
   * With `lazy` (the headset's budget, not the game's: it draws everyone every frame), somebody beyond the
   * persons' 70 m is posed again every third frame, beyond 110 m every fifth (park-life/index.js's own
   * spacing for its far groups: LAZY_EVERY, FARTHER_M, FARTHER_EVERY), and between those frames stands as
   * last drawn; within 70 m everyone is posed every frame.
   */
  function step(seconds, eye) {
    frame++;
    const span = STREET.east - STREET.west;
    const here = [], shown = new Array(plan.length).fill(false), parts = new Array(plan.length).fill(null);
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      let x, off, heading, pose;
      if (p.kind === 'walk') {
        const run = ((p.x0 - STREET.west + p.dir * p.speed * seconds) % span + span) % span;
        x = STREET.west + run; off = p.off;
      } else { x = p.x; off = p.off; }
      const [wx, wz, east] = streetPoint(x, off), flat = Math.hypot(wx - eye.x, wz - eye.z);
      if (flat > LIVE_M) continue;
      // (the slice's own: a person on ground it does not hold is not drawn)
      if (!grounded(wx, wz)) continue;
      shown[i] = true;
      // (spread over the frames by their place in the plan, and never held longer than their spacing)
      const every = flat > FARTHER_M ? FARTHER_EVERY : LAZY_EVERY;
      if (lazy && flat > FOLKS_M && drawnParts[i] && (frame + i) % every && frame - posedAt[i] < every) { parts[i] = drawnParts[i]; continue; }
      posedAt[i] = frame;
      if (p.kind === 'walk') {
        heading = p.dir > 0 ? east : east + Math.PI;
        pose = walk(p.d, seconds * p.speed / (.58 * p.d.H / 1.72) / 2 + rand(p.seed, 9));
      } else {
        if (p.sign) {
          const [sx, sz] = [wx, wz];
          heading = Math.atan2(SIGN.x - sx, -(SIGN.z - sz));
        } else heading = east - Math.PI / 2 + p.face;
        pose = alive(stand(p.d), seconds, p.seed);
        // (crowd.js: `if (p.photo && phones) Object.assign(pose, photoArms(p.d, seconds, p.seed));` on a computer; no phones drawn here)
        if (p.photo) pose.handR = side(1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H), pose.handL = side(-1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H);
      }
      here.push(Object.assign(p.entry, {wx, wy: (floor?.(wx, wz) ?? ground(wx, wz)) + LIFT, wz, wh: heading, pose, i}));
    }
    // near-crowd.js draw: `for (const e of entries) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);`, then
    // `entries = entries.map((e) => meet(e, yaw));`, and each drawn from its fall's points or its pose
    meeting.begin();
    for (const e of here) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);
    const entries = here.map((e) => meeting.meet(e, 0));
    // (near-crowd.js draw: the nearest chosen for bodies, `chosen = near.choose(nearestInView(entries, eye, dir, reach))`, each with the joints of the figure it is not drawn as)
    bodies.begin();
    for (const e of entries) { parts[e.i] = drawFigure(recorder, e); bodies.add(e, e.i); }
    bodies.end(eye);
    // (somebody out of reach, or standing as last drawn beyond the persons' 70 m, falls no more: near-crowd.js meet)
    for (let i = 0; i < plan.length; i++) if (plan[i].m.person && !(shown[i] && parts[i] && here.includes(plan[i].entry))) plan[i].m.person.fall = null;
    drawnParts = parts;
    drawn = shown.filter(Boolean).length;
    if ((drawn > 0) !== live) { live = drawn > 0; version++; }
  }

  return {
    step, start,
    /** The persons the car can knock over, as the last frame met them (near-crowd.js folks(), through crowdFolks()). */
    folks: () => meeting.folks(),
    /** How many are drawn now. */
    count: () => drawn,
    get version() { return version; },
    get plan() { return plan; },
    /** The crowd as a park group (core/park-life.mjs info()), while anyone of it is drawn; else null. */
    group() {
      if (!live) return null;
      return { id: JEFFERSON_CROWD.group, activity: JEFFERSON_CROWD.activity, venue: JEFFERSON_CROWD.venue, origin: layout.origin.map((v) => Math.round(v * 1e4) / 1e4), members: layout.members };
    },
    /** This frame's parts, as core/park-life.mjs packed() writes a group's: 12 numbers a part, zeros for those not drawn. */
    packed(out = [], from = 0) {
      return live ? packFigures(out, from, layout.members, drawnParts, layout.origin) : out;
    },
    /** The parts of this frame's figures in the world, [shape, X, Y, Z, P] each, by plan index (null: not drawn): for tests. */
    parts: () => drawnParts,
    /** This frame's people in bodies (core/crowd-bodies.mjs rows: `bodyOf(file)` the scene's near body of a crowd file). */
    bodies: (bodyOf) => bodies.rows(bodyOf),
    /** The files of those bodies, nearest first: for tests. */
    bodyFiles: () => bodies.files(),
  };
}
