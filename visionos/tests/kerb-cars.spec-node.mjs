// The neighbourhood's kerb cars: the cars the web game's street life parks at the kerbs of
// ordinary streets (waterfront/street-life). The scenery capture reads the running game's own
// records of them, the bake draws each from the game's kit of pieces as a thing the app can lift
// out of its chunk, and the drive core runs the game's own rules on the record. This file holds
// each step to the game: the bake to three.js and the kit, the record to the kit and the road,
// the core's poses to the game's drawing, the race to the game's own zones, and a shove, tick for
// tick, to the game's own street life (street-life/index.js) with the same cars standing in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore, FRAME_FIELDS, KERB } from '../core/drive-core.mjs';
import { bake, composeYXZ, corridorOf, SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { buildKit } from '../../waterfront/street-life/kit.mjs';
import { createStreetLife } from '../../waterfront/street-life/index.js';
import { KERB_MASS, kerbHeading } from '../../waterfront/street-life/kerb-cars.mjs';
import { keepOutLookup } from '../../waterfront/street-life/keep-out.mjs';
import { fleetDrawLift } from '../../waterfront/vehicle-ground.mjs';
import { kerbFree, LANE_SIDE_M } from '../../waterfront/fare-kerb.mjs';
import { loadWorld } from '../../waterfront/world.mjs';
import { buildCourse } from '../../waterfront/race/courses.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { courseKeepOut } from '../../waterfront/race/race-traffic.mjs';
import { PARKED_LEVEL } from '../../waterfront/parked-share.mjs';

const dir = SCENERY_DIR('embarcadero');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', dir), 'utf8'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const packFile = new URL(manifest.file, dir);
const listed = manifest.kerbCars;
// (parked-share.mjs PARKED_LEVEL: the game parks no cars today, its street life's kerb rows included (owner, 2026-12-25:
// "getting rid of all the cars that are parked"), so the capture records none and the tests of the record's cars wait
// until the level is raised and the scenery captured again, as parked.spec-node.mjs's do; the core still stands any car
// a record gives, and the bake test above still bakes one)
const NONE_PARKED = PARKED_LEVEL === 0 ? `the game parks no cars today (parked-share.mjs PARKED_LEVEL ${PARKED_LEVEL})` : false;
const kit = buildKit();
const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** The game's record of a car (street-life/plan.mjs planKerb) from the pack's record of it. */
const planned = (car) => {
  const { scale: [sx, sy, sz], course, ...rest } = car;
  return { roll: 0, ...rest, sx, sy, sz, piece: `car-${car.type}` };
};
/** Where the game's batch draws a car (street-life/index.js put), as the bake places it. */
const drawnAt = (car) => {
  const p = planned(car);
  return composeYXZ(p.x, round6(p.y + fleetDrawLift(p.x, p.z)), p.z, p.pitch, p.angle, p.roll, p.sx, p.sy, p.sz);
};
/** A kit piece's corners through a placing, triangle by triangle: [[x, y, z] x 3]. */
function kitTriangles(piece, m) {
  const k = kit[piece], out = [];
  for (let t = 0; t < k.idx.length; t += 3) {
    out.push([0, 1, 2].map((v) => {
      const o = k.idx[t + v] * 3, x = k.pos[o], y = k.pos[o + 1], z = k.pos[o + 2];
      return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    }));
  }
  return out;
}
/** The record's car that stands nearest the route's line on a street the cab can reach at speed, and a start `back` m behind it. */
function target(core, cars, back = 12) {
  let best = null;
  for (const c of cars) {
    const near = core.route.nearest(c.x, c.z);
    if (near.s > 100 && near.s < slice.drive.finish - 100 && (!best || near.dist < best.near.dist)) best = { c, near };
  }
  const heading = kerbHeading(best.c.angle), x = best.c.x - Math.sin(heading) * back, z = best.c.z + Math.cos(heading) * back;
  return { ...best, behind: { x, z, heading, y: core.ground(x, z), speed: 9 } };
}

test('the bake places a kit piece as the game\'s batch does: three.js compose with a YXZ turn', () => {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const [x, y, z, pitch, yaw, roll, sx, sy, sz] of [
    [0, 0, 0, 0, 0, 0, 1, 1, 1],
    [120.5, 3.25, -840.125, 0.06, 2.4, 0, 1.02, 0.97, 1.01],
    [-3310, 41.5, -1502, -0.11, -1.9, 0.04, 1, 1, 1],
    [-4120.75, 2, -2290.5, 0.2, 5.9, -0.31, 0.95, 1.05, 1.1],
  ]) {
    // (street-life/index.js put: `e.set(pitch, angle, roll, 'YXZ')`, `m4.compose(v, q.setFromEuler(e), s)`)
    e.set(pitch, yaw, roll, 'YXZ');
    m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), new THREE.Vector3(sx, sy, sz));
    const got = composeYXZ(x, y, z, pitch, yaw, roll, sx, sy, sz);
    m4.elements.forEach((v, i) => assert.ok(Math.abs(got[i] - v) < 1e-12 * Math.max(1, Math.abs(v)), `element ${i}: ${got[i]} for ${v}`));
  }
});

