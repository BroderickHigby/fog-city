// The race's two cars the web game builds as cabs, taken from the game's own code in a browser
// (visionos/tools/capture-game-cabs.mjs) and committed: Moss's hard-top taxi (cab.glb as vehicle.js
// createCab builds it with no open top: the paint's finish, the glass, the roof sign and the taxi's
// lamps and fleet numbers) and Dax's Riptide Spider (the sports ride race/index.js draws him in).
// Here: each is still what that code makes (its sources have not changed since), the model is the
// recorded one, its pictures are the game model's own, and it is built as the game's code says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readGameCab, gameCabStale, cabInputs, cabSource, cabModel, glbParts, modelImages, GAME_CABS, CAB_FORMAT, CAB_WEATHER } from '../tools/capture-game-cabs.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('each committed game cab was captured from the game\'s current model and code', () => {
  assert.deepEqual(Object.keys(GAME_CABS), ['hardtop', 'riptide-spider']);
  for (const car of Object.keys(GAME_CABS)) {
    const made = readGameCab(car);
    assert.ok(made, 'run node visionos/tools/capture-game-cabs.mjs');
    assert.equal(made.record.format, CAB_FORMAT);
    assert.equal(made.record.car, car);
    assert.equal(gameCabStale(car), null, car);
    assert.deepEqual(made.record.inputs, cabInputs(car));
    // (a binary glTF: its magic, version 2, and its length)
    assert.equal(made.bytes.toString('latin1', 0, 4), 'glTF');
    assert.equal(made.bytes.readUInt32LE(4), 2);
    assert.equal(made.bytes.readUInt32LE(8), made.bytes.length);
    assert.ok(made.bytes.length < 5 * 1024 * 1024, `${car}: small (${made.bytes.length} bytes)`);
  }
  // the lines of vehicle.js it ran: the sign, the paint's finish, the glass, the lamps
  const { sign, block } = cabSource();
  assert.ok(sign.startsWith('function taxiSign() {') && sign.includes('new T.BoxGeometry(0.68, 0.16, 0.22)'));
  for (const line of ["if (material.name === 'glass') finishGlass(material, convertible);", 'material.clearcoat = 0.87;', 'const sign = convertible ? null : taxiSign();',
    'const headBulbs = ride ? ride.bulbs.map(([x, y, z]) => [x, y, z, 0.030]) : lampPoints.headBulbs ?? (convertible'])
    assert.ok(block.includes(line), line);
  // the models vehicle.js builds them from: cab.glb (cabUrl) and the sports ride's own file
  assert.equal(cabModel('hardtop').file, 'waterfront/assets/cab/cab.glb');
  const ride = cabModel('riptide-spider');
  assert.equal(ride.file, 'waterfront/assets/cab/riptide-spider.glb');
  assert.ok(read('waterfront/vehicle.js').includes("url: new URL('./assets/cab/riptide-spider.glb', import.meta.url).href,"));
  assert.deepEqual(ride.ride.bulbs, [[0.48, 0.55, -2.14], [0.63, 0.575, -2.00]]);
});

test('the hard-top taxi is built as the game builds it: the sign on the roof, three fleet numbers, the lamps of the clear afternoon', async () => {
  const { cabTargets, WEATHER_LAMPS } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  const R = readGameCab('hardtop').record;
  // the roof sign: a box of six faces (the two ends, the crown, the base and the two lettered sides) where vehicle.js stands it
  assert.equal(R.sign.faces, 6);
  assert.ok(read('waterfront/vehicle.js').includes('sign.position.set(0, roof + 0.108, 0.26);'));
  assert.ok(Math.abs(R.sign.position[1] - (R.roof + 0.108)) < 1e-6 && R.sign.position[0] === 0 && R.sign.position[2] === 0.26, 'on the roof');
  // the fleet number on the boot lid and both rear quarters, cut from the paint, offset in depth
  assert.equal(R.decals.length, 3);
  for (const d of R.decals) assert.ok(d.triangles > 0 && d.transparent && d.polygonOffset);
  // the lamps as the game sets them in this weather under way, for hire and with no brake
  assert.equal(CAB_WEATHER, 'clear');
  const want = cabTargets({ speed: 10, brake: false, weather: CAB_WEATHER, hired: false });
  assert.deepEqual(R.lamps.levels, { tail: want.tail, brake: want.brake, reverse: want.reverse, sign: want.sign });
  assert.equal(R.lamps.levels.sign, WEATHER_LAMPS.clear.sign, 'the roof light at its day level');
  assert.equal(R.lamps.tailIntensity, 0, 'tail lamps dark by day');
  // the glass as cab-glass.js finishes a hard top's, the paint as createCab finishes the taxi's
  assert.ok(read('waterfront/cab-glass.js').includes('material.opacity = convertible ? 0.19 : 0.43;'));
  assert.deepEqual([R.materials.glass.opacity, R.materials.glass.transparent], [0.43, true]);
  // (the sign's lettered faces and ends: pictures, lit at 0.8 of the roof light's level)
  const lit = Object.entries(R.materials).filter(([k]) => k.startsWith('(pictured 512x144)') || k.startsWith('(pictured 192x152)'));
  assert.equal(lit.length, 2, 'the TAXI face and the fleet-number end');
  for (const [, m] of lit) assert.ok(Math.abs(m.emissiveIntensity - 0.8 * WEATHER_LAMPS.clear.sign) < 1e-9);
  // (its pictures are the ones the game paints: none stands in for the model's, cab.glb has none)
  assert.equal(R.images, 0);
});

