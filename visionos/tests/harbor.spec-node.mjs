// The Marina harbour's grade (waterfront/harbor-grade): the cast-concrete walkway along Gashouse
// Cove's west wall and the north lot's, and the steel railing along its sea wall, by the course's end
// and the park ride's first metres. main.js puts its walkways under the tyres before every kerb
// (`harborGrade.wrapCurbs`) and its railing among what the car meets (`harborGrade.wrapRoadside`).
// The core builds the game's own model of it (core/harbor.mjs) over the slice's streets, measured on
// the ground as the game measured it, before it graded the lattice under the walkways. This file
// holds what the core makes of it to the game's own createHarborGrade on the whole city: the record,
// the tyres at every point the drive can take the cab near it, and a cab driven at the railing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { buildGradeModel, railingCircles, RAIL } from '../../waterfront/harbor-grade/grade.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameTyre, gameSouthDeck } from './game-tyre.mjs';
import { gameHarbor } from '../tools/game-harbor.mjs';

const def = slice.drive;
/** How far off the line the drive lets the cab go before it turns it back (drive-core.mjs: `def.buffer * 0.7`). */
const OUT_M = def.buffer * 0.7;

test('the slice holds the ground the game measured its harbour on, before it graded it, and the exporter held the core\'s walkways and railing to the game\'s', async () => {
  const loaded = await city;
  const { world } = loaded;
  const record = slice.harbor;
  assert.equal(record.source, 'waterfront/harbor-grade/grade.mjs');
  // (every sample the game's grade changed, as it was: world.mjs gradeHarborWorld's own copy of its field;
  // and each sample a later grade changed on the slice's tiles (today's course grades, the opening return
  // and the two crests, in world.mjs's order), as it was before the first of them)
  const fieldOf = new Map(world.tiles.filter((t) => t.ground).map((t) => [t.tileId, t.ground]));
  const tileOf = new Map(world.tiles.filter((t) => t.ground).map((t) => [t.ground, t.tileId]));
  const later = [world.courseGrade, ...(world.courseGrades ?? []), world.hydeCrest, world.californiaCrest].filter(Boolean);
  const before = new Map();
  for (const grade of [world.harborGrade, ...later]) for (const [g, k, height] of grade.undo) {
    const key = `${tileOf.get(g)}|${k}`;
    if (!before.has(key)) before.set(key, height);
  }
  const held = new Set(record.original.map(([id]) => id));
  for (const [g, k] of world.harborGrade.undo) assert.ok(held.has(tileOf.get(g)), `the slice holds the harbour's tile ${tileOf.get(g)}`);
  assert.equal(record.original.length, [...before.keys()].filter((key) => held.has(key.slice(0, key.lastIndexOf('|')))).length);
  const harbours = new Set(world.harborGrade.undo.map(([g, k]) => `${tileOf.get(g)}|${k}`));
  const listed = new Map();
  for (const [g, k, height] of world.harborGrade.undo) { const key = `${tileOf.get(g)}|${k}`; listed.set(key, (listed.get(key) ?? []).concat([height])); }
  let changed = 0, asBefore = 0, readBack = 0;
  for (const [id, k, height] of record.original) {
    const g = fieldOf.get(id);
    assert.equal(before.get(`${id}|${k}`), height, `${id} sample ${k}`);
    // (the harbour's own samples: its grade's copy of the field; grade.mjs keeps only the samples it changed)
    if (!harbours.has(`${id}|${k}`)) continue;
    assert.equal(world.harborGrade.original.get(g).heights[k], height, `${id} sample ${k}`);
    // (a sample the grade lists twice from the same height is one its write left as it was: where its level is the ground's own,
    // grade.mjs's `Math.max(original(x, z), level)` reads the ground between the lattice's corners, a last bit off the sample,
    // and the field's Float32Array rounds that back to the height already there; so a second box over the same sample finds
    // it unchanged and lists it again)
    const lists = listed.get(`${id}|${k}`);
    if (g.heights[k] === height) { if (lists.length > 1 && lists.every((h) => h === height)) readBack++; else asBefore++; }
    changed++;
  }
  // (every sample the grade wrote, each once: since main 00232d1e the grade lists 1,664 samples on t-8_-3 and t-9_-3
  // twice, two of its boxes over them, and the record holds the height before the first)
  assert.equal(changed, harbours.size, 'every sample of the harbour\'s grade');
  // (today's whole city ends with five of them, all on t-10_-3, back at their surveyed height: a later step of world.mjs writes
  // them with no grade's record. The drive's ground is the city's as it ends, which the slice's tiles hold; these are only the
  // ground the harbour's levels were measured on.)
  // (since main 00232d1e, 104 on t-8_-3 and t-9_-3 are the grade's own writes that left the height as it was, above)
  assert.ok(asBefore <= 0.01 * changed, `${asBefore} of the harbour's ${changed} samples back at their surveyed height (and ${readBack} the grade wrote as they were)`);
  // (every 2 m along the drive's ways and 0.5 m across, out past where the cab is turned back)
  assert.ok(record.checked.outM >= OUT_M + 3, `checked out to ${record.checked.outM} m`);
  assert.ok(record.checked.points > 3e6 && record.checked.decked > 1000 && record.checked.railed > 5000, JSON.stringify(record.checked));
  const core = createDriveCore(sliceText, { traffic: false });
  assert.equal(core.info().harborSites, 2);
  // (the railing is the game's, post for post: its circles come from the walls' traced lines alone)
  const game = await gameHarbor(loaded);
  assert.deepEqual(core.harbor.circles, railingCircles(game.model));
  // (and the walkways' levels are the game's only on the ground before the grade: on the graded
  // ground they would come out up to 18 cm off, and the deck's contact with them)
  const graded = buildGradeModel({ roads: slice.roads, ground: (x, z) => meshGroundHeight(core.world, x, z) });
  const off = Math.max(...core.harbor.model.sites.flatMap((site, i) => site.stations.map((st, k) => Math.abs(st.level - graded.sites[i].stations[k].level))));
  assert.ok(off > 0.1, `measured on the graded ground the walkways' levels are at most ${off} m off`);
  // (both walkways, station for station: the Gashouse Cove walkway, and the West Harbor promenade, which today's
  // Fort Point ride passes along Marina Boulevard, 18 to 77 m off its line)
  const along = core.ways.flatMap((w) => { const out = []; for (let s = w.from; s <= w.to; s += 2) out.push(w.route.at(s, 0)); return out; });
  const reach = (x, z) => Math.min(...along.map((p) => Math.hypot(p.x - x, p.z - z)));
  for (const site of core.harbor.model.sites) {
    const theirs = game.model.sites.find((s) => s.id === site.id);
    assert.equal(site.stations.length, theirs.stations.length, `${site.id}'s stations`);
    site.stations.forEach((st, k) => assert.equal(st.level, theirs.stations[k].level, `${site.id} station ${k}'s level`));
    if (site.id === 'west') assert.ok(Math.min(...site.stations.map((st) => reach(st.x, st.z))) < OUT_M, 'the Fort Point ride passes the West Harbor promenade');
  }
});

