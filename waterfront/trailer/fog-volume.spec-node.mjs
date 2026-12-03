// LC_ALL=C node --test waterfront/trailer/fog-volume.spec-node.mjs
// S05 v2 (trailer notes v3, item C): the sutro-fog `rise` angle (a diagonal drone move) and the ray-marched fog volume.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createFogVolume, FRAG } from './fog-volume.js';
import { lateMeshes } from '../look/late.js';
import { PRESETS, cameraPose } from './presets.mjs';

const P = PRESETS['sutro-fog'], RIG = P.angles.rise;
const FOOT = [-5210, 255, 4469], TOP = [-5210, 553, 4469];

/** (x from the left, y from the top) in 0..1 of a 16:9 frame, as three's camera with up +y. */
function project(pose, p) {
  const cam = new T.PerspectiveCamera(pose.fov, 16 / 9, 1, 20000);
  cam.position.set(...pose.eye); cam.lookAt(...pose.target); cam.updateMatrixWorld();
  const v = new T.Vector3(...p).project(cam);
  return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
}
const pose = (t) => cameraPose(RIG, { t }, P.duration);

test('rise: one diagonal move, up and across together, resting on the whole tower', () => {
  assert.equal(RIG.kind, 'spline');
  const a = pose(0), m = pose(4), b = pose(8);
  // it rises and travels north at once, through the whole move
  assert.ok(b.eye[1] - a.eye[1] > 60, 'rises ' + (b.eye[1] - a.eye[1]));
  assert.ok(a.eye[2] - b.eye[2] > 400, 'travels north ' + (a.eye[2] - b.eye[2]));
  assert.ok(m.eye[1] > a.eye[1] + 20 && m.eye[1] < b.eye[1] - 20 && m.eye[2] < a.eye[2] - 150 && m.eye[2] > b.eye[2] + 150, 'both at once');
  // starts low over the bank (this angle's top, look-fix-4: 312 m), and never inside it
  const bankTop = RIG.fog.top ?? P.fog.top;
  assert.ok(a.eye[1] < bankTop + 40 && a.eye[1] > bankTop + 25, 'just over the bank: ' + a.eye[1]);
  // the tower is out of the frame at the start, comes in at the top right, and stands whole in the frame at the end
  const f0 = project(a, TOP), f2 = project(pose(2), TOP), f3 = project(pose(3), FOOT);
  assert.ok(f0.x > 1 || f0.y < 0, 'not in the first frame');
  assert.ok(f2.x > .85 && f2.y < .05, 'top right corner at 2 s: ' + JSON.stringify(f2));
  assert.ok(f3.x > .7, 'from the right');
  const top = project(b, TOP), foot = project(b, FOOT);
  assert.ok(top.y > .05 && foot.y < .95 && Math.abs(top.x - .5) < .1, 'whole tower at 8 s');
  assert.ok(foot.y - top.y > .45, 'the tower fills half the frame height or more: ' + (foot.y - top.y));
  // it rests: no move after 8 s
  assert.deepEqual(pose(8.9).eye, b.eye);
});

