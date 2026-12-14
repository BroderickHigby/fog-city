// The relics in the world: at most four at a time (rules.mjs LIVE_MAX), each a small object of its set
// turning on a dark museum base with a lit top, under a soft shaft of warm white light that is seen from
// 300 m (rules.mjs RELIC_LIGHT: every coloured column in the game already means something else).
//
// Cheap by construction: five draw calls a relic (the object, its base, the beam, the pool of light on the
// ground, the motes), unlit materials that take no fog, no light and no shadow, compiled once here so the first relic in
// view costs no hitch. Nothing is allocated in a frame. The base goes 1.2 m into the ground, so it also stands
// right on a slope; the pool of light is tilted to the slope once, when the relic is placed.
//
// What tells a relic from the other lights of the city (the Playground's columns are hard cylinders with a
// badge, additive, so they too look white by day): a soft shaft that breathes, and motes of light rising
// slowly round its foot, as if the thing down there were still giving off a little of the old money.
import * as T from 'three';
import { LIVE_MAX, RADAR_M, RELIC_LIGHT } from './rules.mjs';

const LIGHT = RELIC_LIGHT;
/** The beam's height (m) and where it starts above the ground (the top of the base). */
const BEAM_H = 80, BEAM_Y0 = 0.58;
/** The beam's half width (m) near, and how it widens far away so it stays some ten pixels wide (at most WIDEN_MAX x). */
const BEAM_HALF = 1.5, WIDEN_FROM = 90, WIDEN_MAX = 3.2;
/** The motes: how many, how high they rise (m), their size (m) and the distance inside which they are drawn. */
const MOTES = 16, MOTE_H = 9, MOTE_SIZE = 0.4, MOTE_M = 110;
/** The object and its base are drawn inside this distance (m); beyond it the beam alone is enough. */
const SOLID_M = 190;
/** The find: how long the burst plays (s). */
const BURST_S = 0.85;
/** Where the object floats: its middle above the ground (m). */
const OY = 1.52;

/** Collects pieces into one geometry with baked colours: a little shading by the face's direction stands in for a light. */
function builder() {
  const pos = [], col = [];
  const c = new T.Color(), n = new T.Vector3();
  return {
    /** One piece: `geo` moved by `at` (a Matrix4 or null), in one colour. `glow`: full colour, no shading. */
    add(geo, color, at = null, glow = false) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      if (at) g.applyMatrix4(at);
      g.computeVertexNormals();
      const p = g.attributes.position, nn = g.attributes.normal;
      c.set(color);
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        n.fromBufferAttribute(nn, i);
        const s = glow ? 1 : 0.64 + 0.3 * n.y + 0.08 * n.z;
        col.push(c.r * s, c.g * s, c.b * s);
      }
      if (g !== geo) g.dispose();
      geo.dispose();
      return this;
    },
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      return g;
    },
  };
}

const M = new T.Matrix4();
const at = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z);
/** A disc or coin facing the viewer (its axis along z). */
const facing = (x, y, z) => new T.Matrix4().makeTranslation(x, y, z).multiply(M.makeRotationX(Math.PI / 2));

/** The museum base every relic stands on: dark, with a lit top and a band of the relics' light under it. */
function addBase(b) {
  b.add(new T.CylinderGeometry(0.5, 0.58, 1.75, 20, 1, true), '#1b2529', at(0, -0.325, 0));
  b.add(new T.CylinderGeometry(0.5, 0.5, 0.02, 20), '#2a363b', at(0, 0.55, 0));
  b.add(new T.CylinderGeometry(0.43, 0.43, 0.02, 20), '#fff8ea', at(0, 0.565, 0), true);
  b.add(new T.CylinderGeometry(0.515, 0.515, 0.07, 20, 1, true), LIGHT, at(0, 0.47, 0), true);
}

/** A star with `points` tips in the x-y plane, `depth` thick. */
function starGeometry(points, outer, inner, depth) {
  const ring = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2, r = i % 2 ? inner : outer;
    ring.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const v = [], h = depth / 2;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
    v.push(0, 0, h, ax, ay, h, bx, by, h);              // front
    v.push(0, 0, -h, bx, by, -h, ax, ay, -h);           // back
    v.push(ax, ay, h, ax, ay, -h, bx, by, -h, ax, ay, h, bx, by, -h, bx, by, h); // edge
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  return g;
}

