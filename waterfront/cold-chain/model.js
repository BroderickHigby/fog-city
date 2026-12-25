// The cold chain's things in the city (waterfront/cold-chain), built in code from a few shapes: the cargo riding in
// the cab (a jar of starter on the passenger's side of the dash, a strapped pallet of compute bricks on the rear deck)
// and a sign at each place (a loaf at the bakery counter, a chip at the pier, a slice of toast at Brioche Labs, a
// server rack at Pier 70) over a ring on the street where the cab stops, under a column of light in the run's color
// that shows from afar (waterfront/light-beam.js, the same as at a challenge). Original shapes, vertex colours, no
// texture: each thing is one mesh, one draw call.
//
// To see from the chase camera, without the card: the pallet glows as its chips heat up; the starter also rides in a jar
// as big as a barrel on the rear deck, where it sinks when it is cold and swells over the rim when it is hot. When
// something happens to the cargo (runs.mjs EVENTS), a veil of light goes up around the car, pale blue or orange.
//
// The cargo rides as a child of the cab's own body (index.js finds it), so it follows the car's pose, its pitch and
// roll and the renderer's smoothing exactly, with no lag.
import * as T from 'three';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';

/** The light column's height (m): over the roofs of the piers and the Wharf. */
const BEAM_M = 60;

/** One part: a three.js geometry moved into place and painted one colour, as plain arrays (non-indexed). */
function part(geometry, colour, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  const c = new T.Color(colour);
  const n = g.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colours[i * 3] = c.r; colours[i * 3 + 1] = c.g; colours[i * 3 + 2] = c.b; }
  return { p: g.attributes.position.array, n: g.attributes.normal.array, c: colours };
}
function merge(parts) {
  const count = parts.reduce((s, q) => s + q.p.length, 0);
  const position = new Float32Array(count), normal = new Float32Array(count), color = new Float32Array(count);
  let o = 0;
  for (const q of parts) { position.set(q.p, o); normal.set(q.n, o); color.set(q.c, o); o += q.p.length; }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  g.setAttribute('normal', new T.BufferAttribute(normal, 3));
  g.setAttribute('color', new T.BufferAttribute(color, 3));
  g.computeBoundingSphere();
  return g;
}
const box = (w, h, d) => new T.BoxGeometry(w, h, d);
const cyl = (r0, r1, h, n = 12) => new T.CylinderGeometry(r0, r1, h, n);
const HALF_PI = Math.PI / 2;

/** The starter's jar (metres, its foot at y 0): pale glass, the starter rising over the rim, a rubber band, a label. */
export function jarGeometry() {
  return merge([
    part(cyl(0.085, 0.085, 0.19, 14), '#b9d3d6', { y: 0.095 }),
    part(cyl(0.088, 0.088, 0.012, 14), '#d25a3c', { y: 0.12 }),
    part(new T.SphereGeometry(0.078, 14, 7, 0, Math.PI * 2, 0, HALF_PI), '#efe1bf', { y: 0.19, sy: 0.55 }),
    part(box(0.1, 0.06, 0.004), '#f4ead2', { y: 0.07, z: -0.087 }),
    part(box(0.1, 0.06, 0.004), '#f4ead2', { y: 0.07, z: 0.087 }),
    part(cyl(0.09, 0.09, 0.01, 14), '#6f7a7c', { y: 0.005 }),
  ]);
}

/** The big jar on the rear deck (its foot at y 0, as the small one in size: BIG makes it 0.5 m high): the glass, open at
 * the top, with a strap; and the starter in it, on its own, so that it can rise (its foot at the rim, 1 high at rest). */