// A street of two kerb cars and one bay window, as the capture's page sends them (pageStreetLife): the near batch's
// pieces are the kit's less its cars' bodies (street-life/index.js `pieces = names.filter((n) => !isCar(n))`).
const names = Object.keys(kit).filter((n) => !/^car(far)?-/.test(n));
const lifeCapture = () => ({
  geometries: {}, materials: {}, textures: {}, objects: [],
  streetLife: {
    planned: true, tiles: 1, lots: 0, moved: 0,
    cars: [
      { id: 'e7L:2', type: 'sedan', piece: 'car-sedan', far: 'car-sedan-far', x: 20.1234567, y: 1.25, z: 30.5, angle: 0.6, pitch: 0.05, roll: 0, sx: 1.02, sy: 0.98, sz: 1.01, color: [0.31234, 0.05, 0.02], half: 2.2, r: 0.9, height: 1.45 },
      { id: 'e7R:0', type: 'van', piece: 'car-van', far: 'car-van-far', x: 320, y: 0, z: 40, angle: -2.1, pitch: 0, roll: 0, sx: 1, sy: 1, sz: 1, color: [0.6, 0.6, 0.62], half: 2.6, r: 1, height: 2 },
    ],
    pieces: [{ g: names.indexOf('bay-a2'), m: composeYXZ(60, 0.2, 25, 0, 1.2, 0), c: [0.7, 0.5, 0.4] }],
    kit: names.map((n) => [kit[n].vertexCount, kit[n].idx.length]),
    look: { name: 'fc:street-life', roughness: 0.78, metalness: 0, side: 2, vertexColors: true, world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
  },
});
/** A palette image's texel at a part's uv (the bake's own PNG: rows unfiltered, 8-bit RGB). */
function texel(png, u, v) {
  const b = Buffer.from(png.bytes), width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  assert.deepEqual([b[24], b[25]], [8, 2], '8-bit RGB');
  const at = b.indexOf('IDAT') - 4, raw = inflateSync(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  const col = Math.floor(u * width), row = Math.floor((1 - v) * height), o = row * (width * 3 + 1);
  assert.equal(raw[o], 0, 'an unfiltered row');
  return [...raw.subarray(o + 1 + col * 3, o + 4 + col * 3)];
}
const srgb8 = (c) => { const v = Math.min(1, Math.max(0, c)), s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.min(252, Math.round(s * 255 / 4) * 4); };

test('a kerb car is baked from the game\'s kit where the game draws it, in its paint, as a thing of its own to lift out', () => {
  assert.ok(names.includes('bay-a2') && kit['car-sedan'] && kit['car-van'], 'the kit\'s pieces');
  const baked = bake([lifeCapture()], { chunk: 150, onCourse: (p) => p.x > 300 });
  // each chunk's cars are a node under it; those the race keeps off its street are apart, so the app hides them at once
  assert.deepEqual(baked.nodes.map((n) => [n.name, n.parent]), [['scenery:0_0', undefined], ['scenery:0_0:kerb', 0], ['scenery:2_0', undefined], ['scenery:2_0:kerb-course', 2]]);
  const [chunk, kerb, , course] = baked.nodes;
  const count = (n) => n.parts.reduce((k, p) => k + p.indices.length / 3, 0);
  assert.equal(count(chunk), kit['bay-a2'].triangles, 'the bay window is the chunk\'s own: nothing lifts it');
  assert.equal(chunk.extras, undefined);
  assert.deepEqual([count(kerb), count(course)], [kit['car-sedan'].triangles, kit['car-van'].triangles], 'the near piece, whole');
  // the record the core is told: the game's numbers, to the micrometre
  const record = baked.stats.kerbCars;
  assert.deepEqual(record.cars, [
    { id: 'kerb:e7L:2', type: 'sedan', x: 20.123457, y: 1.25, z: 30.5, angle: 0.6, pitch: 0.05, half: 2.2, r: 0.9, height: 1.45, color: [0.3123, 0.05, 0.02], scale: [1.02, 0.98, 1.01] },
    { id: 'kerb:e7R:0', type: 'van', x: 320, y: 0, z: 40, angle: -2.1, pitch: 0, half: 2.6, r: 1, height: 2, color: [0.6, 0.6, 0.62], scale: [1, 1, 1], course: true },
  ]);
  assert.deepEqual([record.course, record.triangles], [1, kit['car-sedan'].triangles + kit['car-van'].triangles]);
  assert.deepEqual(baked.stats.streetLife, { stations: 1, unplanned: 0, moved: 0, facadePieces: 1, facadeTriangles: kit['bay-a2'].triangles });
  assert.deepEqual(baked.stats.props.liftable, [], 'a kerb car is not one of the slice\'s props');
  // held by name, with the foot the app turns it about and every one of its triangles
  for (const [node, car] of [[kerb, record.cars[0]], [course, record.cars[1]]]) {
    const piece = `car-${car.type}`, m = drawnAt(car);
    assert.deepEqual(node.extras.props, [{ id: car.id, foot: [car.x, round6(car.y + fleetDrawLift(car.x, car.z)), car.z], ranges: [[0, 0, kit[piece].idx.length]] }]);
    assert.equal(node.parts.length, 1, 'one draw part: the kit\'s plain paint, through the palette');
    const part = node.parts[0], material = baked.materials[part.material];
    // (the game's material for the kit, fc:street-life: roughness 0.78, no metal, both faces; a palette look is to the tenth)
    assert.deepEqual([material.name, material.roughness, material.metallic, material.doubleSided], ['palette: fc:street-life', 0.8, 0, true]);
    const want = kitTriangles(piece, m), k = kit[piece];
    let exact = 0;
    for (let t = 0; t < want.length; t++) {
      // where the game's batch draws it (the pack holds single-precision numbers)
      for (let v = 0; v < 3; v++) {
        const o = part.indices[t * 3 + v] * 3;
        for (let a = 0; a < 3; a++) assert.ok(Math.abs(part.positions[o + a] - want[t][v][a]) < 1e-4, `${car.id}: corner ${v} of triangle ${t}`);
      }
      // in its paint: the kit's colour, through the car's own where the kit says paint shows
      // (street-life/index.js streetLifeMaterial: `diffuseColor.rgb *= mix( vec3( 1.0 ), <the instance's colour>, fcPaint )`)
      const mean = [0, 1, 2].map((a) => [0, 1, 2].reduce((sum, v) => {
        const i = k.idx[t * 3 + v];
        return sum + k.col[i * 3 + a] * (1 + (car.color[a] - 1) * k.paint[i]);
      }, 0) / 3);
      const o = part.indices[t * 3] * 2;
      // (to a step of the palette: it keeps 8-bit sRGB in fours, and a kit colour written as a hex
      // value two over a four sits on the line between two steps, where single precision decides)
      const got = texel(baked.images[material.baseTex], part.uvs[o], part.uvs[o + 1]), wanted = mean.map(srgb8);
      assert.ok(got.every((v, a) => Math.abs(v - wanted[a]) <= 4), `${car.id}: the colour of triangle ${t}: ${got} for ${wanted}`);
      exact += got.every((v, a) => v === wanted[a]) ? 1 : 0;
    }
    assert.ok(exact > want.length / 2, `${car.id}: ${exact} of ${want.length} colours to the bit`);
    // (and some of it is the car's paint, some the kit's own glass and tyres)
    assert.ok(k.paint.some((p) => p > 0.5) && k.paint.some((p) => p < 0.5));
  }
  // a street with no street life bakes as before
  const plain = lifeCapture();
  delete plain.streetLife;
  assert.deepEqual(bake([plain], { chunk: 150 }).stats.kerbCars, { cars: [], course: 0, triangles: 0 });
});

test('the committed record lists the game\'s kerb cars along the road, each once and each a car of the game\'s kit', () => {
  assert.ok(listed, 'scenery.json has kerbCars (capture-scenery.mjs)');
  const core = createDriveCore(sliceText);
  const near = corridorOf(core, slice);
  const ids = listed.cars.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'each once');
  assert.deepEqual(ids, [...ids].sort());
  const types = {};
  let triangles = 0;
  for (const c of listed.cars) {
    assert.match(c.id, /^kerb:[^:]+:\d+$/, `${c.id}: the game's own name for it (plan.mjs: its street's side and its place along it)`);
    assert.ok(c.type in KERB_MASS && kit[`car-${c.type}`], `${c.id}: a ${c.type}`);
    assert.ok([c.x, c.y, c.z, c.angle, c.pitch, c.half, c.r].every(Number.isFinite) && c.half > c.r && c.r > 0.6 && c.half < 3.5, `${c.id}: its place and size`);
    assert.ok(c.color.length === 3 && c.color.every((v) => v >= 0 && v <= 1) && c.scale.length === 3 && c.scale.every((v) => v > 0.8 && v < 1.25), `${c.id}: its paint and scale`);
    assert.ok(near(c.x, c.z), `${c.id} is by the route`);
    // (on the ground the drive stands on: the game's plan height is the road's, within a kerb's height)
    assert.ok(Math.abs(c.y - core.ground(c.x, c.z)) < 0.5, `${c.id} stands on the street (${(c.y - core.ground(c.x, c.z)).toFixed(2)} m over the slice's ground)`);
    types[c.type] = (types[c.type] ?? 0) + 1;
    triangles += kit[`car-${c.type}`].triangles;
  }
  assert.equal(triangles, listed.triangles);
  assert.equal(listed.cars.filter((c) => c.course).length, listed.course);
  const life = manifest.streetLife;
  assert.ok(manifest.capture.complete && life.stations > slice.drive.finish / manifest.capture.stationM, `every station gave its street life (${life.stations})`);
  assert.equal(life.unplanned, 0, 'and the game had planned every kerb by then');
  assert.equal(life.moved, 0, 'no car had been shoved from its kerb');
  if (NONE_PARKED) {
    assert.deepEqual(listed, { nodes: 0, cars: [], course: 0, triangles: 0 }, `${NONE_PARKED}: the kerbs along the course are empty`);
    return;
  }
  assert.ok(listed.cars.length > 200, `the kerbs along the course are parked up (${listed.cars.length} cars)`);
  assert.deepEqual(Object.keys(types).sort(), Object.keys(KERB_MASS).sort(), 'every body of the kit');
  assert.ok(listed.nodes > 20 && listed.nodes <= 2 * manifest.chunks);
  // no two cars on one spot, and none on a car of the parked fleet (plan.mjs asks what stands there)
  const cells = new Map(), key = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  const put = (c, who) => { const k = key(c.x, c.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push({ ...c, who }); };
  const around = (c) => [-8, 0, 8].flatMap((dx) => [-8, 0, 8].flatMap((dz) => cells.get(key(c.x + dx, c.z + dz)) ?? []));
  for (const p of core.parkedInfo().cars) put({ x: p.x, z: p.z, r: 0.9 }, p.id);
  let nearest = Infinity;
  for (const c of listed.cars) {
    for (const o of around(c)) {
      const d = Math.hypot(o.x - c.x, o.z - c.z);
      nearest = Math.min(nearest, d);
      assert.ok(d > c.r + o.r, `${c.id} stands ${d.toFixed(2)} m from ${o.who}`);
    }
    put(c, c.id);
  }
  console.log(`kerb cars: ${listed.cars.length} (${JSON.stringify(types)}), ${listed.course} on the race's own street, ${listed.triangles} triangles in ${listed.nodes} nodes; the nearest two stand ${nearest.toFixed(2)} m apart`);
});

test('the core stands the record\'s cars as the game draws them, and tells the app in the chassis\'s terms', { skip: NONE_PARKED }, () => {
  const core = createDriveCore(sliceText);
  assert.equal(core.kerbInfo(), null, 'none until the pack\'s record is handed over');
  assert.equal(core.info().kerbCars, 0);
  core.takeEvents();
  assert.equal(core.furnish(manifest).kerbCars, listed.cars.length);
  assert.equal(core.info().kerbCars, listed.cars.length);
  assert.deepEqual(core.takeEvents().filter((e) => e.type === 'kerbView'), [{ type: 'kerbView', course: true }], 'a free drive has every car at its kerb');
  const info = core.kerbInfo();
  assert.deepEqual(info.cars.map((c) => c.id), listed.cars.map((c) => c.id), 'in the record\'s order, by the names the pack holds them under');
  const m4 = new THREE.Matrix4(), e = new THREE.Euler(), turn = new THREE.Matrix4().makeRotationY(Math.PI);
  info.cars.forEach((pose, i) => {
    const car = listed.cars[i], want = drawnAt({ ...car, scale: [1, 1, 1] });
    assert.equal(pose.type, car.type);
    assert.equal(pose.away, undefined);
    assert.deepEqual([pose.x, pose.z], [car.x, car.z]);
    assert.ok(Math.abs(pose.y - want[13]) < 1e-6, `${car.id}: the fleet's lift over its place`);
    // (the app's chassis, CockpitRig.swift chassisMatrix: YXZ by pitch, -heading, -roll; a car of the
    // game's fleet faces -z and the kit's +z, so the chassis is the kit's turn, turned about)
    e.set(pose.pitch, -pose.heading, -pose.roll, 'YXZ');
    m4.makeRotationFromEuler(e).multiply(turn);
    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) assert.ok(Math.abs(m4.elements[k] - want[k]) < 1e-9, `${car.id}: turned as the game draws it (element ${k})`);
  });
  // the record alone, or as text, is taken the same; a record without cars leaves the kerbs bare
  assert.equal(core.furnish(JSON.stringify({ kerbCars: listed })).kerbCars, listed.cars.length);
  assert.equal(core.furnish({ kerbCars: { cars: [{ id: 'kerb:no-size', type: 'sedan', x: 0, y: 0, z: 0, angle: 0 }] } }).kerbCars, 0, 'a car without its size is not a car');
  assert.equal(core.furnish(manifest.furnishings).kerbCars, 0);
  assert.equal(core.kerbInfo(), null);
});

test('the opening race keeps the kerb cars off its own street, by the game\'s zones; a new drive has them back', { skip: NONE_PARKED }, async () => {
  const tiles = new URL('../../public/tiles/sf/', import.meta.url);
  const { roads } = await loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
  // (race/index.js: `if (course.opening) body?.kerbCars?.(courseKeepOut(course))`; main.js kerbCars: `city.streetLife?.keepOut?.(zones)`)
  const inside = keepOutLookup(courseKeepOut(buildCourse(roads, OPENING_COURSE)));
  const core = createDriveCore(sliceText);
  core.furnish(manifest);
  core.takeEvents();
  const away = () => core.kerbInfo().cars.filter((c) => c.away).map((c) => c.id);
  assert.deepEqual(away(), []);
  core.startRace({ rivals: 3, seed: 7 });
  const kept = listed.cars.filter((c) => inside(c)).map((c) => c.id);
  assert.deepEqual(away(), kept, 'the cars inside the game\'s own zones');
  assert.deepEqual(listed.cars.filter((c) => c.course).map((c) => c.id), kept, 'which the pack holds apart, to hide at once');
  assert.ok(listed.cars.every((c) => core.keptOut(c) === Boolean(c.course)));
  assert.deepEqual(core.takeEvents().filter((e) => e.type === 'kerbView'), [{ type: 'kerbView', course: false }]);
  // none of them is met through the whole race; a car left on a side street may be, as in the game
  const gone = new Set(kept);
  let last, shoved = new Set();
  for (let t = 0; t < 60 * 240; t++) {
    last = core.stepRaceDriver({ boost: true });
    for (const e of core.takeEvents()) {
      if (e.type !== 'kerb') continue;
      assert.ok(!gone.has(e.id), `tick ${t}: ${e.id} is away, and was shoved`);
      shoved.add(e.id);
    }
    // (nor is any of them in the cab's way: what it meets are cars left standing)
    if (t % 30 === 0) for (const o of core.kerbNearby(core.car)) assert.ok(!inside(o) || !kept.length || !listed.cars.some((c) => c.course && Math.hypot(c.x - o.x, c.z - o.z) < 1e-9), `tick ${t}: the cab meets a car that is away`);
    if (last.finished) break;
  }
  assert.equal(last.finished, 1, 'the race is run to its line with the kerbs parked up');
  console.log(`the opening race with kerb cars: ${kept.length} kept off its street, ${shoved.size} side-street cars shoved on the way (${[...shoved].join(', ') || 'none'})`);
  // each car left standing is clear of the lanes the racers use
  for (const c of core.kerbCars) {
    if (gone.has(c.id) || shoved.has(c.id)) continue;
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;
    for (const a of [-along, 0, along]) {
      const x = c.x + fx * a, z = c.z + fz * a, at = core.route.nearest(x, z);
      if (at.s < slice.race.start || at.s > slice.race.finish) continue;
      assert.ok(at.dist - c.r > core.route.street(at.s).width / 2 - 0.5, `${c.id} reaches into the course at metre ${at.s.toFixed(0)} (${(at.dist - c.r).toFixed(2)} m from its line, the street ${core.route.street(at.s).width} m wide)`);
    }
  }
  core.reset();
  assert.deepEqual(away(), [], 'back at their kerbs for a free drive');
  assert.deepEqual(core.takeEvents().filter((e) => e.type === 'kerbView'), [{ type: 'kerbView', course: true }]);
});

test('a shove is the game\'s: the cab and the struck car move tick for tick as with the game\'s own street life', { skip: NONE_PARKED }, () => {
  // The game's street life itself (street-life/index.js), with the record's cars standing in it:
  // it looks them up, hands them to the cab and steps them, as main.js has it do.
  const life = createStreetLife(new THREE.Group(), {});
  const theirs = listed.cars.map((c) => planned(c));
  // (handed over as cars that stand: with no lot's callback they are its planned kerb cars in every line this drives)
  life.registerLot(theirs, undefined, {});
  const game = createDriveCore(sliceText, { context: { streetLife: life } });
  const vision = createDriveCore(sliceText, { context: {} });
  vision.furnish({ kerbCars: listed });
  const t0 = target(vision, listed.cars);
  assert.ok(t0.near.dist < 16, `a car by the course (${t0.near.dist.toFixed(1)} m from its line)`);
  const mine = vision.kerbCars.find((c) => c.id === t0.c.id), game0 = theirs.find((c) => c.id === t0.c.id);
  const home = vision.kerbInfo().cars.find((c) => c.id === t0.c.id);
  for (const core of [game, vision]) { core.placeCar(t0.behind); core.takeEvents(); }
  const fields = ['x', 'y', 'z', 'angle', 'pitch', 'roll', 'key', 'rock', 'sim', 'yOffset'];
  const seen = { poses: [], sound: null, hit: 0, others: new Set() };
  for (let t = 0; t < 420; t++) {
    const input = { throttle: t < 60 ? 0.6 : 0, steer: 0 };
    const want = game.step(input), got = vision.step(input);
    FRAME_FIELDS.forEach((k) => assert.equal(got[k], want[k], `tick ${t}: ${k}`));
    const events = vision.takeEvents();
    // (the game's street life draws its own cars; which the core would draw whole is kerb-whole.spec-node.mjs)
    assert.deepEqual(events.filter((e) => e.type !== 'kerb' && e.type !== 'kerbWhole'), game.takeEvents(), `tick ${t}: what else the cab felt and heard`);
    for (const k of fields) assert.deepEqual(mine[k], game0[k], `tick ${t}: the struck car's ${k}`);
    for (const e of events) {
      if (e.type === 'kerb' && e.id === t0.c.id) seen.poses.push({ t, ...e });
      else if (e.type === 'kerb') seen.others.add(e.id);
      if (e.type === 'sound' && !seen.sound) seen.sound = e;
      if (e.type === 'hit') seen.hit = Math.max(seen.hit, e.speed);
    }
  }
  // every car of the street lies where the game's does, shoved or not
  vision.kerbCars.forEach((c, i) => { for (const k of fields) assert.deepEqual(c[k], theirs[i][k], `${c.id}: ${k} at the end`); });
  const stirred = theirs.filter((c) => c.sim).map((c) => c.id);
  assert.deepEqual(stirred.sort(), [t0.c.id, ...seen.others].sort(), 'the game moved the same cars');
  assert.ok(seen.hit > 1, `the cab felt it (${seen.hit.toFixed(1)} m/s)`);
  assert.equal(seen.sound.kind, 'vehicle', 'heard as a car struck');
  const first = seen.poses[0], last = seen.poses.at(-1);
  assert.ok(seen.poses.length > 30, `told to the app for ${seen.poses.length} ticks`);
  assert.deepEqual(seen.poses.map((p) => p.t), seen.poses.map((p, k) => first.t + k), 'every tick while it moves');
  assert.equal(last.rest, true, 'then once more at rest');
  assert.ok(seen.poses.slice(0, -1).every((p) => p.rest === false));
  const moved = Math.hypot(last.x - home.x, last.z - home.z);
  assert.ok(moved > 0.5 && moved < 8, `shoved ${moved.toFixed(2)} m, with its parking brake on`);
  const rocked = Math.max(...seen.poses.map((p) => Math.abs(p.pitch - home.pitch) + Math.abs(p.roll - home.roll)));
  assert.ok(rocked > 0.01 && rocked < 0.3, `it rocks on its springs (${rocked.toFixed(3)} rad)`);
  // the event is the game's drawing of it: where index.js would put the kit's car now (its moveDrawn)
  const e = new THREE.Euler(), m4 = new THREE.Matrix4(), turn = new THREE.Matrix4().makeRotationY(Math.PI);
  const now = composeYXZ(mine.x, mine.y + fleetDrawLift(mine.x, mine.z), mine.z, (mine.pitch ?? 0) - (mine.rock?.pitch ?? 0), mine.angle, (mine.roll ?? 0) - (mine.rock?.roll ?? 0));
  assert.deepEqual([last.x, last.y, last.z], [now[12], now[13], now[14]]);
  e.set(last.pitch, -last.heading, -last.roll, 'YXZ');
  m4.makeRotationFromEuler(e).multiply(turn);
  for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) assert.ok(Math.abs(m4.elements[k] - now[k]) < 1e-9, `element ${k}`);
  console.log(`a kerb car shoved: ${t0.c.id} (${t0.c.type}) ${moved.toFixed(2)} m over ${seen.poses.length} ticks, hit at ${seen.hit.toFixed(1)} m/s, ${seen.others.size} others stirred`);
  // a new drive stands it at its kerb again, and says so
  vision.reset();
  const again = vision.kerbCars.find((c) => c.id === t0.c.id);
  assert.deepEqual([again.x, again.z, again.angle, again.sim, again.rock], [t0.c.x, t0.c.z, t0.c.angle, undefined, undefined]);
  assert.deepEqual(vision.takeEvents().filter((ev) => ev.type === 'kerbView'), [{ type: 'kerbView', course: true }]);
  life.dispose();
});

