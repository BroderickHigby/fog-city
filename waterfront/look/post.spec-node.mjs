// node --test waterfront/look/post.spec-node.mjs
// The ambient occlusion of the look (look/post.js) without a GPU: the tap kernel, the sun's share of the light
// (the numbers the pass gets from the lights and the shadow map), the depth packed into the AO texels, the
// shader sources (one program per tap count, no depth reads in the blur, a four-texel upsample), and the
// AO settings. With glslangValidator installed, every pass is also compiled as GLSL ES 3.00.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as T from 'three';
import { aoKernel, aoSunState, createPost } from './post.js';
import { lookSettings, LOOK_LEVELS } from './settings.js';

test('the kernel takes every direction once, each at its own radius, neighbours well apart', () => {
  for (const n of [4, 8, 12, 16]) {
    const k = aoKernel(n);
    assert.equal(k.length, n);
    const steps = k.map(([c, s]) => {
      assert.ok(Math.abs(Math.hypot(c, s) - 1) < 1e-12, 'unit direction');
      return Math.round((((Math.atan2(s, c) / (2 * Math.PI)) * n) % n + n) % n);
    });
    assert.deepEqual([...steps].sort((a, b) => a - b), [...Array(n).keys()], `${n} evenly spaced directions`);
    const mean = k.reduce((m, [c, s]) => [m[0] + c / n, m[1] + s / n], [0, 0]);
    assert.ok(Math.hypot(...mean) < 1e-9, 'no side is favoured');
    k.forEach(([, , t], i) => assert.equal(t, i / n));
    if (n >= 8) for (let i = 1; i < n; i++) {
      // consecutive radii point at least a quarter turn apart (no spiral arm that sweeps one side first)
      const turn = Math.acos(Math.max(-1, Math.min(1, k[i][0] * k[i - 1][0] + k[i][1] * k[i - 1][1])));
      assert.ok(turn >= Math.PI / 2 - 1e-9, `${n}: taps ${i - 1} and ${i} turn ${turn}`);
    }
  }
});

// The pass's packing of a distance into two 8-bit channels (AO_DEPTH_CODE in post.js), here in JS.
function packDist(dist, near, far) {
  const e = Math.min(1, Math.max(0, Math.log2(Math.max(dist, near) / near) / Math.log2(far / near))) * 255;
  return [Math.floor(e) / 255, e - Math.floor(e)].map((v) => Math.round(v * 255) / 255); // stored as 8-bit
}
const unpackDist = ([hi, lo], near, far) => near * 2 ** ((hi + lo / 255) * Math.log2(far / near));

test('the AO texels keep their distance to well within the blur and upsample tolerance', () => {
  const near = 0.15, far = 14000;
  let last = 0;
  for (let d = near; d < far; d *= 1.013) {
    const back = unpackDist(packDist(d, near, far), near, far);
    // the depth weights tolerate 3 % + 5 cm; the code is good to 0.01 %
    assert.ok(Math.abs(back - d) / d < 1e-4, `${d} m comes back as ${back} m`);
    assert.ok(back >= last, 'monotonic');
    last = back;
  }
  // the sky texel (1, 1) reads as farther than the far plane
  assert.ok(unpackDist([1, 1], near, far) > far);
});

function scene() {
  const camera = new T.PerspectiveCamera(56, 1.6, 0.15, 14000);
  camera.position.set(-125, 6, 17); camera.lookAt(1, 27, 0); camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const sun = new T.DirectionalLight(new T.Color(3.2, 2.9, 2.6), 1.03);
  sun.position.set(-300, 400, 200); sun.target.position.set(-60, 0, 10);
  sun.castShadow = true;
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.updateMatrices(sun);
  sun.shadow.normalBias = 0.18; sun.shadow.bias = -1e-4;
  sun.shadow.map = { depthTexture: { compareFunction: T.LessEqualCompare } };
  const hemi = new T.HemisphereLight(new T.Color(0.46, 0.58, 0.79), new T.Color(0.26, 0.2, 0.13), 1.49);
  return { camera, sun, hemi };
}