/** The Gashouse Cove walkway's box (the east site's), widened by `pad`. */
function coveBox(core, pad) {
  const site = core.harbor.model.sites.find((s) => s.id === 'east');
  const [x0, z0, x1, z1] = site.bbox;
  return (x, z) => x >= x0 - pad && x <= x1 + pad && z >= z0 - pad && z <= z1 + pad;
}

test('by Gashouse Cove, from the course\'s end and the park ride\'s first metres, the tyres stand on the walkway where the game\'s do', async () => {
  const loaded = await city;
  const stream = await gameSideCurbs(loaded);
  const game = await gameTyre(loaded, { stream });
  const core = createDriveCore(sliceText, { context: { sideCurbs: stream }, traffic: false });
  const near = coveBox(core, OUT_M + 4);
  const counts = { points: 0, walkway: 0 }, byWay = {};
  for (const way of core.ways) {
    for (let s = way.from; s <= way.to; s += 2) {
      const p = way.route.at(s, 0);
      if (!near(p.x, p.z)) continue;
      const a = way.route.at(Math.min(s + 1, way.to), 0);
      const heading = Math.atan2(a.x - p.x, -(a.z - p.z));
      stream.update({ x: p.x, z: p.z, heading, speed: 15, lateral: 0 });
      for (let u = -OUT_M; u <= OUT_M; u += 0.5) {
        const x = p.x + Math.cos(heading) * u, z = p.z + Math.sin(heading) * u;
        assert.equal(core.tireHeight(x, z), game.tireHeight(x, z), `${way.id} metre ${s}, ${u} m off the line`);
        assert.equal(core.kerbContact(x, z), game.contact(x, z), `kerb contact at ${way.id} metre ${s}, ${u} m off the line`);
        // (and the water's edge, the walkway one of main.js's decks over it)
        if (!Object.is(core.levelAt(x, z), game.levelAt(x, z))) assert.fail(`${way.id} metre ${s}, ${u} m off the line: the core's water is at ${core.levelAt(x, z)}, main.js's at ${game.levelAt(x, z)}`);
        counts.points++;
        if (game.parts.harbor(x, z) != null) { counts.walkway++; byWay[way.id] = (byWay[way.id] ?? 0) + 1; }
      }
    }
  }
  console.log(`# by Gashouse Cove: ${counts.points} points, on the walkway at ${counts.walkway} (${JSON.stringify(byWay)})`);
  assert.ok(byWay.course > 100 && byWay.park > 300, JSON.stringify(byWay));
});