test('the core\'s lookup of kerb cars is the game\'s: the same cars meet the cab at every place along the route, race or not', { skip: NONE_PARKED }, () => {
  const strip = (list) => list.map((o) => ({ ...o, body: { ...o.body } }));
  const along = (label, racing) => {
    const life = createStreetLife(new THREE.Group(), {});
    life.registerLot(listed.cars.map((c) => planned(c)), undefined, {});
    const vision = createDriveCore(sliceText, { context: {} });
    vision.furnish({ kerbCars: listed });
    if (racing) {
      // the race's zones, given to both as main.js gives them (kerbCars: `city.streetLife?.keepOut?.(zones)`)
      vision.startRace({ rivals: 0 });
      life.keepOut(courseKeepOut(vision.race.course));
    }
    let met = 0, most = 0;
    for (let s = 0; s <= slice.drive.to; s += 3) {
      for (const d of [-9, 0, 9]) {
        const p = vision.route.at(s, d), point = { x: p.x, z: p.z, y: vision.ground(p.x, p.z) };
        // (index.js nearby: the cars of the cells within 11 m by box, three circles each, with the body the cab shoves)
        const want = strip(life.nearby(point)), got = strip(vision.kerbNearby(point));
        assert.deepEqual(got, want, `${label}: route metre ${s}, ${d} m off its line`);
        met += got.length ? 1 : 0;
        most = Math.max(most, got.length / 3);
      }
    }
    life.dispose();
    return { met, most };
  };
  const free = along('a free drive', false);
  assert.ok(free.met > 200 && free.most >= 3, `kerb cars are met at ${free.met} of the places tried, ${free.most} at once at most`);
  const racing = along('the race', true);
  assert.ok(racing.met < free.met, `fewer on the race's street (${racing.met} for ${free.met})`);
  console.log(`kerb cars met along the route: at ${free.met} of ${Math.floor(slice.drive.to / 3 + 1) * 3} places in a free drive (${free.most} cars at once at most), at ${racing.met} in the race`);
  assert.deepEqual(KERB, { cellM: 20, meetM: 11, othersM: 7, standingPadM: 3 });
});