export function bigJarGeometry() {
  return merge([
    part(cyl(0.085, 0.085, 0.19, 18), '#b9d3d6', { y: 0.095 }),
    part(cyl(0.09, 0.09, 0.014, 18), '#d25a3c', { y: 0.125 }),
    part(cyl(0.089, 0.089, 0.01, 18), '#e6f0f0', { y: 0.186 }),
    ...[-1, 1].flatMap((side) => [
      part(box(0.1, 0.066, 0.004), '#f4ead2', { y: 0.066, z: side * 0.087 }),
      part(new T.SphereGeometry(0.036, 12, 6), '#c98d4e', { y: 0.066, z: side * 0.09, sy: 0.62, sz: 0.1 }),
      ...[-0.016, 0, 0.016].map((x) => part(box(0.006, 0.022, 0.004), '#fff3d8', { x, y: 0.07, z: side * 0.0945, rz: 0.5 })),
    ]),
    part(cyl(0.092, 0.092, 0.012, 18), '#6f7a7c', { y: 0.006 }),
  ]);
}
/** (puffy, not a dome: one big bubble in the middle and seven around it, each its own size) */
export function starterGeometry() {
  const bubble = (r, colour, at) => part(new T.SphereGeometry(r, 12, 7), colour, at);
  const parts = [part(cyl(0.079, 0.079, 0.02, 18), '#ead9b0', { y: 0.004 }), bubble(0.056, '#f6ead0', { y: 0.026, x: 0.006 })];
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7, r = 0.031 + 0.005 * ((i * 3) % 4) / 3;
    parts.push(bubble(r, i % 2 ? '#efdfb8' : '#f6ead0', { x: Math.cos(a) * 0.052, y: 0.014, z: Math.sin(a) * 0.052 }));
  }
  return merge(parts);
}
const BIG = 2.7, RIM = 0.19;

/** The pallet of compute bricks (its foot at y 0, about 0.9 by 0.56 m: it fits a cab's rear deck): a wooden pallet,
 * six dark bricks with heat-sink fins and amber status lights, two yellow straps. */
export function crateGeometry() {
  const parts = [
    part(box(0.9, 0.07, 0.56), '#a07a4c', { y: 0.035 }),
    part(box(0.9, 0.012, 0.09), '#7d5d38', { y: 0.076, z: -0.22 }),
    part(box(0.9, 0.012, 0.09), '#7d5d38', { y: 0.076, z: 0.22 }),
  ];
  for (const x of [-0.29, 0, 0.29]) for (const z of [-0.13, 0.13]) {
    parts.push(part(box(0.27, 0.2, 0.24), '#2a2f35', { x, y: 0.18, z }));
    for (const fz of [-0.08, 0, 0.08]) parts.push(part(box(0.25, 0.035, 0.022), '#8a939b', { x, y: 0.297, z: z + fz }));
    parts.push(part(box(0.06, 0.022, 0.006), '#ffa53c', { x: x - 0.07, y: 0.2, z: z + (z < 0 ? -0.123 : 0.123) }));
  }
  for (const x of [-0.16, 0.16]) {
    parts.push(part(box(0.05, 0.008, 0.58), '#e0b13a', { x, y: 0.32 }));
    parts.push(part(box(0.05, 0.25, 0.008), '#e0b13a', { x, y: 0.195, z: -0.284 }));
    parts.push(part(box(0.05, 0.25, 0.008), '#e0b13a', { x, y: 0.195, z: 0.284 }));
  }
  return merge(parts);
}

/** The icon on a sign's face, on the face toward -z when `side` is -1, toward +z when 1. */
function icon(kind, side) {
  const z = side * 0.045, ry = side < 0 ? 0 : Math.PI;
  const at = (o) => ({ ...o, z: (o.z ?? 0) * -side + z, ry });
  if (kind === 'loaf') return [
    part(new T.SphereGeometry(0.2, 14, 8), '#c98d4e', at({ y: 2.31, sx: 1.25, sy: 0.62, sz: 0.22 })),
    ...[-0.1, 0, 0.1].map((x) => part(box(0.045, 0.13, 0.02), '#ecc895', at({ x, y: 2.36, z: 0.045, rz: 0.5 }))),
  ];
  if (kind === 'chip') return [
    part(box(0.34, 0.34, 0.03), '#2b3036', at({ y: 2.3 })),
    part(box(0.14, 0.14, 0.02), '#ffa53c', at({ y: 2.3, z: 0.02 })),
    ...[-0.11, 0, 0.11].flatMap((d) => [
      part(box(0.035, 0.06, 0.02), '#d9d2c0', at({ x: d, y: 2.5 })), part(box(0.035, 0.06, 0.02), '#d9d2c0', at({ x: d, y: 2.1 })),
      part(box(0.06, 0.035, 0.02), '#d9d2c0', at({ x: -0.2, y: 2.3 + d })), part(box(0.06, 0.035, 0.02), '#d9d2c0', at({ x: 0.2, y: 2.3 + d })),
    ]),
  ];
  if (kind === 'toast') return [
    part(box(0.36, 0.3, 0.03), '#c0843e', at({ y: 2.27 })),
    part(cyl(0.18, 0.18, 0.03, 14), '#c0843e', at({ y: 2.42, rx: HALF_PI, sx: 1, sz: 0.75 })),
    part(box(0.28, 0.24, 0.02), '#f0d29a', at({ y: 2.27, z: 0.015 })),
  ];
  // (the rack)
  return [
    part(box(0.3, 0.46, 0.03), '#3a4046', at({ y: 2.3 })),
    ...[-0.15, -0.05, 0.05, 0.15].map((dy) => part(box(0.22, 0.05, 0.02), '#7ce0c3', at({ y: 2.3 + dy, z: 0.02 }))),
  ];
}

