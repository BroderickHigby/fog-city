// LC_ALL=C node --test waterfront/race/waypoints.spec-node.mjs
// The course's waypoints (owner, 2026-11-29, item 12): chevron boards at every turn over the
// threshold, seen from the approach lane and never inside a building; arrow gates between turns; the
// turn warning early enough at race speed; the arrow back to the course; a board shrinks away near the camera.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre } from './course.mjs';
import { buildCourse } from './courses.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs';
import { WAYPOINTS, courseCorners, cornerBoards, courseGates, turnWarning, backToCourse } from './waypoints.mjs';
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';
import { roadGround } from '../crossings/streets.mjs';
import { makeCar } from '../../src/sim/car.ts';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const finish = finishMetre(route);
const ground = (x, z) => roadGround(world, x, z);
const inside = (x, z, r) => circleBlocked(world, x, z, r);
// (a sightline is hidden where a building stands in the band around its height at its middle)
const seen = (ax, az, ay, bx, bz, by) => { const y = (ay + by) / 2; return !segmentBlocked(world, ax, az, bx, bz, { bottom: Math.min(ay, by), top: Math.max(ay, by) + 0.2 }) || !segmentBlocked(world, ax, az, bx, bz, { bottom: y - 0.1, top: y + 0.1 }); };
const corners = courseCorners(route, COURSE.start, finish);
const boards = corners.map((c, i) => cornerBoards(route, c, { inside, seen, ground, prev: i ? corners[i - 1].s : COURSE.start }));

test('every turn of the course over 26 degrees has a waypoint row: the four city corners and the bends between', () => {
  // an independent scan: every metre where the course turns over the threshold lies near a listed turn
  // (a turn: over 26 degrees in 40 m that stays turned, over 20 degrees in 60 m; a lane jog that turns back is not one)
  const turn = (s, h) => Math.abs(Math.atan2(Math.sin(route.at(s + h).heading - route.at(s - h).heading), Math.cos(route.at(s + h).heading - route.at(s - h).heading)));
  for (let s = COURSE.start + 30; s < finish - 30; s += 5) {
    if (turn(s, 20) >= WAYPOINTS.turn && turn(s, 30) >= WAYPOINTS.net) assert.ok(corners.some((c) => Math.abs(c.s - s) <= WAYPOINTS.merge), 'a turn at ' + s + ' has no waypoints');
  }
  assert.ok(corners.length >= 6 && corners.length <= 40, corners.length + ' turns');
  boards.forEach((b, i) => assert.ok(b.length >= 3, `turn at ${corners[i].s}: ${b.length} boards`));
});

// A row can face the right way but hang over the approach lane. Measure from the mapped
// junction and the outgoing street's centreline, independently of the detected turn.
const opening = buildCourse(roads, OPENING_COURSE);
const turns = courseCorners(opening.route, opening.start, opening.finish);
for (const [from, to, side] of [
  ['Beach St', 'Mason St', -1], ['Mason St', 'Bay St', 1],
  ['Bay St', 'Laguna St', 1], ['Laguna St', 'Marina Blvd', -1],
]) {
  test(`opening race: the warning and boards line up with the junction from ${from} to ${to}`, () => {
    const r = opening.route;
    const exit = r.streets.find((e) => e.name === to && r.street(e.s - 1).name === from);
    assert.ok(exit, 'mapped junction');
    const i = turns.findIndex((c) => c.sharp && Math.abs(c.s - exit.s) <= 2);
    assert.ok(i >= 0, `sharp turn within 2 m of the junction at ${exit.s.toFixed(1)} m`);
    const half = exit.width / 2;
    const warning = turnWarning(turns, exit.s - half, 15);
    assert.equal(warning?.side, side, 'still pointing into the turn at the near kerb');
    assert.ok(Math.abs(warning.dist - half) <= 2, 'distance to the centre of the junction');

    const origin = r.at(exit.s), end = r.at(exit.s + 30);
    const heading = Math.atan2(end.x - origin.x, origin.z - end.z);
    const row = cornerBoards(r, turns[i], { inside, seen, ground, prev: turns[i - 1]?.s ?? opening.start });
    assert.ok(row.length >= 3, 'visible row across the junction');
    for (const b of row) {
      assert.equal(b.side, side);
      const across = (b.x - origin.x) * Math.cos(heading) + (b.z - origin.z) * Math.sin(heading);
      assert.ok(-side * across > half - 0.7, `board at the far kerb of ${to}, measured ${(-side * across).toFixed(1)} m`);
    }
  });
}

