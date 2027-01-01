// A crowd standing in a place as the web game keeps it (waterfront/park-life/near-crowd.js standingCrowd): each spot
// a park-life figure standing and shifting their weight (`alive(stand(e.m.d), t, e.m.seed)`), handed to livingCrowd
// with a simpler group (`far`) that stands for them from afar: the figures are live while the camera is within 110 m
// of the crowd's centre (an eye over 150 m up counts its height), held as they stand when it goes, and those within
// 70 m of the camera are persons the car can knock over. The game's queues use it: the Hyde and Beach turnaround's 29
// riders (core/turnaround-crowd.mjs) and the cable car line's two waiting lines (core/cable-line-crowds.mjs).
//
// What stands for them from afar is the headset's own matter: `standInM` > 0 draws the figures themselves, as they
// last stood, wherever the cab is within that of the centre (the turnaround's simple riders are not in the street
// scenery); `standInM` 0 draws nothing while they are not live (the app's simple figures stand there then, as the
// game's `far` group does: `if (far) { figures.group.visible = here; far.visible = !here; }`).
//
// Word for word (the drift guard pins the lines): standingCrowd's cast and people(t), and livingCrowd's step. The
// eye is the cab's, as everywhere here. The nearest are chosen for the game's skinned bodies as near-crowd.js chooses
// them on a computer (core/crowd-bodies.mjs: bodies()). Not carried: the contact shadows (the bodies cast the system's).
import { stand } from '../../waterfront/park-life/moves.mjs';
import { crowdMember, alive, rand, crowdIds, createCrowdMeeting, drawFigure, restLayout, packFigures, NEAR_CROWD } from './near-crowd.mjs';
import { partRecorder } from './park-life.mjs';
import { createCrowdBodies } from './crowd-bodies.mjs';

/** near-crowd.js standingCrowd: `}, { centre, radius: 110, far, on });` */
export const STANDING_RADIUS_M = 110;
/** park-life/index.js: `const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;` (the headset's spacing here starts at near-crowd.js's FOLKS_M) */
const LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;

/**
 * A standing crowd. `spots`: [{ x, y, z, heading, seed }] as the game hands standingCrowd; `centre`: [x, z], its
 * centre; `group`: { id, activity, venue } as a park group; `standInM`: see above; `floorAt(x, z)`: where a knocked
 * person lands (main.js stepCrowds' floor); `ids`: the drive's one counter of crowd persons (near-crowd.js's module
 * counter); `lazy`: the headset's spacing of far figures' poses (see step).
 */
export function createStandingCrowd({ spots, centre, group, standInM = 0, floorAt = null, ids = crowdIds(), lazy = true }) {
  const recorder = partRecorder(), meeting = createCrowdMeeting({ ids, floorAt }), bodies = createCrowdBodies({ group: group.id });
  const radius = STANDING_RADIUS_M;
  // (near-crowd.js standingCrowd: the cast, and people(t))
  const cast = spots.map((p, slot) => {
    const m = crowdMember(p.seed, { slot, height: 1.56 + 0.28 * rand(p.seed, 1), build: 1.4 * rand(p.seed, 2) - 0.7 });
    return { m, wx: p.x, wy: p.y, wz: p.z, wh: p.heading, pose: stand(m.d) };
  });
  const people = (t) => {
    for (const e of cast) e.pose = alive(stand(e.m.d), t, e.m.seed);
    return cast;
  };
  // (the group's origin: the centre, at the height of the spot nearest it; parts are packed from it)
  const mid = cast.reduce((a, e) => (Math.hypot(e.wx - centre[0], e.wz - centre[1]) < Math.hypot(a.wx - centre[0], a.wz - centre[1]) ? e : a), cast[0]);
  const layout = { origin: [centre[0], mid ? mid.wy : 0, centre[1]], members: restLayout(recorder, cast.map((e) => e.m), stand) };
  // (livingCrowd with a far group draws nothing at first; a stand-in draws the figures as they stand at the start)
  let drawnParts = standInM > 0 ? people(0).map((e) => drawFigure(recorder, e)) : cast.map(() => null);
  let posedAt = cast.map(() => 0), close = false, shown = false, version = 0, frame = 0;

  /**
   * One frame: `seconds` the game's clock, `eye` the camera ({ x, y, z }). livingCrowd's step: live within 110 m of the
   * centre, at rest as they stood when the camera goes. With `lazy` (the headset's budget), somebody beyond the persons'
   * 70 m is posed again every third frame, beyond 110 m every fifth, spread by their place in the crowd and never held
   * longer than that; all are posed on the first frame live.
   */
  function step(seconds, eye) {
    frame++;
    // (livingCrowd's step: `let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;`)
    const here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;
    const drawn = here || (standInM > 0 && Math.hypot(eye.x - centre[0], eye.z - centre[1]) < standInM);
    if (drawn !== shown) { shown = drawn; version++; }
    if (here) {
      // (near-crowd.js draw with a camera: each entry's distance from the eye, then meet(), then its figure)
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
      // (`else if (close) { crowd.rest(); if (!far) crowd.draw(people(t), null, 0); }`: with a far group the figures go
      // and the far ones stand in their places again; a stand-in here draws the figures as they stand now)
      meeting.rest(); bodies.clear();
      drawnParts = standInM > 0 ? people(seconds).map((e) => drawFigure(recorder, e)) : cast.map(() => null);
    }
    close = here;
  }

  return {
    step,
    /** The persons the car can knock over, as the last frame met them. */
    folks: () => meeting.folks(),
    /** How many are drawn now. */
    count: () => (shown ? cast.length : 0),
    /** Whether they are live (the camera within 110 m of the centre). */
    live: () => close,
    get version() { return version; },
    get cast() { return cast; },
    centre,
    /** The crowd as a park group (core/park-life.mjs info()), while the headset draws them; else null. */
    group: () => (shown ? { id: group.id, activity: group.activity, venue: group.venue, origin: layout.origin.map((v) => Math.round(v * 1e4) / 1e4), members: layout.members } : null),
    /** This frame's parts, as core/park-life.mjs packed() writes a group's. */
    packed: (out = [], from = 0) => (shown ? packFigures(out, from, layout.members, drawnParts, layout.origin) : out),
    /** The parts of this frame's figures in the world, [shape, X, Y, Z, P, colour] each (null for one not drawn): for tests. */
    parts: () => drawnParts,
    /** This frame's people in bodies (core/crowd-bodies.mjs rows: `bodyOf(file)` the scene's near body of a crowd file). */
    bodies: (bodyOf) => bodies.rows(bodyOf),
    /** The files of those bodies, nearest first: for tests. */
    bodyFiles: () => bodies.files(),
  };
}