test('the sun state maps the view to the shadow map and the sun into the view', () => {
  const { camera, sun, hemi } = scene();
  const st = aoSunState({ sun, hemi, env: 0.47 }, camera, { direct: 0.25, edge: 0.06, compare: true });
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  assert.ok(Math.abs(st.light[0] - lum(hemi.color) * 1.49 * 1.47) < 1e-9, 'sky light from above, with the reflection');
  assert.ok(Math.abs(st.light[1] - lum(hemi.groundColor) * 1.49 * 1.47) < 1e-9, 'from below');
  assert.ok(Math.abs(st.light[2] - lum(sun.color) * 1.03) < 1e-9, 'sunlight');
  assert.equal(st.light[3], 0.75, 'the share let off is 1 - direct');
  assert.deepEqual(st.shadow, [0.18, -1e-4, 0.06, 1]);
  assert.equal(st.map, sun.shadow.map.depthTexture);
  // a world point and its view-space position land on the same shadow-map coordinates
  for (const w of [new T.Vector3(-60, 0, 10), new T.Vector3(-20, 12, -30), new T.Vector3(-100, 1, 40)]) {
    const view = w.clone().applyMatrix4(camera.matrixWorldInverse);
    const a = view.applyMatrix4(st.matrix), b = w.clone().applyMatrix4(sun.shadow.matrix);
    assert.ok(a.distanceTo(b) < 1e-6, `${a.toArray()} vs ${b.toArray()}`);
  }
  // toward the sun and up, as the camera sees them
  const toSun = sun.position.clone().sub(sun.target.position).normalize().transformDirection(camera.matrixWorldInverse);
  assert.ok(st.toSun.distanceTo(toSun) < 1e-9 && Math.abs(st.toSun.length() - 1) < 1e-9);
  assert.ok(st.up.distanceTo(new T.Vector3(0, 1, 0).transformDirection(camera.matrixWorldInverse)) < 1e-9);
});

