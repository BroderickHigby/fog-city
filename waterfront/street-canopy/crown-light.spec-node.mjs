import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { FoliageLayer } from '../../src/render/foliage.ts';
import { streetCrownVariants } from '../../src/render/foliage-crowns.ts';
import { readTreeGlb } from './tree-crowns.js';
import {
  LEAF_CHROMA, CROWN_DENSITY, HERO_DENSITY, CROWN_LIGHT_KEY,
  leafChroma, relativeChroma, crownFrame, crownSunVisibility, crownLeafMaterial, patchCrownShader,
  VERTEX_TINT, VERTEX_CROWN, FRAGMENT_COLOUR, FRAGMENT_SUN,
} from './crown-light.mjs';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
// Mean opaque texel of the shipped atlases (sRGB) and the mean leaf vertex colour of the shipped models.
const BROADLEAF = [51, 84.8, 30.6].map((v) => toLinear(v / 255)).map((v, i) => v * [0.715, 0.753, 0.572][i]);
const CONIFER = [48.6, 61.4, 32.2].map((v) => toLinear(v / 255)).map((v, i) => v * [0.672, 0.718, 0.589][i]);
const FOLIAGE_PATCH = [87, 108, 67].map((v) => toLinear(v / 255)); // ColorChecker "foliage"
// Clear afternoon sun (15:00, day 150): azimuth 244.6, elevation 60.8 degrees.
const AZ = 244.6 * Math.PI / 180, EL = 60.8 * Math.PI / 180;
const SUN = [Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL)];

test('leaf colour: broadleaf crowns land on the foliage patch, luminance kept, conifers barely move', () => {
  assert.ok(relativeChroma(BROADLEAF) > 1, 'the shipped broadleaf albedo is over-saturated');
  const leaf = leafChroma(BROADLEAF);
  assert.ok(Math.abs(luma(leaf) - luma(BROADLEAF)) < 1e-9);
  assert.ok(Math.abs(relativeChroma(leaf) - LEAF_CHROMA) < 1e-6);
  const ratio = (c) => [c[0] / c[1], c[2] / c[1]];
  const [r, b] = ratio(leaf), [pr, pb] = ratio(FOLIAGE_PATCH);
  assert.ok(Math.abs(r - pr) < 0.1 && Math.abs(b - pb) < 0.1, `red and blue against green ${r.toFixed(2)}, ${b.toFixed(2)} vs ${pr.toFixed(2)}, ${pb.toFixed(2)}`);
  assert.ok(leaf[1] > leaf[0] && leaf[0] > leaf[2], 'still green, then red, then blue');
  const conifer = leafChroma(CONIFER);
  assert.ok(relativeChroma(conifer) / relativeChroma(CONIFER) > 0.8);
  for (const grey of [[0, 0, 0], [0.2, 0.2, 0.2], [1e-7, 2e-7, 0]]) for (const v of leafChroma(grey)) assert.ok(Number.isFinite(v) && v >= 0);
  assert.deepEqual(leafChroma([0.2, 0.2, 0.2]).map((v) => +v.toFixed(9)), [0.2, 0.2, 0.2]);
});

