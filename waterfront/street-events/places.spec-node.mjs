// The road ahead and where an event can stand on it (places.mjs), on a small town drawn here: a main street 1,200 m to the
// north, 12 m wide, with a side street every 200 m; and on a few streets of the real city (index.spec-node.mjs drives there).
import test from 'node:test';
import assert from 'node:assert/strict';
import { streetExits } from '../traffic.mjs';
import { RULES } from './director.mjs';
import { PLACES, createPlaces } from './places.mjs';

/** `bend`: the main street turns this much (rad) at its third corner, and is called `then` after it. `hill(z)`: the height of the ground. `wall`: hides(a, b). */
function town({ bend = 0, hill = () => 0, wall = () => false, markers, main = 12, oneway = false, then = 'Main St' } = {}) {
  const edges = [], P = [[0, 0]];
  for (let i = 1; i <= 6; i++) { const a = i > 3 ? bend : 0; P.push([P[i - 1][0] + 200 * Math.sin(a), P[i - 1][1] - 200 * Math.cos(a)]); }
  const edge = (id, a, b, points, name, widthM, more = {}) => edges.push({ id, a, b, points, name, widthM, lanes: 2, oneway: false, kind: 'residential', ...more });
  for (let i = 0; i < 6; i++) edge('m' + i, 'n' + i, 'n' + (i + 1), [P[i], P[i + 1]], i < 3 ? 'Main St' : then, main, { oneway });
  for (let i = 0; i <= 6; i++) for (const side of [-1, 1]) edge('s' + i + side, 'n' + i, 'e' + i + side, [P[i], [P[i][0] + side * 150, P[i][1]]], 'Side St ' + i, 8);
  const streets = streetExits({ edges });
  /** traffic.mjs wayAt, over this town's few streets. */
  function wayAt(x, z, heading, reach) {
    let way = null, least = reach;
    for (const list of streets.exits.values()) for (const e of list) {
      const [[ax, az], [bx, bz]] = e.points, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      if (dx * Math.sin(heading) - dz * Math.cos(heading) < 0.8 * Math.sqrt(l2)) continue;
      const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), gap = Math.hypot(ax + k * dx - x, az + k * dz - z);
      if (gap < least) { least = gap; way = e; }
    }
    return way;
  }
  return createPlaces({ streets, wayAt, ground: (x, z) => hill(z), hides: (ax, az, bx, bz) => wall(ax, az, bx, bz), markers });
}
const car = (z = -20, more = {}) => ({ x: 2, z, y: 0, heading: 0, speed: 15, ...more });
const corner = (s) => Math.abs(s - Math.round(s / 200) * 200);

test('the road ahead is the street straight on, corner after corner, from the player\'s own place on it', () => {
  const places = town();
  places.look(car(-50));
  const on = places.ahead();
  assert.ok(Math.abs(on.s0 - 50) < 1e-6);
  assert.deepEqual(on.joints.map((j) => j.s), [200, 400, 600, 800]);
  assert.ok(on.joints.every((j) => j.ways === 4));
  assert.equal(places.ahead(), on, 'worked out once a frame');
  places.look(car(-60));
  assert.ok(Math.abs(places.ahead().s0 - 60) < 1e-6);
});

test('it follows a bend of 25 degrees, one of 40 only on the same street; off the street, or across it, there is none', () => {
  const far = (bend, then) => { const p = town({ bend, then }); p.look(car(-450)); return Math.round(p.ahead().route.length); };
  assert.equal(far(0.44), 800); assert.equal(far(0.7), 800, 'South Van Ness Ave at Howard St: 45 degrees'); assert.equal(far(1.4), 200, 'round a corner');
  assert.equal(far(0.4, 'High St'), 800); assert.equal(far(0.7, 'High St'), 200); // (the street they are on ends there for them)
  const places = town();
  places.look(car(-50, { x: PLACES.onStreet + 20 }));
  assert.equal(places.ahead(), null); assert.equal(places.spot({}, 105), null); assert.equal(places.sideStreet(), null);
  places.look(car(-100, { heading: Math.PI / 2 }));
  assert.equal(places.ahead(), null);
});