/** The board's middle (m above the ground) and its size against the icons as drawn (a board of 0.94 m becomes 1.27 m). */
const BOARD_Y = 2.95, BOARD_SIZE = 1.35;
/**
 * A sign (its foot at y 0, its faces toward -z and +z), in two parts: { post } (a dark post, lit by the scene) and
 * { face } (a round board in the place's tone with its icon on both faces: unlit, so it reads in fog and at night).
 */
export function signGeometry(kind, tone) {
  const post = merge([
    part(cyl(0.16, 0.2, 0.08, 10), '#2a3034', { y: 0.04 }),
    part(cyl(0.045, 0.05, 2.4, 8), '#2a3034', { y: 1.2 }),
  ]);
  const face = merge([
    part(cyl(0.44, 0.44, 0.05, 20), tone, { y: 2.3, rx: HALF_PI }),
    part(cyl(0.47, 0.47, 0.04, 20), '#16272b', { y: 2.3, rx: HALF_PI }),
    ...icon(kind, -1), ...icon(kind, 1),
  ]);
  face.translate(0, -2.3, 0);
  face.scale(BOARD_SIZE, BOARD_SIZE, BOARD_SIZE);
  face.translate(0, BOARD_Y, 0);
  face.computeBoundingSphere();
  return { post, face };
}

/** The ring on the street where the cab stops (flat, its middle at the stop point). */
export function ringGeometry(tone) {
  return merge([part(new T.RingGeometry(2.7, 3.15, 40), tone, { rx: -HALF_PI })]);
}

/**
 * Where the cargo rides in a cab (`body`: the cab's body group; `model`: its glTF scene in it), in the body's frame:
 * { dough: [x, y, z] (the dash, in the passenger's corner), bricks: [x, y, z] (the rear deck) }. Read
 * once from the model itself, so a sports car's dash and deck work too: the steering wheel's place, the shell's box,
 * and a ray down onto the surface (the glass, and anything over the dash such as a roof, left out).
 */
export function cargoSpots(body, model) {
  body.updateWorldMatrix(true, true);
  const inv = new T.Matrix4().copy(body.matrixWorld).invert();
  const local = (p) => p.clone().applyMatrix4(inv);
  const wheelNode = model.getObjectByName('steering_wheel');
  const wheel = wheelNode ? local(wheelNode.getWorldPosition(new T.Vector3())) : new T.Vector3(-0.37, 1, -0.5);
  const shell = model.getObjectByName('body') ?? model;
  const box = new T.Box3(), part = new T.Box3(), m = new T.Matrix4();
  shell.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    part.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    box.union(part);
  });
  if (box.isEmpty()) box.set(new T.Vector3(-0.95, 0.1, -2.2), new T.Vector3(0.95, 1.5, 2.1));
  const ray = new T.Raycaster();
  const down = (x, z, maxY) => {
    const from = new T.Vector3(x, box.max.y + 1, z).applyMatrix4(body.matrixWorld);
    const to = new T.Vector3(x, box.min.y, z).applyMatrix4(body.matrixWorld);
    const dir = to.clone().sub(from);
    ray.set(from, dir.clone().normalize());
    ray.far = dir.length();
    for (const h of ray.intersectObject(model, true)) {
      if (!h.object.visible || /glass/i.test(h.object.material?.name ?? '')) continue;
      const y = local(h.point).y;
      if (y <= maxY) return y;
    }
    return null;
  };
  // (the jar: on the dash in the passenger's corner, clear of the middle of the windshield in the cabin camera, and
  // beside the passenger's headrest in the chase camera)
  const jx = Math.min(-wheel.x + 0.19, box.max.x - 0.36), jz = wheel.z - 0.34;
  const jy = down(jx, jz, wheel.y + 0.3) ?? wheel.y + 0.04;
  const dz = box.max.z - 0.42;
  const dy = down(0, dz, box.max.y) ?? box.max.y - 0.4;
  const r2 = (v) => Math.round(v * 1000) / 1000;
  return { dough: [r2(jx), r2(jy), r2(jz)], bricks: [0, r2(dy), r2(dz)], wheel: [r2(wheel.x), r2(wheel.y), r2(wheel.z)], box: [r2(box.min.z), r2(box.max.z), r2(box.max.y)] };
}

