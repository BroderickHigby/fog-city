// Race Dax: the tyre smoke and spray drawn (tyre-smoke.mjs makes and moves them). Render time only.
//  - Two draws: the player's own smoke and everyone else's. Each is one dynamic mesh of upright quads
//    (frustum culling off: pass-cull leaves it alone), so every particle has its own alpha.
//  - A particle is a soft billow from an atlas of four noise-eroded shapes (no disc), wider than tall,
//    stretched along the car's path as the camera sees it; its foot fades out before the road line, so
//    a quad never cuts hard against the road; it is lit by the scene's own sun, sky and fog (its upper
//    half faces the sky, its lower half the road), and in the dark it takes a little street-lamp tint.
//  - The player's own smoke is never drawn over his car: his drawn car writes 1 to the stencil and his
//    smoke is drawn only where the stencil is not 1 (the renderer is made with a stencil buffer). It
//    is thin in a short zone round the car and fades near the camera, so the road ahead stays readable.
import * as T from 'three';
import { TYRE_SMOKE, look } from './tyre-smoke.mjs';
import { lampList } from '../night-lights/plan.mjs';
import { markLate, lateUniforms, LATE_GLSL } from '../look/late.js';
// Drift visuals (2026-11-30, trailer pass): three more lights on the smoke, all in its own shader, no new draw:
//  - street lamps: at night each billow near a street light (night-lights/plan.mjs lampList) takes its warm
//    light by distance, so smoke rolling under a lamp glows amber and dark between lamps;
//  - the sun behind it: seen toward a low sun the thin edges of the smoke light up (forward scatter);
//  - far smoke (rivals') thins past 70 m, so a far trail is a haze, not a wall.

export const SMOKE_VIEW = Object.freeze({
  near: Object.freeze({ own: Object.freeze([.5, 1.8]), other: Object.freeze([.6, 2.4]) }), // m from the camera: gone, whole
  zone: Object.freeze({ from: -1.6, to: 2.6, side: .8, keep: .7 }), // m along the car (beside its body, from the rear axle forward), m past its side; the share kept
  along: .1, // the extra width of a particle seen side on to the trail (.25 drew a flat bar side on)
  // (smoke: light blue-grey, about 0.8, so bloom does not burn it to a flat white shape; trailer smoke pass 2026-12-01)
  smoke: '#d3d8dd', spray: '#dde5ea', lamp: '#ffd2a0', lampMost: .09, scatter: .12, // (scatter .18 with a glow of .16 drew one flat grey in every light: smoke-2)
  /** Low sun (dusk, blue hour): smoke against a dim road reads too thin from the chase camera (race-story's smoke
   * film: 58 of 78 dusk drift frames under 3% of the screen). Under a dim light the player's own smoke gets up to
   * `alpha` times its alpha and a neutral glow of `glow` (the sky scattered through it); `elevation`: the sun's height (rad) over which the lift goes from full to none. */
  dimLift: Object.freeze({ elevation: Object.freeze([.09, .3]), sunAtLeast: 1, alpha: 1.9, glow: .07 }),
  /** Street lamps on the smoke: colour (the pools' own), strength at the lamp's foot, reach (m), the cell of the lamp grid. */
  lamps: Object.freeze({ colour: '#ffcf8a', strength: 1.6, reach: 9, cut: 16, cell: 24, from: .05 }),
  /** Forward scatter toward the sun: strength over the sun's light, the phase's sharpness. */
  backlit: Object.freeze({ strength: .3, power: 6 }),
  /** m from the camera: smoke thins by up to `most` between these. */
  far: Object.freeze({ from: 70, to: 170, most: .55 }),
  /** The player's own smoke between the chase camera and his car (a corner drift swings the camera through his
   * trail): keeps `keep` of its alpha at `from` m from the camera, all of it from `to` m (drift-visuals film:
   * 26 % of the screen in a Hyde St corner drift without it). */
  veil: Object.freeze({ from: 2, to: 10, keep: .25 }),
  /** Light on a billow (smoke-2, trailer verdict 1: "the same colour in morning and 16:15 light, in sun and in shadow"):
   * it takes the building shadows (the sun's shadow map); its thick core keeps `1 - core` of the sun (light scattered
   * away inside it), its thin edges all of it; its normals round it like a ball: `toward` the camera, `side` out to its
   * edge, `top` up on its upper half and `bottom` down on its lower half, so the sun side is lit and the far side is in its own shade. */
  shade: Object.freeze({ core: .45, toward: .35, side: .8, top: .85, bottom: -.15 }),
});
const STENCIL_CAR = 1;

