// node --test waterfront/wet-pavement/wet-pavement.spec-node.mjs
// No GPU: the mirror math, the road shader chain as three would assemble it, and the pass protocol
// against a recording renderer. The browser harness checks the image and the frame cost.
import test from 'node:test';
import { createGovernor } from './governor.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { WATER_SKIP_BELOW, REFLECT_MAX } from '../../src/render/road-water.ts';
import { createCityMaterials } from '../city/surface.js';
import { aimMirror, fitGrade, gradeNormal, heightAbove, passGate, viewSeesPlane, GATES } from './mirror.js';
import { roadDistance } from './road-distance.js';
import { ANCHORS, PARS, SHADER_KEY, WATER_F0, installRoadPatch, patchFragment } from './shader.js';
import { createWetPavement, findCityMaterials } from './wet-pavement.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b} (±${eps})`);

function camera(pos, look, aspect = 16 / 9) {
  const c = new T.PerspectiveCamera(56, aspect, 0.15, 14000);
  c.position.set(...pos); c.lookAt(...look); c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}

test('the mirror image maps a road point and the object it reflects to the same uv', () => {
  const view = camera([3, 4.2, 12], [0, 2, -20]);
  const n = new T.Vector3(0, 1, 0), w = -2; // plane y = 2
  const mirror = new T.PerspectiveCamera(), tm = new T.Matrix4();
  assert.equal(aimMirror(mirror, view, n, w, tm, 0.05), true);
  near(mirror.position.y, -0.2, 1e-9);
  for (const q of [[-8, 30, -140], [12, 9, -60], [0, 2.6, -25]]) {
    const Q = new T.Vector3(...q);
    // The road point P that shows Q: where the camera's ray to Q's reflection meets the plane.
    const R = Q.clone(); R.y = 2 * 2 - R.y;
    const t = (2 - view.position.y) / (R.y - view.position.y);
    const P = view.position.clone().lerp(R, t);
    const uv = (v) => { const h = new T.Vector4(v.x, v.y, v.z, 1).applyMatrix4(tm); return [h.x / h.w, h.y / h.w]; };
    const [pu, pv] = uv(P), [qu, qv] = uv(Q);
    near(pu, qu, 1e-6); near(pv, qv, 1e-6);
    assert.ok(pu > 0 && pu < 1 && pv > 0 && pv < 1, `uv inside the image (${pu}, ${pv})`);
  }
});

test('the oblique near plane clips under the lifted water line and keeps what stands on it', () => {
  const view = camera([0, 4, 10], [0, 2, -10]);
  const mirror = new T.PerspectiveCamera(), tm = new T.Matrix4();
  aimMirror(mirror, view, new T.Vector3(0, 1, 0), -2, tm, 0.05);
  const ndcZ = (p) => { const h = new T.Vector4(...p, 1).applyMatrix4(mirror.matrixWorldInverse).applyMatrix4(mirror.projectionMatrix); return h.z / h.w; };
  assert.ok(ndcZ([0, 2.02, -30]) < -1, 'paint 2 cm above the plane is clipped');
  assert.ok(ndcZ([0, 1.5, -30]) < -1, 'the sea under the road is clipped');
  const kept = ndcZ([0, 2.3, -30]);
  assert.ok(kept >= -1 && kept <= 1, `a curb top is kept (${kept})`);
  assert.equal(aimMirror(mirror, camera([0, 1.9, 10], [0, 1.9, -10]), new T.Vector3(0, 1, 0), -2, tm), false, 'camera under the plane');
});

