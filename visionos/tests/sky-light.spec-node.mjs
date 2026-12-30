// The light the app's world is lit from beside the sun (RealityKit's image-based light): sky-light.mjs
// paints the web game's own light round the sphere, its hemisphere light (atmosphere.js) and its street
// reflection map (main.js, vehicle.js) with the look's multipliers, at the level the app lit from the
// sky's picture before. The bay keeps the sky's picture to reflect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  readLight, lightStale, gameLight, pixelDirection, pictureLight, luminance,
  LIGHT_SIZE, LIGHT_PICTURE, LIGHT_IMAGE, LIGHT_FORMAT, LIGHT_FORMAT_VERSION,
} from '../tools/sky-light.mjs';
import { readSky, skyDay, LOOK_LEVEL } from '../tools/capture-sky.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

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

const close = (a, b, tolerance, what) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) <= tolerance, `${what}: ${a} vs ${b}`));

test("the light picture is the game's light as it stands now, next to the sky it was levelled to", () => {
  assert.equal(lightStale(), null, 'run node visionos/tools/sky-light.mjs');
  const { record, bytes } = readLight();
  assert.equal(record.format, LIGHT_FORMAT);
  assert.equal(record.formatVersion, LIGHT_FORMAT_VERSION);
  assert.equal(record.file, LIGHT_PICTURE);
  assert.deepEqual(jpegSize(bytes), { width: LIGHT_SIZE.width, height: LIGHT_SIZE.height, channels: 3 });
  assert.equal(record.weather, 'clear');
  assert.equal(record.lookLevel, LOOK_LEVEL);
  assert.equal(record.inputs.sky, readSky().record.sha256, 'levelled to the committed sky picture');
});

test("its numbers are the game's: the look's hemisphere light and main.js's street reflection map", async () => {
  const { record } = readLight();
  const day = await skyDay('clear');
  assert.deepEqual({ sky: record.hemi.sky, ground: record.hemi.ground, intensity: record.hemi.intensity }, { sky: day.hemi.sky, ground: day.hemi.ground, intensity: day.hemi.intensity });
  assert.equal(record.sun.intensity, day.sun.intensity);
  const { lookSettings, weatherLook } = await import('../../waterfront/look/settings.js');
  const look = weatherLook(lookSettings(LOOK_LEVEL), 'clear');
  assert.deepEqual([record.hemi.look, record.environment.look, record.sun.look], [look.hemi, look.env, look.sun]);
  // (the route's environment intensity in main.js, and the map vehicle.js lights the scene with)
  assert.ok(read('waterfront/main.js').includes(`reflectionIntensity = weather === 'night' ? PRESETS.night.envIntensity : ${record.environment.intensity};`));
  assert.ok(read('waterfront/vehicle.js').includes(`import reflectionUrl from './${record.environment.file.replace(/^waterfront\//, '')}?url';`));
  assert.equal(record.environment.file, 'waterfront/phone-race/looks/reflection.webp');
  assert.equal(record.environment.from, 'waterfront/assets/urban_street_01_512.hdr');
  // (the picture's every byte as the game decodes it was held to the steps the light is made from)
  assert.equal(record.environment.stepsChecked, 512 * 256 * 3);
});

