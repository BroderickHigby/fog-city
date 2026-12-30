// The game's street furniture kit on the drive (waterfront/street-furniture-kit/index.js as main.js
// stands it): the benches, bins, racks, cabinets, planters and bus shelter by the Ferry Building, on
// Piers 14, 17 and 19 and along Marina Boulevard. The slice carries those within reach of the drive's
// ways (export-slice.mjs kitRecord); core/street-kit.mjs makes them the game's circles and
// knockables. This file holds the slice's record to the game's own module on the whole city, the
// cab's meeting with them to main.js's (its solid things stop it, its light ones are knocked about
// by the game's knocks), and what the app is told of a knocked one to the kit's drawing of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { KIT, KIT_BLOCK, kitItems } from '../core/street-kit.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { gameKit } from '../tools/game-kit.mjs';
import { loadWorld } from '../../waterfront/world.mjs';
import { createKnocks, knockMass, KNOCK, KNOCKABLE_KINDS } from '../../waterfront/knockables/knocks.mjs';
import { knockedMatrix } from '../../waterfront/knockables/pose.js';
import { CAR } from '../../src/sim/car.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
globalThis.location ??= { href: 'http://localhost/waterfront/', search: '' };

/** The game's kit on its whole city, made once. */
let made = null;
async function theGames() {
  if (made) return made;
  const tiles = new URL('../../public/tiles/sf/', import.meta.url);
  const loaded = await loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
  made = await gameKit(loaded);
  return made;
}

test('the slice carries the kit\'s things within reach of the drive\'s ways as the game places them, and the core meets them as the game\'s module does', async () => {
  const { kit, source } = await theGames();
  const record = slice.kit;
  assert.equal(record.source, 'waterfront/street-furniture-kit/index.js');
  assert.deepEqual(record.fields, KIT.fields);
  // (each row is a thing the game placed, in its order, at its place and turn, with its knock key)
  const placed = kit.placements;
  let last = -1;
  for (const [key, kind, x, z, y, heading] of record.items) {
    const at = placed.findIndex((p) => p.x === x && p.z === z && p.kind === kind);
    assert.ok(at > last, `${kind} at ${x}, ${z}: one of the game's, in its order`);
    last = at;
    assert.equal(placed[at].heading, heading);
    assert.equal(key, placed[at].knock ?? null);
    assert.ok(Number.isFinite(y) && y > -1 && y < 10, `${kind}: stands at ${y}`);
    if (placed[at].y != null) assert.equal(y, placed[at].y, `${kind}: at the height its site gives`);
  }
  assert.ok(record.items.length >= 15, `${record.items.length} things`);
  assert.ok(record.items.filter((r) => r[0]).length >= 10, 'most of them knockable');
  for (const kind of ['bench-promenade', 'bench-city', 'bike-rack-u', 'bus-shelter', 'signal-cabinet']) assert.ok(record.items.some((r) => r[1] === kind), `a ${kind} among them`);
  for (const [key, kind] of record.items) assert.equal(Boolean(key), KNOCKABLE_KINDS.includes(kind), `${kind}: knockable as the game has it`);
  // (the exporter checked it at every point 2 m along and 1 m across; here every 6 m and 3 m, with the core's own kit)
  const core = createDriveCore(sliceText);
  const mine = core.streetKit;
  assert.equal(mine.items.length, record.items.length);
  assert.equal(core.info().kit, record.items.length);
  let met = 0;
  for (const way of core.ways) for (let s = way.from; s <= way.to; s += 6) for (let u = -114; u <= 114; u += 3) {
    const p = way.route.at(s, u);
    const point = { x: p.x, z: p.z };
    const want = kit.nearby(point);
    assert.deepEqual(mine.nearby(point), want, `${way.id} ${s} ${u}`);
    assert.deepEqual(mine.near(point, CAR.halfLength + 2), source.near(point, CAR.halfLength + 2), `${way.id} ${s} ${u}: its knockables`);
    if (want.length) met++;
  }
  assert.ok(met > 300, `${met} points meet the kit`);
  // the copied circles are the module's (index.js BLOCK, read through its nearby: a thing standing alone, turned)
  for (const [kind, circles] of Object.entries(KIT_BLOCK)) {
    const one = record.items.find((r) => r[1] === kind);
    if (!one) continue;
    const near = kit.nearby({ x: one[2], z: one[3] }).filter((c) => c.prop === kind);
    const c = Math.cos(-one[5]), s = Math.sin(-one[5]);
    for (const [lx, lz, r] of circles) assert.ok(near.some((o) => Math.abs(o.x - (one[2] + lx * c + lz * s)) < 1e-9 && Math.abs(o.z - (one[3] - lx * s + lz * c)) < 1e-9 && o.r === r), `${kind}: ${lx}, ${lz}, ${r}`);
  }
});