test('the plane follows the grade ahead and ignores unknown samples', () => {
  const dir = new T.Vector3(0.6, 0, -0.8);
  const heightAt = (x, z) => (z < -100 ? NaN : 3 + 0.07 * (x * dir.x + z * dir.z));
  const fit = fitGrade(heightAt, { x: 10, z: -20 }, dir);
  near(fit.grade, 0.07, 1e-9); near(fit.height, 3 + 0.07 * (6 + 16), 1e-9);
  assert.equal(fitGrade(() => NaN, { x: 0, z: 0 }, dir), null);
  const n = gradeNormal(0.07, dir);
  near(n.length(), 1, 1e-12);
  // Points on the fitted plane are at height 0 above it.
  const w = -n.dot(new T.Vector3(10, fit.height, -20));
  const p = new T.Vector3(10 + dir.x * 5, fit.height + 0.35, -20 + dir.z * 5);
  near(heightAbove(n, w, p), 0, 1e-9);
});

test('the pass gate: dry, aerial, steep and off-road views get no mirror', () => {
  const base = { wet: 0.72, skipBelow: WATER_SKIP_BELOW, cameraHeight: 2.2, grade: 0.01, offRoad: 0 };
  assert.equal(passGate(base), 1);
  assert.equal(passGate({ ...base, wet: 0.06 }), 0, 'clear weather');
  assert.equal(passGate({ ...base, cameraHeight: GATES.cameraHeight[1] }), 0, 'aerial');
  assert.equal(passGate({ ...base, grade: -GATES.grade[1] }), 0, 'steep downhill');
  assert.equal(passGate({ ...base, offRoad: GATES.offRoad[1] + 1 }), 0, 'on a plaza');
  assert.equal(passGate({ ...base, offRoad: Infinity }), 0, 'nowhere near a road');
  const half = passGate({ ...base, grade: (GATES.grade[0] + GATES.grade[1]) / 2 });
  assert.ok(half > 0.3 && half < 0.7);
  assert.equal(viewSeesPlane(camera([0, 2, 0], [0, 2.5, -10]), new T.Vector3(0, 1, 0)), true, 'road below the frame');
  assert.equal(viewSeesPlane(camera([0, 2, 0], [0, 40, -10]), new T.Vector3(0, 1, 0)), false, 'only sky');
});

test('road distance measures from the road edge', () => {
  const d = roadDistance({ edges: [{ widthM: 10, points: [[0, 0], [100, 0]] }, { widthM: 6, points: [[200, -50], [200, 50]] }] });
  assert.equal(d.segments, 2);
  near(d(50, 3), 0); near(d(50, 15), 10); near(d(190, 0), 7);
  assert.equal(d(50, 400), Infinity);
  assert.equal(roadDistance(null)(0, 0), Infinity);
});

// Expand #include directives the way three's WebGLProgram does.
const expand = (src) => src.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => expand(T.ShaderChunk[name]));

