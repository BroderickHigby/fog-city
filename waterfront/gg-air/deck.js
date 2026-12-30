// gg-air: the Golden Gate Bridge's roadway as it reads from the air.
//
// The span GLB's road slab is one flat asphalt loft. Real aerial photographs show six lanes
// (three each way, a movable median barrier between them), pale sidewalks outside the kerbs and
// steady traffic. This module adds, inside the bridge model's near tier (so it goes with the
// near tier past 3,200 m):
//   - one strip mesh over the slab (2 triangles every 10 m): asphalt with wheel tracks, dashed
//     lane lines, solid edge lines, the median barrier and the sidewalks, all drawn in the shader
//     with box-filtered stripes. A stripe thinner than a pixel keeps a faint line (its coverage
//     is boosted, not its width), so the lanes read from 800 m in the air and never shimmer.
//   - one InstancedMesh of cars (about 330, 24 triangles each) in the six lanes, moving at
//     70 to 80 km/h; each car is a body and a cabin, mixed colours; at dusk and night the
//     front faces glow white and the rear faces red (the city's fcNight), the streams of light
//     the bridge shows after dark.
// Heights come from the deck mesh itself (the highest vertex of the slab every 10 m), so the
// dressing follows the crowned main span and the approach ramps without a copy of the profile.
// Off with ?ggDeck=0; cars only off with ?ggTraffic=0.
import * as THREE from 'three';
import { fcUniforms } from '../../src/render/materials.ts';

export const DECK = Object.freeze({
  road: 9.45,          // half the kerb-to-kerb width (62 ft roadway)
  walk: [9.9, 12.6],   // the sidewalks, outside the kerbs (the orange kerb girders stay visible outside)
  lane: 3.15,          // six lanes of 10.3 ft
  step: 10,            // metres between height samples
  carGap: 46,          // metres between cars in one lane, on average
});

function param(name) {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get(name); } catch { return null; }
}

/**
 * The slab's height every `step` metres in the deck node's own frame.
 * Returns { alongZ, a0, a1, c0, step, heights, north } or null.
 */
export function deckProfile(deck, step = DECK.step) {
  deck.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(deck.matrixWorld).invert();
  const pts = [];
  const v = new THREE.Vector3(), rel = new THREE.Matrix4();
  // the road slab only (the asphalt loft): the orange steel reaches up to the rails and out to the arch
  const isRoad = (o) => [o.material].flat().some((m) => /^asphalt/.test(m?.name ?? '')) || /^asphalt/.test(o.name);
  deck.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !isRoad(o)) return;
    rel.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(rel); pts.push(v.x, v.y, v.z); }
  });
  if (pts.length < 60) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 2]); z1 = Math.max(z1, pts[i + 2]); }
  const alongZ = z1 - z0 > x1 - x0;
  const a0 = alongZ ? z0 : x0, a1 = alongZ ? z1 : x1;
  const c0 = alongZ ? (x0 + x1) / 2 : (z0 + z1) / 2;
  const n = Math.max(2, Math.ceil((a1 - a0) / step) + 1);
  const heights = new Float32Array(n).fill(-Infinity);
  for (let i = 0; i < pts.length; i += 3) {
    const a = alongZ ? pts[i + 2] : pts[i];
    const k = Math.round((a - a0) / step);
    if (k >= 0 && k < n && pts[i + 1] > heights[k]) heights[k] = pts[i + 1];
  }
  // fill gaps (no slab vertex in a bin) from the nearest filled bins
  let last = -1;
  for (let k = 0; k < n; k++) {
    if (!Number.isFinite(heights[k])) continue;
    if (last < 0) for (let j = 0; j < k; j++) heights[j] = heights[k];
    else for (let j = last + 1; j < k; j++) heights[j] = heights[last] + (heights[k] - heights[last]) * (j - last) / (k - last);
    last = k;
  }
  if (last < 0) return null;
  for (let j = last + 1; j < n; j++) heights[j] = heights[last];
  // glTF: Blender's +y (north, along the bridge) is -z; a model drawn along x has north at +x
  return { alongZ, a0, a1, c0, step, heights, north: alongZ ? -1 : 1 };
}

export function heightAt(profile, a) {
  const u = Math.min(profile.heights.length - 1.001, Math.max(0, (a - profile.a0) / profile.step));
  const k = Math.floor(u), f = u - k;
  return profile.heights[k] * (1 - f) + profile.heights[k + 1] * f;
}

// ---------------------------------------------------------------- the roadway strip

const STRIP_PARS = /* glsl */ `
varying vec2 vDeck;      // across (m from the centre line), along (m)
float ggStripe(float x, float c, float w) {
  // box-filtered stripe of width w at c; below a pixel the coverage is boosted 3x (capped) so a
  // lane line stays a faint line from the air instead of vanishing or breaking into dots
  float fw = max(fwidth(x), 1e-4);
  float we = max(w, fw);
  float k = clamp(1.0 - (abs(x - c) - we * 0.5) / fw, 0.0, 1.0);
  return k * min(1.0, 3.0 * w / we);
}
float ggHash(float n) { return fract(sin(n) * 43758.5453); }
`;

function stripMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, name: 'gg-air deck strip',
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 deckUv;\nvarying vec2 vDeck;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vDeck = deckUv;');
    shader.fragmentShader = STRIP_PARS + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    {
      float x = vDeck.x, ax = abs(x), y = vDeck.y;
      // asphalt: dark, a lighter worn band in each lane's wheel paths, darker oil down the middle
      vec3 asphalt = vec3(0.052, 0.054, 0.057);
      float lanePos = fract((ax) / ${DECK.lane.toFixed(2)});
      float wheels = smoothstep(0.08, 0.0, abs(lanePos - 0.25)) + smoothstep(0.08, 0.0, abs(lanePos - 0.75));
      float fwl = fwidth(lanePos);
      wheels = mix(wheels, 0.35, clamp(fwl * 4.0, 0.0, 1.0));
      vec3 col = asphalt * (1.0 + 0.22 * wheels) * mix(0.92, 1.06, ggHash(floor(y / 37.0)));
      // dashed lane lines (10 ft dash, 30 ft gap) between the lanes, solid edge lines at the kerbs
      float dash = step(fract(y / 12.2), 0.25);
      float fwy = fwidth(y);
      dash = mix(dash, 0.25, clamp(fwy / 6.0, 0.0, 1.0));
      float lines = (ggStripe(ax, ${DECK.lane.toFixed(2)}, 0.12) + ggStripe(ax, ${(2 * DECK.lane).toFixed(2)}, 0.12)) * dash;
      lines += ggStripe(ax, ${(DECK.road - 0.25).toFixed(2)}, 0.15);
      col = mix(col, vec3(0.62, 0.62, 0.6), clamp(lines, 0.0, 1.0));
      // the movable median barrier: weathered concrete blocks
      float barrier = ggStripe(x, 0.0, 0.62);
      col = mix(col, vec3(0.2, 0.19, 0.16), barrier);
      // kerbs and sidewalks: grey concrete in the shade of the rail
      float walk = smoothstep(${DECK.road.toFixed(2)}, ${(DECK.road + 0.1).toFixed(2)}, ax);
      col = mix(col, vec3(0.14, 0.125, 0.115) * mix(0.9, 1.05, ggHash(floor(y / 3.05))), walk);
      diffuseColor.rgb = col;
    }`);
  };
  m.customProgramCacheKey = () => 'gg-air-deck-strip-v2';
  return m;
}

/** The roadway strip in the deck node's frame. */
export function deckStrip(profile) {
  const { a0, a1, c0, step, alongZ } = profile;
  const W = DECK.walk[1];
  const n = Math.ceil((a1 - a0) / step) + 1;
  const pos = [], uv = [], idx = [];
  for (let k = 0; k < n; k++) {
    const a = Math.min(a1, a0 + k * step), h = heightAt(profile, a) + 0.06;
    for (const c of [-W, W]) {
      if (alongZ) pos.push(c0 + c, h, a); else pos.push(a, h, c0 + c);
      uv.push(c, (a - a0));
    }
    if (k > 0) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('deckUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the strip's winding must face up
  const ny = g.attributes.normal.getY(0);
  if (ny < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  const mesh = new THREE.Mesh(g, stripMaterial());
  mesh.name = 'gg-air-deck-strip';
  // The deck and its traffic load after city.js applies shadows to the bridge model.
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- traffic

const COLOURS = [0xe8e8e6, 0xd9dadb, 0x9a9da0, 0x6e7276, 0x1b1c1e, 0x2a2c30, 0x8b1d1d, 0x23406e, 0xb7b2a6, 0x3d4a3a, 0xc4c6c8, 0x14161a];

/**
 * A car: its side outline (bonnet, sloped windscreen, roof, rear window, boot) pushed out 1.85 m wide, the windscreen
 * and rear window dark, so the cars read as cars beside a rider on the sidewalk and not as boxes (issue 877). 24
 * triangles, as the two boxes were. Front and back stay flat faces 2.3 m out, where the night shader lights the lamps.
 */
function carGeometry() {
  const outline = [[2.3, .3], [2.3, .8], [1.2, .97], [.62, 1.42], [-.8, 1.45], [-2.3, .95], [-2.3, .3]];
  const side = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y))), { depth: 1.85, bevelEnabled: false, steps: 1 });
  side.translate(0, 0, -.925); side.rotateY(Math.PI / 2);   // the outline's 'along' becomes z, its width x
  const p = side.index ? side.toNonIndexed() : side;
  p.computeVertexNormals();
  const n = p.attributes.position.count, shade = new Float32Array(n * 3);
  for (let f = 0; f < n; f += 3) {
    // (glass: the faces that slope fore and aft between the bonnet and the roof)
    const ny = p.attributes.normal.getY(f), nz = Math.abs(p.attributes.normal.getZ(f));
    const v = ny > .2 && ny < .8 && nz > .4 ? 0.35 : 1;
    shade.fill(v, f * 3, f * 3 + 9);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', p.attributes.position.clone());
  g.setAttribute('normal', p.attributes.normal.clone());
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  side.dispose(); if (p !== side) p.dispose();
  return g;
}

/** Cars in the six lanes: { mesh, cars }. Positions are in the deck node's frame. */
export function deckTraffic(profile, seed = 11) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const length = profile.a1 - profile.a0;
  const cars = [];
  for (let lane = 0; lane < 6; lane++) {
    const side = lane < 3 ? 1 : -1, k = lane % 3;
    const c = side * (DECK.lane * (k + 0.5));
    // right-hand traffic: the lanes east of the barrier (+x) run north
    const dir = side * profile.north;
    const speed = 19.5 + k * 1.3 + rnd() * 1.5;
    for (let a = rnd() * DECK.carGap; a < length; a += DECK.carGap * (0.45 + rnd() * 1.1)) cars.push({ c, s0: a, dir, speed, colour: COLOURS[Math.floor(rnd() * COLOURS.length)] });
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3, name: 'gg-air deck cars' });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.vertexShader = 'varying float vLamp;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vLamp = normal.z > 0.9 && abs(position.z) > 2.0 ? 1.0 : normal.z < -0.9 && abs(position.z) > 2.0 ? -1.0 : 0.0;');
    shader.fragmentShader = 'uniform float fcNight;\nvarying float vLamp;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += smoothstep(0.5, 0.95, fcNight) * (vLamp > 0.5 ? vec3(3.2, 2.9, 2.4) : vLamp < -0.5 ? vec3(2.6, 0.12, 0.08) : vec3(0.0));`);
  };
  material.customProgramCacheKey = () => 'gg-air-deck-cars-v1';
  const mesh = new THREE.InstancedMesh(carGeometry(), material, cars.length);
  mesh.name = 'gg-air-deck-traffic';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.Color();
  cars.forEach((car, i) => mesh.setColorAt(i, col.setHex(car.colour)));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const yawAlong = profile.alongZ ? 0 : Math.PI / 2;
  const zero = new THREE.Vector3(0, 0, 0);
  let lastT = -1, hide = null;
  function place(t, force = false) {
    if (!force && Math.abs(t - lastT) < 1e-3) return;
    lastT = t;
    cars.forEach((car, i) => {
      const a = profile.a0 + ((((car.s0 + car.dir * car.speed * t) % length) + length) % length);
      const h = heightAt(profile, a);
      if (profile.alongZ) p.set(profile.c0 + car.c, h, a); else p.set(a, h, profile.c0 + car.c);
      q.setFromAxisAngle(up, yawAlong + (car.dir > 0 ? 0 : Math.PI));
      // (a car drawn in full near a rider, hawk-hill/deck-cars.js, is left out here)
      m.compose(p, q, hide?.has(i) ? zero : one);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  place(0);
  mesh.frustumCulled = false; // the cars move along 2.6 km; the bounding sphere would be stale
  const frozen = param('bayTime') !== null;
  mesh.onBeforeRender = () => { if (!frozen) place((globalThis.performance?.now?.() ?? 0) / 1000); };
  // (for a close look from the bridge's sidewalk, hawk-hill/deck-cars.js: where each car is at time t, in this mesh's
  //  frame, and which of them to leave out because they are drawn in full there)
  const at = (car, t) => {
    const a = profile.a0 + ((((car.s0 + car.dir * car.speed * t) % length) + length) % length), h = heightAt(profile, a);
    return { x: profile.alongZ ? profile.c0 + car.c : a, y: h, z: profile.alongZ ? a : profile.c0 + car.c, yaw: yawAlong + (car.dir > 0 ? 0 : Math.PI) };
  };
  mesh.userData.traffic = { cars, at, setHidden(set) { hide = set; place(lastT, true); }, now: () => lastT };
  return { mesh, cars, place };
}

const stats = { dressed: false, cars: 0, stripTriangles: 0, length: 0 };

/** Dress the bridge model's roadway (call once per bridge model, after its far tier is set up). */
export function dressGoldenGateDeck(model) {
  if (param('ggDeck') === '0' || !model || model.getObjectByName('gg-air-deck-strip')) return null;
  const deck = model.getObjectByName('deck');
  if (!deck) return null;
  const profile = deckProfile(deck);
  if (!profile) return null;
  const strip = deckStrip(profile);
  deck.add(strip);
  stats.stripTriangles = strip.geometry.index.count / 3;
  stats.length = Math.round(profile.a1 - profile.a0);
  if (param('ggTraffic') !== '0') {
    const traffic = deckTraffic(profile);
    deck.add(traffic.mesh);
    stats.cars = traffic.cars.length;
  }
  stats.dressed = true;
  if (typeof window !== 'undefined') window.__ggAir = { info: () => ({ ...stats }) };
  return { ...stats };
}

export function ggDeckStats() { return { ...stats }; }
