import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import {
  PAINT_FINISH, THREE_MIN_ROUGHNESS, finishPaint,
  ARCH_CACHE_KEY, ARCH_MATERIALS, archSky, shadeWheelArch, wheelArchMaterials,
} from './cab-finish.js';

// The livery's roughness channel on the painted panels (ext_orm green, sampled from cab-cross-open-web.glb).
const LIVERY_ROUGHNESS = 0.78;

/** three's roughness-to-mip mapping for a 128 px PMREM cube (cube_uv_reflection_fragment, below r6 = 0.21). */
const reflectionMip = (roughness) => Math.min(7, -2 * Math.log2(1.16 * roughness));

test('the paint is a rough base coat under a polished lacquer', () => {
  // The lacquer samples the sharpest mip of the 128 px reflection (7), even with a curvature term.
  const coat = Math.max(PAINT_FINISH.clearcoatRoughness, THREE_MIN_ROUGHNESS) + 0.01;
  assert.equal(reflectionMip(coat), 7);
  // The old lacquer (0.12) sampled a blurred mip, more than one level down.
  assert.ok(reflectionMip(0.12 + 0.01) < 6);
  // The base coat is a broad glow under it, as automotive base coats are (0.3 to 0.5).
  const base = PAINT_FINISH.roughness * LIVERY_ROUGHNESS;
  assert.ok(base >= 0.3 && base <= 0.5, `base coat roughness ${base}`);
  assert.ok(base > 4 * PAINT_FINISH.clearcoatRoughness, 'two distinct lobes');
  assert.equal(PAINT_FINISH.clearcoat, 1);
  assert.equal(PAINT_FINISH.metalness, 0.16, 'the stock gold keeps its warm specular');
});

test('finishing the paint changes values only, never the program', () => {
  const material = new T.MeshPhysicalMaterial({ name: 'paint', clearcoat: 0.87, clearcoatRoughness: 0.12, metalness: 0.5 });
  const flags = (m) => [m.clearcoat > 0, m.iridescence > 0, m.transmission > 0, m.sheen > 0, m.type, m.onBeforeCompile, m.version];
  const before = flags(material);
  finishPaint(material);
  assert.deepEqual(flags(material), before);
  assert.equal(material.clearcoatRoughness, PAINT_FINISH.clearcoatRoughness);
  assert.equal(material.roughness, PAINT_FINISH.roughness);
  assert.equal(material.metalness, PAINT_FINISH.metalness);
  assert.equal(material.clearcoat, 1);
});