// One object a set, about a metre across, plain enough to read from a moving car.
const OBJECTS = {
  /** Dot-com: a beige box computer with a green screen. */
  dotcom(b) {
    b.add(new T.BoxGeometry(0.92, 0.16, 0.74), '#c9bfa2', at(0, OY - 0.42, 0));
    b.add(new T.BoxGeometry(0.8, 0.66, 0.7), '#ddd4b8', at(0, OY + 0.02, 0));
    b.add(new T.BoxGeometry(0.66, 0.52, 0.02), '#27302d', at(0, OY + 0.04, 0.351));
    b.add(new T.BoxGeometry(0.56, 0.42, 0.02), '#63e6b4', at(0, OY + 0.04, 0.357), true);
    b.add(new T.BoxGeometry(0.3, 0.035, 0.02), '#e8fff5', at(-0.09, OY + 0.17, 0.362), true);
    b.add(new T.BoxGeometry(0.2, 0.035, 0.02), '#e8fff5', at(-0.14, OY + 0.09, 0.362), true);
    b.add(new T.BoxGeometry(0.07, 0.045, 0.02), '#e8fff5', at(-0.205, OY + 0.01, 0.362), true);
    b.add(new T.BoxGeometry(0.28, 0.03, 0.02), '#3b3a33', at(0.2, OY - 0.42, 0.371));
    b.add(new T.BoxGeometry(0.5, 0.4, 0.02), '#b5ab8e', at(0, OY + 0.02, -0.351));
  },
  /** Web 2.0: a candy-pink starburst badge, glossy, the kind that said BETA. */
  web2(b) {
    b.add(starGeometry(14, 0.64, 0.52, 0.12), '#ff5fb4', at(0, OY, 0));
    for (const s of [1, -1]) {
      b.add(new T.CylinderGeometry(0.4, 0.4, 0.02, 28), '#fff1f8', facing(0, OY, s * 0.066), true);
      b.add(new T.CylinderGeometry(0.31, 0.31, 0.02, 28), '#ff8ccb', facing(0, OY, s * 0.072), true);
      b.add(new T.BoxGeometry(0.34, 0.07, 0.02), '#ffffff', at(0, OY + 0.05, s * 0.08), true);
      b.add(new T.BoxGeometry(0.22, 0.05, 0.02), '#ffffff', at(0, OY - 0.07, s * 0.08), true);
    }
  },
  /** App Rush: a phone with a bright screen of app squares. */
  apps(b) {
    b.add(new T.BoxGeometry(0.56, 1.02, 0.07), '#1d2327', at(0, OY, 0));
    b.add(new T.BoxGeometry(0.48, 0.9, 0.012), '#96f3d1', at(0, OY, 0.037), true);
    const icons = ['#ff8a6b', '#62b8ff', '#f7c774', '#b99bff', '#ff5fb4', '#ffffff', '#62b8ff', '#ff8a6b', '#f7c774', '#ffffff', '#b99bff', '#ff5fb4'];
    for (let i = 0; i < 12; i++) b.add(new T.BoxGeometry(0.105, 0.105, 0.012), icons[i], at(-0.145 + (i % 3) * 0.145, OY + 0.3 - Math.floor(i / 3) * 0.165, 0.045), true);
    b.add(new T.BoxGeometry(0.16, 0.025, 0.012), '#16272b', at(0, OY - 0.4, 0.045), true);
    b.add(new T.BoxGeometry(0.48, 0.9, 0.012), '#2c363b', at(0, OY, -0.037));
    b.add(new T.CylinderGeometry(0.055, 0.055, 0.02, 14), '#0e1213', facing(-0.15, OY + 0.36, -0.045));
  },
  /** Crypto Winter: a gold coin on its edge with a stamped diamond. */
  crypto(b) {
    b.add(new T.CylinderGeometry(0.58, 0.58, 0.11, 30), '#f7c774', facing(0, OY, 0));
    for (const s of [1, -1]) {
      b.add(new T.CylinderGeometry(0.46, 0.46, 0.02, 30), '#d99f34', facing(0, OY, s * 0.056));
      b.add(new T.BoxGeometry(0.34, 0.34, 0.02), '#fff0b8', at(0, OY, s * 0.066).multiply(new T.Matrix4().makeRotationZ(Math.PI / 4)), true);
      b.add(new T.BoxGeometry(0.16, 0.16, 0.02), '#d99f34', at(0, OY, s * 0.072).multiply(new T.Matrix4().makeRotationZ(Math.PI / 4)));
    }
  },
  /** AI Gold Rush: a chip with gold pins and a lit violet die. */
  ai(b) {
    b.add(new T.BoxGeometry(0.76, 0.76, 0.1), '#272b35', at(0, OY, 0));
    for (const s of [1, -1]) {
      b.add(new T.BoxGeometry(0.36, 0.36, 0.02), '#b99bff', at(0, OY, s * 0.056), true);
      b.add(new T.BoxGeometry(0.16, 0.16, 0.02), '#f4eeff', at(0, OY, s * 0.062), true);
    }
    for (let i = 0; i < 6; i++) {
      const o = -0.3 + i * 0.12;
      b.add(new T.BoxGeometry(0.05, 0.12, 0.04), '#f7c774', at(o, OY + 0.43, 0), true);
      b.add(new T.BoxGeometry(0.05, 0.12, 0.04), '#f7c774', at(o, OY - 0.43, 0), true);
      b.add(new T.BoxGeometry(0.12, 0.05, 0.04), '#f7c774', at(0.43, OY + o, 0), true);
      b.add(new T.BoxGeometry(0.12, 0.05, 0.04), '#f7c774', at(-0.43, OY + o, 0), true);
    }
  },
};

