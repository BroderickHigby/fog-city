// node --test waterfront/promenade/people-look.spec-node.mjs
// The instanced walkers' material response (people-look.mjs) and their baked occlusion (vat-ao.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, ShaderChunk, ShaderLib, UniformsUtils } from 'three';
import { createHumanoidVat } from '../../assets/blender/runtime/humanoid-vat-three.ts';
import {
  ALBEDO_SHOULDER, AO_FLOOR, PEOPLE_LOOK_KEY, SHEEN_ROUGHNESS, SKIN_F0, SKIN_WRAP, SLOT_ROUGHNESS, SLOT_SHEEN, addPersonAo, applyPeopleLook,
  charlieD, decodeAo, multiBounce, peopleLookGlsl, peopleLookKey, sheenAlbedo, sheenAlbedoFit, sheenColor, shoulderAlbedo, softTerminator,
} from './people-look.mjs';
import { popFade, popFadeMaterial } from '../pop-in-fade/index.js';
import { crowdFade, popFadeKey } from '../pop-in-fade/fade.mjs';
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

const vatsOf = () => ['0', '1'].map(lod => { const b = model(meta.models.adult.lods[lod].file); return createHumanoidVat(meta, 'adult', lod, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); });

test('the look rides in the VAT program: one stable key for both LODs, no new uniforms or samplers', () => {
  const vats = vatsOf();
  const plain = compile(vats[0].material);
  for (const v of vats) applyPeopleLook(v.material, meta.slots);
  const [a, b] = vats.map(v => compile(v.material));
  assert.equal(vats[0].material.customProgramCacheKey(), PEOPLE_LOOK_KEY);
  assert.equal(vats[1].material.customProgramCacheKey(), PEOPLE_LOOK_KEY);
  assert.equal(a.fragmentShader, b.fragmentShader);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.deepEqual(Object.keys(a.uniforms).sort(), Object.keys(plain.uniforms).sort());
  for (const sheen of [true, false]) {
    const g = peopleLookGlsl(meta.slots, { sheen });
    assert.ok(!/uniform\s|sampler|texture/.test(Object.values(g).join('\n')), 'no uniforms, samplers or texture reads');
  }
  // The VAT's own code is all still there, and ours comes after what it reads.
  for (const piece of [plain.fragmentShader.match(/int vatSlot = [^\n]+/)[0], 'roughnessFactor = mix(roughnessFactor, 0.32, vVatWet);', 'vec3 transformed = vatPosition;'])
    assert.ok((a.fragmentShader + a.vertexShader).includes(piece), piece);
  const at = (s) => a.fragmentShader.indexOf(s);
  assert.ok(at('varying float vVatSlot;') < at('int fcPersonSlot()'));
  assert.ok(at('diffuseColor.rgb *= 1.0 - 0.45 * vVatWet') < at('fcPersonAlbedo(diffuseColor.rgb'));
  assert.ok(at('roughnessFactor = fcSlotRoughness') < at('roughnessFactor = mix(roughnessFactor, 0.32, vVatWet);'), 'wet gloss still wins');
  assert.ok(at('#include <aomap_fragment>') < at('reflectedLight.indirectDiffuse *= max(vec3(fcAo)'));
  assert.ok(a.vertexShader.indexOf('vPersonAo = fcPersonAo;') < a.vertexShader.indexOf('#include <project_vertex>'));
  // Skin and sheen: the light-loop wrapper replaces three's RE_Direct after its definition and before the loop; the
  // material's F0 and the sheen albedo between the material set-up and the loop; the sky's sheen before the occlusion.
  assert.ok(at('#include <lights_physical_pars_fragment>') < at('void RE_Direct_People('));
  assert.ok(at('void RE_Direct_People(') < at('#undef RE_Direct\n#define RE_Direct RE_Direct_People'));
  assert.ok(at('#define RE_Direct RE_Direct_People') < at('void main()'));
  assert.ok(at('fcSkinW = fcSlot == 0') > at('#include <color_fragment>') && at('fcSkinW = fcSlot == 0') < at('#include <lights_physical_fragment>'));
  assert.ok(at('#include <lights_physical_fragment>') < at('material.specularColor = mix(') && at('fcSheenKeep = 1.0 - max3') < at('#include <lights_fragment_begin>'));
  assert.ok(at('#include <lights_fragment_end>') < at('( irradiance + iblIrradiance ) * fcSheenColor') && at('( irradiance + iblIrradiance ) * fcSheenColor') < at('float fcAo ='));
});