test('every board stands outside the turn, out of every building, facing the approach and pointing the way', () => {
  corners.forEach((c, i) => {
    for (const b of boards[i]) {
      assert.equal(inside(b.x, b.z, 0.6), false, `a board in a building at ${b.x.toFixed(1)},${b.z.toFixed(1)}`);
      assert.equal(Math.sign(b.offset), -c.side, 'on the outside');
      // a sharp turn's row: straight ahead of the approach, across the street it turns into
      // (its distance across the exit street's line, to the outside: right of that street is +)
      if (c.sharp) {
        const p = route.at(c.s), h = route.at(c.s + 30).heading, across = (b.x - p.x) * Math.cos(h) + (b.z - p.z) * Math.sin(h);
        assert.ok(-c.side * across > route.street(c.s + 15).width / 2 - 0.7, `across the exit at ${c.s}: ${(-c.side * across).toFixed(1)} m`);
      }
      assert.equal(b.side, c.side);
      // its face looks back along the approach
      const approach = route.at(c.s - 30).heading;
      assert.ok(Math.cos(b.heading - approach - Math.PI) > 0.2, 'faces the approach');
    }
  });
});

test('from the approach lane each turn\'s boards are in view (a hidden board rises: an arrow in the sky)', () => {
  let raised = 0;
  corners.forEach((c, i) => {
    const prev = i ? corners[i - 1].s : COURSE.start;
    const d = Math.min(WAYPOINTS.sight, c.s - prev - 20);
    const e = route.at(c.s - d, route.lane(c.s - d)), eye = { x: e.x, z: e.z, y: ground(e.x, e.z) + WAYPOINTS.eye };
    const shown = boards[i].filter((b) => seen(eye.x, eye.z, eye.y, b.x, b.z, b.ground + b.y));
    assert.ok(shown.length >= Math.min(2, boards[i].length), `turn at ${c.s.toFixed(0)}: ${shown.length} of ${boards[i].length} in view from ${d.toFixed(0)} m`);
    raised += boards[i].filter((b) => b.y > WAYPOINTS.board.y).length;
  });
  assert.ok(raised < boards.flat().length / 2, 'most boards stand at the kerb: ' + raised + ' raised');
});

test('gates every 150 to 250 m between the turns, over the course, none on a turn\'s apex', () => {
  const gates = courseGates(route, COURSE.start, finish, corners);
  assert.ok(gates.length >= 20, gates.length + ' gates');
  for (let i = 1; i < gates.length; i++) {
    const gap = gates[i].s - gates[i - 1].s;
    assert.ok(gap >= 40 && gap <= 2 * WAYPOINTS.gateEvery + 2 * WAYPOINTS.gateClear, 'gap ' + gap.toFixed(0));
  }
  for (const g of gates) assert.ok(corners.every((c) => Math.abs(c.s - g.s) >= WAYPOINTS.gateClear - 1e-6));
  // (the next gate is always ahead within 300 m on the straights)
  let worst = 0;
  for (let s = COURSE.start; s < finish - 300; s += 10) {
    const next = gates.find((g) => g.s > s) ?? { s: finish };
    if (!corners.some((c) => c.s > s && c.s < next.s)) worst = Math.max(worst, next.s - s);
  }
  assert.ok(worst <= 300, 'longest wait for a gate ' + worst);
});

test('the turn warning shows at least 2.5 s before each turn at race speed, with the side and the distance', () => {
  for (const c of corners) {
    for (const v of [20, 35, 45]) {
      const s = c.s - v * 2.6;
      const w = turnWarning(corners.filter((k) => k.s >= c.s - 1), s, v);
      assert.ok(w, `no warning ${(v * 2.6).toFixed(0)} m before the turn at ${c.s.toFixed(0)} at ${v} m/s`);
      assert.match(w.text, c.side > 0 ? /right · \d+ ft$/i : /left · \d+ ft$/i);
    }
  }
  assert.equal(turnWarning(corners, corners[0].s - 400, 20), null, 'not from far away');
});

