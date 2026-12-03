// Sparks and debris for the trailer's wreck (wreck.mjs). Every piece is a function of shot time, worked out from
// the wreck's own frames and a fixed seed when the shot is staged, so a frame at time t is the same in every take
// and at any frame rate (the capture films at 120 frames a second of game time).
//  - sparks: short hot streaks off the kerb at the clip, off each hard landing and off the roof and sides while the
//    body slides on the road; they fly, fall and cool from yellow-white to orange in 0.15 to 0.6 s;
//  - debris: bits of trim, glass, a mirror and a wheel cover thrown off at the clip, the trip and each landing; they
//    fly, land, skid and lie on the road for the rest of the shot.
import * as T from 'three';
import { seeded } from './wreck.mjs';
import { debrisPlan, debrisAt, DEBRIS_KINDS } from './stunt/wreck-debris.mjs';

const G = 9.81;
const MAX_SPARKS = 1400;
const THROWN = 7; // the debris kinds thrown at random (v1); the stunt layer's bumper (kind 7) only by `parts`

/**
 * sim: simulateWreck(); place(a, c) → { x, y (the road), z, heading } on the route; seed: the shot's seed.
 * Returns { group, update(t), info() }.
 */
export function createWreckFx(scene, sim, place, { seed = 2812, parts = false } = {}) {
  const rand = seeded(seed ^ 0x5eed);
  const at = (a, c, up = 0) => { const p = place(a, c); return [p.x, p.y + up, p.z]; };
  const dirOf = (a) => { const p = place(a, 0); return [Math.sin(p.heading), -Math.cos(p.heading), Math.cos(p.heading), Math.sin(p.heading)]; };
  // ---------------------------------------------------------------- sparks (from the wreck's frames)
  const sparks = [];
  const emit = (t, a, c, n, speed, spread, upMax) => {
    const [fx, fz, rx, rz] = dirOf(a);
    for (let k = 0; k < n && sparks.length < MAX_SPARKS; k++) {
      const along = speed * (.4 + .6 * rand()), side = (rand() - .5) * spread, up = .4 + rand() * upMax;
      const p = at(a + (rand() - .5) * 1.6, c + (rand() - .5) * 1.4, .05);
      sparks.push({ t0: t + rand() * .004, p, v: [fx * along + rx * side, up, fz * along + rz * side], life: .15 + rand() * .45 });
    }
  };
  // (the stunt layer, `parts`: no 1 px lines here; its sparks are the landing tunes' ribbons, stunt/wreck-sparks.mjs, drawn
  // by stunt-fx.js through wreck-stunt.js; wreck test 2 verdict note 5)
  let prev = null;
  if (!parts) for (const f of sim.frames) {
    if (prev && f.scrape > 0 && f.phase !== 'cruise') {
      const v = f.v, n = Math.round(f.scrape * (f.phase === 'roll' ? 7 : 1.5));
      if (n) emit(f.t, f.a, f.c, n, Math.min(16, v * .75), 3 + v * .1, 2.2);
    }
    prev = f;
  }
  if (!parts) for (const e of sim.events) {
    if (e.kind === 'clip') emit(e.t, e.a + 1.5, e.c + .4, 90, e.speed * .7, 4, 2.5);
    if (e.kind === 'trip') emit(e.t, e.a, e.c, 40, e.speed * .6, 5, 2);
    if (e.kind === 'hit') emit(e.t, e.a, e.c, Math.round(30 + 12 * e.speed), Math.max(4, (e.slide ?? 4) * .8), 6, 1.5 + e.speed * .3);
  }
  sparks.sort((p, q) => p.t0 - q.t0);
  const sparkPos = new Float32Array(sparks.length * 6), sparkCol = new Float32Array(sparks.length * 6);
  const sparkGeo = new T.BufferGeometry();
  sparkGeo.setAttribute('position', new T.BufferAttribute(sparkPos, 3).setUsage(T.DynamicDrawUsage));
  sparkGeo.setAttribute('color', new T.BufferAttribute(sparkCol, 3).setUsage(T.DynamicDrawUsage));
  const sparkMat = new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  const sparkLines = new T.LineSegments(sparkGeo, sparkMat);
  sparkLines.frustumCulled = false; sparkLines.name = 'trailer-wreck-sparks';

  // ---------------------------------------------------------------- debris (thrown at the clip, the trip, the hits)
  const kinds = [
    { size: [.22, .03, .12], color: 0x14161a, rough: .7, metal: 0 }, // black trim
    { size: [.12, .01, .09], color: 0xbfd6e6, rough: .05, metal: .2, glass: true }, // glass
    { size: [.09, .01, .07], color: 0xbfd6e6, rough: .05, metal: .2, glass: true },
    { size: [.3, .02, .1], color: 0xd23a2a, rough: .35, metal: .3 }, // painted panel bit (his red)
    { size: [.16, .12, .1], color: 0x202226, rough: .5, metal: .1 }, // the mirror
    { size: [.36, .05, .36], color: 0x9aa0a6, rough: .25, metal: .9, disc: true }, // a wheel cover
    { size: [.08, .03, .05], color: 0xff7a1a, rough: .4, metal: 0 }, // indicator lens
    // (the stunt layer's parts, `parts`: the front bumper and a second mirror torn off at the first hard hits; trailer only)
    { size: [1.6, .22, .2], color: 0x9c0d5a, rough: .5, metal: .2 }, // the bumper (his paint, in the shade of the dusk)
  ];
  const pieces = [];
  const throwBits = (e, n, power) => {
    const [fx, fz, rx, rz] = dirOf(e.a);
    for (let k = 0; k < n; k++) {
      const kind = k === 0 && e.kind === 'trip' ? 5 : k === 1 && e.kind === 'clip' ? 4 : Math.floor(rand() * THROWN); // (THROWN: the seven kinds of v1; the stunt parts are thrown on their own)
      if (kind === 5 && pieces.some((p) => p.kind === 5)) continue;
      const along = (e.speed ?? 10) * (.25 + .5 * rand()) * power, side = (rand() - .5) * 7 * power, up = 1 + rand() * 4.5 * power;
      const da = (rand() - .5) * 2, dc = (rand() - .5) * 2, p0 = at(e.a + da, e.c + dc, .4 + rand() * .6), road = place(e.a + da, e.c + dc).y;
      pieces.push({ kind, t0: e.t, p0, road, v: [fx * along + rx * side, up, fz * along + rz * side], spin: [(rand() - .5) * 26, (rand() - .5) * 26, (rand() - .5) * 26], mu: .45 + rand() * .3 });
    }
  };
  for (const e of sim.events) {
    if (e.kind === 'clip') throwBits(e, 6, .8);
    if (e.kind === 'trip') throwBits(e, 8, 1);
    if (e.kind === 'hit') throwBits(e, Math.round(4 + e.speed * 2), .7);
  }
  // (the stunt layer, `parts`: wreck test 2. Small irregular pieces, three times as many, a mirror off each side, a hubcap
  // and a shower of windscreen glass (stunt/wreck-debris.mjs); no bumper beam. The v1 pieces above stay as they were
  // without `parts`.)
  const stunt = parts ? debrisPlan(sim, place, seed) : null;
  const group = new T.Group();
  group.name = 'trailer-wreck-fx';
  group.add(sparkLines);
  const meshes = stunt ? DEBRIS_KINDS.map((k, i) => {
    const m = new T.InstancedMesh(debrisGeometry(k, i), debrisMaterial(k), Math.max(1, stunt.pieces.filter((p) => p.kind === i).length));
    m.count = 0; m.frustumCulled = false; m.castShadow = !k.glass; m.name = 'trailer-wreck-debris-' + k.name;
    group.add(m);
    return m;
  }) : kinds.map((k, i) => {
    const geo = k.disc ? new T.CylinderGeometry(k.size[0] / 2, k.size[0] / 2, k.size[1], 14) : new T.BoxGeometry(...k.size);
    const mat = new T.MeshStandardMaterial({ color: k.color, roughness: k.rough, metalness: k.metal, transparent: Boolean(k.glass), opacity: k.glass ? .55 : 1 });
    const count = Math.max(1, pieces.filter((p) => p.kind === i).length);
    const m = new T.InstancedMesh(geo, mat, count);
    m.count = 0; m.frustumCulled = false; m.castShadow = !k.glass; m.name = 'trailer-wreck-debris-' + i;
    group.add(m);
    return m;
  });
  group.visible = false;
  scene.add(group);

  // A piece at shot time t: flies, lands, skids to rest (closed form: the same t gives the same place).
  const mtx = new T.Matrix4(), q = new T.Quaternion(), e3 = new T.Euler(), sc = new T.Vector3(1, 1, 1), ss = new T.Vector3(), pos = new T.Vector3();
  function pieceAt(p, t) {
    const dt = t - p.t0;
    const ground = p.road; // (the road under the throw point: this straight is flat)
    const tLand = (p.v[1] + Math.sqrt(p.v[1] * p.v[1] + 2 * G * Math.max(0, p.p0[1] - ground))) / G;
    if (dt <= tLand) {
      const k = Math.min(1, dt / tLand);
      return { x: p.p0[0] + p.v[0] * dt, y: p.p0[1] + p.v[1] * dt - G * dt * dt / 2, z: p.p0[2] + p.v[2] * dt, rot: p.spin.map((w) => w * dt), k };
    }
    const vh = Math.hypot(p.v[0], p.v[2]) * .55, stop = vh / (p.mu * G), u = Math.min(dt - tLand, stop);
    const d = vh * u - p.mu * G * u * u / 2, nx = p.v[0] / (Math.hypot(p.v[0], p.v[2]) || 1), nz = p.v[2] / (Math.hypot(p.v[0], p.v[2]) || 1);
    const lx = p.p0[0] + p.v[0] * tLand, lz = p.p0[2] + p.v[2] * tLand;
    const r = p.spin.map((w, i) => (i === 1 ? w * (tLand + u * .5) : Math.round(w * tLand / Math.PI) * Math.PI));
    return { x: lx + nx * d, y: ground + kinds[p.kind].size[1] / 2 + .01, z: lz + nz * d, rot: r, k: 1 };
  }

  let lastT = -1, shown = 0, live = 0;
  function update(t) {
    group.visible = t >= sim.clipAt - .05;
    if (!group.visible || t === lastT) return;
    lastT = t;
    // sparks: a streak from where it was 1/60 s ago to where it is, hot to cool
    let n = 0;
    for (const s of sparks) {
      if (s.t0 > t) break;
      const dt = t - s.t0;
      if (dt > s.life) continue;
      const head = (d) => [s.p[0] + s.v[0] * d, Math.max(s.p[1] - .04, s.p[1] + s.v[1] * d - G * d * d / 2), s.p[2] + s.v[2] * d];
      const a = head(dt), b = head(Math.max(0, dt - .018));
      const heat = 1 - dt / s.life;
      const r = 1.6 * heat + .4, g = .9 * heat * heat + .25 * heat, bl = .45 * heat * heat * heat;
      sparkPos.set(a, n * 6); sparkPos.set(b, n * 6 + 3);
      sparkCol.set([r, g, bl], n * 6); sparkCol.set([r * .5, g * .4, bl * .2], n * 6 + 3);
      n++;
    }
    live = n;
    sparkGeo.setDrawRange(0, n * 2);
    sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true;
    // debris
    const counts = meshes.map(() => 0);
    shown = 0;
    if (stunt) {
      for (const p of stunt.pieces) {
        if (p.t0 > t) continue;
        const s = debrisAt(p, t), m = meshes[p.kind];
        e3.set(s.rot[0], s.rot[1], s.rot[2]); q.setFromEuler(e3); pos.set(s.x, s.y, s.z); ss.setScalar(p.s);
        mtx.compose(pos, q, ss);
        m.setMatrixAt(counts[p.kind]++, mtx);
        shown++;
      }
    } else for (const p of pieces) {
      if (p.t0 > t) continue;
      const s = pieceAt(p, t), m = meshes[p.kind];
      e3.set(s.rot[0], s.rot[1], s.rot[2]); q.setFromEuler(e3); pos.set(s.x, s.y, s.z);
      mtx.compose(pos, q, sc);
      m.setMatrixAt(counts[p.kind]++, mtx);
      shown++;
    }
    meshes.forEach((m, i) => { m.count = counts[i]; m.instanceMatrix.needsUpdate = true; });
  }
  return { group, update, info: () => ({ sparks: sparks.length, live, pieces: stunt ? stunt.pieces.length : pieces.length, shown, mirrorsAt: stunt?.mirrorsAt ?? null }),
    mirrorsAt: stunt?.mirrorsAt ?? null,
    dispose() { scene.remove(group); sparkGeo.dispose(); sparkMat.dispose(); meshes.forEach((m) => { m.geometry.dispose(); [].concat(m.material).forEach((x) => x.dispose()); }); } };
}