const material = (basic = false) => (basic
  ? new T.MeshBasicMaterial({ vertexColors: true })
  : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }));
function mesh(geometry, mat, name) {
  const m = new T.Mesh(geometry, mat);
  m.name = name;
  m.visible = false;
  m.matrixAutoUpdate = false;
  return m;
}

/** The pallet's glow at the shutdown (a deep orange: added to its own colors). */
const GLOW = Object.freeze([0.95, 0.2, 0.02]);

/**
 * The cargo in the cab. ride(kind, body, at, size, deck) puts the jar ('dough') or the pallet ('bricks') in `body` (the
 * cab's body group: the cargo follows its pose) at `at` ([x, y, z] in the cab's frame, facing -z), and with `deck` the big
 * jar there as well; drop() takes it out; heat(k), 0 cold to 1 hot, makes the pallet glow and the starter rise, so the
 * chase camera shows it without the card; info() { riding, kind, at }.
 */
export function createCargoModel() {
  const mat = material(), hot = material();
  const things = { dough: mesh(jarGeometry(), mat, 'Starter jar'), bricks: mesh(crateGeometry(), hot, 'Compute brick pallet') };
  const jar = mesh(bigJarGeometry(), mat, 'Starter barrel'), starter = mesh(starterGeometry(), mat, 'Starter');
  for (const m of [...Object.values(things), jar, starter]) m.castShadow = true;
  let riding = null, where = null, glow = 0;
  /** The starter in the big jar: sunk under the rim (cold), a low dome (right), swollen over the rim (hot). */
  function rise(k) {
    const wide = 1 + 0.75 * Math.max(0, k - 0.4);
    starter.scale.set(BIG * wide, BIG * (0.12 + 2.3 * k * k), BIG * wide);
    starter.updateMatrix();
  }
  return {
    heat(k) {
      const q = Math.round(Math.min(1, Math.max(0, k || 0)) * 40) / 40;
      if (q === glow) return;
      glow = q;
      if (riding === things.dough) rise(q);
      else hot.emissive.setRGB(GLOW[0] * q, GLOW[1] * q, GLOW[2] * q);
    },
    ride(kind, body, at, size = 1, deck = null) {
      const m = things[kind];
      if (!m || !body?.add) return false;
      if (riding && riding !== m) this.drop();
      if (m.parent !== body) body.add(m);
      m.position.set(at[0], at[1], at[2]);
      m.scale.setScalar(size);
      m.updateMatrix();
      m.visible = true;
      riding = m; where = at;
      if (kind === 'dough' && deck) {
        for (const [big, up] of [[jar, 0], [starter, RIM * BIG]]) {
          if (big.parent !== body) body.add(big);
          big.position.set(deck[0], deck[1] + up, deck[2]);
          big.scale.setScalar(BIG);
          big.updateMatrix();
          big.visible = true;
        }
        rise(glow);
      }
      return true;
    },
    drop() {
      this.heat(0);
      for (const m of [riding, jar, starter]) if (m) { m.visible = false; m.parent?.remove(m); }
      riding = null; where = null;
    },
    /** Is the cargo in this body now? */
    inside: (body) => Boolean(riding && riding.parent === body),
    info: () => ({ riding: Boolean(riding?.visible), kind: riding ? riding.name : null, at: where ? where.map((v) => +v.toFixed(2)) : null, glow,
      triangles: riding ? riding.geometry.attributes.position.count / 3 : 0 }),
    dispose() { this.drop(); for (const m of [...Object.values(things), jar, starter]) m.geometry.dispose(); mat.dispose(); hot.dispose(); },
  };
}

