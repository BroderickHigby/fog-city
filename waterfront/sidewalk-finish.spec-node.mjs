// Sidewalk and plaza finish: kerb faces unfolded for the concrete shader, joints filtered over the
// pixel footprint (harbor-grade/concrete.js hgGroove, src/render/materials.ts ground paving), and no new
// uniforms, textures or program keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { curbGeometry, unfoldCurbFaces, CURB_HEIGHT, CURB_WIDTH } from './curbs.mjs';
import { createConcreteMaterial } from './harbor-grade/concrete.js';
import { createSharedMaterials } from '../src/render/materials.ts';

function compile(material) {
  const lib = T.ShaderLib.standard;
  const shader = { uniforms: T.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}

// The JS twin of the GLSL hgGroove (kept textually in step by the test below).
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function groove(d, w, fw, spacing) {
  const cover = Math.min(Math.max((w + 0.5 * fw - d) / fw, 0), Math.min(1, 2 * w / fw));
  const fade = smoothstep(0.12, 0.3, fw / spacing);
  return cover * (1 - fade) + (2 * w / spacing) * fade;
}
// The share of the walk a joint family darkens, averaged over one spacing.
function meanCover(w, fw, spacing, n = 20000) {
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * spacing, d = Math.min(x, spacing - x);
    sum += groove(d, w, fw, spacing);
  }
  return sum / n;
}

test('kerb faces unfold: slab.y is minus the depth below the arris on the road face, past the width on the back', () => {
  const at = (x) => ({ x, z: 0, nx: 0, nz: 1, y: 3, outerY: 3.02, width: CURB_WIDTH });
  const segments = [{ a: at(0), b: at(2.5), width: CURB_WIDTH }, { a: at(2.5), b: at(5), width: CURB_WIDTH }];
  const { positions } = curbGeometry(segments);
  const slab = new Float32Array(segments.length * 24);
  let vertex = 0;
  for (const s of segments) for (let end = 0; end < 2; end++) {
    for (let face = 0; face < 6; face++, vertex++) slab[vertex * 2 + 1] = face >= 3 ? s.width : 0;
    unfoldCurbFaces(slab, vertex - 6);
  }
  for (let start = 0; start < vertex; start += 6) {
    const y = (i) => positions[(start + i) * 3 + 1], across = (i) => slab[(start + i) * 2 + 1];
    assert.ok(Math.abs(across(0) + CURB_HEIGHT) < 1e-6 && across(1) === 0 && across(2) === 0);
    assert.ok(Math.abs(across(3) - CURB_WIDTH) < 1e-6 && Math.abs(across(4) - CURB_WIDTH) < 1e-6);
    assert.ok(Math.abs(across(5) - CURB_WIDTH - CURB_HEIGHT) < 1e-6);
    // One metre of slab.y is one metre down the stone face.
    assert.ok(Math.abs((y(1) - y(0)) - (across(1) - across(0))) < 1e-5);
    assert.ok(Math.abs((y(4) - y(5)) - (across(5) - across(4))) < 1e-5);
  }
});

test('a joint is box-filtered: crisp up close, its share of the walk kept at every distance, the mean when a pixel spans many', () => {
  const w = 0.0045, S = 1.83;
  assert.equal(groove(0, w, 0.0005, S), 1);
  assert.equal(groove(0.006, w, 0.0005, S), 0);
  for (const fw of [0.002, 0.01, 0.04, 0.1, 0.2]) {
    const mean = meanCover(w, fw, S);
    assert.ok(Math.abs(mean - 2 * w / S) / (2 * w / S) < 0.05, `footprint ${fw}: mean ${mean}`);
  }
  // A pixel as wide as the spacing sees the average, whatever joint it is nearest.
  for (const d of [0, 0.3, 0.9]) assert.ok(Math.abs(groove(d, w, S, S) - 2 * w / S) < 1e-12);
  // Seen end-on (a 1.3 cm footprint) a cut 15 m down the walk still darkens most of its pixel.
  assert.ok(groove(0, w, 0.013, S) > 0.6);
});

test('the concrete shader carries the filtered joints, kerb face and per-slab scan without new uniforms or keys', () => {
  const material = createConcreteMaterial({ name: 'street-sidewalk-finishes', brick: new T.Texture(), concrete: new T.Texture() });
  const shader = compile(material);
  const fs = shader.fragmentShader;
  assert.ok(fs.includes('float cover = clamp((w + 0.5 * fw - d) / fw, 0.0, min(1.0, 2.0 * w / fw));'));
  assert.ok(fs.includes('return mix(cover, 2.0 * w / spacing, smoothstep(0.12, 0.3, fw / spacing));'));
  assert.match(fs, /float lineA = hgGroove\(dA, wA, fpA, SA\), lineB = hgGroove\(dB, wB, fpB, SB\) \* hasB;/);
  assert.match(fs, /if \(isEdge && slab\.y < 0\.001\)/);
  // The Ferry apron's scan patch changes per pour; the gradient stays continuous (no mip seam).
  assert.match(fs, /textureGrad\(uMarinaConcrete, fUv \+ fOff \* 5\., dFdx\(fUv\), dFdy\(fUv\)\)/);
  assert.doesNotMatch(fs, /discard/);
  assert.deepEqual(Object.keys(shader.uniforms).filter((k) => /^u[A-Z]/.test(k)).sort(),
    ['uHgOrigin', 'uHgWall', 'uHgWet', 'uMarinaConcrete', 'uSidewalkBrick']);
  assert.equal(material.customProgramCacheKey(), 'street-sidewalk-finishes|brick');
  assert.equal(createConcreteMaterial().customProgramCacheKey(), 'harbor-grade-concrete');
});

test('the city ground paving filters its joints from the unstaggered slab coordinate, with the same program key', () => {
  const ground = createSharedMaterials().ground;
  const before = Object.keys(compile(createSharedMaterials().ground).uniforms).length;
  const shader = compile(ground);
  const fs = shader.fragmentShader;
  assert.ok(fs.includes('sa = max( fwidth( fcP / fcSlabSize ), vec2( 0.0001 ) )'));
  assert.doesNotMatch(fs, /fwidth\( slab \)/);
  assert.match(fs, /fcGroove = mix\( clamp\( \( 0\.004 \+ 0\.5 \* fcSlabFoot - se \) \/ fcSlabFoot/);
  assert.match(fs, /float fcPaved =/);
  assert.equal(Object.keys(shader.uniforms).length, before);
  assert.equal(ground.customProgramCacheKey(), 'fc:ground:v2');
});