// (the stunt debris: one irregular unit piece a kind, scaled per piece to its size; seeded, so every take is the same)
function debrisGeometry(k, i) {
  if (k.disc) {
    // a hubcap: a shallow dished disc with a raised centre
    const pts = [[0, .06], [.18, .055], [.34, .03], [.46, .0], [.5, -.05], [.47, -.06], [0, -.02]].map(([r, y]) => new T.Vector2(r, y));
    return new T.LatheGeometry(pts, 18);
  }
  if (k.mirror) {
    // a door mirror: a rounded housing (his paint, group 0) with its flat glass face (group 1); one unit across
    const g = new T.SphereGeometry(.5, 10, 6);
    g.scale(1, .55, .62);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) if (p.getZ(j) > .12) p.setZ(j, .12); // (the flat face)
    g.computeVertexNormals();
    const face = new T.CircleGeometry(.44, 16);
    face.scale(1, .5, 1); face.translate(0, 0, .125);
    const both = mergeTwo(g, face);
    return both;
  }
  const rand = seeded(0x5ad0 + i * 97);
  const g = new T.IcosahedronGeometry(.5, 0);
  const p = g.attributes.position;
  // (each corner pulled in or out: a broken, uneven chip; the same corner moves the same in every face it belongs to)
  const jit = new Map();
  for (let j = 0; j < p.count; j++) {
    const key = [p.getX(j), p.getY(j), p.getZ(j)].map((v) => v.toFixed(3)).join();
    if (!jit.has(key)) jit.set(key, [.55 + rand() * .7, .55 + rand() * .7, .55 + rand() * .7]);
    const [a, b, c] = jit.get(key);
    p.setXYZ(j, p.getX(j) * a, p.getY(j) * b * k.flat * 2, p.getZ(j) * c * .8);
  }
  g.computeVertexNormals();
  return g;
}
function debrisMaterial(k) {
  if (k.glass) return new T.MeshStandardMaterial({ color: k.color, roughness: k.rough, metalness: k.metal, emissive: 0xb4c8d6, emissiveIntensity: .9, envMapIntensity: 2.5 });
  // (his paint: a clear coat as on the car; the mirror: the housing in that paint and a glass face, a mirror)
  // (`lift`: a chip in the shade reads darker and redder than the car, whose clear coat shows the sky: lifted toward a
  // pale pink by this share, so it reads as his pink, not red; scout of the final takes)
  const paint = () => new T.MeshPhysicalMaterial({ color: new T.Color(k.color).lerp(new T.Color(0xffd0e6), k.lift ?? 0), roughness: k.rough, metalness: k.metal, clearcoat: k.clearcoat, clearcoatRoughness: .2 });
  if (k.mirror) return [paint(), new T.MeshStandardMaterial({ color: 0x8c99a4, roughness: .06, metalness: 1, envMapIntensity: 1 })];
  if (k.clearcoat) return paint();
  // (env: the reflection's share; the hubcap's full sky reflection read as a glowing ball, verdict note 3)
  return new T.MeshStandardMaterial({ color: k.color, roughness: k.rough, metalness: k.metal, envMapIntensity: k.env ?? 1 });
}
/** Two indexed geometries in one, each its own material group (0 the first, 1 the second). */
function mergeTwo(a, b) {
  const g = new T.BufferGeometry(), na = a.attributes.position.count;
  for (const name of ['position', 'normal', 'uv']) {
    const A = a.attributes[name], B = b.attributes[name];
    const arr = new Float32Array(A.array.length + B.array.length);
    arr.set(A.array, 0); arr.set(B.array, A.array.length);
    g.setAttribute(name, new T.BufferAttribute(arr, A.itemSize));
  }
  const ia = a.index.array, ib = b.index.array, idx = new Uint32Array(ia.length + ib.length);
  idx.set(ia, 0); for (let j = 0; j < ib.length; j++) idx[ia.length + j] = ib[j] + na;
  g.setIndex(new T.BufferAttribute(idx, 1));
  g.addGroup(0, ia.length, 0); g.addGroup(ia.length, ib.length, 1);
  return g;
}