test('the volume: late layer, depth stop, floor under the billows, box round the camera', () => {
  const scene = new T.Scene(), opts = { ...P.fog, ...RIG.fog };
  assert.equal(opts.volume, true);
  const fog = createFogVolume(scene, opts);
  const mesh = scene.getObjectByName('trailer:fog-volume');
  assert.ok(mesh && lateMeshes().has(mesh), 'drawn in the late layer');
  assert.equal(mesh.material.side, T.BackSide);
  assert.equal(mesh.material.depthWrite, false);
  assert.ok(mesh.material.uniforms.fcLateDepth, 'reads the main depth');
  assert.match(FRAG, /sceneDistance\(rd\)/);
  const i = fog.info();
  assert.equal(i.kind, 'volume');
  assert.ok(i.floor < opts.top - opts.amp - 10 && i.floor > 150, 'floor ' + i.floor);
  // look-fix-4 (owner 2026-12-02, "a little bit thicker"): Twin Peaks (about 282 m), the hills and the roofs are under the
  // bank; what stands in it is buried, the top is soft cotton over lumps across the whole bank
  assert.ok(opts.top - opts.amp > 282, 'Twin Peaks (about 282 m) under the bank');
  assert.ok(opts.bury > 5 && opts.cotton > 0 && opts.spread > 0 && opts.density >= .25, 'buried, cotton top, lumps everywhere, dense');
  assert.match(FRAG, /uBury > 0\.0 && sceneEnd/);
  assert.equal(fog.info().bury, opts.bury);
  // the box follows the camera and stays inside its far plane (14 km)
  const cam = new T.PerspectiveCamera(30, 1, .15, 14000);
  cam.position.set(-3700, 270, 4900);
  const sun = new T.DirectionalLight(0xffaa77, 3); sun.castShadow = true; sun.position.set(800, 50, 500); scene.add(sun, sun.target);
  fog.update(2, cam);
  assert.equal(mesh.position.x, -3700); assert.equal(mesh.position.z, 4900);
  const box = new T.Box3().setFromObject(mesh);
  const far = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  assert.ok(far < 14000, 'inside the far plane: ' + far);
  // the scene's sun drives the light on the billows
  const s = fog.info().sun;
  assert.ok(s[0] > .8 && s[1] > 0 && s[1] < .1, JSON.stringify(s));
  fog.dispose();
  assert.equal(scene.getObjectByName('trailer:fog-volume'), undefined);
});

test('S05 v3: lumpy top, wisps over the ridge, the tower shadow, and the sutro-fog light profile', async () => {
  const opts = { ...P.fog, ...RIG.fog };
  assert.ok(opts.lump > 10 && opts.self > 0 && opts.crease > 0 && opts.wisp > 0, 'lumps, self-shading, creases, strands');
  assert.deepEqual(opts.tower.at, P.tower, 'the shadow is cast from the tower');
  assert.ok(opts.tower.top - opts.tower.base > 250, 'the whole tower casts');
  // (sutro-s05-5: no wisps over the ridge on this angle: Twin Peaks are buried; the volume still draws them when asked)
  assert.equal(opts.spill, undefined);
  for (const fn of ['towerShadow(p)', 'sunOver(p)', 'spillAt(p)', 'lumps(']) assert.ok(FRAG.includes(fn), fn);
  const scene = new T.Scene(), fog = createFogVolume(scene, opts), i = fog.info();
  assert.ok(i.towerShadow > 0 && !i.spill && i.lump === opts.lump);
  fog.dispose();
  const spill = { at: [-4800, 4520], radius: 600, top: 350, density: .02 };
  const withSpill = createFogVolume(scene, { ...opts, horizon: 0, spill });
  assert.ok(withSpill.info().spill);
  const box = new T.Box3().setFromObject(scene.getObjectByName('trailer:fog-volume'));
  assert.ok(box.max.y >= spill.top && box.max.y < spill.top + 200, 'the proxy box holds the wisps');
  withSpill.dispose();
  // the light: a clear sunrise with no lavender band and no pink streaks, by URL only
  const { trailerLightFromParams, trailerSunrise } = await import('../look/trailer-light.js');
  const prof = trailerLightFromParams(new URLSearchParams('trailer=sutro-fog'));
  assert.equal(prof.id, 'sutro-fog');
  assert.equal(trailerLightFromParams(new URLSearchParams('trailer=sutro-fog&trailerLight=0')), null);
  const presets = { clear: { sun: { color: '#fff' }, hemi: {}, sky: { zenith: '#000', glow: { wide: 1 } }, clouds: { low: { cover: .3, altitude: 1500 }, high: { cover: .3 }, bank: { amount: .7 }, wind: { low: [5, -1] } }, fog: { density: 1e-4 } } };
  const day = { clear: { day: 350 } };
  const clock = trailerSunrise(presets, day, prof, { dayOfYear: 350 });
  assert.match(clock, /^7:5\d$/, 'the sun 5 degrees up on 16 December: ' + clock);
  assert.equal(presets.clear.clouds.low.cover, 0); assert.equal(presets.clear.clouds.low.altitude, 1500);
  assert.equal(presets.clear.clouds.bank.amount, 0);
  assert.deepEqual(presets.clear.clouds.wind.low, [5, -1]);
  assert.equal(presets.clear.sky.zenith, prof.sunrise.sky.zenith); assert.deepEqual(presets.clear.sky.glow, { wide: 1 });
  assert.ok(presets.clear.fog.density < 1e-4, 'less haze');
});

