import assert from 'node:assert/strict';
import test from 'node:test';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { cmApart, ownJoints } from '../park-life/poses-apart.mjs';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { stoneTopIn } from '../curbs.mjs';
import { makeBallparkRoute } from '../route.mjs';
import { FURNITURE_KINDS, planFurniture } from '../street-furniture-plan.mjs';
import { waterfrontCurbs } from '../world.mjs';
import { fanCity } from './fans-city.mjs';
import { fanPose, fanSize, furnitureBlocksFans, planFans, SIGNS } from './fans.mjs';

const { course, segments, blocked, route: north, roads, world } = await fanCity();
const fans = planFans(course, segments, blocked);

test('starting in Ballpark keeps its own curbs and the complete northern opening crowd', () => {
  const south = makeBallparkRoute(roads);
  const { routeCurbs, northSegments } = waterfrontCurbs(north, roads, world, south);
  assert.ok(routeCurbs.segments.some(s => s.edge === south.streets.at(-1).id));
  assert.deepEqual(planFans(course, northSegments, blocked), fans);
});

test('streamed furniture hides occupied spots without changing the shared cast', () => {
  const streets = new Map(roads.edges.map(e => [e.id, e]));
  const { items } = planFurniture(segments, { street: id => streets.get(id) });
  const occupied = furnitureBlocksFans(items);
  const visible = fans.filter(f => !occupied(f.x, f.z));
  assert.ok(visible.length > 1500 && visible.length < fans.length);
  for (const item of items) {
    const [width, , depth] = FURNITURE_KINDS[item.kind].size;
    const c = Math.cos(item.yaw), s = Math.sin(item.yaw);
    for (const f of visible) {
      const x = f.x - item.x, z = f.z - item.z;
      assert.ok(Math.abs(x * c - z * s) > width / 2 || Math.abs(z * c + x * s) > depth / 2,
        item.kind + ' overlaps fan at ' + f.s);
    }
  }
  const clear = furnitureBlocksFans([]);
  assert.ok(fans.every(f => !clear(f.x, f.z)));
});

test('the same curbside crowd and local signs line the opening race from the grid through the finish', () => {
  assert.deepEqual(planFans(course, segments, blocked), fans);
  assert.ok(fans.length > 1500 && fans.length < 2500);
  assert.equal(new Set(fans.map(f => f.seed)).size, fans.length);
  assert.deepEqual(new Set(fans.map(f => f.sign).filter(Boolean)), new Set(SIGNS));
  for (const s of [course.start, course.finish]) {
    assert.ok(fans.filter(f => Math.abs(f.s - s) < 15).length >= 8);
  }
  for (let i = 1; i < fans.length; i++) {
    assert.ok(fans[i].s - fans[i - 1].s <= 65, 'an empty block near ' + fans[i].s);
  }
});

test('every fan stands on drawn stone, clear of lanes, crossings, poles and other fans', () => {
  const { route } = course;
  for (const [i, f] of fans.entries()) {
    const { s, d } = route.nearest(f.x, f.z);
    assert.equal(Math.sign(d), f.side);
    const inset = Math.abs(d) - route.street(s).width / 2;
    assert.ok(inset > .40, 'too close to the lane at ' + s);
    // The stone carries through several street-width changes on the Embarcadero.
    // Check the actual back of the walk for room behind the line of fans.
    const back = route.at(s, d + 1.1 * f.side);
    assert.ok(stoneTopIn(segments, back.x, back.z) != null, 'no path behind the fan at ' + s);
    assert.equal(stoneTopIn(segments, f.x, f.z), f.y);
    assert.equal(blocked(f.x, f.z, f.y), false);
    for (let n = i - 1; n >= 0 && f.s - fans[n].s < 20; n--) {
      assert.ok(Math.hypot(f.x - fans[n].x, f.z - fans[n].z) > 1.1);
    }
  }
});

test('planted feet, raised signs and reactions as the taxi approaches from either side', () => {
  const d = bodyDims({});
  const actions = new Set();
  for (const f of fans) {
    if (actions.has(f.action)) continue;
    actions.add(f.action);
    const car = course.route.at(f.s - 5);
    let previous;
    for (let t = 0; t < 3; t += .07) {
      const pose = fanPose(f, d, t, car);
      const j = solvePose(d, pose);
      assert.ok(Math.abs(j.anL[1] - d.ankleY) < .003 && Math.abs(j.anR[1] - d.ankleY) < .003);
      if (f.sign) assert.ok(Math.min(j.wrL[1], j.wrR[1]) > j.head[1] + d.headR);
      if (previous) assert.notDeepEqual(j, previous);
      previous = j;
    }
    const passed = course.route.at(f.s + 5);
    assert.notEqual(fanPose(f, d, 0, car).hTurn, fanPose(f, d, 0, passed).hTurn);
  }
  assert.equal(actions.size, 7);
});

test('of any five fans who stand together hardly ever two hold the same pose at the same time (issue 441)', () => {
  const crowd = fans.slice(0, 700).map((f, slot) => ({ ...f, slot })), sizes = crowd.map(fanSize);
  const near = crowd.map((f, i) => crowd.map((g, k) => [k, Math.hypot(g.x - f.x, g.z - f.z)]).filter(q => q[0] > i && q[1] < 9).sort((a, b) => a[1] - b[1]).slice(0, 4).map(q => q[0]));
  let pairs = 0, alike = 0;
  for (const [ahead, t] of [[-40, 20], [-5, 21.7], [6, 23.1], [200, 24.9]]) {
    const joints = crowd.map((f, i) => ownJoints(sizes[i], fanPose(f, sizes[i], t, course.route.at(Math.max(1, f.s + ahead)))));
    near.forEach((list, i) => { for (const k of list) { pairs++; if (cmApart(joints[i], joints[k]) < 2.5) alike++; } });
  }
  assert.ok(pairs > 3000);
  assert.ok(alike / pairs < .003, `${alike} of ${pairs} pairs look like copies`);
});

test('at the start line no two fans within 10 m wear the same body, and nobody stands in somebody else', () => {
  const start = fans.map((f, slot) => ({ ...f, body: characterFor(slot) })).filter(f => Math.abs(f.s - course.start) < 60);
  assert.ok(start.length > 20);
  for (const [i, a] of start.entries()) for (const b of start.slice(i + 1)) {
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    assert.ok(d > .6, 'two fans in one place at ' + a.s);
    assert.ok(d > 10 || a.body !== b.body, 'the same person twice, ' + d.toFixed(1) + ' m apart at ' + a.s);
  }
});

test('no fan holds both arms straight out in front, hands apart (they read as zombies, #834)', () => {
  // A hand is "out in front" 30 cm or more ahead of its shoulder at chest height, and on its own side of the body
  // (a clap brings the hands in to each other). Both at once for most of a few seconds is the zombie walk's arms.
  const d = bodyDims(characterFor(0)), ahead = (h, s) => h && h.c[2] <= -.3 && h.c[1] > -.4 && h.c[1] < .15 && s * h.c[0] >= 0;
  const zombies = new Map();
  for (const f of fans) {
    let n = 0, all = 0;
    for (let t = 0; t < 4; t += .25, all++) { const p = fanPose(f, d, t, { x: f.x + 20, z: f.z }); if (ahead(p.handL, -1) && ahead(p.handR, 1)) n++; }
    if (n > all / 2) zombies.set(f.action, (zombies.get(f.action) ?? 0) + 1);
  }
  assert.deepEqual(Object.fromEntries(zombies), {});
});