test('the assisted drive touches no kerb car, and stops past the line where the game would book a fare\'s stop: at a free kerb, else beside the row', () => {
  const bare = createDriveCore(sliceText), core = createDriveCore(sliceText);
  core.furnish(manifest);
  const s = slice.drive.finish + 5, lane = core.route.lane(s), d = (stop) => core.route.nearest(stop.x, stop.z).d;
  assert.ok(Math.abs(d(bare.finishStop) - (lane + 1.6)) < 1e-6, 'a bare street: at the kerb');
  // (fare-kerb.mjs kerbFree: no kerb car reaches into where the cab pulls in, stands and pulls out)
  const standing = (box) => listed.cars.filter((c) => c.x + c.half >= box[0] && c.x - c.half <= box[2] && c.z + c.half >= box[1] && c.z - c.half <= box[3]);
  const free = (stop) => kerbFree(core.route, { ...stop, side: 1 }, standing);
  assert.ok(free(core.finishStop), 'the stop is clear of the cars that stand');
  if (free(bare.finishStop)) assert.deepEqual(core.finishStop, bare.finishStop, 'a free kerb is taken');
  else assert.ok(Math.abs(d(core.finishStop) - Math.max(1, core.route.street(s).width / 2 - LANE_SIDE_M)) < 1e-6, 'beside the row, as far out as the game double-parks a cab (journey.mjs openCurb)');
  let last, touched = 0;
  for (let t = 0; t < 60 * 60 * 8; t++) {
    last = core.stepAssist({ gas: 1 });
    touched += core.takeEvents().filter((e) => e.type === 'kerb' || e.type === 'hit' || e.type === 'recover').length;
    if (last.finished && Math.abs(last.speed) < 0.01) break;
  }
  assert.equal(last.finished, 1, 'the sightseeing drive reaches Marina Boulevard');
  assert.equal(touched, 0, 'with every kerb parked up, and strikes nothing on the way or at its stop');
  assert.ok(core.kerbCars.every((c) => !c.sim), 'no car has moved');
  const stood = core.route.nearest(core.car.x, core.car.z);
  assert.ok(Math.abs(stood.d - d(core.finishStop)) < 0.6, `the cab stands at its stop (${stood.d.toFixed(2)} m off the line for ${d(core.finishStop).toFixed(2)})`);
  console.log(`the assisted drive's stop: ${d(core.finishStop).toFixed(2)} m right of the route's line (a bare street: ${d(bare.finishStop).toFixed(2)}), the cab at rest ${stood.d.toFixed(2)} m`);
});