test('the GLSL uses only what three 0.186 declares where it is inserted', () => {
  const pars = ShaderChunk.lights_physical_pars_fragment;
  assert.match(pars, /void RE_Direct_Physical\( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight \)/);
  assert.match(pars, /#define RE_Direct\s+RE_Direct_Physical/);
  for (const field of ['vec3 diffuseColor;', 'vec3 specularColor;', 'vec3 specularColorBlended;', 'float specularF90;']) assert.ok(pars.includes(field), field);
  assert.ok(ShaderChunk.lights_physical_fragment.includes('material.specularColorBlended = '), 'F0 set before our override');
  assert.match(ShaderChunk.lights_fragment_begin, /RE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \)/);
  assert.match(ShaderChunk.lights_fragment_begin, /vec3 iblIrradiance = vec3\( 0\.0 \);[\s\S]*vec3 irradiance = /);
  for (const name of ['float max3(', 'vec3 BRDF_Lambert(', '#define RECIPROCAL_PI', '#define saturate']) assert.ok(ShaderChunk.common.includes(name), name);
  // The sheen albedo is three's own fit (IBLSheenBRDF), folded for one roughness.
  for (const c of ['-1.9362', '1.0678', '0.4573', '0.8469', '-0.6014', '0.5538', '0.4670', '0.1255']) assert.ok(pars.includes(c), c);
  const order = ['#include <lights_physical_pars_fragment>', '#include <clipping_planes_pars_fragment>', '#include <normal_fragment_begin>', '#include <lights_physical_fragment>', '#include <lights_fragment_begin>', '#include <lights_fragment_end>', '#include <aomap_fragment>'];
  const fs = ShaderLib.physical.fragmentShader;
  for (let i = 1; i < order.length; i++) assert.ok(fs.indexOf(order[i - 1]) < fs.indexOf(order[i]), order[i]);
});

test('skin: a soft terminator that carries red furthest, the lit side as before, no plastic F0', () => {
  const [r, gr, b] = SKIN_WRAP;
  assert.ok(r > gr && gr > b && b > 0, 'red scatters furthest under the skin');
  assert.ok(r <= 0.4, 'a slight edge: at most a tenth of the sun at the terminator');
  for (const w of SKIN_WRAP) {
    let prev = -1, area = 0;
    for (let i = -100; i <= 100; i++) {
      const x = i / 100, y = softTerminator(x, w);
      assert.ok(y >= Math.max(x, 0) - 1e-12, 'never darker than Lambert');
      assert.ok(y >= prev - 1e-12, 'rises with N.L');
      if (x >= w) assert.ok(Math.abs(y - x) < 1e-12, 'the lit side keeps its light');
      if (x <= -w) assert.equal(y, 0);
      prev = y;
    }
    for (const edge of [-w, w]) {
      const e = 1e-6, slope = (x) => (softTerminator(x + e, w) - softTerminator(x - e, w)) / (2 * e);
      assert.ok(Math.abs(softTerminator(edge + e, w) - softTerminator(edge - e, w)) < 1e-5, 'continuous');
      assert.ok(Math.abs(slope(edge + 2 * e) - slope(edge - 2 * e)) < 1e-3, 'smooth (no kink at the band edges)');
    }
    // A sphere under one light: the box blur adds w^2/3 of the light (a few per cent), it does not invent it.
    for (let i = 0; i < 20000; i++) area += softTerminator(-1 + (i + 0.5) / 10000, w) / 10000;
    assert.ok(area / 0.5 - 1 < w * w / 3 + 1e-6 && area > 0.5, `energy ${area}`);
  }
  // A mid skin tone just past the terminator, under that light only: warm (red over green beyond the albedo's own ratio).
  const tone = lin(meta.palette.skinTones[2]);
  for (const x of [0, -0.05]) {
    const lit = SKIN_WRAP.map((w, k) => tone[k] * softTerminator(x, w));
    assert.ok(lit[0] / lit[1] > 2 * tone[0] / tone[1] && lit[1] >= lit[2] * tone[1] / tone[2], 'red at the shadow edge');
  }
  // Skin's specular reflectance from its index of refraction (1.4), below the generic dielectric's 0.04.
  assert.ok(Math.abs(SKIN_F0 - ((1.4 - 1) / (1.4 + 1)) ** 2) < 1e-3 && SKIN_F0 < 0.04);
});

