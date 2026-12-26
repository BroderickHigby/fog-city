// node --test waterfront/art/atmosphere.spec-node.mjs
// What can be checked without a GPU: the tone-map inverse, the presets, the horizon colour the fog
// follows, the landforms' real summit heights and open water, distance compression, and the
// createAtmosphere contract against a stub renderer (no environment map, which needs WebGL).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { acesFilmic, acesFilmicInverse, hexToSrgb, srgbToLinear } from './tonemap.js';
import { PRESETS, WEATHER_IDS, WEATHER_CHOICES } from './presets.js';
import { horizonRadiance } from './sky.js';
import { waterDisc } from './water.js';
import { LANDMASSES, makeHeightField, compressDistance } from './landforms.js';
import { createAtmosphere, resolvePreset } from '../atmosphere.js';
import { toLocal } from '../../src/geo/project.ts';

const RAD = Math.PI / 180;

test('ACES inverse lands back on the authored display colour', () => {
  for (const hex of ['#162b62', '#4b67a3', '#f2a271', '#7b848d', '#b6cadc', '#122a34']) {
    const display = hexToSrgb(hex).map(srgbToLinear);
    const back = acesFilmic(acesFilmicInverse(display));
    back.forEach((v, i) => assert.ok(Math.abs(v - display[i]) < 0.012, `${hex} channel ${i}: ${v} vs ${display[i]}`));
  }
});

test('all selectable times of day and weathers resolve to finite uniform values', () => {
  assert.deepEqual([...WEATHER_IDS].sort(), ['blue-hour', 'clear', 'dusk', 'fog', 'golden', 'morning', 'night']);
  assert.deepEqual(Object.keys(WEATHER_CHOICES).sort(), [...WEATHER_IDS].sort());
  assert.ok(resolvePreset(PRESETS.morning).sunDir[0] > .8, 'morning light comes from the Bay');
  assert.ok(resolvePreset(PRESETS.clear).sunDir[0] < 0, 'afternoon light comes from the west');
  assert.equal(PRESETS['blue-hour'].sun.disc, 0);
  assert.equal(WEATHER_CHOICES['blue-hour'].roadFilm, 0);
  for (const id of WEATHER_IDS) {
    const s = resolvePreset(PRESETS[id]);
    for (const [k, v] of Object.entries(s)) {
      for (const x of [v].flat()) assert.ok(Number.isFinite(x), `${id}.${k} is not finite`);
    }
    assert.ok(s.fogDensity > 0);
  }
});

test('night gives both the sky and Bay a moon above the horizon and powers the dry street', () => {
  const night = resolvePreset(PRESETS.night), twilight = resolvePreset(PRESETS['blue-hour']);
  assert.ok(night.sunDir[1] > .15 && night.sunLight[2] > night.sunLight[0]);
  assert.ok(night.water[3] > 0 && night.sunDisc > 0);
  assert.ok(night.zenith.every((value, i) => value < twilight.zenith[i]));
  assert.ok(night.stars > 0 && twilight.stars === 0);
  assert.deepEqual(WEATHER_CHOICES.night, {label:'Night', lamps:'dusk', pavement:'clear', roadFilm:0});
});

test('dusk: sun low in the west-northwest, horizon warm under it and cool away from it', () => {
  const { sun } = PRESETS.dusk;
  assert.ok(sun.azimuth > 280 && sun.azimuth < 315 && sun.elevation > 0 && sun.elevation < 5);
  const s = resolvePreset(PRESETS.dusk);
  const toward = horizonRadiance(s, sun.azimuth * RAD), away = horizonRadiance(s, (sun.azimuth - 180) * RAD);
  assert.ok(toward[0] / toward[2] > 2 * (away[0] / away[2]), 'peach toward the sun, blue-grey away');
});

test('fog keeps a 100 m road readable and hides 300 m', () => {
  const d = PRESETS.fog.fog.density, at = (m) => 1 - Math.exp(-((d * m) ** 2));
  assert.ok(at(100) < 0.5, `fog at 100 m is ${at(100).toFixed(2)}`);
  assert.ok(at(300) > 0.95, `fog at 300 m is ${at(300).toFixed(2)}`);
});

const peak = (id, lat, lon) => {
  const f = makeHeightField(LANDMASSES.find((m) => m.id === id));
  const p = toLocal(lat, lon);
  // highest point within 400 m of the named summit
  let best = -Infinity;
  for (let dx = -400; dx <= 400; dx += 50) for (let dz = -400; dz <= 400; dz += 50) best = Math.max(best, f.height(p.x + dx, p.z + dz));
  return best;
};