test('a spot: far enough, not too far, in the road, on the street that it needs', () => {
  const places = town();
  places.look(car(-20));
  const at = places.spot({ width: 9 }, 160);
  assert.ok(at.s - at.s0 >= 160 && at.s - at.s0 <= 160 + RULES.windowM);
  assert.ok(Math.abs(at.x) < 1e-6 && Math.abs(at.z + at.s) < 1e-6 && Math.abs(at.heading) < 1e-9);
  assert.equal(at.width, 12); assert.equal(at.street, 'Main St'); assert.equal(at.oneway, false);
  assert.equal(places.spot({ width: 14 }, 160), null);
  const clear = places.spot({ clear: [40, 30] }, 170);
  assert.ok(corner(clear.s) >= 30 && !(clear.s > 170 && clear.s < 240), 'at ' + clear.s);
  places.look(car(-900));
  assert.ok(places.spot({}, 260)); assert.equal(places.spot({ room: 45 }, 260), null, 'the street ends there');
  const one = town({ oneway: true });
  one.look(car());
  assert.equal(one.spot({}, 160).oneway, true);
});

test('steep, level, up or down: as the event needs it', () => {
  const up = town({ hill: (z) => -0.1 * z }), down = town({ hill: (z) => 0.1 * z });
  for (const p of [up, down]) p.look(car());
  assert.ok(Math.abs(up.spot({}, 160).slope - 0.1) < 1e-6);
  assert.equal(up.spot({ slopeMost: 0.07 }, 160), null);
  assert.ok(up.spot({ slopeLeast: 0.05 }, 160));
  assert.equal(up.spot({ slopeLeast: 0.05, down: true }, 160), null);
  assert.ok(down.spot({ slopeLeast: 0.05, down: true }, 160).slope < 0);
});

test('nothing appears before the player\'s eyes: nearer than 500 ft only where they cannot see it, and never where they never will', () => {
  const open = town();
  open.look(car());
  assert.ok(open.spot({}, 105).s - 20 >= RULES.popM - PLACES.step, 'in plain sight: far off');
  // (a low crest 100 m ahead: what stands behind it is hidden until the player comes up)
  const crest = town({ hill: (z) => 4 * Math.max(0, 1 - Math.abs(z + 120) / 80) });
  crest.look(car());
  const behind = crest.spot({ tall: 2 }, 105);
  assert.ok(behind.s - 20 < RULES.popM && !crest.sees(car(), behind, 2));
  const never = town({ wall: () => true });
  never.look(car());
  assert.equal(never.spot({}, 105), null);
});

test('not where one was lately, nor on a challenge\'s marker or the player\'s waypoint', () => {
  const marks = [{ x: 0, z: -200 }], places = town({ markers: () => marks });
  places.look(car());
  const at = places.spot({}, 160);
  assert.ok(Math.hypot(at.x, at.z + 200) >= RULES.keepOffM, 'at ' + at.z);
  marks.length = 0;
  assert.equal(places.spot({}, 160, () => false), null);
  assert.ok(places.spot({}, 160, (p) => p.z < -200).z < -200);
});

test('a side street that the player cannot see into: the way out of it, round the corner and on', () => {
  // (houses along the main street: from it one sees only along it)
  const houses = (ax, az, bx, bz) => Math.abs(bx) > 8 && Math.abs(ax) < 8 && Math.abs(bz - Math.round(bz / 200) * 200) < 4 && Math.abs(az - bz) > 20;
  const places = town({ wall: houses });
  places.look(car(-20));
  const out = places.sideStreet(70, 230);
  assert.ok(out && Math.abs(out.corner - 180) < 1e-6);
  const from = out.route.at(0), there = out.route.at(out.s), on = out.route.at(out.s + 60);
  assert.ok(Math.abs(Math.abs(from.x) - PLACES.up) < 1e-6 && Math.abs(from.z + 200) < 1e-6, 'it waits up the side street');
  assert.ok(Math.hypot(there.x, there.z + 200) < 1e-6 && Math.abs(on.x) < 1e-6 && Math.abs(on.z + 260) < 1e-6, 'and comes out onto the main street, going the player\'s way');
  assert.equal(places.sideStreet(70, 150), null, 'no corner there');
  const open = town();
  open.look(car(-20));
  assert.equal(open.sideStreet(70, 230), null, 'in plain sight');
});