test('sutro-s05-5: the bank swells over Mount Sutro, a cloud top, a soft horizon; all off by default', async () => {
  const { VOLUME_DEFAULTS } = await import('./fog-volume.js');
  for (const k of ['fluff', 'fuzz', 'softSun', 'round', 'turn', 'horizon']) assert.equal(VOLUME_DEFAULTS[k], 0, k);
  assert.equal(VOLUME_DEFAULTS.farFlat, false); assert.equal(VOLUME_DEFAULTS.mounds, null);
  const opts = { ...P.fog, ...RIG.fog };
  // Mount Sutro's summit (about 277 m, 415 m west and 330 m north of the tower) with 35 m of eucalyptus on it: the swell's
  // top is `bury` m or more over the tree tops, and it is a gentle swell (far wider than it is high)
  const sutro = opts.mounds.find((m) => Math.hypot(m.at[0] - (P.tower[0] - 415), m.at[1] - (P.tower[1] - 330)) < 120);
  assert.ok(sutro, 'a mound over Mount Sutro');
  assert.ok(sutro.top >= 277 + 35 + opts.bury && sutro.radius > 5 * (sutro.top - opts.top), JSON.stringify(sutro));
  assert.ok(opts.mounds.length <= 2, 'the shader holds two');
  assert.ok(opts.fluff > 5 && opts.fuzz > 0 && opts.round > 0 && opts.turn > 0 && opts.horizon === 1 && opts.farFlat, 'cloud top and soft horizon');
  // the puffs' lowest reach stays over the solid floor, and the lens starts over their highest reach
  assert.ok(opts.floor < opts.top - opts.amp * 1.1 - opts.billow - opts.lump * .5 - opts.fluff, 'floor under the deepest hollow');
  for (const fn of ['fluffAt(p)', 'bankLight(pS', 'uMound[i]', 'uHorizon * exp(', 'uTurn * p']) assert.ok(FRAG.includes(fn), fn);
  const scene = new T.Scene(), fog = createFogVolume(scene, opts), i = fog.info();
  assert.equal(i.mounds, 2); assert.equal(i.fluff, opts.fluff); assert.equal(i.horizon, 1); assert.equal(i.floor, opts.floor);
  const mesh = scene.getObjectByName('trailer:fog-volume'), u = mesh.material.uniforms;
  assert.deepEqual([u.uMound.value[0].x, u.uMound.value[0].y, u.uMound.value[0].z, u.uMound.value[0].w], [...sutro.at, sutro.radius, sutro.top]);
  assert.ok(Math.abs(u.uTurn.value.elements[0] - Math.cos(opts.turn)) < 1e-6);
  assert.equal(u.uFarFlat.value, 9000);
  // with the veil the box stands over the lens (the rays into the sky get the veil), inside the far plane
  const box = new T.Box3().setFromObject(mesh);
  assert.ok(box.max.y > pose(8).eye[1] + 500 && Math.hypot(9000 * Math.SQRT2, box.max.y - box.min.y) < 14000);
  fog.dispose();
  // without the new options: no mound, the v4 box
  const v4 = createFogVolume(scene, { ...opts, mounds: null, fluff: 0, fuzz: 0, horizon: 0, farFlat: false });
  const b4 = new T.Box3().setFromObject(scene.getObjectByName('trailer:fog-volume'));
  assert.ok(b4.max.y < opts.top + 120, 'v4 box ' + b4.max.y);
  assert.equal(v4.info().mounds, 0);
  v4.dispose();
});
