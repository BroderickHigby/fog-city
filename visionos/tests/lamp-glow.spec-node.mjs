// The soft flare the web game draws round a moving car's lit lamps (waterfront/taxi-lighting/glow.js,
// placed by fleet.js createFleetLighting): lamp-glow.mjs finds each family's lamps with the game's
// own refineFamily, and the app draws each flare as a round see-through picture turned to the eye.
// (drift-guard.spec-node.mjs pins the game's lines to LAMP_GLOW.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readSky } from '../tools/capture-sky.mjs';
import {
  LAMP_GLOW, LAMP_GLOW_PICTURE, glowProfile, glowPicture, glowAlpha, stopLevel, stopFromLens, familyLamps, lampGlowRecord,
} from '../tools/lamp-glow.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { WEATHER_LAMPS, FLEET_EMISSIVE, stopTail, filament, fleetTargets } from '../../waterfront/taxi-lighting/conditions.mjs';
import { GLOW_COLORS } from '../../waterfront/taxi-lighting/glow.js';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const families = Object.keys(scene.traffic.models).sort();

test("every traffic family's lamps are where the game's fleet lighting finds them: a pair of stop lamps behind, a pair of headlamps in front", async () => {
  const found = await familyLamps(families);
  assert.equal(families.length, 9);
  for (const id of families) {
    const lamps = found[id];
    // (the family's root is the model's own frame, so the anchors are in the car's frame as the game lays them on)
    assert.ok(lamps.placed, `${id}: its root stands at the model's origin`);
    assert.deepEqual(scene.traffic.models[id].lamps, { tail: lamps.tail, head: lamps.head }, `${id}: scene.json has the game's anchors`);
    for (const role of ['tail', 'head']) {
      const [a, b] = lamps[role];
      assert.equal(lamps[role].length, 2, `${id} ${role}: left and right`);
      // (the game's cars face -z: the stop lamps at the back face +z, the headlamps at the front face -z)
      const back = role === 'tail' ? 1 : -1;
      for (const lamp of [a, b]) {
        assert.ok(lamp.centre[2] * back > 1.5 && lamp.centre[2] * back < 2.6, `${id} ${role}: at the car's ${role === 'tail' ? 'back' : 'front'} (z ${lamp.centre[2]})`);
        assert.ok(lamp.centre[1] > 0.5 && lamp.centre[1] < 1.3, `${id} ${role}: at a lamp's height (y ${lamp.centre[1]})`);
        assert.ok(lamp.normal[2] * back > 0.7, `${id} ${role}: facing out of the car (normal ${lamp.normal})`);
        assert.ok(Math.abs(Math.hypot(...lamp.normal) - 1) < 1e-3, 'a unit normal');
      }
      // (mirrored across the car's middle)
      assert.ok(Math.abs(a.centre[0] + b.centre[0]) < 1e-4 && Math.abs(a.centre[1] - b.centre[1]) < 1e-4 && Math.abs(a.centre[2] - b.centre[2]) < 1e-4, `${id} ${role}: a mirrored pair`);
      assert.ok(Math.abs(a.centre[0]) > 0.3 && Math.abs(a.centre[0]) < 1, `${id} ${role}: at the car's sides`);
    }
  }
});

test("the flare's picture is glow.js's round profile: brightest in its middle, nothing at its rim", () => {
  const p = glowPicture();
  assert.equal(p.width, 64);
  assert.equal(p.bytes.length, 64 * 64);
  assert.ok(Math.abs(p.peak - 1.05) < 1e-12, 'the fragment shader at its middle: .85 + .2');
  const at = (i, j) => p.bytes[j * 64 + i];
  assert.ok(at(31, 31) >= 250 && at(32, 32) >= 250, 'its middle');
  for (let k = 0; k < 64; k++) for (const [i, j] of [[k, 0], [0, k], [k, 63], [63, k]]) assert.ok(at(i, j) <= 1, `its rim ${i},${j}: ${at(i, j)}`);
  // (round and falling off: a ring's texels alike, the inner one brighter)
  assert.ok(Math.abs(at(32 + 10, 32) - at(32, 32 + 10)) <= 1 && at(32 + 5, 32) > at(32 + 15, 32));
  // (the shader's own expression, at a few points)
  for (const r2 of [0, 0.1, 0.3, 0.6, 0.95]) {
    const g = (Math.exp(-r2 * 10) * 0.85 + Math.exp(-r2 * 3) * 0.2) * (1 - r2);
    assert.ok(Math.abs(glowProfile(r2) - g) < 1e-15);
  }
  assert.equal(glowProfile(1), 0);
  assert.equal(glowProfile(1.4), 0);
  assert.equal(sha(Buffer.from(p.bytes)), scene.files[LAMP_GLOW_PICTURE], 'scene.json names the picture by its bytes');
});

