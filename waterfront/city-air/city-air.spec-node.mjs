import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoofs, buildRoofsSteps, roofPlan, cleanRing, inside, parapetOf, trayFor, encodeTray, decodeTray, applyRoofTrays, TRAY_PARAPETS, TRAY_MARK } from './roof-detail.mjs';
import { patchBuildingAir, patchRoadAir, patchFarAir, installCityAir } from './shaders.js';
import { washingtonSquareTrees, northBeachStreetTrees, WASHINGTON_SQUARE } from './trees.mjs';
import { createSharedMaterials } from '../../src/render/materials.ts';

const flat = (id, w, d, h, x = 0, z = 0, meta = {}) => ({ id, baseY: 10, topY: 10 + h, meta,
  footprint: [[x, z], [x + w, z], [x + w, z + d], [x, z + d]] });

test('a three-storey flat gets a parapet, and every vertex stays over its footprint', () => {
  const b = flat('sf-flat-1', 8, 22, 11, 100, 200, { use: 'residential' });
  const { base, near, ranges } = buildRoofs([b]);
  assert.equal(ranges.length, 1);
  assert.ok(base.idx.length >= 4 * 12, 'four parapet edges, two quads each');
  const pts = cleanRing(b.footprint);
  for (const B of [base, near]) for (let i = 0; i < B.pos.length; i += 3) {
    const x = B.pos[i], y = B.pos[i + 1], z = B.pos[i + 2];
    assert.ok(y >= b.topY - 0.06 && y <= b.topY + 6, `height ${y}`);
    assert.ok(inside(pts, Math.min(Math.max(x, 100.01), 107.99), Math.min(Math.max(z, 200.01), 221.99)));
    assert.ok(x >= 100 - 1e-6 && x <= 108 + 1e-6 && z >= 200 - 1e-6 && z <= 222 + 1e-6, `(${x}, ${z}) outside the footprint`);
  }
});

test('the same parcel always gets the same roof; skipped, deck and tiny parcels get none', () => {
  const b = flat('sf-flat-2', 12, 30, 14);
  const a = buildRoofs([b]), c = buildRoofs([b]);
  assert.deepEqual(a.base.pos, c.base.pos);
  assert.deepEqual(a.near.idx, c.near.idx);
  assert.equal(buildRoofs([b], (id) => id === 'sf-flat-2').ranges.length, 0);
  assert.equal(roofPlan({ ...b, underY: 12 }), null);
  assert.equal(roofPlan(flat('tiny', 2, 3, 10)), null);
});

test('triangle cost stays near 100 per parcel on a North Beach block', () => {
  const list = [];
  for (let i = 0; i < 200; i++) list.push(flat(`sf-nb-${i}`, 7 + (i % 4) * 2, 20 + (i % 5) * 3, 6 + (i % 6) * 3, (i % 20) * 12, Math.floor(i / 20) * 35, { use: 'residential', year: 1900 + i % 60 }));
  const { base, near, parcels } = buildRoofs(list);
  const perParcel = (base.idx.length + near.idx.length) / 3 / parcels;
  assert.ok(perParcel < 140, `triangles per parcel ${perParcel.toFixed(1)}`);
  assert.ok(base.idx.length / 3 / parcels < 90);
});

test('triangles face outward (winding matches the normals)', () => {
  const { base, near } = buildRoofs([flat('sf-tower', 30, 30, 60, 0, 0, { use: 'office' }), flat('sf-flat-3', 10, 25, 12)]);
  for (const B of [base, near]) for (let t = 0; t < B.idx.length; t += 3) {
    const [a, b, c] = [B.idx[t], B.idx[t + 1], B.idx[t + 2]].map((i) => [B.pos[i * 3], B.pos[i * 3 + 1], B.pos[i * 3 + 2]]);
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const i = B.idx[t] * 3;
    assert.ok(n[0] * B.nrm[i] + n[1] * B.nrm[i + 1] + n[2] * B.nrm[i + 2] >= -1e-9);
  }
});