/**
 * The veil of light around the car while something happens to the cargo: pale blue for cold, orange for heat; it widens
 * and is gone in the event's two seconds. The light columns' own shader, so nothing new to compile. From inside (the
 * cabin camera) it does not show. show(x, y, z, k (0 to 1: how far through), cold); hide().
 */
export function createVeil(scene) {
  const veil = createBeam(beamGeometry(3.4, 2.6), '#ffffff');
  veil.name = 'Cold chain veil';
  veil.visible = false;
  scene?.add?.(veil);
  return {
    show(x, y, z, k, cold) {
      veil.position.set(x, y, z);
      veil.scale.setScalar(0.9 + 0.7 * k);
      veil.material.uniforms.color.value.set(cold ? '#a9dcff' : '#ff8a3c');
      veil.material.uniforms.opacity.value = 0.8 * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * k));
      veil.visible = true;
    },
    hide() { veil.visible = false; },
    info: () => veil.visible,
    dispose() { scene?.remove?.(veil); veil.geometry.dispose(); veil.material.dispose(); },
  };
}

/**
 * The signs and rings at the places, in `scene`. places: [{ id, kind ('loaf' | 'chip' | 'toast' | 'rack'), tone,
 * mark: { x, z }, stop: { x, z }, facing (compass radians: the sign's face looks that way) }]. show(id, y, yStop, far)
 * puts the sign (y: the ground there), the ring and a column of light over it (yStop: the ground there; `far` metres from
 * the camera, Infinity: no column) at that place; hide(id); info().
 */
export function createSigns(scene, places) {
  const mat = material(), flat = material(true), column = beamGeometry(BEAM_M);
  const signs = new Map();
  for (const p of places) {
    const g = signGeometry(p.kind, p.tone);
    const post = mesh(g.post, mat, 'Cold chain sign post ' + p.id), face = mesh(g.face, flat, 'Cold chain sign ' + p.id);
    post.castShadow = face.castShadow = true;
    const ring = mesh(ringGeometry(p.tone), flat, 'Cold chain ring ' + p.id);
    const beam = createBeam(column, p.tone);
    beam.name = 'Cold chain light ' + p.id;
    beam.visible = false;
    const parts = [post, face, ring];
    for (const m of [...parts, beam]) scene?.add?.(m);
    signs.set(p.id, { p, parts, beam, y: NaN, on: false });
  }
  return {
    show(id, y, yStop = y, far = Infinity) {
      const s = signs.get(id);
      if (!s) return;
      if (s.y !== y) {
        s.y = y;
        const [post, face, ring] = s.parts;
        for (const m of [post, face]) { m.position.set(s.p.mark.x, y, s.p.mark.z); m.rotation.set(0, -s.p.facing, 0); m.updateMatrix(); }
        ring.position.set(s.p.stop.x, yStop + 0.06, s.p.stop.z);
        ring.updateMatrix();
        s.beam.position.set(s.p.stop.x, yStop, s.p.stop.z);
      }
      if (Number.isFinite(far)) updateBeam(s.beam, far, { opacity: 0.95 });
      else s.beam.visible = false;
      if (!s.on) { s.on = true; for (const m of s.parts) m.visible = true; }
    },
    hide(id) { const s = signs.get(id); if (s?.on) { s.on = false; s.beam.visible = false; for (const m of s.parts) m.visible = false; } },
    hideAll() { for (const id of signs.keys()) this.hide(id); },
    info: () => [...signs.values()].filter((s) => s.on).map((s) => s.p.id + (s.beam.visible ? '+light' : '')),
    dispose() {
      for (const s of signs.values()) { scene?.remove?.(s.beam); s.beam.material.dispose(); for (const m of s.parts) { scene?.remove?.(m); m.geometry.dispose(); } }
      column.dispose(); mat.dispose(); flat.dispose();
    },
  };
}