function compiled(material) {
  const lib = T.ShaderLib.standard;
  const shader = { uniforms: T.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  const uniforms = Object.keys(shader.uniforms);
  material.onBeforeCompile(shader, null);
  return { shader, newUniforms: Object.keys(shader.uniforms).filter((k) => !uniforms.includes(k)) };
}

test('the arch shade patches the standard program in place with no uniform', () => {
  const material = new T.MeshStandardMaterial({ name: 'tyre' });
  let chained = 0;
  material.onBeforeCompile = () => { chained++; };
  shadeWheelArch(material);
  shadeWheelArch(material); // idempotent: one patch
  const { shader, newUniforms } = compiled(material);
  assert.equal(chained, 1, 'an earlier hook still runs, once');
  assert.deepEqual(newUniforms, []);
  assert.equal(material.customProgramCacheKey(), ARCH_CACHE_KEY);
  // one shared program for the tyre and the rim
  assert.equal(shadeWheelArch(new T.MeshStandardMaterial({ name: 'rim' })).customProgramCacheKey(), ARCH_CACHE_KEY);
  const vs = shader.vertexShader, fs = shader.fragmentShader;
  assert.equal(vs.match(/varying vec3 vFcArch;/g)?.length, 1);
  assert.equal(fs.match(/varying vec3 vFcArch;/g)?.length, 1);
  assert.match(vs, /#include <begin_vertex>\n\{/);
  assert.ok(vs.indexOf('#include <beginnormal_vertex>') < vs.indexOf('vFcArch ='), 'objectNormal exists where it is read');
  assert.match(fs, /#include <aomap_fragment>\n\{/);
  assert.ok(fs.indexOf('#include <lights_fragment_end>') < fs.indexOf('fcSky'), 'after the light is gathered');
  assert.ok(fs.indexOf('fcSky') < fs.indexOf('vec3 totalDiffuse'), 'before it is summed');
});

test('the arch shade is safe GLSL for WebKit (no discard, loops, pow or bare normalize; guarded division)', () => {
  const material = shadeWheelArch(new T.MeshStandardMaterial({ name: 'rim' }));
  const { shader } = compiled(material);
  // the patched block: from the include it follows to its closing brace, without comments
  const ours = (src, include) => {
    const from = src.indexOf(include + '\n{');
    return src.slice(from, src.indexOf('\n}', from) + 2).replace(/\/\/.*$/gm, '');
  };
  const blocks = [ours(shader.vertexShader, '#include <begin_vertex>'), ours(shader.fragmentShader, '#include <aomap_fragment>')];
  assert.ok(blocks.every((b) => b.includes('vFcArch')));
  for (const src of blocks) {
    assert.doesNotMatch(src, /discard|for\s*\(|while|pow\(|normalize\(|dFd|fwidth/);
    for (const [, divisor] of src.matchAll(/\/\s*([^\s;)]+)/g)) assert.match(divisor, /^max\(/, `division by ${divisor}`);
  }
  // every smoothstep has rising constant edges (undefined otherwise)
  for (const [, a, b] of shader.fragmentShader.matchAll(/smoothstep\((-?[\d.]+), (-?[\d.]+), vFcArch/g)) assert.ok(+a < +b);
});

test('the sky falls off from the contact patch to the crown, less on the outer face', () => {
  const tread = (up) => archSky(up, 0, 0.34);
  assert.equal(tread(-1), 1, 'open below the hub');
  assert.ok(tread(0) < 0.75 && tread(0) > 0.5, `tread at hub height ${tread(0)}`);
  assert.ok(tread(1) <= 0.25 && tread(1) >= 0.15, `crown ${tread(1)}`);
  for (let up = -1; up < 1; up += 0.05) assert.ok(tread(up + 0.05) <= tread(up) + 1e-12);
  const face = (up, r) => archSky(up, 1, r);
  assert.ok(face(1, 0.3) > tread(1) + 0.3, 'the fender lip takes less than the arch');
  assert.ok(face(1, 0.05) > face(1, 0.3), 'the hub is further from the lip than the rim edge');
  assert.equal(face(-1, 0.3), 1);
  for (const up of [-1, 0, 1]) for (const side of [0, 0.5, 1]) for (const r of [0, 0.2, 0.34]) {
    const v = archSky(up, side, r);
    assert.ok(v >= 0.15 && v <= 1, `${up} ${side} ${r}: ${v}`);
  }
});

test('only tyre and rim materials that live inside the wheels are shaded', () => {
  const tyre = new T.MeshStandardMaterial({ name: 'tyre' }), rim = new T.MeshStandardMaterial({ name: 'rim' });
  const rubber = new T.MeshStandardMaterial({ name: 'rubber' }), bodyRim = new T.MeshStandardMaterial({ name: 'rim' });
  const model = new T.Group(), body = new T.Group();
  body.name = 'body';
  body.add(new T.Mesh(undefined, rubber), new T.Mesh(undefined, bodyRim));
  model.add(body);
  for (const name of ['wheel_FL', 'wheel_RR']) {
    const wheel = new T.Group();
    wheel.name = name;
    wheel.add(new T.Mesh(undefined, tyre), new T.Mesh(undefined, rim), new T.Mesh(undefined, rubber), new T.Mesh(undefined, bodyRim));
    model.add(wheel);
  }
  assert.deepEqual(wheelArchMaterials(model), [tyre, rim]);
  assert.deepEqual(ARCH_MATERIALS, ['tyre', 'rim']);
});

test('the player cab wheels: tyre and rim are wheel-only, origin at the hub, spinning about +X', () => {
  const buf = fs.readFileSync(new URL('./assets/cab/cab-cross-open-web.glb', import.meta.url));
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const users = new Map();
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    for (const p of json.meshes[node.mesh].primitives) {
      const name = json.materials[p.material].name;
      if (ARCH_MATERIALS.includes(name)) users.set(name, [...(users.get(name) ?? []), node]);
    }
  }
  assert.deepEqual([...users.keys()].sort(), ['rim', 'tyre']);
  for (const nodes of users.values()) for (const node of nodes) {
    assert.match(node.name, /^wheel_/);
    assert.deepEqual(node.extras.spinAxis, [1, 0, 0]);
    assert.equal(node.rotation, undefined);
    assert.equal(node.scale, undefined);
    for (const p of json.meshes[node.mesh].primitives) {
      const { min, max } = json.accessors[p.attributes.POSITION];
      for (const axis of [1, 2]) assert.ok(Math.abs(min[axis] + max[axis]) < 0.01, 'centred on the hub');
    }
  }
});

test('vehicle.js finishes the paint and shades the arches', () => {
  const src = fs.readFileSync(new URL('./vehicle.js', import.meta.url), 'utf8');
  assert.match(src, /finishPaint\(material\)/);
  assert.match(src, /for \(const material of wheelArchMaterials\(model\)\) shadeWheelArch\(material\)/);
  // before the wheels move to their pivots under the body (wheel_* stays their parent either way)
  assert.ok(src.indexOf('wheelArchMaterials(model)') < src.indexOf("model.getObjectByName('wheel_' + name)"));
  assert.doesNotMatch(src, /clearcoatRoughness = 0\.12/);
});