function compileShader(material) {
  const lib = T.ShaderLib.standard;
  const shader = { uniforms: T.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('the road patch joins the city chain once, in order, with its uniforms', () => {
  const { shared } = createCityMaterials();
  const uniforms = { fcWpMap: { value: null }, fcWpState: { value: new T.Vector4() } };
  for (const m of [shared.road, shared.roadUv, shared.freewayUv]) {
    const key = m.customProgramCacheKey();
    const patch = installRoadPatch(m, uniforms);
    assert.equal(m.customProgramCacheKey(), `${key}|${SHADER_KEY}`);
    const shader = compileShader(m);
    assert.equal(patch.failed(), null);
    assert.equal(patch.compiled(), 1);
    assert.equal(shader.uniforms.fcWpState, uniforms.fcWpState, 'uniform objects are shared, not copied');
    assert.ok(shader.uniforms.fcWet, 'the city chain still ran');
    const fs = shader.fragmentShader;
    for (const anchor of Object.values(ANCHORS)) assert.equal(fs.split(anchor).length, 2, `${anchor} kept once`);
    const full = expand(fs);
    const at = (s) => { const i = full.indexOf(s); assert.ok(i >= 0, s); return i; };
    // Declared before use, and each insertion where the lighting reads it.
    assert.ok(at('varying vec3 vFcWorld;') < at('fcWpF = fcWpField'));
    assert.ok(at('vec3 nonPerturbedNormal = normal;') < at('fcWpPool = fcWpM.y'));
    assert.ok(at('fcWpPool = fcWpM.y') < at('material.roughness = max( roughnessFactor'), 'masks before the roughness is read');
    assert.ok(at('material.specularF90 = 1.0;') < at('material.specularF90 = mix( material.specularF90'), 'water F90 after the stock setup');
    assert.ok(at('material.specularF90 = mix( material.specularF90') < at('RE_Direct( directLight'), 'water F0 before the lights');
    assert.ok(at('radiance += iblRadiance;') < at('radiance = mix( radiance, fcWpLocal'), 'local image replaces the HDR radiance');
    assert.ok(at('radiance = mix( radiance, fcWpLocal') < at('RE_IndirectSpecular( radiance'), 'before the BRDF reads it');
    assert.ok(!/fcFcWp|fcWp\w*\s*=\s*fcWp\w*\s*=/.test(fs));
    assert.equal(patch.restore(), true);
    assert.equal(m.customProgramCacheKey(), key);
  }
  assert.throws(() => patchFragment(T.ShaderLib.standard.fragmentShader), /not a city road shader/);
});

test('the patch shares no anchor with the asphalt scan and uses the road-water parameters', () => {
  const scan = readFileSync(new URL('../../src/render/surface-textures.ts', import.meta.url), 'utf8');
  const replaced = [...scan.matchAll(/\.replace\("([^"]+)"/g)].map((m) => m[1]);
  for (const anchor of Object.values(ANCHORS).filter((a) => a !== ANCHORS.pars)) assert.ok(!replaced.includes(anchor), anchor);
  near(WATER_F0, 0.02, 1e-12);
  assert.match(PARS, /0\.5600000/); // WATER_LEVEL_WET
  assert.match(PARS, /0\.09500000|0\.0950000/); // the coarse scale
  assert.ok(REFLECT_MAX < 1);
});

// A recording stand-in for WebGLRenderer: what the pass changes while it renders.
function recorder() {
  const calls = [];
  const renderer = {
    capabilities: { isWebGL2: true, maxSamples: 4 },
    domElement: { width: 1440, height: 810 },
    shadowMap: { autoUpdate: true, needsUpdate: false },
    toneMappingExposure: 1,
    info: { render: { calls: 0, triangles: 0 } },
    target: null,
    getContext: () => ({ getExtension: () => null }),
    getRenderTarget() { return this.target; },
    setRenderTarget(t) { this.target = t; },
    render(scene, cam) {
      const road = scene.getObjectByName('road'), body = scene.getObjectByName('cab-body'), lamp = scene.getObjectByName('cab-lamp');
      calls.push({ cam, target: this.target, roadVisible: road.material.visible, body: body.visible, lamp: lamp.visible, shadows: this.shadowMap.autoUpdate });
      this.info.render.calls = 7; this.info.render.triangles = 900;
    },
  };
  return { renderer, calls };
}

function scene() {
  const s = new T.Scene();
  const road = new T.Mesh(new T.PlaneGeometry(10, 10), new T.MeshStandardMaterial({ name: 'fc:road-uv' }));
  road.name = 'road';
  const cab = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: 'paint' })); body.name = 'cab-body';
  const lamp = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: 'light_taillight' })); lamp.name = 'cab-lamp';
  cab.add(body, lamp);
  s.add(road, cab);
  return { s, cab };
}