/** The four billow shapes, 2 by 2 in one texture: white, the shape in the alpha. */
export function shapesTexture() {
  const doc = globalThis.document;
  if (!doc) return null;
  const N = 128, c = doc.createElement('canvas');
  c.width = c.height = 2 * N;
  const g = c.getContext('2d'), img = g.createImageData(2 * N, 2 * N);
  let seed = 23;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  // (value noise on a lattice, three octaves: the eroded edge of a billow)
  const lattice = Array.from({ length: 4 }, () => Float64Array.from({ length: 33 * 33 }, rnd));
  const noise = (k, x, y, f) => {
    const L = lattice[k], X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j;
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), i0 = i & 31, i1 = (i + 1) & 31, j0 = (j & 31) * 33, j1 = ((j + 1) & 31) * 33;
    return L[j0 + i0] * (1 - su) * (1 - sv) + L[j0 + i1] * su * (1 - sv) + L[j1 + i0] * (1 - su) * sv + L[j1 + i1] * su * sv;
  };
  // (painted before the first picture: 65,536 points, each under 9 to 14 lobes)
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let k = 0; k < 4; k++) {
    // (a low, wide billow: overlapping lobes along a base a third of the way up, smaller ones above)
    const lobes = [];
    const n = 6 + (k % 2) * 2;
    for (let i = 0; i < n; i++) {
      const x = .12 + .76 * (i + .2 + rnd() * .6) / n, y = .34 + rnd() * .12 + (Math.abs(x - .5) < .22 ? rnd() * .1 : 0);
      lobes.push([x, y, .13 + rnd() * .11, .55 + rnd() * .45]);
    }
    // (shapes 2 and 3 are taller, a ragged column of lobes up to four fifths of the cell: no two puffs share a flat top; smoke-2)
    const tall = k >= 2;
    for (let i = 0; i < (tall ? 6 : 3); i++) lobes.push([.25 + rnd() * .5, .52 + rnd() * (tall ? .3 : .16), .09 + rnd() * .08, .35 + rnd() * .35]);
    const ox = (k % 2) * N, oy = Math.floor(k / 2) * N;
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const x = (px + .5) / N, y = 1 - (py + .5) / N; // y up
      let d = 0;
      for (let l = 0; l < lobes.length; l++) { const lobe = lobes[l], dx = x - lobe[0], dy = (y - lobe[1]) * 1.2, q = (dx * dx + dy * dy) / (lobe[2] * lobe[2]); d += lobe[3] * Math.exp(-q * 1.3); }
      // (soft saturation: no flat white inside, the densest middle about 0.85)
      const core = 1 - Math.exp(-1.3 * d);
      const e = .5 * noise(k, x, y, 5) + .3 * noise(k, x + .3, y, 11) + .2 * noise(k, x, y + .7, 23);
      const grain = .5 * noise((k + 1) & 3, x, y, 9) + .5 * noise((k + 2) & 3, x + .5, y, 19);
      // (the thin outer part is eaten by the noise into wisps; the inside keeps a soft grain)
      const thin = 1 - smooth(.3, .78, core);
      let a = core * (1 - thin * (1 - smooth(.28, .72, e))) * (.78 + .22 * grain);
      // (the foot fades out below a sixth of the way up, and every side of the cell is clear)
      // (and its sides fade over a fifth of the cell: side by side, billows never show a straight edge; smoke pass 2026-12-01)
      a *= smooth(.14, .3, y) * smooth(0, .2, x) * smooth(0, .2, 1 - x) * smooth(0, .12, 1 - y);
      const i = ((oy + py) * 2 * N + ox + px) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

/** One dynamic mesh of `cap` quads. */
function quadMesh(scene, cap, material, name) {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(cap * 8), 2).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('color', new T.BufferAttribute(new Float32Array(cap * 16), 4).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('fcGlow', new T.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(T.DynamicDrawUsage));
  const index = new Uint16Array(cap * 6);
  for (let i = 0; i < cap; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
  geo.setIndex(new T.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  const mesh = new T.Mesh(geo, material);
  mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  scene?.add(mesh);
  return mesh;
}

/** Marks a drawn car's meshes to write STENCIL_CAR while they draw (shared materials are set per draw and put back). */
function maskMesh(o) {
  if (!o.isMesh || o.userData.smokeMask) return;
  const before = o.onBeforeRender, after = o.onAfterRender, kept = [];
  o.onBeforeRender = function (r, s, c, g, mat, grp) {
    before.call(this, r, s, c, g, mat, grp);
    if (!mat) return;
    kept.push([mat, mat.stencilWrite, mat.stencilFunc, mat.stencilRef, mat.stencilZPass, mat.stencilWriteMask]);
    mat.stencilWrite = true; mat.stencilFunc = T.AlwaysStencilFunc; mat.stencilRef = STENCIL_CAR; mat.stencilZPass = T.ReplaceStencilOp; mat.stencilWriteMask = 0xff;
  };
  o.onAfterRender = function (r, s, c, g, mat, grp) {
    const k = kept.pop();
    if (k) [, k[0].stencilWrite, k[0].stencilFunc, k[0].stencilRef, k[0].stencilZPass, k[0].stencilWriteMask] = k;
    after.call(this, r, s, c, g, mat, grp);
  };
  o.userData.smokeMask = { before, after, safe: o.userData.passCullSafe };
  // (pass-cull leaves alone a mesh with its own onBeforeRender unless it is marked safe: this one only matters when drawn)
  o.userData.passCullSafe = true;
}
function unmaskMesh(o) {
  const k = o.userData?.smokeMask;
  if (!k) return;
  o.onBeforeRender = k.before; o.onAfterRender = k.after;
  if (k.safe === undefined) delete o.userData.passCullSafe; else o.userData.passCullSafe = k.safe;
  delete o.userData.smokeMask;
}

/**
 * The street lamps in squares of SMOKE_VIEW.lamps.cell m, for the smoke's lamp light. A square is made when smoke first drifts near it: all
 * the city's at once took 12 MB and one long frame at dusk.
 */
export function lampGrid(roads) {
  const C = SMOKE_VIEW.lamps.cell, squares = new Map();
  if (!roads?.edges) return squares;
  const list = lampList(roads), square = (key) => {
    const [i, j] = key.split(',').map(Number), here = (n) => Math.floor(list.x(n) / C) === i && Math.floor(list.z(n) / C) === j;
    const lamps = [...list.around((i + .5) * C, (j + .5) * C, C / 2)].filter(here).sort((a, b) => a - b).map((n) => [list.x(n), list.y(n) + 7.5, list.z(n)]);
    squares.set(key, lamps);
    return lamps;
  };
  return { size: list.count, get: (key) => squares.get(key) ?? square(key) };
}
/** The lamps' light on a point (a share 0..~1.5): each lamp by its distance, gone past `cut` m. */
export function lampLight(grid, x, y, z) {
  const L = SMOKE_VIEW.lamps, C = L.cell, i = Math.floor(x / C), j = Math.floor(z / C);
  let sum = 0;
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
    for (const [lx, ly, lz] of grid.get(a + ',' + b) ?? []) {
      const d = Math.hypot(x - lx, (y - ly) * .8, z - lz);
      if (d >= L.cut) continue;
      const f = 1 - d / L.cut;
      sum += f * f / (1 + (d / L.reach) ** 2);
    }
  }
  return sum;
}

/** The smoke shader's extra light: per billow lamp glow, and the sun's forward scatter. */
function patchSmoke(m, shared) {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, lateUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 fcGlow;\nvarying vec3 vFcGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcGlow = fcGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFcGlow;\nuniform vec3 fcSunView, fcSunLight;\nuniform float fcBackPower, fcCore;\n' + LATE_GLSL)
      // (the late layer, look/late.js: a soft depth test against the road, the car and walls; 1 outside the cinema level)
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n  diffuseColor.a *= lateSoft(vViewPosition.z);')
      // (the thick core keeps less of the sun than the thin edges: smoke-2)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= 1.0 - fcCore * smoothstep(0.2, 0.85, diffuseColor.a);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vFcGlow;
  float fcPhase = max(dot(-normalize(vViewPosition), fcSunView), 0.0);
  totalEmissiveRadiance += fcSunLight * pow(fcPhase, fcBackPower) * (1.0 - 0.6 * diffuseColor.a);`);
  };
  m.customProgramCacheKey = () => 'race:tyre-smoke:smoke-2:1';
}

export function createSmokeView(scene, camera, { roads = null, night = null } = {}) {
  const map = shapesTexture();
  const shared = { fcSunView: { value: new T.Vector3(0, 1, 0) }, fcSunLight: { value: new T.Color(0, 0, 0) }, fcBackPower: { value: SMOKE_VIEW.backlit.power }, fcCore: { value: SMOKE_VIEW.shade.core } };
  const lampColour = new T.Color(SMOKE_VIEW.lamps.colour);
  let grid = null, lampShare = 0;
  const material = (own) => {
    const m = new T.MeshStandardMaterial({ color: '#ffffff', map, vertexColors: true, transparent: true, depthWrite: false, roughness: 1, metalness: 0, emissive: '#000000', side: T.DoubleSide, forceSinglePass: true });
    m.name = own ? 'race:tyre-smoke-own' : 'race:tyre-smoke';
    patchSmoke(m, shared);
    if (own) { m.stencilWrite = true; m.stencilWriteMask = 0; m.stencilFunc = T.NotEqualStencilFunc; m.stencilRef = STENCIL_CAR; m.stencilFuncMask = 0xff; }
    return m;
  };
  const C = TYRE_SMOKE.caps;
  const own = quadMesh(scene, C.player, material(true), 'race:tyre-smoke-own');
  const rest = quadMesh(scene, C.dax + C.other * 8, material(false), 'race:tyre-smoke');
  // (after the cars' glass: the stencil holds the whole drawn car when the player's smoke draws)
  own.renderOrder = 3; rest.renderOrder = 2;
  // (the building shadows fall on the smoke; at the cinema level it is drawn in the late layer: look/late.js)
  own.receiveShadow = rest.receiveShadow = true;
  markLate(own); markLate(rest);
  const eye = new T.Vector3(), smoke = new T.Color(SMOKE_VIEW.smoke), spray = new T.Color(SMOKE_VIEW.spray), lamp = new T.Color(SMOKE_VIEW.lamp);
  let masked = null, hideOwn = false, lights = null, stats = { own: 0, shown: 0, alpha: 0, rest: 0, near: 0, zone: 0 };
  // (the measure's flat car: every pixel of the drawn car in one colour no light or fog changes)
  const flat = new T.MeshBasicMaterial({ color: '#ff00ff', toneMapped: false, fog: false });
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  /** The sun and the sky light (found once). */
  function lightsNow() {
    if (!lights && scene?.traverse) {
      lights = { sun: null, sky: null };
      scene.traverse((o) => { if (o.isDirectionalLight && (!lights.sun || o.intensity > lights.sun.intensity)) lights.sun = o; if (o.isHemisphereLight && !lights.sky) lights.sky = o; });
    }
    return lights ?? { sun: null, sky: null };
  }
  const sky = new T.Color(), warm = new T.Color();
  /** How dark it is (0 by day, 1 at night): the lamp tint. */
  function darkness() {
    const L = lightsNow(), lit = (L.sun?.intensity ?? 3) + .5 * (L.sky?.intensity ?? 1.5);
    return 1 - smooth(.9, 2.2, lit);
  }
  function dimness() {
    // (a low sun: its light grazes the road and the smoke; by its elevation, only while it is a real sun)
    const sun = lightsNow().sun;
    if (!sun || sun.intensity < SMOKE_VIEW.dimLift.sunAtLeast) return 0;
    const d = sun.position.clone().sub(sun.target?.position ?? new T.Vector3()).normalize(), E = SMOKE_VIEW.dimLift.elevation;
    return 1 - smooth(E[0], E[1], Math.asin(Math.max(-1, Math.min(1, d.y))));
  }
  let ownGain = 1;
  const sunWay = new T.Vector3(), zeroV = new T.Vector3(), viewInv = new T.Matrix4();

  function write(mesh, list, car, isOwn) {
    const glow = mesh.geometry.attributes.fcGlow.array, pos = mesh.geometry.attributes.position.array, nor = mesh.geometry.attributes.normal.array, uv = mesh.geometry.attributes.uv.array, col = mesh.geometry.attributes.color.array;
    const cap = pos.length / 12, Sh = SMOKE_VIEW.shade, Z = SMOKE_VIEW.zone, near = isOwn ? SMOKE_VIEW.near.own : SMOKE_VIEW.near.other;
    let n = 0;
    const fx = car ? Math.sin(car.heading) : 0, fz = car ? -Math.cos(car.heading) : 0;
    // (the camera's way to each particle, flattened: an upright quad faces it)
    for (const p of list) {
      if (n >= cap) break;
      const L = look(p);
      const cy = p.floor + L.mid;
      const dx = p.x - eye.x, dz = p.z - eye.z, dc = Math.hypot(dx, cy - eye.y, dz);
      const F = SMOKE_VIEW.far;
      const V = SMOKE_VIEW.veil;
      let a = L.alpha * smooth(near[0], near[1], dc) * (isOwn ? ownGain * (V.keep + (1 - V.keep) * smooth(V.from, V.to, dc)) : 1) * (1 - F.most * smooth(F.from, F.to, dc));
      if (isOwn && dc < near[1]) stats.near++;
      if (isOwn && car) {
        // (thin in a short zone beside his car, from the rear axle forward; the streams behind the tyres keep their body)
        const along = (p.x - car.x) * fx + (p.z - car.z) * fz, side = Math.abs((p.x - car.x) * -fz + (p.z - car.z) * fx);
        const inZone = smooth(Z.from - .5, Z.from, along) * (1 - smooth(Z.to, Z.to + .6, along)) * (1 - smooth(.95 + Z.side, .95 + Z.side + .8, side));
        a *= 1 - (1 - Z.keep) * inZone;
        if (inZone > .5) stats.zone++;
      }
      if (a < .004) continue;
      // (stretched along the trail as the camera sees it: side on, a particle is wider)
      const h = Math.hypot(dx, dz) || 1, cxr = -dz / h, czr = dx / h; // the camera's right, flat
      const sideOn = Math.abs(p.dirx * cxr + p.dirz * czr);
      const w = L.width * (1 + SMOKE_VIEW.along * sideOn) / 2, up = L.size / 2;
      const nx = -dx / h, nz = -dz / h; // toward the camera
      // (the street lamps' light on it, at night)
      const lit = lampShare > 0 && grid.size ? Math.min(1.6, lampLight(grid, p.x, cy, p.z)) * lampShare : 0;
      const u0 = (p.shape % 2) * .5, v0 = Math.floor(p.shape / 2) * .5, flip = p.flip;
      // (its up: straight up seen from the street; seen from above (a drone) it tilts to face the camera, so a billow is
      // never seen edge on as a thin line: up = toward-camera x right)
      const tl = Math.hypot(dx, cy - eye.y, dz) || 1, tx = -dx / tl, ty = (eye.y - cy) / tl, tz = -dz / tl;
      let bux = ty * czr, buy = tz * cxr - tx * czr, buz = -ty * cxr;
      const bl = Math.hypot(bux, buy, buz) || 1; bux /= bl; buy /= bl; buz /= bl;
      if (buy < 0) { bux = -bux; buy = -buy; buz = -buz; }
      // (each puff turned by its own curl in the camera's plane, a little: a billow rolls, it is never the same shape twice)
      const rc = Math.cos((p.rot ?? 0) * .35), rs = Math.sin((p.rot ?? 0) * .35);
      for (let k = 0; k < 4; k++) {
        const sx = k % 2 ? 1 : -1, sy = k < 2 ? -1 : 1, i3 = (n * 4 + k) * 3, i2 = (n * 4 + k) * 2, i4 = (n * 4 + k) * 4;
        const qx = sx * w * rc - sy * up * rs, qy = sx * w * rs + sy * up * rc;
        pos[i3] = p.x + cxr * qx + bux * qy; pos[i3 + 1] = cy + buy * qy; pos[i3 + 2] = p.z + czr * qx + buz * qy;
        // (a billow's normal: toward the camera, out to its side, up on its upper half and a little down on its lower)
        const ex = nx * Sh.toward + cxr * Sh.side * sx, ey = sy > 0 ? Sh.top : Sh.bottom, ez = nz * Sh.toward + czr * Sh.side * sx, el = Math.hypot(ex, ey, ez);
        nor[i3] = ex / el; nor[i3 + 1] = ey / el; nor[i3 + 2] = ez / el;
        uv[i2] = u0 + ((flip ? -sx : sx) > 0 ? .5 : 0); uv[i2 + 1] = v0 + (sy > 0 ? .5 : 0);
        const c = p.tint ?? (p.kind === 'spray' ? spray : smoke); // (p.tint: a THREE.Color of its own, the trailer stunt layer's dust)
        col[i4] = c.r; col[i4 + 1] = c.g; col[i4 + 2] = c.b; col[i4 + 3] = Math.min(1, a);
        glow[i3] = lampColour.r * lit; glow[i3 + 1] = lampColour.g * lit; glow[i3 + 2] = lampColour.b * lit;
      }
      if (isOwn) { stats.shown++; stats.alpha += a; }
      n++;
    }
    for (const name of ['position', 'normal', 'uv', 'color', 'fcGlow']) mesh.geometry.attributes[name].needsUpdate = true;
    mesh.geometry.setDrawRange(0, n * 6);
    return n;
  }

  return {
    own, rest,
    /** The player's drawn car (its sprung body group): it writes the stencil his smoke is kept off. */
    setCar(body) {
      if (masked && masked !== body) masked.traverse(unmaskMesh);
      masked = body ?? null;
      masked?.traverse(maskMesh);
    },
    /** Test hooks: leave out the player's own smoke; paint his car flat magenta (to find its pixels). */
    hideOwn(on) { hideOwn = Boolean(on); },
    maskCar(on) {
      masked?.traverse((o) => {
        if (!o.isMesh) return;
        if (on && !o.userData.smokePaint) { o.userData.smokePaint = o.material; o.material = Array.isArray(o.material) ? o.material.map(() => flat) : flat; }
        else if (!on && o.userData.smokePaint) { o.material = o.userData.smokePaint; delete o.userData.smokePaint; }
      });
    },
    /** Per drawn frame: sim (tyre-smoke.mjs), car (the drawn player car's pose). */
    update(sim, car) {
      if (camera) camera.getWorldPosition(eye); else eye.set(0, 1e4, 0);
      // (a seated body or a door added since: marked too)
      masked?.traverse(maskMesh);
      // (smoke scatters the sky's light through itself: its shaded side is never dark; in the dark, street-lamp warm)
      const dark = darkness(), L = lightsNow();
      if (L.sky) sky.copy(L.sky.color).multiplyScalar(L.sky.intensity * SMOKE_VIEW.scatter); else sky.setRGB(0, 0, 0);
      sky.add(warm.copy(lamp).multiplyScalar(SMOKE_VIEW.lampMost * dark));
      const dim = dimness();
      ownGain = 1 + (SMOKE_VIEW.dimLift.alpha - 1) * dim;
      sky.addScalar(SMOKE_VIEW.dimLift.glow * dim);
      for (const m of [own.material, rest.material]) m.emissive.copy(sky);
      // (lamps: their share of light grows with the dark; the sun's forward scatter: its way in view space and its light)
      // (the street lamps are lit by the game's own night level when it is given (night-lights/plan.mjs nightLevel), else by the dark)
      const lit = night ? night() : dark;
      lampShare = lit > SMOKE_VIEW.lamps.from ? SMOKE_VIEW.lamps.strength * lit : 0;
      // Clear daylight needs no lamp search. Build once at dusk, before a
      // drift can put smoke into a pool of light, and reuse it across nights.
      if (lampShare > 0) grid ??= lampGrid(roads);
      if (L.sun && camera) {
        sunWay.copy(L.sun.position).sub(L.sun.target?.position ?? zeroV).normalize();
        shared.fcSunView.value.copy(sunWay).transformDirection(viewInv.copy(camera.matrixWorld).invert());
        shared.fcSunLight.value.copy(L.sun.color).multiplyScalar(L.sun.intensity * SMOKE_VIEW.backlit.strength * (1 - dark));
      } else shared.fcSunLight.value.setRGB(0, 0, 0);
      stats = { own: 0, shown: 0, alpha: 0, rest: 0, near: 0, zone: 0 };
      const mine = [], others = [];
      for (const p of sim.list) (p.owner === 'player' ? mine : others).push(p);
      // (back to front from the camera: a near puff is drawn over a far one)
      const far = (p) => (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
      mine.sort((a, b) => far(b) - far(a)); others.sort((a, b) => far(b) - far(a));
      stats.own = mine.length;
      if (hideOwn) own.geometry.setDrawRange(0, 0); else write(own, mine, car, true);
      stats.rest = write(rest, others, null, false);
    },
    info: () => ({ ...stats, lamps: grid?.size ?? 0, lampShare: +lampShare.toFixed(3), meanAlpha: stats.shown ? +(stats.alpha / stats.shown).toFixed(3) : 0, masked: Boolean(masked) }),
  };
}