test('Dax\'s Riptide Spider is built as the game builds that ride: open, no sign or fleet number, its own pictures by reference', () => {
  const made = readGameCab('riptide-spider'), R = made.record;
  assert.equal(R.ride, 'Riptide Spider');
  assert.equal(R.convertible, true);
  // (race/index.js: main.js's createView, loadCab(true, 'riptide-spider'))
  assert.ok(read('waterfront/main.js').includes("createView: () => loadCab(true, 'riptide-spider').then(view => {"));
  // a sports ride carries no roof sign and no fleet number (the number belongs to the taxi: the model carries extras.drive)
  assert.equal(R.sign, null);
  assert.equal(R.decals.length, 0);
  assert.ok(read('waterfront/taxi-lighting/index.js').includes("const decals = model.getObjectByName('cab')?.userData?.drive ? [] : addFleetNumbers(model);"));
  // the glass as cab-glass.js finishes an open car's, the lamps dark by day with no brake
  assert.deepEqual([R.materials.glass.opacity, R.materials.glass.transparent], [0.19, true]);
  assert.deepEqual([R.lamps.levels.brake, R.lamps.tailIntensity], [0, 0]);
  // its LED banks' spill light is a run-time light, left out of the model
  assert.equal(R.lights, 1);
  // every picture of the model stands in by name for the game model's own, and readGameCab hands those back
  const { json } = glbParts(made.bytes), own = modelImages('waterfront/assets/cab/riptide-spider.glb');
  assert.equal(R.images, own.length);
  assert.deepEqual(json.images.map((im) => im.name).sort(), own.map((_, i) => `game-image:${i}`).sort());
  for (const im of json.images) assert.ok(json.bufferViews[im.bufferView].byteLength < 1000, 'a stand-in of one pixel');
  assert.deepEqual(made.images.map((im) => im.mime), own.map((im) => im.mime));
  // (the seats' contract the game seats Dax by)
  const cab = json.nodes.find((n) => n.name === 'cab');
  assert.equal(cab.extras.cabin.bodyStyle, 'convertible');
  assert.ok(cab.extras.drive, 'the sports car\'s drive numbers');
});

test('each cab\'s lenses that light were read from the game\'s lighting: one node each, dark with no lamp lit, the full glow times the level', async () => {
  const { CAB_EMISSIVE } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  for (const car of Object.keys(GAME_CABS)) {
    const made = readGameCab(car), R = made.record, { json } = glbParts(made.bytes);
    assert.equal(R.lamps.led, car === 'riptide-spider', `${car}: LED stop banks (light_stop_cells)`);
    assert.ok(R.lamps.lenses.some((l) => l.lamp === 'brake') && R.lamps.lenses.some((l) => l.lamp === 'reverse'), car);
    for (const l of R.lamps.lenses) {
      assert.equal(json.nodes.filter((n) => n.name === l.node).length, 1, `${car}: one ${l.node} in the model`);
      assert.ok(l.full > 0 && ['brake', 'reverse'].includes(l.lamp));
      // (and the file keeps it as the clear afternoon under way has it: dark)
      assert.equal(R.materials[l.material].emissiveIntensity, 0, `${car} ${l.material}`);
    }
  }
  // the hard top's are CAB_EMISSIVE's (index.js apply: the lens, the high stop lamp it splits off, the reversing lamp)
  assert.deepEqual(readGameCab('hardtop').record.lamps.lenses.map((l) => [l.node, l.material, l.lamp, l.full]),
    [['body_11', 'light_taillight', 'brake', CAB_EMISSIVE.brake], ['body_18', 'light_reverse', 'reverse', CAB_EMISSIVE.reverse], ['chmsl', 'light_taillight', 'brake', CAB_EMISSIVE.chmsl]]);
  assert.ok(read('waterfront/taxi-lighting/index.js').includes("stop.name = 'chmsl';"));
});