test('the bundle stands and shoves kerb cars in a bare JavaScript context exactly as the core module', { skip: NONE_PARKED }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  const text = JSON.stringify({ furnishings: manifest.furnishings, kerbCars: listed });
  const f = manifest.furnishings;
  assert.equal(bridge.kerb(), 'null');
  assert.equal(bridge.furnish(text), f.lamps.length + f.stones.length + f.knockables.length, 'the furnishings it took (the kerb cars are counted by their list)');
  module.furnish(text);
  assert.equal(bridge.kerb(), JSON.stringify(module.kerbInfo()));
  assert.equal(bridge.events(), JSON.stringify(module.takeEvents()));
  const t0 = target(module, listed.cars);
  context.pose = JSON.stringify(t0.behind);
  bridge.core.placeCar(vm.runInContext('JSON.parse(pose)', context));
  module.placeCar(t0.behind);
  let shoved = 0;
  for (let t = 0; t < 240; t++) {
    bridge.tick(3, t < 60 ? 0.6 : 0, 0, 0, 0, 0);
    module.step({ throttle: t < 60 ? 0.6 : 0, steer: 0 });
    const events = module.takeEvents();
    assert.equal(bridge.events(), JSON.stringify(events), `tick ${t}`);
    shoved += events.filter((e) => e.type === 'kerb').length;
  }
  assert.ok(shoved > 30);
});