test('the pass hides the road and the cab body, keeps lamps and shadows, then restores them', () => {
  const { renderer, calls } = recorder();
  const { s, cab } = scene();
  const view = camera([0, 4.2, 8], [0, 2.5, -12]);
  const wet = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, exclude: [cab], wetness: () => 0.72 });
  assert.equal(wet.info().materials[0], 'fc:road-uv');
  for (let i = 0; i < 30; i++) s.onBeforeRender(renderer, s, view, null);
  assert.equal(calls.length, 30, 'every frame draws the mirror (every: 1): alternate heavy frames missed 60 Hz on the Mac');
  assert.equal(wet.info().reused, 0);
  const c = calls.at(-1);
  assert.notEqual(c.cam, view); assert.ok(c.target?.isWebGLRenderTarget);
  assert.equal(c.target.isXRRenderTarget, true); assert.equal(c.target.texture.colorSpace, T.SRGBColorSpace);
  assert.deepEqual([c.roadVisible, c.body, c.lamp, c.shadows], [false, false, true, false]);
  assert.equal(renderer.target, null, 'screen target restored');
  assert.equal(s.getObjectByName('road').material.visible, true);
  assert.equal(s.getObjectByName('cab-body').visible, true);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  const info = wet.info();
  assert.equal(info.state, 'on'); assert.equal(info.draws, 7);
  assert.equal(info.wet, 0.504, 'the masks read fcWet times wetnessScale');
  assert.deepEqual([info.target.width, info.target.height], [576, 324]);
  assert.ok(info.weight > 0 && info.weight <= 1, `fading in (${info.weight})`);
  // A nested render for the mirror itself, or into another target, never recurses.
  s.onBeforeRender(renderer, s, calls[0].cam, null);
  s.onBeforeRender(renderer, s, view, c.target);
  assert.equal(calls.length, 30);
  wet.dispose();
  assert.equal(s.onBeforeRender, T.Object3D.prototype.onBeforeRender);
});

test('clear weather and an aerial camera skip the pass; quality off installs nothing', () => {
  const { renderer, calls } = recorder();
  const { s } = scene();
  let wetness = 0.06;
  const view = camera([0, 4.2, 8], [0, 2.5, -12]);
  const wet = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, wetness: () => wetness });
  for (let i = 0; i < 5; i++) s.onBeforeRender(renderer, s, view, null);
  assert.equal(calls.length, 0, 'dry: no pass');
  wetness = 0.72;
  const aerial = camera([0, 80, 8], [0, 2, -40]);
  const high = createWetPavement({ renderer, scene: s, camera: aerial, heightAt: () => 2, wetness: () => wetness });
  for (let i = 0; i < 5; i++) s.onBeforeRender(renderer, s, aerial, null);
  assert.equal(calls.length, 0, 'aerial: no pass');
  assert.equal(high.info().gate, 0);
  high.dispose(); wet.dispose();
  const before = s.onBeforeRender;
  assert.equal(createWetPavement({ renderer, scene: s, camera: view, quality: 'off' }).info().state, 'off');
  assert.equal(createWetPavement({ renderer: null, scene: s, camera: view }).info().reason, 'WebGL2 renderer unavailable');
  assert.equal(createWetPavement({ renderer, scene: new T.Scene(), camera: view }).info().reason, 'city road materials not found');
  assert.equal(s.onBeforeRender, before);
  assert.deepEqual(Object.keys(findCityMaterials(s)), ['roadUv']);
  assert.equal(typeof fcUniforms.fcWet.value, 'number');
});

test('the governor steps down on slow frames, then rests', () => {
  const { renderer, calls } = recorder();
  const { s } = scene();
  const view = camera([0, 4.2, 8], [0, 2.5, -12]);
  let t = 0;
  const wet = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, wetness: () => 0.72, now: () => (t += 40) });
  const steps = [];
  for (let i = 0; i < 600 && wet.info().state === 'on'; i++) { s.onBeforeRender(renderer, s, view, null); steps.push(wet.info().step); }
  const info = wet.info();
  assert.equal(info.state, 'off');
  assert.match(info.reason, /frame p75/);
  assert.deepEqual([...new Set(steps)], [0, 1, 2], 'smaller image and nearer cull before giving up');
  const before = calls.length;
  for (let i = 0; i < 5; i++) s.onBeforeRender(renderer, s, view, null);
  assert.equal(calls.length, before, 'no pass once off');
  assert.deepEqual(wet.info().shading, { masks: 0, image: 0 }, 'the road takes its unpatched path');
  wet.dispose();
});