test('the pack holds each of the kit\'s knockables it draws under its knock key, where the slice stands it', () => {
  const kit = manifest.furnishings.kit;
  assert.ok(Array.isArray(kit) && kit.length >= 6, `${kit?.length} of the kit's things in the pack`);
  const rows = new Map(slice.kit.items.filter((r) => r[0]).map((r) => [r[0], r]));
  for (const e of kit) {
    const row = rows.get(e.id);
    assert.ok(row, `${e.id}: one of the slice's`);
    assert.equal(e.kind, row[1]);
    assert.ok(Math.abs(e.x - row[2]) < 2e-6 * Math.max(1, Math.abs(row[2])) + 1e-6 && Math.abs(e.z - row[3]) < 2e-6 * Math.max(1, Math.abs(row[3])) + 1e-6, `${e.id}: where the slice has it`);
    assert.ok(Math.abs(e.y - row[4]) < 1e-5, `${e.id}: at the height the slice has it`);
    // (its own turn, as the kit draws it standing: index.js `q.setFromAxisAngle(up, -it.heading)`)
    assert.ok(Math.abs(Math.atan2(Math.sin(e.yaw + row[5]), Math.cos(e.yaw + row[5]))) < 1e-5, `${e.id}: turned as the kit turns it`);
  }
  assert.ok(kit.some((e) => e.id.includes('pier19')) && kit.some((e) => e.id.includes('pier17')) && kit.some((e) => e.id.includes('weta')), 'the racks of Pier 19, the seats of Pier 17 and the benches by the ferry terminal');
});

/** A core with its cab `back` m from (x, z), heading at it, rolling at `speed`; and one with no kit. */
function cabAt(target, back, speed, { kit = true, options = {} } = {}) {
  const course = createDriveCore(sliceText);
  // (from the nearest point of the drive's ways: the cab comes at the thing from the road)
  let best = null;
  for (const way of course.ways) for (let s = way.from; s <= way.to; s += 1) {
    const p = way.route.at(s, 0), d = Math.hypot(p.x - target.x, p.z - target.z);
    if (!best || d < best.d) best = { d, p };
  }
  const dx = (target.x - best.p.x) / best.d, dz = (target.z - best.p.z) / best.d;
  const heading = Math.atan2(dx, -dz);
  const x = target.x - dx * back, z = target.z - dz * back;
  const make = () => {
    if (kit) return createDriveCore(sliceText, options);
    const bare = JSON.parse(sliceText);
    delete bare.kit;
    return createDriveCore(bare, options);
  };
  const core = make();
  core.placeCar({ x, z, heading, y: core.ground(x, z), speed });
  return core;
}