test('without a sun, at ao.direct 1, or with a map of the other kind, the pass gets no sun share or no shadow test', () => {
  const { camera, sun, hemi } = scene();
  const reuse = aoSunState({ sun, hemi, env: 0 }, camera, { direct: 0 });
  assert.equal(aoSunState(null, camera).light[2], 0, 'no lights (the floor test): every light dimmed alike');
  assert.equal(aoSunState({ sun, hemi }, camera, { direct: 1 }).light[2], 0);
  assert.equal(aoSunState({ sun: null, hemi }, camera, { direct: 0.25 }).light[2], 0);
  const dark = sun.clone(); dark.intensity = 0;
  assert.equal(aoSunState({ sun: dark, hemi }, camera, { direct: 0.25 }).light[2], 0, 'the sun under the horizon');
  // a comparison map with a plain sampler (or the reverse) would be a GL error: no shadow test, the sun still counts
  for (const opts of [{ compare: false }, { reversed: true }, { shadows: false }]) {
    const st = aoSunState({ sun, hemi }, camera, { direct: 0.25, ...opts });
    assert.equal(st.map, null, JSON.stringify(opts));
    assert.equal(st.shadow[3], 0);
    assert.ok(st.light[2] > 0);
  }
  // the state object is reused frame to frame (no garbage) and cleared each time
  const again = aoSunState(null, camera, {}, reuse);
  assert.equal(again, reuse);
  assert.deepEqual([...again.light, ...again.shadow], [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(again.map, null);
});

/** The passes' shaders as the post makes them, through a stub renderer. */
function passes(level, shadowType = T.PCFShadowMap) {
  const made = [];
  const renderer = { shadowMap: { type: shadowType, enabled: true }, capabilities: {}, setRenderTarget() {},
    render(sc) { made.push(sc.children[0].material); } };
  const s = lookSettings(level);
  const post = createPost(renderer, () => s);
  post.resize(320, 200);
  const { camera, sun, hemi } = scene();
  post.setLight(sun, hemi, 0.5);
  post.finish(camera, 0.0002);
  post.finish(camera, 0.0002);
  return { made, post, s };
}

test('one AO program per tap count; the blur reads no depth; the composite upsamples from four texels', () => {
  for (const level of ['medium', 'high']) {
    const { made, s } = passes(level);
    // AO, blur, blur, composite, twice over: the same three materials both frames
    assert.equal(made.length, 8);
    assert.equal(new Set(made).size, 3);
    const [ao, blur, , composite] = made;
    assert.equal(ao.defines.AO_SAMPLES, s.ao.samples);
    assert.equal(ao.defines.AO_SUN_COMPARE, 1, 'PCF: the sun map is a comparison texture');
    assert.match(ao.fragmentShader, /for \(int i = 0; i < AO_SAMPLES; i\+\+\)/, 'a constant loop bound');
    assert.equal((ao.fragmentShader.match(/vec3\(-?\d\.\d{6}, -?\d\.\d{6}, \d\.\d{6}\)/g) ?? []).length, s.ao.samples);
    assert.ok(!/tDepth/.test(blur.fragmentShader), 'the blur weighs by the depth packed in the AO texels');
    assert.equal((composite.fragmentShader.match(/texture2D\(tAo,/g) ?? []).length, 4, 'four texels, no more');
    for (const m of made) assert.ok(!/\b(discard|dFdx|dFdy|fwidth)\b/.test(m.fragmentShader), 'no discard or derivatives');
    assert.equal(ao.uniforms.uLight.value.w, 1 - s.ao.direct);
    assert.ok(ao.uniforms.uLight.value.z > 0, 'the sun counts');
    assert.ok(ao.uniforms.tSun.value?.compareFunction, 'the sun\'s comparison map is bound');
    assert.equal(ao.uniforms.uSunShadow.value.w, 1);
    assert.equal(composite.uniforms.uBounce.value, s.ao.bounce);
    assert.deepEqual(composite.uniforms.uAoSize.value.toArray(), [160, 100, 1 / 160, 1 / 100]);
  }
  const basic = passes('high', T.BasicShadowMap).made[0];
  assert.equal(basic.defines.AO_SUN_COMPARE, 0, 'a manual depth map is read with a plain sampler');
  assert.match(basic.fragmentShader, /uniform sampler2D tSun;/);
  assert.equal(basic.uniforms.tSun.value, null, 'and never given a comparison map');
  assert.equal(basic.uniforms.uSunShadow.value.w, 0);
});

let glslang = false;
try { execFileSync('glslangValidator', ['--version'], { stdio: 'ignore' }); glslang = true; } catch { /* not installed */ }

test('every pass compiles as GLSL ES 3.00 (three\'s WebGL 2 prefix)', { skip: !glslang && 'glslangValidator is not installed' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'look-post-'));
  try {
    const all = [...passes('medium').made, ...passes('high').made, ...passes('high', T.BasicShadowMap).made];
    for (const [i, m] of [...new Set(all)].entries()) {
      const head = ['#version 300 es', '#define varying in', 'layout(location = 0) out highp vec4 pc_fragColor;', '#define gl_FragColor pc_fragColor',
        '#define texture2D texture', 'precision highp float;', 'precision highp int;', 'precision highp sampler2D;', 'precision highp sampler2DShadow;',
        ...Object.entries(m.defines).map(([k, v]) => `#define ${k} ${v}`)];
      const file = join(dir, `pass${i}.frag`);
      writeFileSync(file, head.join('\n') + '\n' + m.fragmentShader);
      try { execFileSync('glslangValidator', [file], { stdio: 'pipe' }); }
      catch (e) { assert.fail(`${JSON.stringify(m.defines)}: ${e.stdout}`); }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('AO settings: sky occlusion on every level with post, Medium only lowers the taps', () => {
  for (const id of LOOK_LEVELS) {
    const { ao } = lookSettings(id);
    assert.ok(ao.direct >= 0 && ao.direct <= 1, `${id}: direct`);
    assert.ok(ao.bounce >= 0 && ao.bounce <= 1, `${id}: bounce`);
  }
  const medium = lookSettings('medium').ao, high = lookSettings('high').ao;
  assert.deepEqual({ ...medium, samples: 0 }, { ...high, samples: 0 });
  assert.ok(medium.samples < high.samples);
  assert.ok(high.direct < 1, 'the sun\'s share of a sunlit face is let off on High and Medium');
});