test("each cab's lamp flares were read from the game's own glow points: where, which way, how big, and each one's level by its lamps", async () => {
  const { GLOW_COLORS } = await import('../../waterfront/taxi-lighting/glow.js');
  const { WEATHER_LAMPS, stopTail } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  const w = WEATHER_LAMPS[CAB_WEATHER], f32 = (v) => +Math.fround(v).toPrecision(7);
  // (index.js apply(): every flare's strength by its lamp, with the tail lamps at the weather's level)
  const strength = (lamp, brake, reverse) => {
    let s = brake;
    if (lamp === 'head') s = w.head * 0.53;
    if (lamp === 'reverse') s = reverse;
    if (lamp === 'tail') s = stopTail(w.tail, brake, 0.2, 1);
    if (lamp === 'guide') s = stopTail(w.tail, brake, 0.1, 0.19);
    if (lamp === 'stop' || lamp === 'centre') s *= 0.65;
    return f32(s);
  };
  // (index.js: the sizes it pushes each glow at)
  const sizes = { tail: [0.36, 0.22], chmsl: [0.3], reverse: [0.34], guide: [0.15], stop: [0.22], centre: [0.1], head: [0.32] };
  const want = { hardtop: { tail: 6, chmsl: 1, reverse: 4 }, 'riptide-spider': { guide: 2, centre: 1, reverse: 4 } };
  const scene = JSON.parse(read('visionos/FogCityVision/Resources/Scene/embarcadero/scene.json'));
  for (const car of Object.keys(GAME_CABS)) {
    const R = readGameCab(car).record, flares = R.lamps.flares;
    assert.equal(flares.length, R.lamps.glows, `${car}: one record a glow point`);
    const count = {};
    for (const g of flares) count[g.lamp] = (count[g.lamp] ?? 0) + 1;
    assert.deepEqual(count, want[car], car);
    for (const g of flares) {
      assert.deepEqual([g.dark, g.brake, g.reverse], [strength(g.lamp, 0, 0), strength(g.lamp, 1, 0), strength(g.lamp, 0, 1)], `${car} ${g.lamp}: its level dark, braking, backing`);
      assert.deepEqual(g.colour, (g.lamp === 'reverse' ? GLOW_COLORS.white : GLOW_COLORS.red).map(f32), `${car} ${g.lamp}`);
      assert.ok(sizes[g.lamp].map(f32).includes(g.size), `${car} ${g.lamp}: size ${g.size}`);
      assert.ok(Math.abs(Math.hypot(...g.normal) - 1) < 1e-5, `${car} ${g.lamp}: a unit normal`);
      // (at the car's back, at a lamp's height)
      assert.ok(g.at[2] > 1.3 && g.at[2] < 2.6 && g.at[1] > 0.2 && g.at[1] < 1.2, `${car} ${g.lamp} at ${g.at}`);
    }
    // (in mirrored pairs, to a tenth of a millimetre as the model has them, but for the high stop lamp and the centre bank, on the middle)
    for (const g of flares) {
      if (Math.abs(g.at[0]) < 1e-6) continue;
      assert.ok(flares.some((o) => o.lamp === g.lamp && Math.abs(o.at[0] + g.at[0]) < 1e-4 && Math.abs(o.at[2] - g.at[2]) < 1e-4), `${car} ${g.lamp}: mirrored`);
    }
    // (scene.json carries them as recorded, for the rival who drives that car)
    const rival = scene.race.rivals.find((r) => r.id === (car === 'hardtop' ? 'moss' : 'dax'));
    assert.deepEqual(rival.lamps.flares, flares, `${rival.id}: scene.json has the flares`);
  }
  // (Moss's taxi: the stop lamps' two pairs and the wing pair, the high stop lamp and two reversing pairs, by the game's lens bulbs)
  const moss = readGameCab('hardtop').record.lamps.flares;
  assert.deepEqual(moss.filter((g) => g.lamp === 'tail').map((g) => g.size), [0.36, 0.36, 0.22, 0.22, 0.22, 0.22]);
});