test('a bike rack at Pier 19 the cab drives into is knocked about as the game\'s knocks throw it, and the app is told it as the kit draws it', async () => {
  const { source } = await theGames();
  const row = slice.kit.items.find((r) => r[0] === 'kit:pier19-south-office-rack-1:bike-rack-u');
  assert.ok(row, 'the middle rack of Pier 19\'s three');
  const [key, kind, x, z, y, heading] = row;
  // (the car the core's knocks take each tick, as its body step left it: a rigid body pushed along goes on meeting it)
  let tapped = null;
  const core = cabAt({ x, z }, 9, 7, { options: { knockTap: (car) => { tapped = car; } } }), plain = cabAt({ x, z }, 9, 7, { kit: false });
  // The game's own knockables beside the core's, with the game's kit as their source, stepped with the car the body step left,
  // made as main.js makes them: `createKnocks({ floor: streetFloor, blocked: circleBlocked, people })`, a struck thing coming down
  // on the street's floor (the ground, the kerb's lift and the tyre's height over it) and off the buildings
  const game = createKnocks({ floor: (px, pz) => core.ground(px, pz) + CURB_BASE_LIFT + core.tireHeight(px, pz), blocked: (px, pz, r) => circleBlocked(core.world, px, pz, r), people: () => [] });
  game.add(source);
  // (thrown from the height the kit stands it at: the game's own source hands its knocks the slice's height)
  assert.equal(source.near({ x, z }, 1).find((it) => it.key === key)?.y, y, 'the rack\'s base where the game\'s kit stands it');
  const mass = knockMass(kind);
  let struck = -1, rested = -1, checked = 0;
  const others = new Set();
  for (let t = 0; t < 600 && rested < 0; t++) {
    const frame = core.step({ throttle: 0.3, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock');
    const bare = plain.step({ throttle: 0.3, steer: 0 });
    plain.takeEvents();
    if (struck < 0) {
      // until the car reaches it, the kit changes nothing: its knockables are no wall to the cab (main.js knocks.filter)
      const after = game.step(plain.car, DT);
      if (!game.knocked(key)) {
        assert.equal(events.length, 0, `tick ${t}`);
        assert.deepEqual([frame.x, frame.z, frame.speed], [bare.x, bare.z, bare.speed], `tick ${t}`);
        continue;
      }
      struck = t;
      // the strike costs the car some of its speed, but no more than a point mass would take, (1 + e) m / (M + m)
      // for each thing struck: since Dec 24 the game's knockables are rigid bodies (knocks.mjs), and one struck
      // off its middle turns and takes less (the core's speed is the game's own, just above)
      const hit = [...new Set(slice.kit.items.filter((r) => r[0] && game.knocked(r[0])).map((r) => r[0]))];
      let keep = 1;
      for (const k of hit) keep *= 1 - Math.min(KNOCK.most, (1 + KNOCK.restitution) * knockMass(slice.kit.items.find((r) => r[0] === k)[1]) / (CAR.mass + knockMass(slice.kit.items.find((r) => r[0] === k)[1])));
      assert.ok(mass > 0 && keep < 1);
      assert.equal(core.car.speed, after.speed);
      assert.ok(core.car.speed < bare.speed - 1e-3 && core.car.speed >= bare.speed * keep - 1e-9, `${core.car.speed} between ${bare.speed * keep} and ${bare.speed}`);
      assert.deepEqual([core.car.x, core.car.z], [after.x, after.z]);
    } else game.step(tapped, DT);
    // each tick it moves, the app is told where the game's own knockables have it, drawn as the kit draws it
    // (street-furniture-kit/index.js `knockedMatrix(knocked, knockPose)`, pose.js: from its base, turned by the body's q);
    // the app's model of it stands at its own turn already, -heading, so the app is told q past that turn
    const pose = game.pose(key);
    const e = events.find((v) => v.id === key);
    for (const v of events) if (v.id !== key) others.add(v.id);
    if (pose.rest && !e) { rested = t; break; }
    assert.ok(e, `tick ${t}: the rack is told`);
    assert.deepEqual([e.kind, e.rest], [kind, Boolean(pose.rest)]);
    const want = knockedMatrix(pose, new T.Matrix4());
    const got = new T.Matrix4().makeTranslation(e.x, e.y, e.z)
      .multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().fromArray(e.q)))
      .multiply(new T.Matrix4().makeRotationY(-heading));
    for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-9, `tick ${t}: element ${i} of its drawn pose`);
    checked++;
    if (pose.rest) rested = t;
  }
  assert.ok(struck >= 0 && struck < 150, `struck on tick ${struck}`);
  assert.ok(rested > struck && checked > 10, `it flew and slid for ${rested - struck} ticks`);
  for (const id of others) assert.match(id, /^kit:pier19-south-office-rack-\d:bike-rack-u$/, 'and only the racks beside it');
  // its circles are gone for everyone once it is knocked: the race's cars and a put-back no longer meet it
  assert.equal(core.streetKit.nearby({ x, z }).some((c) => c.knock === key), false);
  // a new drive stands it again
  core.reset();
  assert.equal(core.streetKit.nearby({ x, z }).some((c) => c.knock === key), true);
});