test("it lights as the game does: its light from above and below in the game's own proportions, at the sky's level", async () => {
  const { record } = readLight();
  const { game, sky, picture } = record;
  // recomputed from the game's terms now, as a matte surface facing up and down takes them
  const W = 256, H = 128, light = await gameLight(), raw = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.push(light.at(pixelDirection(x, y, W, H)));
  const now = pictureLight((x, y) => raw[y * W + x], W, H);
  close(now.up, game.up, 0.01, "the game's light from above");
  close(now.down, game.down, 0.005, "the game's light from below");
  // the level the app lit at before: the sky picture's light from above
  assert.ok(Math.abs(luminance(picture.up) / luminance(sky.up) - 1) < 1e-3, `${picture.up} vs the sky's ${sky.up}`);
  // the game's own colour and its below/above balance, but for the reflection map's sun clipped at white
  assert.ok(picture.clippedShare < 0.01, `${picture.clippedShare}`);
  close(picture.up.map((v) => v / picture.scale), game.up, 0.02, 'from above, in the game\'s units');
  close(picture.down.map((v) => v / picture.scale), game.down, 0.002, 'from below, in the game\'s units');
  // what it changes: the sky picture's light was four times as blue as red from above and a bright
  // blue haze from below; the game's is a paler blue from above and warm, and a quarter as bright, from below
  assert.ok(sky.up[2] / sky.up[0] > 4 && sky.down[2] > sky.down[0] && luminance(sky.down) > luminance(sky.up), `the sky picture's ${sky.up} / ${sky.down}`);
  // (since the game's sky light went bluer, #b4c8e6 to #90bff8 at 1.75, about 1.9 times as blue as red: still half the sky picture's)
  assert.ok(picture.up[2] / picture.up[0] < 2 && picture.up[2] / picture.up[0] > 1.3, `${picture.up}`);
  assert.ok(picture.down[0] > picture.down[1] && picture.down[1] > picture.down[2], `warm from below: ${picture.down}`);
  const ratio = luminance(picture.down) / luminance(picture.up);
  assert.ok(ratio > 0.12 && ratio < 0.25, `below / above ${ratio}`);
});

test('the scene names it, and the app lights its world from it and its bay from the sky', () => {
  const scene = JSON.parse(read('visionos/FogCityVision/Resources/Scene/embarcadero/scene.json'));
  const { record, bytes } = readLight();
  const light = scene.atmosphere.light;
  assert.equal(light.image, LIGHT_IMAGE);
  assert.equal(light.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(light.scale, record.picture.scale);
  assert.equal(light.sunLook, record.sun.look);
  assert.equal(scene.atmosphere.sky.image, 'visionos/FogCityVision/Resources/Sky/VisionSky.jpg');
  const project = read('visionos/FogCityVision/project.yml');
  assert.ok(project.includes(`- path: Resources/Sky/${LIGHT_PICTURE}\n        buildPhase: resources`), 'project.yml bundles the light picture');
  const data = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift');
  assert.ok(data.includes('public struct Light: Decodable { public var image: String; public var scale: Double }') && data.includes('public var light: Light?'), 'SceneData reads atmosphere.light');
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(session.includes('if let light = manifest.atmosphere.light {'), 'DriveSession finds the light picture');
  // (the bay from the sky, or from the bay's own sky in the game's scene light at its scale: bay-water.mjs)
  assert.ok(session.includes('await applyImageBasedLight(lightImage ?? skyImage, bayImage: lightImage == nil ? nil : baySky, bayExponentOffset: bayOffset)'), 'the world from the light, the bay from the sky');
  assert.ok(session.includes('var baySky: CGImage = skyImage') && session.includes('bayOffset -= Float(log2(entry.sky.scale))'), "the bay's own sky at its scale");
  // (the bay's sky at the sky's own level: the light picture is the game's light times its scale)
  assert.ok(session.includes('var bayOffset: Float = Float(log2(lightScale))') && session.includes('let bayExponent: Float = 0.4 + bayExponentOffset'), "the bay's sky a scale lower");
  assert.ok(session.includes('for receiver in receivers { receiver.components.set(ImageBasedLightReceiverComponent(imageBasedLight: bayLight)) }'), 'the bay reflects the sky');
  // the preview lights its page as the game is lit
  const preview = read('visionos/tools/preview-scene.mjs');
  assert.ok(preview.includes('world.environmentIntensity = 1 / scene.atmosphere.light.scale;'), 'preview-scene: the game\'s light');
  assert.ok(preview.includes('envMap: skyTex, envMapIntensity: 1 }'), "preview-scene: the bay's sky at its own level");
});
