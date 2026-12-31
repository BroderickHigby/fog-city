// The lagoon walk's walkers by the wharf (fishermans-wharf/lagoon-walk.js) are the crowd's guests
// (main.js `guests=(...).concat(transitPeople,trailLife.fliers,lagoonVisitors,...)`) and marked
// knockable, so the crowd's tumble takes them as it takes its own walkers (crowd.mjs: `if(state.tumble)
// for(const g of ...guests...)` meetPlayer, stepTumble), and the walk leaves one alone while they
// tumble (`if(p.fall)continue;`). Near the camera they are drawn in the tumble as anyone near is
// (view.js; core/near-bodies.mjs fallsPacked, since CORE_VERSION 84). Here: a lagoon walker the
// cab knocks over falls, lies, gets up, laughs or shakes a fist at it and walks on, handed over as a
// near body's fall, the stand-ins as the game's own bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { NEAR_FALL } from '../core/near-falls.mjs';
import { NEAR_GESTURE, GESTURE_KINDS } from '../core/near-bodies.mjs';
import { gameNearBodies, gameNearMaker, nearCore } from '../tools/game-near-bodies.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { knockOver } from '../../waterfront/promenade/tumble.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const near = await gameNearBodies();
const record = nearCore(near);
const WIDTH = NEAR_FALL.head.length + NEAR_FALL.joints * 3;
/** The ids of a packed falls list (NEAR_FALL each). */
const fallen = (packed) => Array.from({ length: packed.length / WIDTH }, (_, i) => packed[i * WIDTH]);

test('a lagoon walker the cab knocks over tumbles, gets up, gestures at it and walks on, drawn in the tumble as the game\'s own body', { timeout: 900_000 }, () => {
  const mine = createDriveCore(sliceText, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(peopleText); theirs.populate(peopleText);
  const both = (fn) => { fn(mine); fn(theirs); };
  for (let t = 0; t < 30; t++) both((c) => { c.step({ throttle: 0, steer: 0 }); c.takeEvents(); });
  // (the cab parked on the street by the walk, 8 m from the walker, so that they are a near body and stay one)
  const walker = (c) => c.placeContacts.lagoon[0];
  const w0 = walker(mine);
  assert.equal(w0.knockable, true);
  const side = w0.heading + Math.PI / 2, x = w0.x + Math.sin(side) * 8, z = w0.z - Math.cos(side) * 8;
  both((c) => c.placeCar({ x, z, y: c.ground(x, z), heading: w0.heading, speed: 0 }));
  for (let t = 0; t < 10; t++) both((c) => { c.step({ throttle: 0, steer: 0 }); c.takeEvents(); });
  both((c) => {
    const w = walker(c);
    knockOver(w, { x: w.x - Math.sin(w.heading) * 2.4, z: w.z + Math.cos(w.heading) * 2.4, heading: w.heading, speed: 6 }, w.y);
  });
  const phases = new Map(), moods = new Set();
  let drawn = 0, upAt = -1;
  const travel0 = walker(mine).travel;
  for (let t = 0; t < 900; t++) {
    both((c) => { c.step({ throttle: 0, steer: 0 }); c.takeEvents(); });
    const a = walker(mine), b = walker(theirs);
    assert.equal(a.fall?.phase, b.fall?.phase, `tick ${t}: the same tumble`);
    const falls = Array.from(mine.nearFallsPacked());
    assert.deepEqual(falls, Array.from(theirs.nearFallsPacked()), `tick ${t}: the falls handed over`);
    if (a.fall) phases.set(a.fall.phase, (phases.get(a.fall.phase) ?? 0) + 1);
    if (a.fall?.points) { assert.ok(fallen(falls).includes(a.id), `tick ${t}: drawn in the tumble (${a.fall.phase})`); drawn++; }
    // (once up: the fist, the hands or the laugh, which gestures.mjs lays over their arms)
    const gestures = Array.from(mine.nearGesturesPacked());
    assert.deepEqual(gestures, Array.from(theirs.nearGesturesPacked()), `tick ${t}: the gestures handed over`);
    for (let i = 0; i < gestures.length; i += NEAR_GESTURE.length) if (gestures[i] === a.id) moods.add(GESTURE_KINDS[gestures[i + 1]]);
    if (!a.fall && upAt < 0 && phases.size) upAt = t;
  }
  console.log(`# lagoon walker ${w0.id}: ${JSON.stringify(Object.fromEntries(phases))}, ${drawn} ticks drawn in the tumble, ${[...moods]} once up, walking on at tick ${upAt}`);
  for (const phase of ['air', 'lie', 'up', 'mood']) assert.ok(phases.has(phase), `a fall through ${phase}`);
  assert.ok(drawn > 100, 'drawn in the tumble');
  assert.ok(moods.size === 1 && ['fist', 'hands', 'laugh'].includes([...moods][0]), 'a fist, the hands or a laugh once up');
  assert.ok(upAt > 0 && walker(mine).travel > travel0, 'and on along the walk');
});