test('wheel water samples require pooled asphalt at the contact height and an enabled road shader', async () => {
  const { standingWater } = await import('./puddles.mjs');
  const { renderer } = recorder(), { s } = scene();
  const view = camera([0, 4, 3], [0, 0, -1]);
  const road = s.getObjectByName('road');
  road.geometry = new T.PlaneGeometry(120, 120).rotateX(-Math.PI / 2);
  const color = new T.Float32BufferAttribute(new Float32Array(12).fill(0.07), 3);
  road.geometry.setAttribute('color', color);
  let wetness = 1;
  const water = createWetPavement({ renderer, scene: s, camera: view, mirror: false, wetness: () => wetness });
  const draw = () => s.onBeforeRender(renderer, s, view, null);
  draw();
  let pool, dry;
  for (let x = -40; x <= 40; x++) {
    if (standingWater(x, 0, 0.7) > 0.9) pool = x;
    if (!standingWater(x, 0, 0.7)) dry = x;
  }
  assert.ok(Number.isFinite(pool) && Number.isFinite(dry));
  assert.ok(water.puddleAt(pool, 0, 0) > 0.9);
  assert.equal(water.puddleAt(dry, 0, 0), 0);
  assert.equal(water.puddleAt(pool, 0, 4), 0, 'separate higher deck');
  assert.equal(water.puddleAt(pool + 120, 0, 0), 0, 'off the ribbon');
  color.array.fill(0.75);
  assert.equal(water.puddleAt(pool, 0, 0), 0, 'lane paint');
  color.array.fill(0.07);
  wetness = 0; draw();
  assert.equal(water.puddleAt(pool, 0, 0), 0);
  wetness = 1; draw(); water.setEnabled(false);
  assert.equal(water.puddleAt(pool, 0, 0), 0);
  assert.equal(createWetPavement({ quality: 'off' }).puddleAt(pool, 0, 0), 0);
  water.dispose();
});

const GOVERN = { steps: 3, frameBudgetMs: 20, budgetMs: 6 };
/** Runs the governor on frames of `ms(t)` until `end` seconds; returns [seconds, step or 'rest'] at each change. */
function play(governor, ms, from, end) {
  const log = [];
  let was = governor.resting ? 'rest' : governor.step;
  for (let t = from * 1000; t < end * 1000;) {
    const dt = ms(t / 1000);
    t += dt; governor.frame(dt); governor.tick(t);
    const is = governor.resting ? 'rest' : governor.step;
    if (is !== was) log.push([Math.round(t / 1000), is]);
    was = is;
  }
  return log;
}

test('a slow start does not decide the session: the first ten seconds are not judged', () => {
  const g = createGovernor(GOVERN);
  assert.deepEqual(play(g, t => (t < 8 ? 34 : 16.7), 0, 120), []);
  assert.equal(g.resting, false);
});

test('a long first load rests the mirror, and smooth driving brings it back to full size', () => {
  const g = createGovernor(GOVERN);
  const log = play(g, t => (t < 42 ? 34 : 16.7), 0, 120);
  assert.deepEqual(log.map(([, step]) => step), [1, 2, 'rest', 2, 1, 0]);
  assert.ok(log[3][0] >= 48 && log.at(-1)[0] <= 80);
  assert.equal(g.info().reason, null);
});

test('a machine that is only smooth without the mirror stops trying after three failures', () => {
  const g = createGovernor(GOVERN);
  const log = play(g, () => (g.resting ? 16.7 : 30), 0, 900);
  assert.equal(g.resting, true);
  assert.equal(g.info().failures, 3);
  assert.equal(log.filter(([, step]) => step === 'rest').length, 4);
  assert.match(g.info().reason, /frame p75/);
});