/** The object of one set (it turns, and on a find it flies up into its light). */
export function relicGeometry(setId) {
  const b = builder();
  (OBJECTS[setId] ?? OBJECTS.dotcom)(b);
  return b.build();
}
/** The museum base all the relics share (it stays, and sinks away on a find). */
export function baseGeometry() {
  const b = builder();
  addBase(b);
  return b.build();
}

/**
 * The beam: a vertical strip that the view turns to the camera every frame, soft at both edges (alpha 0 at
 * the sides, a bright warm-white core) and fading to nothing at the top. Plain alpha, not additive, so it
 * also shows against a bright day sky; it takes no fog, so it leads through the fog too.
 */
function beamGeometry() {
  const xs = [-1, -0.55, -0.2, 0, 0.2, 0.55, 1];
  const across = [0, 0.26, 0.72, 1, 0.72, 0.26, 0];
  const ys = [0, 1.3, 4.5, 14, 36, BEAM_H];
  const up = [0.75, 1, 0.82, 0.5, 0.2, 0];
  const core = new T.Color('#fffaf0'), edge = new T.Color(LIGHT);
  const pos = [], col = [], idx = [];
  for (let j = 0; j < ys.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const c = Math.abs(xs[i]) < 0.3 ? core : edge;
      pos.push(xs[i] * BEAM_HALF, BEAM_Y0 + ys[j], 0);
      col.push(c.r, c.g, c.b, across[i] * up[j]);
    }
  }
  const W = xs.length;
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** The pool of light on the ground round the base: brightest at the base, gone at 3 m. */
function poolGeometry() {
  const SEG = 28, R = [0.55, 1.4, 3];
  const A = [0.5, 0.22, 0];
  const c = new T.Color(LIGHT);
  const pos = [0, 0, 0], col = [c.r, c.g, c.b, 0.55], idx = [];
  for (let k = 0; k < R.length; k++) {
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      pos.push(Math.cos(a) * R[k], 0, Math.sin(a) * R[k]);
      col.push(c.r, c.g, c.b, A[k]);
    }
  }
  for (let i = 0; i < SEG; i++) idx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  for (let k = 0; k < R.length - 1; k++) {
    for (let i = 0; i < SEG; i++) {
      const a = 1 + k * SEG + i, b = 1 + k * SEG + ((i + 1) % SEG), c2 = a + SEG, d = b + SEG;
      idx.push(a, b, d, a, d, c2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** The motes: one small geometry all relics share (their animation is the same; the relics stand 150 m apart). */
function moteGeometry() {
  const g = new T.BufferGeometry();
  const pos = new Float32Array(MOTES * 3), col = new Float32Array(MOTES * 4);
  const c = new T.Color(LIGHT);
  for (let i = 0; i < MOTES; i++) { col[i * 4] = c.r; col[i * 4 + 1] = c.g; col[i * 4 + 2] = c.b; }
  g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('color', new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage));
  // (fixed bounds: the motes never leave this column, so nothing is measured in a frame)
  g.boundingSphere = new T.Sphere(new T.Vector3(0, BEAM_Y0 + MOTE_H / 2, 0), MOTE_H / 2 + 1.5);
  return g;
}
/** Each mote's own pace: where in its climb it starts, how fast it climbs, how far out it turns (fixed, no dice). */
const MOTE_SEED = Array.from({ length: MOTES }, (_, i) => ({
  start: (i * 0.618034) % 1, speed: 0.55 + ((i * 7) % 5) * 0.12, r: 0.22 + ((i * 3) % 7) * 0.1, a: i * 2.39996,
}));

/** A soft round dot for the motes, made here (no file to load). */
function dotTexture() {
  const N = 32, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1, r2 = dx * dx + dy * dy;
    const k = (y * N + x) * 4, a = r2 >= 1 ? 0 : (1 - r2) * (1 - r2);
    data[k] = data[k + 1] = data[k + 2] = 255; data[k + 3] = Math.round(255 * a);
  }
  const t = new T.DataTexture(data, N, N, T.RGBAFormat);
  t.magFilter = t.minFilter = T.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * `ground(x, z)` gives the height. `showAll` (?relics=show): beams are seen from any distance. `idle(fn)`
 * runs fn in idle time (default requestIdleCallback; a test passes its own).
 * Returns { sync(live), found(index), frame(dt, x, z), info(), dispose() }.
 */
export function createRelicView({ scene, camera = null, renderer = null, ground = () => 0, relics, showAll = false, idle = null }) {
  const root = new T.Group();
  root.name = 'Relics';
  const solids = new Map();
  const solidOf = (setId) => { let g = solids.get(setId); if (!g) solids.set(setId, g = relicGeometry(setId)); return g; };
  const baseGeo = baseGeometry();
  const beamGeo = beamGeometry();
  const poolGeo = poolGeometry();
  const ringGeo = new T.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
  const solidMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const beamMat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false, side: T.DoubleSide });
  const ringMat = new T.MeshBasicMaterial({ color: LIGHT, transparent: true, depthWrite: false, toneMapped: false, fog: false, blending: T.AdditiveBlending, side: T.DoubleSide });
  const moteGeo = moteGeometry();
  const dot = dotTexture();
  const moteMat = new T.PointsMaterial({ size: MOTE_SIZE, sizeAttenuation: true, map: dot, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const ring = new T.Mesh(ringGeo, ringMat);
  ring.renderOrder = 13;
  root.add(ring);

  const slots = [];
  for (let i = 0; i < LIVE_MAX; i++) {
    const group = new T.Group();
    const solid = new T.Mesh(solidOf('dotcom'), solidMat);
    const base = new T.Mesh(baseGeo, solidMat);
    const glow = beamMat.clone(); // (one per relic: its own opacity; the beam and the pool share it)
    const beam = new T.Mesh(beamGeo, glow);
    const pool = new T.Mesh(poolGeo, glow);
    const sparks = moteMat.clone(); // (its own opacity, for the burst)
    const motes = new T.Points(moteGeo, sparks);
    beam.renderOrder = 12; pool.renderOrder = 11; motes.renderOrder = 13;
    pool.position.y = 0.12;
    group.add(solid, beam, pool, motes, base);
    root.add(group);
    slots.push({ group, solid, base, beam, pool, motes, glow, sparks, index: -1, x: 0, z: 0, d: Infinity, state: 'free', t: 0, phase: i * 1.7 });
  }
  scene.add(root);
  // (compile while every piece is visible: a hidden mesh's material is skipped. The relics' root is its own
  // scene here: the materials are unlit, so the city's lights do not change their programs, and the walk
  // over the whole city is saved. With the game's shader gate the compile runs in the background.)
  let compiled = false;
  try {
    if (renderer?.compile && camera) { renderer.compile(root, camera); compiled = true; }
    renderer?.initTexture?.(dot);
  } catch (error) { console.warn('[relics] compile', error); }
  ring.visible = false;
  for (const s of slots) s.group.visible = false;
  // (the other sets' shapes, about 1.5 ms each to build, are made in idle time, one a slice, so the first
  // relic of a new set costs nothing when it comes into range; solidOf still builds one that is not made yet)
  const waiting = Object.keys(OBJECTS).filter((id) => !solids.has(id));
  let stopped = false;
  const later = idle ?? ((fn) => {
    if (globalThis.requestIdleCallback) return globalThis.requestIdleCallback(fn, { timeout: 3000 });
    const t = setTimeout(fn, 250);
    t?.unref?.();
  });
  const buildNext = () => {
    if (stopped) return;
    const id = waiting.shift();
    if (id !== undefined) solidOf(id);
    if (waiting.length) later(buildNext);
  };
  if (waiting.length) later(buildNext);

  function free(s) { s.state = 'free'; s.index = -1; s.d = Infinity; s.group.visible = false; }

  function place(s, index) {
    const r = relics[index];
    s.index = index; s.x = r.x; s.z = r.z; s.state = 'live'; s.t = 0; s.d = Infinity;
    s.solid.geometry = solidOf(r.set);
    s.solid.scale.setScalar(1); s.solid.position.y = 0; s.solid.rotation.y = (index * 1.7) % (Math.PI * 2);
    s.base.position.y = 0; s.base.visible = false;
    const y = ground(r.x, r.z);
    s.group.position.set(r.x, y, r.z);
    // (the pool lies on the slope: its tilt from the ground 1.5 m to each side, once)
    const sx = (ground(r.x + 1.5, r.z) - ground(r.x - 1.5, r.z)) / 3, sz = (ground(r.x, r.z + 1.5) - ground(r.x, r.z - 1.5)) / 3;
    s.pool.rotation.set(Number.isFinite(sz) ? -Math.atan(sz) : 0, 0, Number.isFinite(sx) ? Math.atan(sx) : 0);
    s.glow.opacity = 0; s.sparks.opacity = 1;
    s.beam.visible = false; s.pool.visible = false; s.solid.visible = false; s.motes.visible = false;
    s.beam.scale.set(1, 1, 1); s.motes.scale.set(1, 1, 1);
    s.group.visible = true;
  }

  /** Show exactly the relics in `live` (indices, -1 for none). A relic whose burst is playing keeps its place. */
  function sync(live) {
    for (const s of slots) {
      if (s.state !== 'live') continue;
      let keep = false;
      for (let k = 0; k < live.length; k++) if (live[k] === s.index) { keep = true; break; }
      if (!keep) free(s);
    }
    for (let k = 0; k < live.length; k++) {
      const index = live[k];
      if (index < 0) continue;
      let has = false, empty = null;
      for (const s of slots) { if (s.index === index) has = true; else if (!empty && s.state === 'free') empty = s; }
      if (!has && empty) place(empty, index);
    }
  }

  /**
   * The relic was picked up: play its burst, then give the place back. A relic that was not drawn yet (the
   * car was put right on it) takes a free place, or the place of the farthest one. True when it bursts.
   */
  function found(index) {
    let s = null;
    for (const q of slots) if (q.index === index && q.state === 'live') s = q;
    if (!s) {
      for (const q of slots) if (q.state === 'free') { s = q; break; }
      if (!s) for (const q of slots) if (q.state === 'live' && (!s || q.d > s.d)) s = q;
      if (!s) return false;
      place(s, index);
    }
    s.state = 'found'; s.t = 0;
    s.solid.visible = true; s.base.visible = true;
    ring.position.set(s.x, s.group.position.y + 0.35, s.z);
    ring.scale.setScalar(1); ringMat.opacity = 0.95; ring.visible = true;
    return true;
  }

  let clock = 0;
  const motePos = moteGeo.attributes.position, moteCol = moteGeo.attributes.color;
  /** The motes climb: written once a frame into the one geometry every relic shares. */
  function climb() {
    const p = motePos.array, c = moteCol.array, turn = clock * 0.6;
    for (let i = 0; i < MOTES; i++) {
      const m = MOTE_SEED[i];
      const u = (m.start + clock * m.speed / MOTE_H) % 1;
      const r = m.r * (0.7 + 0.6 * u), a = m.a + turn;
      p[i * 3] = Math.cos(a) * r; p[i * 3 + 1] = BEAM_Y0 + 0.2 + u * MOTE_H; p[i * 3 + 2] = Math.sin(a) * r;
      c[i * 4 + 3] = Math.min(1, u / 0.12) * (1 - u) * (1 - u) * 0.95;
    }
    motePos.needsUpdate = true; moteCol.needsUpdate = true;
  }

  /** Once a frame. (x, z): where the picture is taken from (the camera). */
  function frame(dt, x, z) {
    clock += dt;
    let motes = false;
    for (const s of slots) {
      if (s.state === 'free') continue;
      const dx = x - s.x, dz = z - s.z, d = Math.sqrt(dx * dx + dz * dz);
      s.d = d;
      // (the strip faces the camera: turned about the vertical only)
      s.beam.rotation.y = Math.atan2(dx, dz);
      if (s.state === 'found') {
        s.t += dt;
        const p = Math.min(1, s.t / BURST_S);
        // (up and away into its own light, fast, shrinking: the car drives on through the place without the
        // thing growing in front of the camera)
        s.solid.rotation.y += dt * (2 + 18 * p);
        s.solid.scale.setScalar((1 + 0.22 * Math.sin(Math.PI * Math.min(1, p / 0.25))) * (1 - p) * (1 - p));
        s.solid.position.y = 6 * (1 - (1 - p) * (1 - p) * (1 - p));
        s.base.position.y = -1.9 * p * p;
        s.beam.visible = true; s.pool.visible = true; s.motes.visible = true; motes = true;
        s.glow.opacity = 1 - p;
        s.sparks.opacity = 1 - p * p;
        s.beam.scale.set(1 + 2.2 * p, 1, 1);
        s.motes.scale.set(1 + 2.5 * p, 1 + 3 * p, 1 + 2.5 * p);
        ring.scale.setScalar(1 + 7 * p);
        ringMat.opacity = 0.95 * (1 - p) * (1 - p);
        if (p >= 1) { ring.visible = false; free(s); }
        continue;
      }
      // The beam: in view from the radar's range, stronger near, softer right at the relic so the object
      // shows, and breathing slowly (nothing else in the city does), so the eye takes it for something alive.
      const fade = showAll ? 1 : clamp((RADAR_M + 20 - d) / 50, 0, 1);
      const near = clamp(1 - d / RADAR_M, 0, 1);
      const breath = 0.84 + 0.16 * Math.sin(clock * 1.9 + s.phase);
      const opacity = fade * (0.72 + 0.28 * near) * clamp(d / 16, 0.12, 1) * breath; // (thin when the camera is in it: no veil)
      const on = opacity > 0.01;
      s.beam.visible = on; s.pool.visible = on && d < SOLID_M;
      s.motes.visible = on && d < MOTE_M;
      if (s.motes.visible) motes = true;
      if (on) {
        s.glow.opacity = opacity;
        // (wider far away, so it stays about ten pixels wide; taller too in the show-all mode)
        const w = d > WIDEN_FROM ? d / WIDEN_FROM : 1;
        s.beam.scale.set(showAll ? w : Math.min(w, WIDEN_MAX), showAll ? Math.max(1, d / 500) : 1, 1);
      }
      s.solid.visible = s.base.visible = d < SOLID_M;
      if (s.solid.visible) s.solid.rotation.y += dt * 0.8;
    }
    if (motes) climb();
  }

  return {
    sync, found, frame, root,
    info: () => ({ compiled, shapes: solids.size, live: slots.filter((s) => s.state !== 'free').map((s) => ({ id: relics[s.index]?.id ?? null, state: s.state, y: +s.group.position.y.toFixed(2), beam: s.beam.visible ? +s.glow.opacity.toFixed(2) : 0, solid: s.solid.visible, motes: s.motes.visible, d: Math.round(s.d) })) }),
    dispose() {
      stopped = true;
      scene.remove(root);
      for (const g of solids.values()) g.dispose();
      baseGeo.dispose(); beamGeo.dispose(); poolGeo.dispose(); ringGeo.dispose(); moteGeo.dispose(); dot.dispose();
      solidMat.dispose(); beamMat.dispose(); ringMat.dispose(); moteMat.dispose();
      for (const s of slots) { s.glow.dispose(); s.sparks.dispose(); }
    },
  };
}