test('cloth: a normalised grazing sheen lobe instead of the GGX one, energy kept, deep dark cloth with a rim, none when wet', () => {
  assert.deepEqual(Object.keys(SLOT_SHEEN).sort(), ['bottom', 'outer', 'top']);
  for (const slot of Object.keys(SLOT_SHEEN)) assert.ok(meta.slots.includes(slot) && SLOT_SHEEN[slot] > 0 && SLOT_SHEEN[slot] <= 1, slot);
  // Charlie's distribution integrates to one over the half-vectors (projected), as a microfacet D must.
  let sum = 0;
  for (let i = 0; i < 4000; i++) { const t = (i + 0.5) / 4000 * Math.PI / 2; sum += charlieD(SHEEN_ROUGHNESS, Math.cos(t)) * Math.cos(t) * Math.sin(t) * 2 * Math.PI * (Math.PI / 2 / 4000); }
  assert.ok(Math.abs(sum - 1) < 0.02, `D integrates to ${sum}`);
  assert.ok(charlieD(SHEEN_ROUGHNESS, 0) > 20 * charlieD(SHEEN_ROUGHNESS, 0.95), 'the lobe sits at grazing half-vectors');
  // Directional albedo: three's fit, 0..1, largest at grazing.
  const [a, b] = sheenAlbedoFit(SHEEN_ROUGHNESS);
  assert.ok(a < 0 && Math.abs(sheenAlbedo(0.3) - Math.exp(a * 0.3 + b)) < 1e-12);
  for (let nv = 0; nv < 1; nv += 0.05) assert.ok(sheenAlbedo(nv) > sheenAlbedo(nv + 0.05) && sheenAlbedo(nv) <= 1);
  const outfits = Object.values(meta.palette.outfits);
  for (const slot of Object.keys(SLOT_SHEEN)) for (const o of outfits) {
    const base = shoulderAlbedo(lin(o[slot]), ALBEDO_SHOULDER.cloth), sheen = sheenColor(slot, base);
    for (let nv = 0; nv <= 1; nv += 0.1) {
      const keep = 1 - Math.max(...sheen) * sheenAlbedo(nv);
      assert.ok(keep >= 0.5, 'the base stays');
      for (let k = 0; k < 3; k++) assert.ok(base[k] * keep + sheen[k] * sheenAlbedo(nv) <= 1, 'no more light out than in');
    }
  }
  // Dark navy trousers under an even sky. Face on, the sheen reflects under half of the 0.04 grey film the GGX
  // lobe laid over them (the colour stays deep); where the eye grazes the cloth they are twice as bright (the rim).
  const navy = shoulderAlbedo(lin('#1f2a44'), ALBEDO_SHOULDER.cloth), s = sheenColor('bottom', navy);
  const seen = (nv) => luma(navy.map((c, k) => c * (1 - Math.max(...s) * sheenAlbedo(nv)) + s[k] * sheenAlbedo(nv))) / luma(navy);
  assert.ok(luma(s) * sheenAlbedo(1) < 0.5 * 0.04, 'face on: no grey film');
  assert.ok(seen(0.1) > 2 * seen(1), `grazing ${seen(0.1)} vs face on ${seen(1)}`);
  assert.deepEqual(sheenColor('bottom', navy, 1), [0, 0, 0], 'wet cloth: matted fibres, no sheen');
  for (const slot of ['skin', 'hair', 'shoes', 'sole', 'eyes', 'badge', 'accent']) assert.deepEqual(sheenColor(slot, [0.3, 0.3, 0.3]), [0, 0, 0], slot);
});