function compiled(material) {
  const lib = THREE.ShaderLib.standard;
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}

test('the building, road and far edits land on the real shared shaders', () => {
  const shared = createSharedMaterials();
  const plain = compiled(shared.building).fragmentShader;
  assert.ok(patchBuildingAir(plain), 'building anchors present');
  assert.ok(patchRoadAir(compiled(shared.roadUv).fragmentShader), 'road anchors present');
  assert.equal(patchRoadAir(compiled(shared.ground).fragmentShader), null, 'the ground keeps its shader');
  assert.deepEqual(installCityAir(shared).sort(), ['fc:building', 'fc:building-flat', shared.roadUv.name].sort());
  const air = compiled(shared.building).fragmentShader;
  assert.match(air, /fcAirRoof\( fcSeed/);
  assert.match(air, /fcAirPulse\( g\.x/);
  assert.ok(!air.includes('    w = mix( w, avg, far );'));
  assert.match(compiled(shared.roadUv).fragmentShader, /FC_AIR_ROAD_UV/);
  assert.match(shared.building.customProgramCacheKey(), /wf:air-building:v2/);
  assert.equal(patchFarAir('void main() {}'), null);
});

test('Washington Square trees stay in the square and leave the lawn open', () => {
  const trees = washingtonSquareTrees();
  assert.ok(trees.length >= 30 && trees.length <= 70, `${trees.length} trees`);
  for (const [, x, z] of trees) {
    assert.ok(inside(WASHINGTON_SQUARE, x, z), `(${x}, ${z})`);
    assert.ok(((x + 1420) / 46) ** 2 + ((z + 594) / 30) ** 2 >= 1 || x < -1455, 'not on the open lawn');
  }
  assert.ok(trees.some((t) => t[3] === 1), 'the cypress group');
});

test('street trees sit on the sidewalks, off junctions and off existing trees', () => {
  const roads = { nodes: [{ id: 'a', x: -1400, z: -500 }, { id: 'b', x: -1200, z: -500 }],
    edges: [{ id: 'e1', a: 'a', b: 'b', name: 'Columbus Ave', widthM: 18, kind: 'arterial', points: [[-1400, -500], [-1200, -500]] }] };
  const trees = northBeachStreetTrees(roads, [[1, -1300, -489.9, 0, 8]]);
  assert.ok(trees.length > 20);
  for (const [, x, z] of trees) {
    assert.ok(Math.abs(Math.abs(z + 500) - 10.1) < 1e-6, 'kerb + 1.1 m');
    assert.ok(x > -1387 && x < -1213, 'clear of the junctions');
    assert.ok(Math.hypot(x + 1300, z + 489.9) >= 6);
  }
});

test('roofs built a few parcels a step are the roofs built at once', () => {
  const list = Array.from({ length: 40 }, (_, i) => flat('sf-step-' + i, 8 + (i % 5), 20 + (i % 7), 9 + (i % 4) * 3, i * 9, (i % 3) * 30, { use: i % 2 ? 'office' : 'residential' }));
  const whole = buildRoofs(list);
  const steps = buildRoofsSteps(list, () => false, 6);
  let pauses = 0, out;
  for (;;) { const r = steps.next(); if (r.done) { out = r.value; break; } pauses++; }
  assert.ok(pauses >= 6, `${pauses} pauses for 40 parcels`);
  assert.deepEqual(out.base.pos, whole.base.pos);
  assert.deepEqual(out.near.idx, whole.near.idx);
  assert.deepEqual(out.ranges, whole.ranges);
});

test('a tray code round-trips the half sizes to 5 cm, keeps the roof flag and refuses what it cannot hold', () => {
  for (const [hw, hd, cls] of [[3.81, 11.07, 0], [0.4, 0.4, 3], [57.33, 12.5, 2], [204.7, 99.94, 1]]) {
    const code = encodeTray(hw, hd, cls);
    assert.ok(code.every((b) => Number.isInteger(b) && b >= 0 && b <= 255));
    assert.equal(code[3], TRAY_MARK);
    assert.ok(code[3] / 255 >= 0.5, 'still a roof to every w >= 0.5 test');
    const d = decodeTray(code);
    assert.ok(Math.abs(d.hw - hw) <= 0.0500001 && Math.abs(d.hd - hd) <= 0.0500001, `${hw} ${hd} -> ${d.hw} ${d.hd}`);
    assert.deepEqual([d.hp, d.t], TRAY_PARAPETS[cls]);
  }
  assert.equal(encodeTray(205, 3, 0), null);
  assert.equal(encodeTray(3, 0.01, 0), null);
  assert.equal(decodeTray([10, 20, 30, 255]), null, 'a plain roof');
});

// The shader's decode (shaders.js fcAirTray), in the same float steps.
function shaderTray(f) {
  const b = f.map((v) => Math.floor(v * 255 + 0.5));
  if (Math.abs(b[3] - 254) > 0.5) return [0, 0, 0, 0];
  const y5 = Math.floor(b[1] / 32), z2 = Math.floor(b[2] / 4), k = b[2] - z2 * 4;
  return [(b[0] * 8 + y5) * 0.1, ((b[1] - y5 * 32) * 64 + z2) * 0.1, k < 2.5 ? 0.5 + 0.25 * k : 1.3, k < 2.5 ? 0.32 : 0.45];
}
test('the shader decodes the bytes as decodeTray does, even a hair off the byte', () => {
  for (let i = 0; i < 500; i++) {
    const code = encodeTray(0.1 + (i * 37.3) % 200, 0.1 + (i * 11.9) % 200, i % 4);
    const d = decodeTray(code);
    for (const ulp of [0, 3e-7, -3e-7]) {
      const s = shaderTray(code.map((b) => b / 255 + ulp));
      assert.ok(Math.abs(s[0] - d.hw) < 1e-6 && Math.abs(s[1] - d.hd) < 1e-6 && s[2] === d.hp && s[3] === d.t);
    }
  }
  assert.deepEqual(shaderTray([0.3, 0.4, 0.5, 1]), [0, 0, 0, 0]);
});

// shaders.js fcAirWallG / fcAirTrayOcclusion.
const wallG = (x, h) => (x >= 0 ? -0.5 * h * h / Math.max(x + Math.sqrt(x * x + h * h), 1e-4) : 0.5 * (x - h));
const viewFactor = (x, h) => (x <= 0 ? 0.5 : 0.5 * (1 - x / Math.hypot(x, h)));
function occlusion([u, v], [hw, hd, h, t], p) {
  p = Math.max(p, 0.02);
  const xs = [hw - Math.abs(u), hd - Math.abs(v), hw + Math.abs(u), hd + Math.abs(v)].map((x) => x - t);
  return Math.min(xs.reduce((s, x) => s + (wallG(x + p / 2, h) - wallG(x - p / 2, h)) / p, 0), 0.75);
}
test('the parapet shade is the wall view factor, filtered over the pixel and never NaN', () => {
  const tray = [12, 4, 0.75, 0.32];
  // A fine pixel: the analytic view factor of the near wall (the others are far and small).
  for (const x of [0, 0.2, 0.75, 1.5, 3]) {
    const o = occlusion([0, 4 - 0.32 - x], tray, 0.02);
    const exact = viewFactor(x, 0.75) + viewFactor(8 - 0.64 - x, 0.75) + 2 * viewFactor(12 - 0.32, 0.75);
    assert.ok(Math.abs(o - exact) < 0.01, `x ${x}: ${o} vs ${exact}`);
  }
  assert.ok(occlusion([0, 0], tray, 0.02) < 0.06, 'the middle of the roof sees the sky');
  assert.ok(Math.abs(occlusion([11.68, 3.68], tray, 0.02) - 0.75) < 1e-9, 'a corner: three quarters');
  // A coarse pixel averages the band: no value outside the fine samples it covers.
  for (const p of [0.5, 2, 8]) for (let y = -4; y <= 4; y += 0.37) {
    const o = occlusion([0, y], tray, p);
    assert.ok(Number.isFinite(o) && o >= 0 && o <= 0.75);
  }
  const fine = [], coarse = occlusion([0, 3.2], tray, 1.0);
  for (let k = -0.5; k <= 0.5; k += 0.01) fine.push(occlusion([0, 3.2 + k], tray, 0.02));
  assert.ok(Math.abs(coarse - fine.reduce((a, b) => a + b) / fine.length) < 0.01, 'the mean over the pixel');
  // Under the parapet and far outside: finite.
  for (const x of [-500, -0.3, 1e-6]) assert.ok(Number.isFinite(wallG(x, 0.5)));
});

test('a parapeted rectangle is a tray on its long axis; a shed, an L and a parapet-less parcel are not', () => {
  // A 9 x 26 m flat, turned 30 degrees.
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const rot = (x, z) => [100 + x * c - z * s, 50 + x * s + z * c];
  const fp = [rot(0, 0), rot(9, 0), rot(9, 26), rot(0, 26)];
  let b = null;
  for (let i = 0; !b && i < 50; i++) { const t = { id: 'sf-tray-' + i, baseY: 5, topY: 17, meta: { use: 'residential' }, footprint: fp }; if (parapetOf(t)) b = t; }
  const tray = trayFor(b);
  assert.ok(tray, 'a tray');
  assert.ok(Math.abs(Math.abs(tray.ux * -s + tray.uz * c) - 1) < 1e-9, 'u along the 26 m side');
  const par = parapetOf(b);
  assert.deepEqual(TRAY_PARAPETS[tray.cls][1], par.t);
  assert.ok(Math.abs(TRAY_PARAPETS[tray.cls][0] - par.hp) <= 0.13, 'the class is the nearest height');
  // The parapet cap the roof detail draws is at that height.
  const { base } = buildRoofs([b]);
  let top = -Infinity;
  for (let i = 1; i < base.pos.length; i += 3) top = Math.max(top, base.pos[i]);
  assert.ok(top >= b.topY + par.hp - 1e-6);
  assert.equal(trayFor({ ...b, meta: { kind: 'shed' } }), null);
  assert.equal(trayFor({ ...b, footprint: [[0, 0], [20, 0], [20, 6], [6, 6], [6, 20], [0, 20]] }), null, 'an L is not its box');
  let plain = null;
  for (let i = 0; !plain && i < 200; i++) { const t = { ...b, id: 'sf-plain-' + i }; if (!parapetOf(t)) plain = t; }
  assert.equal(trayFor(plain), null);
});

/** A tile-like building geometry: one parcel's walls and roof (glb-local, scaled 1/64 like the pipeline's). */
function shellGeometry(fp, y, k = 64) {
  const pos = [], uv = [], fac = [], idx = [];
  const v = (x, yy, z, u, w, roof) => { pos.push(x * k, yy * k, z * k); uv.push(u, w); fac.push(80, 40, 90, roof ? 255 : 0); return pos.length / 3 - 1; };
  for (let i = 0; i < fp.length; i++) {
    const a = fp[i], c = fp[(i + 1) % fp.length];
    const q = [v(a[0], 0, a[1], 0, 0, false), v(c[0], 0, c[1], 5, 0, false), v(c[0], y, c[1], 5, y, false), v(a[0], y, a[1], 0, y, false)];
    idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  const r = fp.map(([x, z]) => v(x, y, z, x, z, true));
  for (let i = 1; i + 1 < r.length; i++) idx.push(r[0], r[i], r[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('_facade', new THREE.Uint8BufferAttribute(fac, 4, true));
  g.setIndex(idx);
  return g;
}

test('trays go into the roof vertices only: uv in the parcel frame, half sizes in the flag bytes', () => {
  const fp = [[200, 300], [210, 300], [210, 330], [200, 330]];
  let b = null;
  for (let i = 0; !b && i < 50; i++) { const t = { id: 'sf-shell-' + i, baseY: 0, topY: 12, meta: {}, footprint: fp }; if (trayFor(t)) b = t; }
  const g = shellGeometry(fp, 12);
  const before = { uv: [...g.attributes.uv.array], fac: [...g.attributes._facade.array] };
  const matrix = new THREE.Matrix4().makeScale(1 / 64, 1 / 64, 1 / 64);
  const ranges = [[b.id, 0, g.index.count]];
  assert.equal(applyRoofTrays(g, matrix, ranges, new Map([[b.id, trayFor(b)]])), 1);
  const fac = g.attributes._facade.array, uv = g.attributes.uv.array;
  for (let v = 0; v < g.attributes.position.count; v++) {
    const roof = before.fac[v * 4 + 3] === 255;
    if (!roof) {
      assert.deepEqual([...fac.slice(v * 4, v * 4 + 4)], before.fac.slice(v * 4, v * 4 + 4), 'walls keep their bytes');
      assert.deepEqual([uv[v * 2], uv[v * 2 + 1]], before.uv.slice(v * 2, v * 2 + 2));
      continue;
    }
    const d = decodeTray([...fac.slice(v * 4, v * 4 + 4)]);
    assert.ok(Math.abs(d.hw - 15) <= 0.05 && Math.abs(d.hd - 5) <= 0.05, `${d.hw} x ${d.hd}`);
    assert.ok(Math.abs(Math.abs(uv[v * 2]) - 15) < 1e-4 && Math.abs(Math.abs(uv[v * 2 + 1]) - 5) < 1e-4, 'corners at the half sizes');
  }
  assert.ok(g.attributes.uv.version > 0 && g.attributes._facade.version > 0, 'marked for upload');
  // A roof on two levels (a setback) keeps its plain roof; no tray, no change.
  const g2 = shellGeometry(fp, 12);
  g2.attributes.position.setY(g2.attributes.position.count - 1, 15 * 64);
  assert.equal(applyRoofTrays(g2, matrix, ranges, new Map([[b.id, trayFor(b)]])), 0);
  assert.equal(applyRoofTrays(g2, matrix, ranges, new Map()), 0);
});

test('the roof shade is in the building program only: no new uniforms, indirect light only', () => {
  const lib = THREE.ShaderLib.standard;
  const plain = createSharedMaterials(), air = createSharedMaterials();
  installCityAir(air);
  const a = compiled(plain.building), b = compiled(air.building);
  assert.deepEqual(Object.keys(b.uniforms).sort(), Object.keys(a.uniforms).sort());
  const f = b.fragmentShader;
  assert.ok(!/uniform\s/.test(f.slice(f.indexOf('vec4 fcAirTray('), f.indexOf('void main() {'))), 'no uniforms in the pars');
  const ao = f.indexOf('#include <aomap_fragment>');
  assert.ok(f.indexOf('reflectedLight.indirectDiffuse *= 1.0 - fcAirOcc;') > ao && ao > f.indexOf('#include <lights_fragment_end>'));
  const shade = f.slice(f.indexOf('if ( fcAirOcc > 0.0 )'), f.indexOf('vec3 totalDiffuse'));
  assert.ok(!/directDiffuse|directSpecular/.test(shade.replace(/indirect/g, '')), 'the sun is the shadow map\'s');
  assert.ok(f.indexOf('roughnessFactor = fcAirRough;') > f.indexOf('#include <roughnessmap_fragment>'));
  // Derivatives are taken outside any branch.
  const color = f.slice(f.indexOf('vec4 fcAirTrayM'), f.indexOf('vec3 fcTrimColor'));
  assert.ok(color.indexOf('fwidth( vFcUv )') < color.indexOf('if ('));
  const pars = f.slice(f.indexOf('float fcAirPulse('), f.indexOf('void main() {'));
  assert.ok(!/dFdx|dFdy|fwidth/.test(pars), 'no derivatives inside the roof functions');
  assert.equal(air.building.customProgramCacheKey(), air.buildingFlat.customProgramCacheKey(), 'one program for both, as before');
  assert.equal(lib.fragmentShader.includes('fcAir'), false);
});