test('every thing of the kit is knocked out of the cab\'s way as index.js has them, the heavy ones taking more of its speed', () => {
  // (since Dec 24 the game knocks over all of the kit, cabinets, planters and shelters too: knocks.mjs KNOCKABLE_KINDS,
  // index.js `if (KNOCKABLE_KINDS.includes(p.kind)) p.knock = knockKey(p)`; the heavy ones by their weight. The slice's
  // things stand where the course does not go straight at them: here one of each kind in the lane ahead of the grid)
  const run = (kind) => {
    const probe = createDriveCore(sliceText);
    const grid = { x: probe.car.x, z: probe.car.z, heading: probe.car.heading };
    const fx = Math.sin(grid.heading), fz = -Math.cos(grid.heading);
    const at = { x: grid.x + fx * 14, z: grid.z + fz * 14 };
    const items = kind ? [[KNOCKABLE_KINDS.includes(kind) ? `kit:test:${kind}` : null, kind, at.x, at.z, probe.ground(at.x, at.z), grid.heading + Math.PI / 2]] : [];
    const core = createDriveCore(sliceText, { context: { kit: { items } } });
    let knocked = 0, least = Infinity, struck = -1, before = 0, after = Infinity;
    for (let t = 0; t < 240; t++) {
      const f = core.step({ throttle: 0.6, steer: 0 });
      const knocks = core.takeEvents().filter((e) => e.type === 'knock');
      if (knocks.length && struck < 0) struck = t;
      knocked += knocks.length;
      least = Math.min(least, Math.hypot(core.car.x - at.x, core.car.z - at.z));
      if (struck < 0) before = f.speed; else if (t < struck + 30) after = Math.min(after, f.speed);
    }
    return { along: (core.car.x - grid.x) * fx + (core.car.z - grid.z) * fz, knocked, least, taken: struck < 0 ? 0 : 1 - after / before };
  };
  const open = run(null);
  assert.ok(open.along > 30 && open.knocked === 0, `with nothing there the cab drives on (${open.along.toFixed(1)} m)`);
  const heavy = ['signal-cabinet', 'utility-cabinet', 'planter-concrete', 'bus-shelter'], light = ['litter-bin', 'bench-city', 'bike-rack-ring', 'news-rack-row'];
  for (const kind of [...heavy, ...light]) assert.ok(KNOCKABLE_KINDS.includes(kind), `${kind} is knocked over in the game`);
  const taken = {};
  for (const kind of [...heavy, ...light]) {
    const r = run(kind);
    taken[kind] = r.taken;
    assert.ok(r.knocked > 0, `${kind}: knocked about`);
    assert.ok(r.along > 20, `${kind}: and the cab drives through (${r.along.toFixed(1)} m on)`);
    assert.ok(r.least < 1.5, `${kind}: right over where it stood`);
  }
  console.log(`the kit's share of the cab's speed taken: ${Object.entries(taken).map(([k, v]) => `${k} (${knockMass(k)} kg) ${(100 * v).toFixed(1)}%`).join(', ')}`);
  // (a cabinet, planter or shelter of 160 to 420 kg takes over a tenth of the cab's speed; a bin, bench or rack under a twentieth)
  for (const kind of heavy) assert.ok(knockMass(kind) >= 160 && taken[kind] > 0.1, `${kind}: ${(100 * taken[kind]).toFixed(1)}%`);
  for (const kind of ['litter-bin', 'bench-city', 'bike-rack-ring']) assert.ok(taken[kind] > 0 && taken[kind] < 0.05, `${kind}: ${(100 * taken[kind]).toFixed(1)}%`);
  assert.ok(taken['bus-shelter'] > taken['planter-concrete'] && taken['planter-concrete'] > taken['signal-cabinet'], 'the heaviest take the most');
});

test('the kit is the drive\'s for every core that runs the slice, and a whole city brings none', () => {
  const core = createDriveCore(sliceText);
  assert.equal(core.info().kitKnockable, slice.kit.items.filter((r) => r[0]).length);
  const none = createDriveCore(sliceText, { context: { kit: null } });
  assert.equal(none.streetKit, null);
  const given = createDriveCore(sliceText, { context: { kit: { items: slice.kit.items.slice(0, 2) } } });
  assert.equal(given.streetKit.items.length, 2);
  assert.deepEqual(kitItems({ items: [[null, 'litter-bin', 1, 2, null, 0], ['k', 'bench-city', NaN, 0, 0, 0], 'no']}), [{ kind: 'litter-bin', x: 1, z: 2, y: null, heading: 0 }]);
});
