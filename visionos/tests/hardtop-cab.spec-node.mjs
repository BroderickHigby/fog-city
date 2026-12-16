// Moss's car is the web game's hard-top taxi (waterfront/assets/cab/cab.glb as vehicle.js createCab
// builds it with no open top: the paint's finish, the glass, the roof sign and the taxi's lamps and
// fleet numbers), taken from the game's own code in a browser (visionos/tools/capture-hardtop-cab.mjs)
// and committed. Here: it is still what that code makes (its sources have not changed since), the
// model is the recorded one, and it is built as the game's code says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readHardtopCab, hardtopCabStale, hardtopInputs, cabSource, HARDTOP_FORMAT, HARDTOP_WEATHER } from '../tools/capture-hardtop-cab.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const made = readHardtopCab();

test('the committed hard-top taxi was captured from the game\'s current cab and code', () => {
  assert.ok(made, 'run node visionos/tools/capture-hardtop-cab.mjs');
  assert.equal(made.record.format, HARDTOP_FORMAT);
  assert.equal(hardtopCabStale(), null);
  assert.deepEqual(made.record.inputs, hardtopInputs());
  // (a binary glTF: its magic, version 2, and its length)
  assert.equal(made.bytes.toString('latin1', 0, 4), 'glTF');
  assert.equal(made.bytes.readUInt32LE(4), 2);
  assert.equal(made.bytes.readUInt32LE(8), made.bytes.length);
  assert.ok(made.bytes.length < 2 * 1024 * 1024, `small (${made.bytes.length} bytes)`);
  // the lines of vehicle.js it ran: the sign, the paint's finish, the glass, the lamps
  const { sign, block } = cabSource();
  assert.ok(sign.startsWith('function taxiSign() {') && sign.includes('new T.BoxGeometry(0.68, 0.16, 0.22)'));
  for (const line of ["if (material.name === 'glass') finishGlass(material, convertible);", 'material.clearcoat = 0.87;', 'const sign = convertible ? null : taxiSign();'])
    assert.ok(block.includes(line), line);
});

test('the hard-top taxi is built as the game builds it: the sign on the roof, three fleet numbers, the lamps of the clear afternoon', async () => {
  const { cabTargets, WEATHER_LAMPS } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  const R = made.record;
  // the roof sign: a box of six faces (the two ends, the crown, the base and the two lettered sides) where vehicle.js stands it
  assert.equal(R.sign.faces, 6);
  assert.ok(read('waterfront/vehicle.js').includes('sign.position.set(0, roof + 0.108, 0.26);'));
  assert.ok(Math.abs(R.sign.position[1] - (R.roof + 0.108)) < 1e-6 && R.sign.position[0] === 0 && R.sign.position[2] === 0.26, 'on the roof');
  // the fleet number on the boot lid and both rear quarters, cut from the paint, offset in depth
  assert.equal(R.decals.length, 3);
  for (const d of R.decals) assert.ok(d.triangles > 0 && d.transparent && d.polygonOffset);
  // the lamps as the game sets them in this weather under way, for hire and with no brake
  assert.equal(HARDTOP_WEATHER, 'clear');
  const want = cabTargets({ speed: 10, brake: false, weather: HARDTOP_WEATHER, hired: false });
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
});
