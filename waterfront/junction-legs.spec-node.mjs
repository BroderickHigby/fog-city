// The game starts with the junction records of the start area; the others arrive while one drives. What was planned
// from them (stop lines, arrows, guides, curb paint, the top of the asphalt) is planned again then.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as T from 'three';
import { junctionLegs } from './junction-legs.mjs';
import { createJunctionPaint } from './junction-paint.mjs';
import { createCurbPaint, NO_ZONE } from './curb-paint.mjs';
import { createJunctionTop, createPaving } from './street-fixes/paving-height.mjs';
import { createNeighborhoodMarkings } from './markings.js';
import { createCurbView } from './roadside.js';
import { makeCurbs } from './curbs.mjs';
import { prepareWorld } from './world.mjs';
import { drivingRule, makeIntersections, renewRules, SIGHT_M } from './intersections.mjs';
import { createCityDispatch } from './city-dispatch.mjs';
import { signalAspect } from '../src/sim/traffic-signals.ts';
import { adopt, cutColliderPack, inStartPack, splitTables } from './load-time/start-area.mjs';
import { STREET_TABLES } from './load-time/street-tables.mjs';
import { runSteps } from './air-perf/steps.mjs';

T.TextureLoader.prototype.load = () => new T.Texture(); // (these tests need no pictures)
const TABLE = 'street-markings.json';
const tables = Object.fromEntries(STREET_TABLES.map((file) => [file, JSON.parse(fs.readFileSync(new URL('../public/tiles/sf/' + file, import.meta.url), 'utf8'))]));
const roads = tables['roads.json'], whole = tables[TABLE];
/** The table as the game holds it at the start; adopt() puts the whole one into it (world.mjs). */
const atStart = () => { const table = splitTables(tables).start[TABLE]; return { ...table, junctions: [...table.junctions] }; };
/** The whole city is in: the same table object gets all the records, and the index of them is read again. */
const arrive = (table) => { adopt(table, whole); return runSteps(junctionLegs(table).refresh()); };
const main = roads.edges.filter((e) => e.kind === 'arterial' || e.kind === 'collector');
// South Van Ness Avenue at Mission Street, far south of the start area; and the Embarcadero at Mission Street in it.
const FAR = { id: 'n24388000', x: -2195, z: 2491 };
// Geary and O'Farrell Street, at the southern edge of the start area: their corners are there at the start, the houses south of them are not.
const EDGE = { x: -1760, z: 990 };
// Lincoln Way at the park's side: far streets with sidewalks where no house stands, now or later.
const PARK = { x: -7488, z: 3264 };
const read = (file) => fs.readFileSync(new URL('../public/tiles/sf/' + file, import.meta.url)), pack = new Uint8Array(read('world.colliders.bin'));
const cityOf = (pack) => prepareWorld(pack, structuredClone(tables['roads.json']), JSON.parse(read('boundary.json')));

test('every street has the paint of a start with the whole city', () => {
  const table = atStart(), paint = createJunctionPaint(roads, table), today = createJunctionPaint(roads, whole);
  const painted = () => main.filter((e) => paint(e).length).length, before = painted();
  const grown = arrive(table);
  assert.ok(before < 1000 && painted() > 3000, `${before} streets with paint at the start, ${painted()} with the whole city`);
  const ends = (paint, e) => [e.points[0], e.points.at(-1)].map(([x, z]) => paint.mouth(e, x, z));
  for (const e of main) {
    assert.deepEqual(paint(e), today(e), e.id);
    assert.deepEqual(ends(paint, e), ends(today, e), e.id);
  }
  // (only streets that got records are named: what is drawn of the others can stay)
  const start = createJunctionPaint(roads, atStart());
  for (const e of main) if (!grown.has(e.id)) assert.deepEqual(start(e), today(e), e.id);
  assert.equal(arrive(table).size, 0, 'the same table again names no street');
});