test('Low: the skin light without the sheen (no exp or pow added), its own stable key', () => {
  const low = peopleLookGlsl(meta.slots, { sheen: false }), high = peopleLookGlsl(meta.slots);
  const all = (g) => Object.values(g).join('\n');
  assert.ok(!/fcSheen|pow\(|exp\(/.test(all(low)));
  assert.ok(/fcWrap/.test(low.fragmentHeader) && /#define RE_Direct RE_Direct_People/.test(low.fragmentHeader) && /vec3\( 0\.028 \)/.test(low.material));
  assert.ok(!/fcCloth|specularF90/.test(all(low)), 'Low cloth keeps its GGX lobe (no sheen to replace it)');
  for (const piece of ['material.specularColor *= 1.0 - fcCloth;', 'material.specularColorBlended *= 1.0 - fcCloth;', 'material.specularF90 *= 1.0 - fcCloth;'])
    assert.ok(high.material.includes(piece), piece);
  assert.match(high.albedo, /fcCloth = \( fcSlotSheen\[fcSlot\] > 0\.0 \? 1\.0 : 0\.0 \) \* \( 1\.0 - vVatWet \);/);
  assert.equal(low.skyLight, '');
  assert.ok(/pow\(/.test(high.fragmentHeader) && /exp\(/.test(high.material) && high.skyLight.length > 0);
  for (const g of [low, high]) for (const piece of Object.values(g)) assert.ok(!/\bfor\b|\bwhile\b|\bdiscard\b|dFdx|dFdy|fwidth/.test(piece));
  assert.notEqual(peopleLookKey({ sheen: false }), PEOPLE_LOOK_KEY);
  assert.equal(peopleLookKey(), PEOPLE_LOOK_KEY);
  const vats = vatsOf();
  for (const v of vats) applyPeopleLook(v.material, meta.slots, { sheen: false });
  assert.equal(vats[0].material.customProgramCacheKey(), vats[1].material.customProgramCacheKey());
  assert.equal(vats[0].material.customProgramCacheKey(), peopleLookKey({ sheen: false }));
  const [a, b] = vats.map(v => compile(v.material));
  assert.equal(a.fragmentShader, b.fragmentShader);
  assert.ok(!a.fragmentShader.includes('fcSheen') && a.fragmentShader.includes('RE_Direct_People'));
  // view.js asks for the sheen everywhere but Low.
  const view = readFileSync(new URL('./view.js', import.meta.url), 'utf8');
  assert.match(view, /applyPeopleLook\(vat\.material,meta\.slots,\{sheen:!low\}\)/);
});

test('the pop-in fade still chains after the look (VAT, then people look, then fade): both run, one key', { skip: !popFade.on }, () => {
  const view = readFileSync(new URL('./view.js', import.meta.url), 'utf8');
  assert.ok(view.indexOf('applyPeopleLook(vat.material') < view.indexOf('popFadeMaterial(v.vat.material'), 'the fade wraps the look');
  const vats = vatsOf();
  for (const v of vats) { applyPeopleLook(v.material, meta.slots); assert.ok(popFadeMaterial(v.material, crowdFade(175))); }
  const key = popFadeKey(PEOPLE_LOOK_KEY, { classes: 2, metric: 'xz', classOf: 1 });
  for (const v of vats) assert.equal(v.material.customProgramCacheKey(), key);
  const [a, b] = vats.map(v => compile(v.material));
  assert.equal(a.fragmentShader, b.fragmentShader);
  for (const piece of ['vec3 transformed = vatPosition;', 'vPersonAo = fcPersonAo;', 'vFcPop']) assert.ok(a.vertexShader.includes(piece), piece);
  for (const piece of ['int vatSlot = ', '#define RE_Direct RE_Direct_People', 'fcSheenKeep = 1.0 - max3', 'float fcAo =', 'vFcPop']) assert.ok(a.fragmentShader.includes(piece), piece);
  assert.ok(a.uniforms.fcPopBands && a.uniforms.vatPalette);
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
