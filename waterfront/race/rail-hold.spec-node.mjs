// LC_ALL=C node --test waterfront/race/rail-hold.spec-node.mjs
// The rails held for a race (drive notes 2026-11-29): a streetcar or a cable car that would enter a
// race course waits short of it (at its platform or stop when it is there) and goes on after the race;
// with no hold both run exactly as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { buildAlignment } from '../streetcar/alignment.mjs';
import { initialState, stepStreetcars, carPose, RAIL_HOLD as TRACK } from '../streetcar/service.mjs';
import * as site from '../hyde-pier/turnaround-site.mjs';
import { buildCableRoute, poseAt } from '../cable-car/route.mjs';
import { initialCableState, stepCableCars, CABLE_HOLD } from '../cable-car/service.mjs';
import { railHoldFor, RAIL_HOLD } from './rail-hold.mjs';
import { buildCourses } from './courses.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const file = (n) => JSON.parse(read(n + '.json'));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const al = buildAlignment(roads, file('muni'), ground);
const cable = buildCableRoute(roads, ground, site);

test('with no hold the streetcars and the cable cars run exactly as before', () => {
  let a = initialState(al), b = initialState(al);
  for (let i = 0; i < 60 * 60; i++) { a = stepStreetcars(al, a, {}); b = stepStreetcars(al, b, { held: null }); }
  assert.deepEqual(a, b);
  let c = initialCableState(cable), e = initialCableState(cable);
  for (let i = 0; i < 60 * 60; i++) { c = stepCableCars(cable, c, {}); e = stepCableCars(cable, e, { held: null }); }
  assert.deepEqual(c, e);
});

/** A held disc of radius r about a point. */
const disc = (p, r) => (x, z) => Math.hypot(x - p.x, z - p.z) < r;

test('a streetcar stops short of a held stretch of its track and goes on once it is clear', () => {
  let st = initialState(al);
  // (run until the first car is under way, then hold the track 60 m ahead of its nose)
  for (let i = 0; i < 60 * 120 && st.cars[0].mode !== 'run'; i++) st = stepStreetcars(al, st, {});
  const car0 = st.cars[0], leg = al.legs[car0.leg];
  const ahead = carPose(al, { ...car0, s: Math.min(leg.path.length - 20, car0.s + 60) });
  const held = disc(ahead, 6);
  let min = Infinity;
  for (let i = 0; i < 60 * 40; i++) {
    st = stepStreetcars(al, st, { held });
    for (const c of st.cars) { const p = carPose(al, c); min = Math.min(min, Math.hypot(p.x - ahead.x, p.z - ahead.z)); }
  }
  const c = st.cars.find((k) => k.id === car0.id);
  assert.equal(c.hold, 'race');
  assert.ok(c.v < .05, 'stopped: ' + c.v);
  assert.ok(min > 6, 'never into the held stretch: ' + min.toFixed(1));
  // released: it goes on
  for (let i = 0; i < 60 * 20; i++) st = stepStreetcars(al, st, {});
  assert.ok(st.cars.find((k) => k.id === car0.id).s > c.s + 10, 'on again');
  void TRACK;
});

test('a cable car stops short of a race on its street (at its stop when it is there) and goes on after', () => {
  let st = initialCableState(cable);
  for (let i = 0; i < 60 * 30; i++) st = stepCableCars(cable, st, {});
  const car0 = st.cars.find((c) => c.mode === 'run') ?? st.cars[0];
  const ahead = poseAt(cable, (car0.s + 80) % cable.length), held = disc(ahead, 8);
  let min = Infinity;
  for (let i = 0; i < 60 * 60; i++) {
    st = stepCableCars(cable, st, { held });
    for (const c of st.cars) { const p = poseAt(cable, ((c.s % cable.length) + cable.length) % cable.length); if (c.mode !== 'table') min = Math.min(min, Math.hypot(p.x - ahead.x, p.z - ahead.z)); }
  }
  const c = st.cars.find((k) => k.id === car0.id);
  assert.ok(['race', 'car'].includes(c.hold) && c.v < .05, JSON.stringify({ hold: c.hold, v: c.v, mode: c.mode }));
  assert.ok(min > 8 - 1e-6, 'never into the held stretch: ' + min.toFixed(1));
  for (let i = 0; i < 60 * 30; i++) st = stepCableCars(cable, st, {});
  assert.ok(Math.abs(st.cars.find((k) => k.id === car0.id).s - c.s) > 10, 'on again');
  void CABLE_HOLD;
});

test('a course holds its own carriageway and a margin past its kerbs, and nothing far from it', () => {
  for (const c of buildCourses(roads, route)) {
    const held = railHoldFor(c);
    const p = c.route.at(c.start + 300), far = c.route.at(c.start + 300, c.route.street(c.start + 300).width / 2 + RAIL_HOLD.margin + 12);
    assert.equal(held(p.x, p.z), true, c.id);
    assert.equal(held(far.x, far.z), false, c.id + ' past the margin');
  }
});