test('every curb has the paint of a start with the whole city', () => {
  const table = atStart(), zone = createCurbPaint(roads, table), today = createCurbPaint(roads, whole);
  const ends = roads.edges.flatMap((e) => [[e.id, ...e.points[0]], [e.id, ...e.points.at(-1)]]);
  const painted = () => ends.filter((at) => zone(...at, 1)[0] < NO_ZONE).length, before = painted();
  arrive(table);
  assert.ok(painted() > before * 3, `${before} painted ends at the start, ${painted()} with the whole city`);
  for (const at of ends) for (const side of [-1, 1]) assert.deepEqual(zone(...at, side), today(...at, side), at[0]);
});

test('a pole on the asphalt of a far crossing finds it once the whole city is in', () => {
  const ground = (x, z) => x * .01 + z * .02, table = atStart(), top = createJunctionTop(table.junctions, ground), paving = createPaving([top]);
  const { x, z } = whole.junctions.find((j) => j.id === FAR.id);
  assert.equal(paving(x, z), null);
  adopt(table, whole);
  runSteps(top.refresh());
  paving.refresh();
  assert.equal(paving(x, z), createJunctionTop(whole.junctions, ground)(x, z));
  assert.ok(paving(x, z) > ground(x, z));
});

const sceneOf = (meshes) => ({ add(m) { meshes.add(m); m.removeFromParent = () => meshes.delete(m); }, remove(m) { meshes.delete(m); } });

test('streets drawn too early are drawn again, the others stay as they are', () => {
  const meshes = new Set(), scene = sceneOf(meshes);
  const table = atStart(), paint = createJunctionPaint(roads, table), update = createNeighborhoodMarkings(scene, { streets: [] }, roads, () => 0, paint);
  const corners = () => [...meshes].reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  update(FAR);
  const bare = corners(), early = [...meshes];
  let steps = 0;
  for (const _ of update.refresh(arrive(table))) {
    steps++;
    assert.equal(meshes.size, 9, 'nothing is missing between two steps');
  }
  assert.ok(steps === 9 && early.length === 9 && early.every((m) => !meshes.has(m)));
  assert.ok(corners() > bare * 1.2, `${bare} corners before, ${corners()} after`);
  const kept = [...meshes];
  assert.deepEqual([...update.refresh(arrive(table))], [], 'nothing new: nothing is made again');
  update(FAR);
  assert.deepEqual([...meshes], kept);
});

test('sidewalks drawn too early are laid again, with their red curbs, and none is missing meanwhile', () => {
  // (at the start the houses of the start area alone, as in the game)
  const { route, world: all, roads } = cityOf(pack), { world } = cityOf(cutColliderPack(pack, inStartPack)[0]);
  const routeCurbs = makeCurbs(route, roads, all);
  const drive = (world, table, at) => {
    const meshes = new Set(), view = runSteps(createCurbView(sceneOf(meshes), route, routeCurbs, world, roads, table, [], { aged: true }));
    view.stream.prime({ heading: 0, speed: 0, ...at });
    return { view, meshes };
  };
  // (the first mesh is the guided route's own sidewalk)
  const digest = (lists) => lists.reduce((sum, { array }) => sum.update(array), crypto.createHash('sha256')).digest('hex');
  const drawn = ({ meshes }) => [...meshes].slice(1).map(({ geometry: { attributes: a } }) => digest([a.position, a.curbZone, a.part])).sort();
  const table = atStart(), places = [FAR, EDGE, PARK].map((at) => ({ early: drive(world, table, at), today: drive(all, whole, at) }));
  // Where every record and every house was there at the start, all stays as it is.
  const home = drive(world, table, { x: -1400, z: -600 }), stays = [...home.meshes];
  const before = places.map(({ early }) => drawn(early));
  adopt(world, all);
  arrive(table);
  places.forEach(({ early, today }, i) => {
    const count = early.meshes.size, target = drawn(today);
    assert.ok(count > 15 && before[i].join() !== target.join());
    let shown = new Set(early.meshes);
    for (const _ of early.view.stream.refreshSteps()) {
      assert.ok([...early.meshes].filter((m) => !shown.has(m)).length <= 1, 'one piece a step');
      assert.equal(early.meshes.size, count, 'nothing is missing between two steps');
      shown = new Set(early.meshes);
    }
    assert.deepEqual(drawn(early), target);
  });
  home.view.stream.refreshMarkings();
  assert.ok(stays.length > 15);
  assert.deepEqual([...home.meshes], stays);
});

