import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { SHRUB_KINDS } from './shrub-kit.js';
import { SHRUB_BEND, SHRUB_LEAF_LOOK, SHRUB_TINT, SHRUB_TINT_GLSL, SHRUB_TINT_PARS, bendShrub, dressShrubMaterial, shrubHash, shrubTint } from './shrub-look.js';

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** Run a material's hook on three's own standard shader, as the renderer would. */
function compiled(material) {
  const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('every shrub kind has a crown bend; only the hedge bends across its row', () => {
  for (const kind of SHRUB_KINDS) {
    const o = SHRUB_BEND[kind];
    assert.ok(o, kind);
    assert.ok(o.amount > 0 && o.amount <= 0.8 && o.occlusion >= 0 && o.occlusion <= 0.15 && o.underside <= 0.15, kind);
  }
  assert.deepEqual(Object.keys(SHRUB_BEND).filter((k) => SHRUB_BEND[k].row), ['hedge-boxwood-1m']);
  // denser than a tree crown: less light through, the same small share of sky sheen
  assert.ok(SHRUB_LEAF_LOOK.through < 1 && SHRUB_LEAF_LOOK.specular <= 0.25 && SHRUB_LEAF_LOOK.volume);
});

test('the per-plant colour adds no uniform, attribute, varying, texture or derivative and needs instancing and vertex colour', () => {
  const src = SHRUB_TINT_PARS + SHRUB_TINT_GLSL;
  assert.doesNotMatch(src, /\b(uniform|attribute|varying|in|out)\s+(float|vec|mat|sampler)/);
  assert.doesNotMatch(src, /texture|dFd|fwidth|discard|\bsin\(|\bpow\(|sqrt|normalize|\/\s*[a-z]/i);
  assert.match(SHRUB_TINT_GLSL, /#if defined\( USE_INSTANCING \) && \( defined\( USE_COLOR \) \|\| defined\( USE_COLOR_ALPHA \) \)/);
  assert.match(SHRUB_TINT_GLSL, /instanceMatrix\[3\]\.xz/);
  assert.match(SHRUB_TINT_GLSL, /vColor\.rgb \*=/);
});

test('dressing a shrub material patches three\'s standard shader once, with a stable cache key', () => {
  const m = new T.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.45, side: T.DoubleSide });
  dressShrubMaterial(m);
  const key = m.customProgramCacheKey();
  assert.match(key, /^shrub-tint-v1\|leaf-look-v2:Physical:0\.600:0\.450:/);
  assert.equal(m.alphaToCoverage, true);
  dressShrubMaterial(m);
  assert.equal(m.customProgramCacheKey(), key, 'a second dressing (the shared leaf material) changes nothing');
  const s = compiled(m);
  const count = (text, part) => text.split(part).length - 1;
  assert.equal(count(s.vertexShader, 'float shrubHash(vec2 p)'), 1);
  assert.equal(count(s.vertexShader, 'vColor.rgb *= mix('), 1);
  assert.ok(s.vertexShader.indexOf('#include <color_vertex>') < s.vertexShader.indexOf('vColor.rgb *= mix('), 'after the vertex colour is set');
  assert.equal(count(s.fragmentShader, 'void fcLeafLookDirect('), 1, 'the leaf light is added once');
  assert.equal(count(s.fragmentShader, 'reflectedLight.indirectSpecular *= 0.220'), 1);
  assert.deepEqual(Object.keys(s.uniforms), [], 'no uniforms of its own');
});

test('the JS tint matches the GLSL hash and stays near neutral on average', () => {
  // hash12 (Dave Hoskins), evaluated by hand for one point
  const x = -4011.1, z = -1170.3, fx = 0.1031 * x - Math.floor(0.1031 * x), fz = 0.1031 * z - Math.floor(0.1031 * z);
  const d = fx * (fz + 33.33) + fz * (fx + 33.33) + fx * (fx + 33.33), h = ((fx + d + fz + d) * (fx + d)) % 1;
  assert.ok(Math.abs(shrubHash(x, z) - h) < 1e-9);
  let sum = 0, n = 0, lo = Infinity, hi = -Infinity, warm = 0;
  for (let x = -4800; x < -3500; x += 3.7) for (let z = -1220; z < -1040; z += 2.9) {
    const t = shrubTint(x, z), l = luma(t);
    sum += l; n++; lo = Math.min(lo, l); hi = Math.max(hi, l);
    if (t[2] / t[1] < 0.9) warm++;
  }
  const mean = sum / n;
  assert.ok(mean > 0.95 && mean < 1.01, `mean luminance ${mean}`);
  assert.ok(lo > 0.85 && hi < 1.12, `range ${lo}..${hi}`);
  assert.ok(warm / n > 0.15 && warm / n < 0.85, `yellower beds ${warm / n}`);
});

test('a hedge row keeps one hue: modules 1 m apart differ far less than beds 30 m apart', () => {
  const hue = (t) => t[2] / t[1];
  let near = 0, far = 0, n = 0;
  for (let i = 0; i < 400; i++) {
    const x = -4700 + i * 3.1, z = -1160 + (i % 7) * 4.3;
    near += Math.abs(hue(shrubTint(x, z)) - hue(shrubTint(x + 1, z)));
    far += Math.abs(hue(shrubTint(x, z)) - hue(shrubTint(x + 30, z + 11)));
    n++;
  }
  assert.ok(near / n < 0.03, `neighbours ${near / n}`);
  assert.ok(far / n > 2.5 * (near / n), `beds ${far / n} vs neighbours ${near / n}`);
});

function cards(xs, ys, zs) {
  // a little box of crossed cards with flat, random-facing normals (like the atlas files)
  const pos = [], nor = [], col = [];
  for (const x of xs) for (const y of ys) for (const z of zs) { pos.push(x, y, z); nor.push(0, 0, 1); col.push(0.8, 0.8, 0.8, 1); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
  return g;
}

test('a hedge module shades the same along its row; a shrub turns its top to the sky; bending is done once', () => {
  const hedge = bendShrub(cards([-0.6, 0, 0.6], [0, 0.5, 0.96], [-0.35, 0.35]), 'hedge-boxwood-1m');
  const n = hedge.getAttribute('normal'), p = hedge.getAttribute('position');
  for (let i = 0; i < p.count; i++) for (let k = 0; k < p.count; k++) {
    if (p.getY(i) === p.getY(k) && p.getZ(i) === p.getZ(k)) assert.ok(Math.abs(n.getX(i) - n.getX(k)) < 0.02 && Math.abs(n.getY(i) - n.getY(k)) < 0.02, 'no banding between modules');
  }
  const shrub = cards([-0.8, 0, 0.8], [0, 0.6, 1.3], [-0.8, 0.8]);
  bendShrub(shrub, 'shrub-evergreen');
  const sn = shrub.getAttribute('normal'), sp = shrub.getAttribute('position'), c = shrub.getAttribute('color');
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) > 1.2 && sp.getX(i) === 0) assert.ok(sn.getY(i) > 0.5, 'the top faces up');
  const before = Array.from(c.array);
  bendShrub(shrub, 'shrub-evergreen');
  assert.deepEqual(Array.from(c.array), before, 'idempotent');
  for (let i = 0; i < c.count; i++) assert.ok(c.getX(i) >= 0.8 * 0.75 && c.getW(i) === 1, 'small extra darkening, alpha kept');
});
