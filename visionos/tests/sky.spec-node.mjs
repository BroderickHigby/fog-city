// The sky the app's dome wears: capture-sky.mjs draws the web game's own sky shader
// (waterfront/art/sky.js) in the look's time of day (look/day.js applyDay), its horizon band in the
// fog colour the game shows looking each way (atmosphere.js updateFogColour), round the whole sky.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSky, skyStale, skyDay, SKY_SIZE, SKY_PICTURE, SKY_FORMAT, SKY_FORMAT_VERSION, FOG_VIEW, SHADER_EDITS, LOOK_LEVEL } from '../tools/capture-sky.mjs';
import { PRESETS } from '../../waterfront/art/presets.js';
import { lookSettings, weatherLook } from '../../waterfront/look/settings.js';

/** A JPEG's width, height and channels, from its frame header. */
function jpegSize(bytes) {
  assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], 'a JPEG');
  for (let at = 2; at < bytes.length;) {
    const marker = bytes[at + 1], length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7), channels: bytes[at + 9] };
    at += 2 + length;
  }
  throw new Error('no JPEG frame header');
}

test("the sky's picture is the game's sky shader as it stands now, in the look's 16:30 day", async () => {
  assert.equal(skyStale(), null, 'run node visionos/tools/capture-sky.mjs');
  const { record, bytes } = readSky();
  assert.equal(record.format, SKY_FORMAT);
  assert.equal(record.formatVersion, SKY_FORMAT_VERSION);
  assert.equal(record.file, SKY_PICTURE);
  assert.equal(record.weather, 'clear');
  assert.equal(record.lookLevel, LOOK_LEVEL);
  assert.deepEqual(jpegSize(bytes), { width: SKY_SIZE.width, height: SKY_SIZE.height, channels: 3 });
  assert.equal(record.width / record.height, 2, 'round the whole sky, pole to pole');
  // the sun the look lays over the preset, not the preset's own
  const { day, sun } = await skyDay('clear');
  assert.deepEqual(record.day, day);
  assert.deepEqual(record.sun, { azimuth: sun.azimuth, elevation: sun.elevation, color: sun.color, intensity: sun.intensity });
  assert.equal(record.day.time, '16:30');
  assert.notEqual(sun.azimuth, PRESETS.clear.sun.azimuth);
  // (look/index.js `fog.density = fogWritten = fogBase * w.haze`, the look level's clear weather: its haze 2.6 since Dec 24)
  const haze = weatherLook(lookSettings(LOOK_LEVEL), 'clear').haze;
  assert.ok(haze > 1, `the clear weather's haze (${haze})`);
  assert.ok(Math.abs(record.fogDensity - PRESETS.clear.fog.density * haze) < 1e-12, `the fog's density with the clear weather's haze (${record.fogDensity})`);
  assert.deepEqual(record.fogView, { ...FOG_VIEW });
  assert.deepEqual(record.shaderEdits, JSON.parse(JSON.stringify(SHADER_EDITS)));
  // what the drawing buffer held: a deep blue zenith, a white sun, a pale horizon
  const { zenith, sun: disc, north, west } = record.probe;
  assert.ok(zenith[2] > 150 && zenith[0] < 80, `zenith ${zenith}`);
  assert.ok(disc.every((v) => v > 235), `sun ${disc}`);
  for (const h of [north, west]) assert.ok(h.every((v) => v > 150), `horizon ${h}`);
  // (the fog's colour turns with the way the game's camera looks: brightest toward the sun)
  const ring = record.fogRing, lum = (c) => c[0] + c[1] + c[2];
  assert.ok(lum(ring.west) > lum(ring.east) && lum(ring.west) > lum(ring.north), 'the fog brightest toward the western sun');
});

test("the game's sky shader still holds the two lines the capture changes, and the fog colour still follows the camera", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const sky = read('waterfront/art/sky.js'), atmosphere = read('waterfront/atmosphere.js'), main = read('waterfront/main.js');
  for (const [from] of Object.values(SHADER_EDITS)) assert.ok(sky.includes(from), `sky.js: ${from}`);
  for (const line of [
    'const az = Math.atan2(tmp.x, -tmp.z);',
    'const lin = horizonRadiance(current, az + t * hfov * 0.5);',
    'r /= wsum; g /= wsum; b /= wsum;',
    'fog.color.setRGB(r, g, b, T.SRGBColorSpace);',
    'updateFogColour(camera);',
  ]) assert.ok(atmosphere.includes(line), `atmosphere.js: ${line}`);
  assert.ok(main.includes(`camera = new T.PerspectiveCamera(${FOG_VIEW.fov}, 1, 0.15, 14000);`), "main.js: the drive camera's field");
});