test("a stop lamp's flare level read back from the lens glow the core tells is fleet.js's, in the scene's weather and in a lit one", () => {
  const record = lampGlowRecord(DRIVE_WEATHER);
  assert.equal(DRIVE_WEATHER, 'clear');
  for (const weather of ['clear', 'dusk', 'fog']) {
    const w = WEATHER_LAMPS[weather];
    if (!w) continue;
    const r = { ...record, weather: { id: weather, ...w } };
    // (the core's own car: its tail level at the weather's, its brake rising through its filament as the game's)
    let level = { tail: w.tail, brake: 0 };
    for (let tick = 0; tick < 40; tick++) {
      const braking = tick < 20;
      const target = fleetTargets({ speed: 8, braking, weather: w });
      level = { tail: filament(level.tail, target.tail, 1 / 60), brake: filament(level.brake, target.brake, 1 / 60) };
      const lens = stopTail(level.tail, level.brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);
      const game = 0.2 * level.tail * (1 - level.brake) + level.brake;
      assert.ok(Math.abs(stopFromLens(lens, r) - game) < 1e-12, `${weather} tick ${tick}: ${stopFromLens(lens, r)} vs ${game}`);
      assert.ok(Math.abs(stopLevel(level.tail, level.brake) - game) < 1e-15);
    }
  }
  // (the clear afternoon: a stop lamp's level is its brake alone)
  assert.equal(stopFromLens(0, record), 0);
  assert.ok(Math.abs(stopFromLens(1.1, record) - 0.5) < 1e-12);
  assert.equal(stopFromLens(2.2, record), 1);
});

test("a flare's light: how squarely the lamp faces the eye, the weather's gain, the fog's share", () => {
  const weather = WEATHER_LAMPS.clear;
  const behind = { level: 1, normal: [0, 0, 1], weather, fogDensity: 0 };
  // (seen square on: the level times the gain)
  assert.ok(Math.abs(glowAlpha({ ...behind, toEye: [0, 0, 10], distance: 10 }) - 0.42) < 1e-12);
  // (from the side and in front: nothing, so a stop lamp never shows through its own car)
  assert.equal(glowAlpha({ ...behind, toEye: [10, 0, -0.6], distance: 10 }), 0);
  assert.equal(glowAlpha({ ...behind, toEye: [0, 0, -10], distance: 10 }), 0);
  // (at 60 degrees off the lamp's axis, smoothstep(-.05, .5, .5) = 1; at 75 degrees part)
  const c75 = Math.cos((75 * Math.PI) / 180), t = (c75 + 0.05) / 0.55;
  assert.ok(Math.abs(glowAlpha({ ...behind, toEye: [Math.sin((75 * Math.PI) / 180), 0, c75], distance: 1 }) - 0.42 * t * t * (3 - 2 * t)) < 1e-12);
  // (fog takes up to .55 of it: FogExp2's share at the distance)
  const fogDensity = 0.01, d = 120;
  const fog = 1 - Math.exp(-fogDensity * fogDensity * d * d);
  assert.ok(Math.abs(glowAlpha({ ...behind, toEye: [0, 0, d], distance: d, fogDensity }) - 0.42 * (1 - 0.55 * fog)) < 1e-12);
  // (the scene's own haze barely touches it within the traffic's reach)
  const haze = readSky().record.fogDensity;
  assert.ok(haze > 0 && glowAlpha({ ...behind, toEye: [0, 0, 300], distance: 300, fogDensity: haze }) > 0.42 * 0.99);
});

test("scene.json's flare record is the game's numbers in the drive's weather", () => {
  const glow = scene.traffic.glow;
  assert.deepEqual(glow, lampGlowRecord(DRIVE_WEATHER, { fogDensity: readSky().record.fogDensity, picture: glowPicture() }));
  assert.deepEqual(glow.weather, { id: 'clear', ...WEATHER_LAMPS.clear });
  assert.deepEqual(glow.colours, { tail: [...GLOW_COLORS.red], head: [...GLOW_COLORS.white] });
  assert.deepEqual(glow.size, LAMP_GLOW.size);
  // (on the clear afternoon a car's tail lamps are dark, so a stop lamp flares only as it brakes, and the headlamps faintly)
  assert.equal(glow.weather.tail, 0);
  assert.ok(Math.abs(glow.headShare * glow.weather.head - 0.055) < 1e-12 && glow.headShare * glow.weather.head > glow.minLevel);
  // (a flare is the anchor's size times the weather's spread across: 24 cm round a stop lamp, 34 cm round a headlamp)
  assert.ok(Math.abs(glow.size.tail * glow.weather.spread - 0.24) < 1e-12);
  assert.ok(Math.abs(glow.size.head * glow.weather.spread - 0.336) < 1e-12);
});