test('a cab under way keeps the stop places in its sight, and gets the painted lines and stop signs beyond them', () => {
  const { roads, world } = cityOf(pack), start = splitTables(tables).start;
  const stopsOf = (t) => makeIntersections(roads, tables['signals.json'], t[TABLE], t['street-furniture.json']), early = stopsOf(start), late = stopsOf(tables), { controls } = early;
  const dispatch = createCityDispatch(roads, world, { cars: [], open: () => true, nearby: () => [] }, { standing: () => [], settled: () => true });
  const within = (rules, from, to) => rules.filter((r) => r.s >= from && r.s <= to), key = (r) => r.node + '/' + r.edge;
  let lights = 0, lost = 0, signs = 0;
  // South Van Ness Avenue, the Castro, 24th Street, the Sunset
  for (const [x, z] of [[-2195, 2491], [-3629, 3970], [-2400, 4200], [-8500, 3300]]) {
    const { route } = dispatch.routeTo({ x: -300, z: 300, heading: 0, speed: 0 }, { x, z }), known = early.forRoute(route), rules = late.forRoute(route);
    for (let metres = 0; metres < route.length; metres += 25) {
      const now = renewRules(known, rules, metres), far = metres + SIGHT_M;
      assert.deepEqual(within(now, metres - 2, far), within(known, metres - 2, far), `in sight at ${metres} m`);
      const seen = new Set(within(known, metres - 2, far).map(key));
      assert.deepEqual(within(now, far + 30, Infinity).filter((r) => !seen.has(key(r))), within(rules, far + 30, Infinity).filter((r) => !seen.has(key(r))), `beyond at ${metres} m`);
      assert.ok(now.every((r, i) => !i || r.s > now[i - 1].s), 'in the order of the route');
    }
    signs += renewRules(known, rules, 0).filter((r) => r.kind === 'stop').length - known.filter((r) => r.kind === 'stop').length;
    // It waits at a red light half a metre before its stop place when the city comes in: it waits on.
    for (const r of known) {
      const painted = rules.find((q) => key(q) === key(r));
      if (r.kind !== 'signal' || Math.abs(painted.s - r.s) < .01) continue;
      lights++;
      let tick = 0;
      while (signalAspect(controls, r.node, r.edge, tick) !== 'red') tick++;
      const metres = r.s - .5, state = {}, stops = (list) => drivingRule(list, state, controls, metres, 0, tick) === r;
      assert.ok(stops(known));
      assert.ok(stops(renewRules(known, rules, metres)), `${r.node}: it drives off at the red light`);
      if (drivingRule(rules, { ...state }, controls, metres, 0, tick)?.node !== r.node) lost++;
    }
  }
  assert.ok(lights > 30 && lost > 10, `${lights} lights with another stop place, ${lost} would be lost to a waiting cab`);
});

test('the game reads the records again when the whole city is in', () => {
  const code = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  const after = code.slice(code.indexOf('function* afterFullWorld()'), code.indexOf('window.__fcStartArea'));
  // (in this order: the paint of curbs and roads reads the index, the paving is read from the sidewalks and the junctions, the furniture stands on it)
  const calls = ['repainted = yield* junctionLegs(markings).refresh()', 'yield* curbs.stream.refreshSteps()', 'yield* updateNeighborhoodPaint.refresh(repainted)', 'yield* junctionTop.refresh()', 'paving.refresh()', 'furniture?.refresh()', 'bikeShare?.refresh()', 'renewStops()'];
  const at = calls.map((call) => after.indexOf(call));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? 0)), JSON.stringify(calls.map((call, i) => [call, at[i]])));
});