test('sun through the crown: sunlit shell bright, core, shade side and underside darker, never NaN', () => {
  // q on the ray from the crown centre toward the sun, k of the way to the crown's edge (negative: away from the sun)
  const rh = 2.75, rv = 1.85, toward = (k) => {
    const d = [SUN[0] / rh, SUN[1] / rv, SUN[2] / rh], n = Math.hypot(...d);
    return d.map((v) => (v / n) * k);
  };
  const shell = crownSunVisibility(toward(0.95), SUN, rh, rv), core = crownSunVisibility([0, 0, 0], SUN, rh, rv);
  const shade = crownSunVisibility(toward(-0.95), SUN, rh, rv), under = crownSunVisibility([0, -0.95, 0], SUN, rh, rv);
  assert.ok(shell > 0.95, 'shell ' + shell);
  assert.ok(core > 0.2 && core < 0.6, 'core ' + core);
  assert.ok(shade < core && under < core, `shade ${shade}, under ${under}, core ${core}`);
  assert.equal(crownSunVisibility([3, 3, 3], SUN, rh, rv), 1, 'outside, away from the crown');
  // Along the light toward the sun, a leaf only gets more light.
  let last = 0;
  for (let k = -1; k <= 1; k += 0.1) { const v = crownSunVisibility(toward(k), SUN, rh, rv); assert.ok(v >= last - 1e-12); last = v; }
  // A small crown (the young form) lets more light through than a big one.
  assert.ok(crownSunVisibility([0, 0, 0], SUN, 1.5, 1.9) > core);
  for (const light of [[0, 1, 0], [1, 0, 0], [0, -1, 0], SUN]) for (const q of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [50, -50, 50], [0.3, -0.2, 0.9]])
    for (const [h, v, d] of [[2.75, 1.85, CROWN_DENSITY], [0.01, 0.01, CROWN_DENSITY], [3, 2, 0], [3, 2, 40]]) {
      const value = crownSunVisibility(q, light, h, v, d);
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, `${q} ${light} ${h} ${v} ${d}: ${value}`);
    }
});

test('the shipped tree levels keep their sunlit shell and shade their core and underside', () => {
  for (const name of ['broadleaf-round', 'broadleaf-young_lod1', 'broadleaf-upright_lod1', 'magnolia_lod2', 'conifer-cypress_lod1']) {
    const buffer = fs.readFileSync(new URL(`../../public/models/vegetation/${name}.glb`, import.meta.url));
    const leaves = readTreeGlb(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)).leaves;
    const { centre, radii } = crownFrame(leaves);
    const rh = (radii.x + radii.z) / 2, p = leaves.getAttribute('position');
    const bands = { shell: [0, 0], core: [0, 0], under: [0, 0] };
    for (let i = 0; i < p.count; i++) {
      const q = [(p.getX(i) - centre.x) / rh, (p.getY(i) - centre.y) / radii.y, (p.getZ(i) - centre.z) / rh];
      const r = Math.hypot(...q), mu = (q[0] * SUN[0] + q[1] * SUN[1] + q[2] * SUN[2]) / Math.max(r, 1e-6);
      const band = q[1] < -0.5 ? 'under' : r > 0.8 && mu > 0.3 ? 'shell' : r < 0.5 ? 'core' : null;
      if (!band) continue;
      bands[band][0] += crownSunVisibility(q, SUN, rh, radii.y); bands[band][1]++;
    }
    const mean = Object.fromEntries(Object.entries(bands).map(([k, [s, n]]) => [k, n ? s / n : NaN]));
    assert.ok(mean.shell > 0.85, `${name} shell ${mean.shell}`);
    assert.ok(mean.core < 0.75 && mean.core > 0.2, `${name} core ${mean.core}`);
    assert.ok(mean.under < 0.5, `${name} underside ${mean.under}`);
  }
});

const standardShader = () => ({
  vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
});