test('landforms keep real summit heights within reason', () => {
  const cases = [
    ['alcatraz', 37.8268, -122.4229, 41, 0.3], ['angel', 37.8609, -122.4325, 240, 0.15],
    ['yerba-buena', 37.8098, -122.3652, 105, 0.25], ['marin', 37.9293, -122.5785, 784, 0.15],
    ['marin', 37.8259, -122.4997, 282, 0.2], ['east-bay', 37.8838, -122.2208, 581, 0.15],
    ['diablo', 37.8816, -121.9142, 1173, 0.1], ['san-bruno', 37.688, -122.4339, 400, 0.15],
  ];
  for (const [id, lat, lon, real, tol] of cases) {
    const h = peak(id, lat, lon);
    assert.ok(Math.abs(h - real) / real < tol, `${id} at ${lat},${lon}: ${h.toFixed(0)} m vs ${real} m`);
  }
});

test('open water stays open: the Golden Gate, off Sausalito, east of the Ferry Building, off Alcatraz', () => {
  const water = [['marin', 37.8130, -122.4790], ['marin', 37.8400, -122.4700], ['east-bay', 37.8000, -122.3500], ['alcatraz', 37.8240, -122.4180]];
  for (const [id, lat, lon] of water) {
    const p = toLocal(lat, lon);
    const h = makeHeightField(LANDMASSES.find((m) => m.id === id)).height(p.x, p.z);
    assert.ok(h < -1, `${id} at ${lat},${lon} should be water, height ${h.toFixed(1)}`);
  }
});

test('distance compression is identity inside the knee, monotonic, and bounded', () => {
  assert.equal(compressDistance(5000, 8500, 13300), 5000);
  let prev = 0;
  for (let d = 0; d < 80000; d += 500) {
    const c = compressDistance(d, 8500, 13300);
    assert.ok(c >= prev && c < 13300);
    prev = c;
  }
});

function stubRenderer() {
  return {
    capabilities: { getMaxAnisotropy: () => 1, reversedDepthBuffer: false },
    toneMapping: T.ACESFilmicToneMapping, toneMappingExposure: 1,
  };
}

test('createAtmosphere: contract, weather blend, camera-centred water, fog colour follows the view', () => {
  const scene = new T.Scene();
  scene.environmentIntensity = 0.34; // the route's own environment map setting
  const atmosphere = createAtmosphere(scene, stubRenderer(), { environment: false, landforms: false });
  assert.equal(typeof atmosphere.setWeather, 'function');
  assert.equal(typeof atmosphere.update, 'function');
  assert.equal(atmosphere.waterY, 0);
  assert.equal(atmosphere.weather, 'dusk');
  assert.ok(scene.fog?.isFogExp2);

  const camera = new T.PerspectiveCamera(59, 16 / 9, 0.12, 14000);
  camera.position.set(-1300, 2, -1480);
  const look = (bearingDeg) => {
    const b = bearingDeg * RAD;
    camera.lookAt(camera.position.x + Math.sin(b), 2, camera.position.z - Math.cos(b));
    camera.updateMatrixWorld();
  };
  look(296);
  atmosphere.update(1 / 60, camera, 1);
  const water = scene.getObjectByName('atmosphere-water');
  assert.equal(water.position.x, -1300);
  assert.equal(water.position.z, -1480);
  assert.ok(water.scale.x > 13000 && water.scale.x < 14000, 'disc reaches nearly to the far plane');
  const towardSun = scene.fog.color.clone();
  look(116);
  atmosphere.update(1 / 60, camera, 1.1);
  const awaySun = scene.fog.color.clone();
  assert.ok(towardSun.r / towardSun.b > awaySun.r / awaySun.b, 'fog is warmer looking into the sunset');

  const before = scene.fog.density;
  const warn = console.warn; console.warn = () => {};
  assert.equal(atmosphere.setWeather('monsoon'), false);
  console.warn = warn;
  assert.equal(atmosphere.setWeather('fog'), true);
  for (let i = 0; i < 200; i++) atmosphere.update(1 / 60, camera, 2 + i / 60);
  assert.ok(scene.fog.density > before * 10, 'fog thickens to the marine layer');
  assert.equal(atmosphere.weather, 'fog');
  assert.equal(scene.environmentIntensity, 0.34, 'environment: false leaves the route its own intensity');

  atmosphere.dispose();
  assert.equal(scene.getObjectByName('atmosphere'), undefined);
  assert.equal(scene.fog, null);
});

test('golden hour: a low warm sun, between the day and the dusk', () => {
  const { golden, clear, dusk } = PRESETS;
  assert.ok(golden.sun.elevation < clear.sun.elevation / 2);
  assert.ok(golden.sun.elevation > dusk.sun.elevation);
});

test('the bay disc faces up and has only small triangles under the camera', () => {
  const g = waterDisc(), p = g.attributes.position, v = [0, 1, 2].map(() => new T.Vector3()); let area = 0;
  for (let i = 0; i < g.index.count; i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(p, g.index.getX(i + k)));
    const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
    assert.ok(n.y > 0); area += n.y / 2;
    const near = Math.min(...v.map((q) => q.length())), far = Math.max(...v.map((q) => q.length()));
    if (near < .001) assert.ok(far * 13790 < 25, 'a long sliver under the camera');
  }
  assert.ok(Math.abs(area - Math.PI) < .01, 'the whole disc, once');
});