test('a faster approach needs an earlier brake cue, only until the corner or turn-in speed', () => {
  const corner = [{ s: 200, side: 1, angle: Math.PI / 2, sharp: true }];
  const cue = (distance, speed) => turnWarning(corner, 200 - distance, speed)?.brake;
  assert.equal(cue(100, 30), false);
  assert.equal(cue(70, 30), true);
  assert.equal(cue(70, 20), false);
  assert.equal(cue(40, 20), true);
  const first = turnWarning(corner, 130, 30);
  const slowing = turnWarning(corner, 140, 20, WAYPOINTS, first);
  assert.equal(slowing.brake, true, 'no flashing off as the car starts to slow');
  assert.equal(turnWarning(corner, 160, 13, WAYPOINTS, slowing).brake, false);
  assert.equal(turnWarning(corner, 170, 14).brake, false, 'room to hold the entry speed');
  assert.equal(cue(10, 13), false);
  assert.equal(cue(10, -20), false);
  assert.equal(cue(0, 20), false);
  assert.equal(turnWarning([{ ...corner[0], sharp: false, angle: .5 }], 170, 30).brake, false);
});

test('off the course an arrow points back to it; on the course there is none', () => {
  const s = 1200, p = route.at(s);
  assert.equal(backToCourse(route, { ...makeCar(p.x, p.z, p.heading, 0) }, s), null);
  // 30 m to the right of the course, facing along it: the way back is to the left, ahead
  const off = route.at(s, 30), car = makeCar(off.x, off.z, p.heading, 0);
  const b = backToCourse(route, car, s);
  assert.ok(b && b.bearing < -0.3 && b.bearing > -Math.PI / 2 - 0.3, JSON.stringify(b));
});

test('course kits share the recovery cue without hiding or relabeling the results button', async (t) => {
  const { Scene } = await import('three');
  const { createWaypoints } = await import('./waypoints-view.js');
  const button = { id: 'race-back', innerHTML: 'Back to the shift', hidden: false, style: {} };
  const hud = [];
  const previous = globalThis.document;
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  globalThis.document = {
    body: { append: (el) => hud.push(el) },
    getElementById: (id) => id === button.id ? button : hud.find((el) => el.id === id),
    createElement: (tag) => tag === 'canvas' ? null : { style: {}, setAttribute() {} },
  };
  const s = 1200, off = route.at(s, 30), car = makeCar(off.x, off.z, off.heading, 0);
  const kit = () => createWaypoints({ scene: new Scene(), route, ground, from: s - 20, to: s + 20 });
  const first = kit(), second = kit();
  for (const wp of [first, second, first]) {
    wp.update(1 / 60, { racing: true, s, car });
    assert.equal(button.innerHTML, 'Back to the shift');
    assert.deepEqual(hud.map((el) => el.id).sort(), ['race-recovery', 'race-turn']);
    const cue = document.getElementById('race-recovery');
    assert.equal(cue.hidden, false);
    assert.match(cue.innerHTML, /Back to the course · \d+ ft/);
    wp.update(0, { racing: false });
    assert.equal(cue.hidden, true);
    assert.equal(button.hidden, false);
    assert.equal(button.innerHTML, 'Back to the shift');
  }
});

test('a board the camera comes near shrinks away, so a board never fills the chase view in a turn', async () => {
  const T = await import('three');
  const { createWaypoints } = await import('./waypoints-view.js');
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1.7, .1, 2000);
  const wp = createWaypoints({ scene, route, world, ground, from: COURSE.start, to: finish, camera });
  const b = wp.boards[0], far = wp.boards.find((x) => Math.hypot(x.x - b.x, x.z - b.z) > 60);
  const mesh = scene.getObjectByName('race:turn-boards'), m = new T.Matrix4(), s = new T.Vector3();
  const scaleOf = (i) => { mesh.getMatrixAt(i, m); return s.setFromMatrixScale(m).y; };
  // (the camera 3 m from the first board: it is not drawn; a board far off is whole)
  camera.position.set(b.x + 3, b.ground + b.y, b.z); camera.updateMatrixWorld();
  wp.update(1 / 60, { racing: true, s: COURSE.start, car: null, speed: 0 });
  assert.ok(scaleOf(0) < .02, 'near board ' + scaleOf(0));
  assert.ok(Math.abs(scaleOf(wp.boards.indexOf(far)) - 1) < 1e-6, 'far board whole');
  // (8 m off: part way; 12 m off: whole again)
  camera.position.set(b.x + 8, b.ground + b.y, b.z); camera.updateMatrixWorld();
  wp.update(1 / 60, { racing: true, s: COURSE.start, car: null, speed: 0 });
  assert.ok(scaleOf(0) > .3 && scaleOf(0) < .7, 'part way ' + scaleOf(0));
  camera.position.set(b.x + 12, b.ground + b.y, b.z); camera.updateMatrixWorld();
  wp.update(1 / 60, { racing: true, s: COURSE.start, car: null, speed: 0 });
  assert.ok(Math.abs(scaleOf(0) - 1) < 1e-6, 'whole again ' + scaleOf(0));
});