test('shader edits: anchored, balanced, no discard, derivative or loop added', () => {
  const shader = standardShader();
  assert.equal(patchCrownShader(shader), true);
  for (const part of [VERTEX_TINT, VERTEX_CROWN, FRAGMENT_COLOUR, FRAGMENT_SUN]) {
    assert.equal((part.match(/\{/g) ?? []).length, (part.match(/\}/g) ?? []).length);
    assert.equal((part.match(/#if/g) ?? []).length, (part.match(/#endif/g) ?? []).length);
    assert.doesNotMatch(part, /discard|dFd[xy]|fwidth|for\s*\(|while\s*\(|texture|pow\(/);
  }
  // order: the tint after color_vertex, the crown after project_vertex, the sun after lights_pars_begin
  const vs = shader.vertexShader, fs = shader.fragmentShader;
  assert.ok(vs.indexOf('vFcTint = instanceColor.rgb') > vs.indexOf('#include <color_vertex>'));
  assert.ok(vs.indexOf('vFcCrownQ =') > vs.indexOf('#include <project_vertex>'));
  assert.ok(fs.indexOf('#define getDirectionalLightInfo fcCrownDirectionalLightInfo') > fs.indexOf('#include <lights_pars_begin>'));
  assert.ok(fs.indexOf('#include <lights_pars_begin>') < fs.indexOf('void main'));
  assert.ok(fs.indexOf('* vFcTint') > fs.indexOf('#include <color_fragment>'));
  // three's directional light loop still calls the function the macro renames
  assert.match(THREE.ShaderChunk.lights_fragment_begin, /getDirectionalLightInfo\( directionalLight, directLight \)/);
  assert.match(THREE.ShaderChunk.lights_pars_begin, /void getDirectionalLightInfo\( const in DirectionalLight directionalLight, out IncidentLight light \)/);
  // a shader without the anchors is left alone
  const bare = { vertexShader: 'void main() {}', fragmentShader: 'void main() {}', uniforms: {} };
  assert.equal(patchCrownShader(bare), false);
  assert.equal(bare.vertexShader, 'void main() {}');
});

function crownLayer(withLight = true) {
  const layer = new FoliageLayer(false);
  const variants = streetCrownVariants();
  const built = new Map();
  for (const species of [0, 1]) layer.setCrowns(species, { variants: species ? variants.slice(0, 2) : variants, castShadow: true, ...(withLight ? { leafMaterial: crownLeafMaterial } : {}) });
  layer.group.traverse((o) => { if (o.isInstancedMesh && /:leaves$/.test(o.name)) built.set(o.name, o); });
  return { layer, leaves: [...built.values()] };
}

test('street crowns: one leaf program for every species and level, its own crown per level', () => {
  const { layer, leaves } = crownLayer(true);
  assert.ok(leaves.length >= 12);
  const keys = new Set(), frames = new Set();
  for (const mesh of leaves) {
    const material = mesh.material;
    assert.ok(material.userData.fcCrownLight, mesh.name);
    assert.equal(material.userData.fcGpuKind, 'foliage-leaf');
    assert.equal(material.forceSinglePass, true);
    keys.add(material.customProgramCacheKey());
    const shader = standardShader();
    material.onBeforeCompile(shader, null);
    assert.ok(shader.uniforms.fcCrownCentre.value.equals(material.userData.fcCrownLight.centre));
    assert.equal(shader.uniforms.fcCrownSize.value.w, material.userData.fcCrownLight.level === 2 ? HERO_DENSITY : CROWN_DENSITY);
    assert.match(shader.fragmentShader, /fcLeafDirect/, 'the street-leaf light (FC_LEAF_LIGHT) stays');
    assert.match(shader.fragmentShader, /fcCrownDirectionalLightInfo/);
    frames.add(material.userData.fcCrownLight.size.toArray().join() + material.userData.fcCrownLight.centre.toArray().join());
    // the depth material for shadows is untouched
    assert.doesNotMatch(String(mesh.customDepthMaterial.customProgramCacheKey()), new RegExp(CROWN_LIGHT_KEY));
  }
  assert.equal(keys.size, 1, 'one program: ' + [...keys].join(' / '));
  assert.ok([...keys][0].endsWith('|' + CROWN_LIGHT_KEY));
  assert.ok(frames.size > 4, 'each level has its own crown');
  // without the crown light the layer had one leaf program too: the count is unchanged
  const plain = crownLayer(false);
  assert.equal(new Set(plain.leaves.map((m) => m.material.customProgramCacheKey())).size, 1);
  assert.ok(plain.leaves.every((m) => m.material === plain.leaves.find((n) => n.name.split(/[.:]/)[2] === m.name.split(/[.:]/)[2]).material), 'one leaf material per species');
  // replacing a species' crowns disposes the per-level materials it made
  let disposed = 0;
  for (const mesh of leaves.filter((m) => /^sf:foliage:1[.:]/.test(m.name))) mesh.material.addEventListener('dispose', () => disposed++);
  layer.setCrowns(1, { variants: streetCrownVariants().slice(0, 1), castShadow: true, leafMaterial: crownLeafMaterial });
  assert.ok(disposed >= 4, 'disposed ' + disposed);
  layer.dispose(); plain.layer.dispose();
});