test('middling frames neither step down nor climb', () => {
  const g = createGovernor(GOVERN);
  play(g, () => 30, 0, 14.5);
  const step = g.step;
  assert.ok(step > 0);
  assert.deepEqual(play(g, () => 19, 14.5, 120), []);
  assert.equal(g.step, step);
});

test('cheaper mirror (issue 722): small far things are left out, lamps stay; between drawn mirrors and after a slow frame it reuses the last', () => {
  const { renderer, calls } = recorder();
  const { s } = scene();
  const seen = [];
  const add = (name, material, size, z) => { const m = new T.Mesh(new T.SphereGeometry(size), new T.MeshStandardMaterial({ name: material })); m.name = name; m.position.set(0, 3, z); s.add(m); return m; };
  add('pebble', 'stone', 1.5, -80); add('street-lamp', 'lamp head', 0.4, -80); add('hall', 'stone', 12, -80);
  s.updateMatrixWorld(true); // (the screen render does this in the game)
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, cam) => { seen.push(['pebble', 'street-lamp', 'hall'].map((n) => scene.getObjectByName(n).visible)); render(scene, cam); };
  let now = 0;
  const view = camera([0, 4.2, 8], [0, 2.5, -12]);
  const wet = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, wetness: () => 0.72, now: () => now, every: 2 });
  const step = (ms) => { now += ms; s.onBeforeRender(renderer, s, view, null); };
  for (let i = 0; i < 4; i++) step(16);
  assert.deepEqual(seen.at(-1), [false, true, true], 'the pebble is a pixel in the mirror; the lamp and the hall stay');
  assert.ok(wet.info().small >= 1);
  assert.deepEqual(['pebble', 'street-lamp', 'hall'].map((n) => s.getObjectByName(n).visible), [true, true, true], 'restored after the pass');
  const drawn = calls.length;
  step(16); step(16); // (one drawn, one reused)
  assert.equal(calls.length, drawn + 1);
  step(16); step(40); // (the next due frame comes after a slow one: it waits)
  const after = calls.length;
  step(16);
  assert.equal(calls.length, after + 1, 'and draws on the frame after');
  const every = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, wetness: () => 0.72, now: () => now, every: 1, smallAngle: 0 });
  wet.dispose();
  const before = calls.length;
  for (let i = 0; i < 6; i++) step(16);
  assert.equal(calls.length, before + 6, 'every: 1 draws each frame');
  assert.deepEqual(seen.at(-1), [true, true, true], 'smallAngle: 0 keeps everything');
  every.dispose();
});

test('night mirror past shineOnlyPast keeps only what shines (issue 722, Medium on the Mac)', () => {
  const { renderer } = recorder();
  const { s } = scene();
  const seen = [];
  const add = (name, material, size, z) => { const m = new T.Mesh(new T.SphereGeometry(size), new T.MeshStandardMaterial({ name: material })); m.name = name; m.position.set(0, 3, z); s.add(m); return m; };
  add('near-car', 'paint', 2, -30); add('far-wall', 'stone', 12, -150); add('far-window', 'lit window', 12, -150);
  s.updateMatrixWorld(true);
  const names = ['near-car', 'far-wall', 'far-window'];
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, cam) => { seen.push(names.map((n) => scene.getObjectByName(n).visible)); render(scene, cam); };
  let now = 0;
  const view = camera([0, 4.2, 8], [0, 2.5, -12]);
  const wet = createWetPavement({ renderer, scene: s, camera: view, heightAt: () => 2, wetness: () => 0.72, now: () => now, shineOnlyPast: 60 });
  for (let i = 0; i < 4; i++) { now += 16; s.onBeforeRender(renderer, s, view, null); }
  assert.deepEqual(seen.at(-1), [true, false, true], 'near things and far lights stay; the far dark wall is left out');
  assert.deepEqual(names.map((n) => s.getObjectByName(n).visible), [true, true, true], 'restored after the pass');
  wet.dispose();
});
