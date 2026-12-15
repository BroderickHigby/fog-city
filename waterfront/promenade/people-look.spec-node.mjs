// node --test waterfront/promenade/people-look.spec-node.mjs
// The instanced walkers' material response (people-look.mjs) and their baked occlusion (vat-ao.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, ShaderLib, UniformsUtils } from 'three';
import { createHumanoidVat } from '../../assets/blender/runtime/humanoid-vat-three.ts';
import { ALBEDO_SHOULDER, AO_FLOOR, PEOPLE_LOOK_KEY, SLOT_ROUGHNESS, addPersonAo, applyPeopleLook, decodeAo, multiBounce, peopleLookGlsl, shoulderAlbedo } from './people-look.mjs';
import { AO_MESHES, HIDDEN_AO, bakeAo, blendShape, meshDigest, morphDeltas, readMesh } from './vat-ao.mjs';
import vatAo from './vat-ao.json' with { type: 'json' };

const model = (file) => readFileSync(new URL('../../public/models/' + file, import.meta.url));
const meta = JSON.parse(model('humanoid-vat.json'));
const glb = new Uint8Array(model('humanoid-crowd.glb'));
const lin = (hex) => [16, 8, 0].map(s => { const c = ((parseInt(hex.slice(1), 16) >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('albedo: the palest skin and the whitest clothes come into the measured range, the rest stays', () => {
  const skins = meta.palette.skinTones.map(lin);
  const after = skins.map(c => luma(shoulderAlbedo(c, ALBEDO_SHOULDER.skin)));
  assert.ok(luma(skins[0]) > 0.65 && after[0] <= 0.46, 'the palest tone was paper-white');
  for (const [i, c] of skins.entries()) {
    assert.ok(after[i] <= luma(c) + 1e-9);
    if (luma(c) <= ALBEDO_SHOULDER.skin.knee) assert.deepEqual(shoulderAlbedo(c, ALBEDO_SHOULDER.skin), c);
    if (i) assert.ok(after[i] < after[i - 1], 'the tones keep their order');
  }
  const cloth = Object.values(meta.palette.outfits).flatMap(o => Object.values(o)).map(lin);
  for (const c of cloth) {
    const out = shoulderAlbedo(c, ALBEDO_SHOULDER.cloth), l = luma(c), l2 = luma(out);
    assert.ok(l2 < ALBEDO_SHOULDER.cloth.top && l2 <= l + 1e-9);
    if (l > 0.01) for (let k = 0; k < 3; k++) assert.ok(Math.abs(out[k] / l2 - c[k] / l) < 1e-9, 'hue and saturation stay');
  }
  // White sneakers (0.87) and a white shirt (0.81) land where white cotton is (0.6 to 0.7).
  for (const hex of ['#ece6da', '#ebe8e1']) {
    const l = luma(shoulderAlbedo(lin(hex), ALBEDO_SHOULDER.cloth));
    assert.ok(l > 0.6 && l < 0.7, hex + ' ' + l);
  }
  // A mid grey and every dark colour are untouched.
  assert.deepEqual(shoulderAlbedo([0.2, 0.2, 0.2], ALBEDO_SHOULDER.cloth), [0.2, 0.2, 0.2]);
});

test('multi-bounce occlusion lifts light colours more than dark ones and never darkens open sky', () => {
  for (const albedo of [0.03, 0.2, 0.6]) {
    assert.equal(multiBounce(1, albedo), 1);
    for (let ao = 0; ao <= 1; ao += 0.1) assert.ok(multiBounce(ao, albedo) >= ao - 1e-12);
  }
  assert.ok(multiBounce(0.4, 0.6) > multiBounce(0.4, 0.03));
});

test('the baked occlusion belongs to the shipped meshes and reads as a standing body', () => {
  assert.deepEqual(Object.keys(vatAo.meshes), AO_MESHES);
  for (const name of AO_MESHES) {
    const mesh = readMesh(glb, name), n = mesh.position.length / 3;
    assert.equal(vatAo.meshes[name].digest, meshDigest(mesh), name + ' changed: run node waterfront/promenade/vat-ao.mjs');
    const ao = decodeAo(vatAo, name, n);
    assert.equal(ao.length, n);
    const mean = (pick) => { let s = 0, c = 0; for (let i = 0; i < n; i++) if (pick(i)) { s += ao[i]; c++; } assert.ok(c > 3, name); return s / c; };
    const P = (i, k) => mesh.position[i * 3 + k], N = (i, k) => mesh.normal[i * 3 + k];
    const thigh = (i) => P(i, 1) > 0.5 && P(i, 1) < 0.85;
    const inner = mean(i => thigh(i) && N(i, 0) * Math.sign(P(i, 0)) < -0.5), outer = mean(i => thigh(i) && N(i, 0) * Math.sign(P(i, 0)) > 0.5);
    assert.ok(inner < outer - 0.15, `${name}: inner thighs ${inner.toFixed(2)} vs outer ${outer.toFixed(2)}`);
    const front = mean(i => P(i, 1) > 1.0 && P(i, 1) < 1.35 && Math.abs(P(i, 0)) < 0.12 && N(i, 2) < -0.7);
    assert.ok(front > 0.85, `${name}: the chest faces open air (${front.toFixed(2)})`);
  }
  assert.equal(decodeAo(vatAo, 'adult_lod0', 12), null);
  assert.equal(decodeAo(vatAo, 'child_lod0', 1670), null);
});

test('garment shells that sit inside the body until a variant pushes them out are baked as worn', () => {
  const mesh = readMesh(glb, 'adult_lod0'), n = mesh.position.length / 3, ao = decodeAo(vatAo, 'adult_lod0', n), slots = mesh.slot;
  const outer = meta.slots.indexOf('outer'), vest = [];
  for (let i = 0; i < n; i++) if (Math.round(slots[i]) === outer) vest.push(ao[i]);
  assert.ok(vest.length > 50 && vest.reduce((a, b) => a + b) / vest.length > 0.6, 'the vest is not black');
  // The stored values match the bake for a sample of vertices (LOD 1 is quick to trace).
  const lod1 = readMesh(glb, 'adult_lod1'), stored = decodeAo(vatAo, 'adult_lod1', lod1.position.length / 3);
  const sample = [0, 37, 101, 250, 433, 578];
  const fresh = bakeAo(lod1, undefined, undefined, sample);
  let compared = 0;
  for (const i of sample) {
    // (a vertex hidden at rest takes its value from the variants instead)
    if (fresh[i] < HIDDEN_AO) { assert.ok(stored[i] >= fresh[i] - 1 / 255); continue; }
    assert.ok(Math.abs(fresh[i] - stored[i]) <= 1 / 255 + 1e-6, `vertex ${i}`);
    compared++;
  }
  assert.ok(compared >= 4);
  // A shape key moves the vest outward (the bake's variant pass reads the right rows).
  const lod = meta.models.adult.lods['0'], bin = new Uint8Array(model(lod.file));
  const deltas = meta.morphs.map((_, k) => morphDeltas({ ...lod, vertexCount: n }, bin, k));
  const worn = blendShape(mesh, deltas, meta.morphs.map(k => (k === 'vest' ? 1 : 0)));
  let moved = 0;
  for (let i = 0; i < n; i++) if (Math.round(slots[i]) === outer) moved += Math.hypot(worn.position[i * 3] - mesh.position[i * 3], worn.position[i * 3 + 2] - mesh.position[i * 3 + 2]);
  assert.ok(moved > 0.5);
});

test('addPersonAo: the baked values, or open sky everywhere when the table does not fit', () => {
  const geometry = (n) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3)); return g; };
  const lod1 = readMesh(glb, 'adult_lod1'), n = lod1.position.length / 3;
  const good = geometry(n), values = addPersonAo(good, vatAo, 'adult_lod1');
  assert.equal(good.getAttribute('fcPersonAo').count, n);
  assert.deepEqual([...values], [...decodeAo(vatAo, 'adult_lod1', n)]);
  const odd = geometry(n + 1);
  addPersonAo(odd, vatAo, 'adult_lod1');
  assert.ok([...odd.getAttribute('fcPersonAo').array].every(v => v === 1));
  addPersonAo(odd, null, 'adult_lod1');
  assert.ok([...odd.getAttribute('fcPersonAo').array].every(v => v === 1));
});

function compile(material) {
  const shader = { vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader, uniforms: UniformsUtils.clone(ShaderLib.physical.uniforms) };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('the look rides in the VAT program: one stable key for both LODs, no new uniforms or samplers', () => {
  const vats = ['0', '1'].map(lod => { const b = model(meta.models.adult.lods[lod].file); return createHumanoidVat(meta, 'adult', lod, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });
  const plain = compile(vats[0].material);
  for (const v of vats) applyPeopleLook(v.material, meta.slots);
  const [a, b] = vats.map(v => compile(v.material));
  assert.equal(vats[0].material.customProgramCacheKey(), PEOPLE_LOOK_KEY);
  assert.equal(vats[1].material.customProgramCacheKey(), PEOPLE_LOOK_KEY);
  assert.equal(a.fragmentShader, b.fragmentShader);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.deepEqual(Object.keys(a.uniforms).sort(), Object.keys(plain.uniforms).sort());
  assert.ok(!/uniform\s/.test(peopleLookGlsl(meta.slots).fragmentHeader + peopleLookGlsl(meta.slots).vertexHeader));
  // The VAT's own code is all still there, and ours comes after what it reads.
  for (const piece of [plain.fragmentShader.match(/int vatSlot = [^\n]+/)[0], 'roughnessFactor = mix(roughnessFactor, 0.32, vVatWet);', 'vec3 transformed = vatPosition;'])
    assert.ok((a.fragmentShader + a.vertexShader).includes(piece), piece);
  const at = (s) => a.fragmentShader.indexOf(s);
  assert.ok(at('varying float vVatSlot;') < at('int fcPersonSlot()'));
  assert.ok(at('diffuseColor.rgb *= 1.0 - 0.45 * vVatWet') < at('fcPersonAlbedo(diffuseColor.rgb'));
  assert.ok(at('roughnessFactor = fcSlotRoughness') < at('roughnessFactor = mix(roughnessFactor, 0.32, vVatWet);'), 'wet gloss still wins');
  assert.ok(at('#include <aomap_fragment>') < at('reflectedLight.indirectDiffuse *= max(vec3(fcAo)'));
  assert.ok(a.vertexShader.indexOf('vPersonAo = fcPersonAo;') < a.vertexShader.indexOf('#include <project_vertex>'));
});

test('slot roughness: matte cloth, smoother skin and shoes, every slot listed, valid GLSL floats', () => {
  for (const slot of meta.slots) assert.ok(slot in SLOT_ROUGHNESS, slot);
  for (const slot of ['top', 'bottom', 'sole']) assert.ok(SLOT_ROUGHNESS[slot] > 0.85);
  assert.ok(SLOT_ROUGHNESS.skin < SLOT_ROUGHNESS.top && SLOT_ROUGHNESS.shoes < SLOT_ROUGHNESS.top);
  const g = peopleLookGlsl(meta.slots);
  const list = g.fragmentHeader.match(/float\[(\d+)\]\(([^)]*)\)/);
  assert.equal(Number(list[1]), meta.slots.length);
  for (const x of list[2].split(',')) assert.match(x.trim(), /^\d+\.\d+$/);
  assert.match(g.occlusion, new RegExp(`clamp\\(vPersonAo, ${AO_FLOOR}`));
  for (const piece of Object.values(g)) assert.ok(!/\bdiscard\b|dFdx|dFdy|fwidth/.test(piece));
});