/**
 * A place in the harbour lot 6 m behind the Gashouse Cove walkway that the free drive lets the cab
 * stand: at the station nearest the course, clear of the wall's ends and its gangway gates and well
 * short of the course's end (the drive turns the cab back past `def.to - 20`), with the heading
 * straight across the walkway at the sea wall.
 */
function behindTheWalkway(core) {
  const site = core.harbor.model.sites.find((s) => s.id === 'east');
  let best = null;
  for (const st of site.stations) {
    if (st.width < 3 || st.t < 8 || st.t > site.length - 8 || site.gates.some((g) => Math.abs(g.t - st.t) < 6)) continue;
    const x = st.x + st.nx * (st.width + 6), z = st.z + st.nz * (st.width + 6);
    const near = core.route.nearest(x, z);
    if (near.s > def.to - 60) continue;
    if (!best || near.dist < best.dist) best = { x, z, dist: near.dist, s: near.s, station: st, heading: Math.atan2(-st.nx, st.nz) };
  }
  return best;
}

test('a cab driven across the walkway at the railing rides up onto it and is stopped by the railing as the game\'s is on the whole city, where a core without it runs over the sea wall into the cove', async () => {
  const loaded = await city;
  const { world, roads, route, lawns } = loaded;
  const context = { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, sideCurbs: await gameSideCurbs(loaded),
    southDeck: await gameSouthDeck(loaded), kit: slice.kit, harbor: await gameHarbor(loaded) };
  const source = createDriveCore(slice, { context, traffic: false });
  const vision = createDriveCore(sliceText, { traffic: false });
  const bare = createDriveCore(sliceText, { traffic: false, context: { harbor: null } });
  assert.equal(bare.harbor, null);
  const at = behindTheWalkway(vision);
  assert.ok(at && at.dist < OUT_M - 10, `a place behind the walkway ${at?.dist} m off the line`);
  const { station } = at;
  // (how far inland of the sea wall's line the car's centre is)
  const inland = (car) => (car.x - station.x) * station.nx + (car.z - station.z) * station.nz;
  for (const core of [source, vision, bare]) { core.placeCar({ x: at.x, y: core.ground(at.x, at.z), z: at.z, heading: at.heading, speed: 6 }); core.takeEvents(); }
  // (under 3 s: past that the free drive's help puts back a cab this far off the line)
  let least = Infinity, bareLeast = Infinity, splashed = false, met = 0, up = 0;
  for (let t = 0; t < 170; t++) {
    const input = { throttle: 0.5, steer: 0 };
    const want = source.step(input), got = vision.step(input);
    FRAME_FIELDS.forEach((k) => assert.equal(got[k], want[k], `tick ${t}: ${k}`));
    bare.step(input);
    least = Math.min(least, inland(vision.car));
    if (vision.harbor.contact(vision.car.x, vision.car.z) > 0) up++;
    bareLeast = Math.min(bareLeast, inland(bare.car));
    const events = vision.takeEvents();
    if (events.some((e) => e.type === 'hit')) met++;
    assert.ok(!events.some((e) => e.type === 'water' || e.type === 'recover'), `tick ${t}: the cab stays on the walkway`);
    if (bare.takeEvents().some((e) => e.type === 'water')) splashed = true;
  }
  console.log(`# at the railing: ${up} ticks on the walkway, the cab's centre came within ${least.toFixed(2)} m of the sea wall (${at.dist.toFixed(1)} m off the line at course metre ${at.s.toFixed(0)}), ${met} ticks with a hit; without the railing ${bareLeast.toFixed(2)} m${splashed ? ', into the water' : ''}`);
  // (the railing's posts stand RAIL.inset in from the wall's edge: the car's nose stops at them, its centre half a car back)
  assert.ok(up > 60 && met > 0 && least > RAIL.inset, `${up} ticks on the walkway, the cab's centre ${least} m inland of the wall, ${met} ticks with a hit`);
  assert.ok(bareLeast < -10 && splashed, `without the railing the cab's centre reached ${bareLeast} m (past the wall: negative)${splashed ? ' and went into the water' : ''}`);
});