test('the captured pack holds every kerb car of its record as the game\'s kit draws it, each to lift out whole', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header, c = manifest.capture.chunkM;
  const byId = new Map(listed.cars.map((car) => [car.id, car]));
  const held = new Map();
  let nodes = 0, triangles = 0, largest = 0, checked = 0;
  for (const n of h.nodes) {
    const m = /^(scenery:(-?\d+)_(-?\d+)):(kerb|kerb-course)$/.exec(n.name);
    if (!m) continue;
    nodes++;
    assert.equal(h.nodes[n.parent]?.name, m[1], `${n.name}: under its chunk`);
    const parts = new Map();
    const part = (k) => { if (!parts.has(k)) parts.set(k, pack.part(n.parts[k])); return parts.get(k); };
    const claimed = new Set();
    let own = 0;
    for (const q of n.extras.props) {
      const car = byId.get(q.id);
      assert.ok(car && !held.has(q.id), `${q.id}: one of the record's cars, held once`);
      held.set(q.id, q);
      assert.equal(m[4] === 'kerb-course', Boolean(car.course), `${q.id}: with the cars the race keeps off its street, or not`);
      const placing = drawnAt(car);
      assert.deepEqual(q.foot, [car.x, placing[13], car.z], `${q.id}: its foot is where the game draws it`);
      assert.ok(Math.floor(car.x / c) === Number(m[2]) && Math.floor(car.z / c) === Number(m[3]), `${q.id} in ${n.name}`);
      const piece = `car-${car.type}`, corners = [];
      let count = 0;
      for (const [k, first, length] of q.ranges) {
        const meta = n.parts[k];
        assert.ok(meta && first % 3 === 0 && length % 3 === 0 && length > 0 && first + length <= meta.indexCount, `${q.id}: whole triangles of part ${k}`);
        const g = part(k);
        for (let t = first; t < first + length; t += 3) {
          assert.ok(!claimed.has(k * 1e8 + t), `${q.id}: a triangle of part ${k} is another car's too`);
          claimed.add(k * 1e8 + t);
          corners.push([0, 1, 2].map((v) => { const o = g.indices[t + v] * 3; return [g.positions[o], g.positions[o + 1], g.positions[o + 2]]; }));
        }
        count += length / 3;
      }
      assert.equal(count, kit[piece].triangles, `${q.id}: the kit's ${piece}, whole`);
      // every corner is the kit's, where the game's batch draws it (single precision, kilometres from the origin)
      if (checked++ % 7 === 0) {
        const want = kitTriangles(piece, placing);
        const key = (tri) => tri.map((p) => p.map((v) => Math.round(v * 50)).join(',')).join(' ');
        const have = new Map();
        for (const tri of corners) have.set(key(tri), (have.get(key(tri)) ?? 0) + 1);
        let missing = 0;
        for (const tri of want) {
          // (a corner within a rounding of a 2 cm step may fall either side: look it up by distance then)
          const k2 = key(tri);
          if (have.get(k2) > 0) { have.set(k2, have.get(k2) - 1); continue; }
          if (!corners.some((got) => got.every((p, v) => Math.hypot(p[0] - tri[v][0], p[1] - tri[v][1], p[2] - tri[v][2]) < 2e-3))) missing++;
        }
        assert.equal(missing, 0, `${q.id}: ${missing} of the kit's triangles are not where the game draws them`);
      }
      own += count;
    }
    const all = n.parts.reduce((k, q) => k + q.indexCount / 3, 0);
    assert.equal(all, own, `${n.name} holds its cars and nothing else`);
    assert.ok(n.parts.length <= 2, `${n.name}: the kit's one plain look (${n.parts.length} parts)`);
    triangles += own;
    largest = Math.max(largest, all);
  }
  assert.deepEqual([...held.keys()].sort(), [...byId.keys()].sort(), 'every car of the record can be lifted out (DriveSession lifts by the record\'s ids)');
  assert.equal(nodes, listed.nodes);
  assert.equal(triangles, listed.triangles);
  console.log(`kerb cars in the pack: ${held.size} in ${nodes} nodes, ${triangles} triangles; a shove builds at most ${largest} triangles again`);
  assert.ok(largest < 20000, `a shove builds a mesh of at most 20,000 triangles again (${largest})`);
});
