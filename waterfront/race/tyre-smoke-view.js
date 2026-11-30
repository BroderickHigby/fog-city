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

export const SMOKE_VIEW = Object.freeze({
  near: Object.freeze({ own: Object.freeze([.7, 2.5]), other: Object.freeze([.6, 2.4]) }), // m from the camera: gone, whole
  zone: Object.freeze({ from: -1.6, to: 2.6, side: .8, keep: .35 }), // m along the car (beside its body, from the rear axle forward), m past its side; the share kept
  along: .25, // the extra width of a particle seen side on to the trail
  smoke: '#ffffff', spray: '#dde5ea', lamp: '#ffd2a0', lampMost: .09, scatter: .18,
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
  const lattice = Array.from({ length: 4 }, () => Array.from({ length: 33 * 33 }, rnd));
  const noise = (k, x, y, f) => {
    const L = lattice[k], X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j;
    const at = (a, b) => L[((b & 31) * 33) + (a & 31)];
    const s = (t) => t * t * (3 - 2 * t);
    return at(i, j) * (1 - s(u)) * (1 - s(v)) + at(i + 1, j) * s(u) * (1 - s(v)) + at(i, j + 1) * (1 - s(u)) * s(v) + at(i + 1, j + 1) * s(u) * s(v);
  };
  for (let k = 0; k < 4; k++) {
    // (a low, wide billow: overlapping lobes along a base a third of the way up, smaller ones above)
    const lobes = [];
    const n = 6 + (k % 2) * 2;
    for (let i = 0; i < n; i++) {
      const x = .12 + .76 * (i + .2 + rnd() * .6) / n, y = .34 + rnd() * .12 + (Math.abs(x - .5) < .22 ? rnd() * .1 : 0);
      lobes.push([x, y, .13 + rnd() * .11, .55 + rnd() * .45]);
    }
    for (let i = 0; i < 3 + (k >> 1); i++) lobes.push([.25 + rnd() * .5, .52 + rnd() * .16, .09 + rnd() * .08, .35 + rnd() * .35]);
    const ox = (k % 2) * N, oy = Math.floor(k / 2) * N;
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const x = (px + .5) / N, y = 1 - (py + .5) / N; // y up
      let d = 0;
      for (const [lx, ly, r, a] of lobes) { const q = ((x - lx) ** 2 + ((y - ly) * 1.2) ** 2) / (r * r); d += a * Math.exp(-q * 1.3); }
      // (soft saturation: no flat white inside, the densest middle about 0.85)
      const core = 1 - Math.exp(-1.3 * d);
      const e = .5 * noise(k, x, y, 5) + .3 * noise(k, x + .3, y, 11) + .2 * noise(k, x, y + .7, 23);
      const grain = .5 * noise((k + 1) & 3, x, y, 9) + .5 * noise((k + 2) & 3, x + .5, y, 19);
      // (the thin outer part is eaten by the noise into wisps; the inside keeps a soft grain)
      const thin = 1 - smooth(.3, .78, core);
      let a = core * (1 - thin * (1 - smooth(.28, .72, e))) * (.78 + .22 * grain);
      // (the foot fades out below a sixth of the way up, and every side of the cell is clear)
      a *= smooth(.14, .3, y) * Math.min(1, x / .07, (1 - x) / .07) * smooth(0, .1, 1 - y);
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

export function createSmokeView(scene, camera) {
  const map = shapesTexture();
  const material = (own) => {
    const m = new T.MeshStandardMaterial({ color: '#ffffff', map, vertexColors: true, transparent: true, depthWrite: false, roughness: 1, metalness: 0, emissive: '#000000', side: T.DoubleSide, forceSinglePass: true });
    m.name = own ? 'race:tyre-smoke-own' : 'race:tyre-smoke';
    if (own) { m.stencilWrite = true; m.stencilWriteMask = 0; m.stencilFunc = T.NotEqualStencilFunc; m.stencilRef = STENCIL_CAR; m.stencilFuncMask = 0xff; }
    return m;
  };
  const C = TYRE_SMOKE.caps;
  const own = quadMesh(scene, C.player, material(true), 'race:tyre-smoke-own');
  const rest = quadMesh(scene, C.dax + C.other * 8, material(false), 'race:tyre-smoke');
  // (after the cars' glass: the stencil holds the whole drawn car when the player's smoke draws)
  own.renderOrder = 3; rest.renderOrder = 2;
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

  function write(mesh, list, car, isOwn) {
    const pos = mesh.geometry.attributes.position.array, nor = mesh.geometry.attributes.normal.array, uv = mesh.geometry.attributes.uv.array, col = mesh.geometry.attributes.color.array;
    const cap = pos.length / 12, Z = SMOKE_VIEW.zone, near = isOwn ? SMOKE_VIEW.near.own : SMOKE_VIEW.near.other;
    let n = 0;
    const fx = car ? Math.sin(car.heading) : 0, fz = car ? -Math.cos(car.heading) : 0;
    // (the camera's way to each particle, flattened: an upright quad faces it)
    for (const p of list) {
      if (n >= cap) break;
      const L = look(p);
      const cy = p.floor + L.mid;
      const dx = p.x - eye.x, dz = p.z - eye.z, dc = Math.hypot(dx, cy - eye.y, dz);
      let a = L.alpha * smooth(near[0], near[1], dc);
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
      const u0 = (p.shape % 2) * .5, v0 = Math.floor(p.shape / 2) * .5, flip = p.flip;
      for (let k = 0; k < 4; k++) {
        const sx = k % 2 ? 1 : -1, sy = k < 2 ? -1 : 1, i3 = (n * 4 + k) * 3, i2 = (n * 4 + k) * 2, i4 = (n * 4 + k) * 4;
        pos[i3] = p.x + cxr * w * sx; pos[i3 + 1] = cy + up * sy; pos[i3 + 2] = p.z + czr * w * sx;
        // (a billow's normal: toward the camera, out to its side, up on its upper half and a little down on its lower)
        const ex = nx * .7 + cxr * .45 * sx, ey = sy > 0 ? .6 : -.3, ez = nz * .7 + czr * .45 * sx, el = Math.hypot(ex, ey, ez);
        nor[i3] = ex / el; nor[i3 + 1] = ey / el; nor[i3 + 2] = ez / el;
        uv[i2] = u0 + ((flip ? -sx : sx) > 0 ? .5 : 0); uv[i2 + 1] = v0 + (sy > 0 ? .5 : 0);
        const c = p.kind === 'spray' ? spray : smoke;
        col[i4] = c.r; col[i4 + 1] = c.g; col[i4 + 2] = c.b; col[i4 + 3] = Math.min(1, a);
      }
      if (isOwn) { stats.shown++; stats.alpha += a; }
      n++;
    }
    for (const name of ['position', 'normal', 'uv', 'color']) mesh.geometry.attributes[name].needsUpdate = true;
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
      for (const m of [own.material, rest.material]) m.emissive.copy(sky);
      stats = { own: 0, shown: 0, alpha: 0, rest: 0, near: 0, zone: 0 };
      const mine = [], others = [];
      for (const p of sim.list) (p.owner === 'player' ? mine : others).push(p);
      stats.own = mine.length;
      if (hideOwn) own.geometry.setDrawRange(0, 0); else write(own, mine, car, true);
      stats.rest = write(rest, others, null, false);
    },
    info: () => ({ ...stats, meanAlpha: stats.shown ? +(stats.alpha / stats.shown).toFixed(3) : 0, masked: Boolean(masked) }),
  };
}