// Owner, 2026-12-03: "make sure the arrows are floating with no sticks down to the pavement".
test('the arrows float: the boards and the gates are all that is drawn, and nothing of them comes near the pavement', async () => {
  const T = await import('three');
  const { createWaypoints } = await import('./waypoints-view.js');
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1.7, .1, 2000);
  const wp = createWaypoints({ scene, route, world, ground, from: COURSE.start, to: finish, camera });
  // everything the waypoints added to the scene: two instanced planes, by name, and info() lists the same
  const added = []; scene.traverse((o) => { if (o !== scene) added.push(o); });
  assert.deepEqual(added.map((o) => o.name).sort(), ['race:gates', 'race:turn-boards']);
  assert.deepEqual([...wp.info().meshes].sort(), ['race:gates', 'race:turn-boards']);
  assert.ok(added.every((o) => o.isInstancedMesh && o.children.length === 0 && o.geometry.type === 'PlaneGeometry'), 'flat planes with nothing hung on them');
  assert.ok(added.every((o) => o.castShadow === false), 'no shadow on the road either');
  assert.ok(wp.boards.length > 0 && wp.gates.length > 0);
  // the lowest point of every instance, from its own matrix and geometry, against the ground under it
  const m = new T.Matrix4(), v = new T.Vector3();
  const lowest = (mesh, i) => {
    mesh.getMatrixAt(i, m);
    const pos = mesh.geometry.getAttribute('position'); let low = Infinity, at = null;
    for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(m); if (v.y < low) { low = v.y; at = v.clone(); } }
    return at;
  };
  const boards = scene.getObjectByName('race:turn-boards'), gates = scene.getObjectByName('race:gates');
  assert.equal(boards.count, wp.boards.length); assert.equal(gates.count, wp.gates.length);
  for (let i = 0; i < boards.count; i++) {
    const low = lowest(boards, i), b = wp.boards[i], clear = low.y - b.ground;
    // (over a van's roof, 2.3 m: the lower edge is 2.8 m up, more for a raised board)
    assert.ok(clear >= 2.75, `board ${i}: lower edge ${clear.toFixed(2)} m over the road`);
    assert.ok(clear - Math.max(0, b.y - WAYPOINTS.board.y) <= 2.85, `board ${i} is no taller than the board itself: ${clear.toFixed(2)}`);
    assert.ok(Math.hypot(low.x - b.x, low.z - b.z) <= WAYPOINTS.board.w / 2 + .01); // (instance matrices are 32-bit: a millimetre or so at city coordinates)
  }
  for (let i = 0; i < gates.count; i++) {
    const low = lowest(gates, i), g = wp.gates[i], clear = low.y - ground(g.x, g.z);
    assert.ok(clear >= 6.35 && clear <= 6.45, `gate ${i}: lower edge ${clear.toFixed(2)} m over the road`);
  }
  // shown and shrunk, they are still the same two meshes
  wp.update(1 / 60, { racing: true, s: COURSE.start, car: null, speed: 0 });
  const after = []; scene.traverse((o) => { if (o !== scene) after.push(o.name); });
  assert.deepEqual(after.sort(), ['race:gates', 'race:turn-boards']);
});

test('the opening race\'s boards float too, on the real first corner', async () => {
  const T = await import('three');
  const { createWaypoints } = await import('./waypoints-view.js');
  const { loadRaceCity } = await import('./field-table.mjs');
  const city = await loadRaceCity(), course = city.courses.find((c) => c.id === 'opening');
  const scene = new T.Scene();
  const wp = createWaypoints({ scene, route: course.route, world: city.world, ground: city.ground, from: course.start, to: course.finish });
  assert.ok(wp.info().corners >= 1 && wp.boards.length >= 1 && wp.gates.length >= 1, JSON.stringify(wp.info()));
  assert.deepEqual(scene.children.map((o) => o.name).sort(), ['race:gates', 'race:turn-boards']);
  for (const b of wp.boards) assert.ok(b.y - WAYPOINTS.board.h / 2 >= 2.75, 'lower edge ' + (b.y - WAYPOINTS.board.h / 2).toFixed(2));
});
