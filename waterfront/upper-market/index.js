// Upper Market Street's streetcar line and the rainbow flag at Castro (issue 733): the F-line's two tracks in the
// asphalt from Octavia Boulevard to Castro Street, the overhead contact wires on span wires between curb poles, and
// the large rainbow flag on its pole over the plaza at Castro and Market. site.mjs has the layout.
// Two meshes (the line, the flag), vertex colours, no textures. Hidden when the camera is far away. main.js builds it
// after the first frame (air-perf/start-queue.js):
//   const upperMarket = createUpperMarket(scene, { ground, roads, world });
//   upperMarket.update(camera.position); upperMarket.info();
// ?upperMarket=0 leaves it out. Nothing here is solid: the rails lie flush and the poles stand on the sidewalk.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { spendLists } from '../spent-lists.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { FLAG, TRACK, WIRE, upperMarketSiteSteps } from './site.mjs';

/** Shown within this many metres of the street. */
export const SHOW_M = 900;
const COL = { bed: rgb('#5d5b57'), rail: rgb('#a9a69f'), groove: rgb('#2a2927'), pole: rgb('#3c4a52'), wire: rgb('#1f2122'), flagPole: rgb('#d9d9d4'), cap: rgb('#c9a640') };
/** Rail-head height over roadGround: the drawn asphalt sits about a quarter metre up, its lane lines at +0.276
 *  (markings.js) and the bike-lane paint at +0.271..0.275 (street-repairs/sites.mjs); the rails lie just under the lines. */
export const RAIL_LIFT = 0.272;

/** A flat strip along a polyline between offsets o0 and o1 across it (`across(p)` the unit across vector), its top facing up. */
function ribbon(b, points, across, o0, o1, y, col) {
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i], [ax, az] = across(p), [bx, bz] = across(q);
    const a0 = [p.x + ax * o0, y(p.x + ax * o0, p.z + az * o0), p.z + az * o0], a1 = [p.x + ax * o1, y(p.x + ax * o1, p.z + az * o1), p.z + az * o1];
    const b0 = [q.x + bx * o0, y(q.x + bx * o0, q.z + bz * o0), q.z + bz * o0], b1 = [q.x + bx * o1, y(q.x + bx * o1, q.z + bz * o1), q.z + bz * o1];
    // keep the face up whatever the direction of travel
    const ux = a1[0] - a0[0], uz = a1[2] - a0[2], vx = b0[0] - a0[0], vz = b0[2] - a0[2];
    if (uz * vx - ux * vz > 0) b.quad(a0, a1, b1, b0, col); else b.quad(a0, b0, b1, a1, col);
  }
}

/** The tracks: two rail heads per track with the dark flangeway inside each. */
export function buildTracks(b, site, ground) {
  const y = (x, z) => ground(x, z) + RAIL_LIFT, across = (p) => [p.ux, p.uz], G = TRACK.gauge / 2;
  // (every other sample, 4 m: Market bends gently here)
  const thin = site.tracks.map((t) => t.filter((_, i) => i % 2 === 0 || i === t.length - 1));
  // the trackway: the asphalt between and just outside the rails, patched darker and smoother than the lanes
  for (const track of thin) ribbon(b, track, across, -(G + 0.45), G + 0.45, (x, z) => y(x, z) - 0.003, COL.bed);
  for (const track of thin) for (const side of [-1, 1]) {
    ribbon(b, track, across, side * (G - 0.036), side * (G + 0.036), y, COL.rail);
    ribbon(b, track, across, side * (G - 0.081), side * (G - 0.036), (x, z) => y(x, z) - 0.002, COL.groove);
  }
}

/** The overhead line: curb poles, a span wire between each pair, a hanger to each contact wire, and the contact wires. */
export function buildOverhead(b, site, ground) {
  for (const { x, z } of site.poles) {
    const y = ground(x, z);
    b.cylinder(x, y - 0.2, z, 0.13, WIRE.poleTop + 0.2, COL.pole, 8);
    b.cylinder(x, y + WIRE.poleTop, z, 0.16, 0.12, COL.pole, 8);
  }
  for (const { at, poles: [p, q] } of site.spans) {
    const yp = ground(p.x, p.z) + WIRE.span, yq = ground(q.x, q.z) + WIRE.span;
    // the span wire sags 0.25 m at its middle: three pieces
    const mid = (t) => [p.x + (q.x - p.x) * t, yp + (yq - yp) * t - 0.25 * Math.sin(Math.PI * t), p.z + (q.z - p.z) * t];
    for (let i = 0; i < 6; i++) b.rod(mid(i / 6), mid((i + 1) / 6), 0.012, COL.wire, 4);
    const i = Math.round(at.s / TRACK.step);
    for (const track of site.tracks) {
      const t = track[i], top = ground(t.x, t.z) + WIRE.contact;
      // the hanger drops from the span wire right above the track
      const f = Math.hypot(t.x - p.x, t.z - p.z) / (Math.hypot(q.x - p.x, q.z - p.z) || 1);
      b.rod([t.x, mid(f)[1], t.z], [t.x, top, t.z], 0.01, COL.wire, 4);
    }
  }
  for (const track of site.tracks) {
    const n = Math.max(1, Math.floor(track.length / 3));
    let prev = null;
    for (let k = 0; k <= n; k++) {
      const t = track[Math.min(track.length - 1, k * 3)], p = [t.x, ground(t.x, t.z) + WIRE.contact, t.z];
      if (prev) b.rod(prev, p, 0.011, COL.wire, 3);
      prev = p;
    }
  }
}

/** The flag: a grid `cols` by `rows`, six stripes top to bottom, in its own frame (x out from the pole, y up from the hoist's foot). */
export function flagGeometry(cols = 16, rows = 12) {
  // each stripe its own rows of vertices, so a stripe's colour is solid to its edges (no blend into the next)
  const pos = [], col = [], idx = [], stripes = FLAG.stripes.map(rgb), per = Math.max(1, Math.round(rows / stripes.length)), band = FLAG.height / stripes.length;
  stripes.forEach((c, k) => {
    const base = pos.length / 3;
    for (let j = 0; j <= per; j++) for (let i = 0; i <= cols; i++) { pos.push((i / cols) * FLAG.width, FLAG.height - (k + j / per) * band, 0); col.push(...c); }
    for (let j = 0; j < per; j++) for (let i = 0; i < cols; i++) {
      const a = base + j * (cols + 1) + i, b = a + 1, cc = a + cols + 1, d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** The flag's cloth: a ripple that runs out along it and grows toward the fly end, driven by the shared clock. */
function flagMaterial() {
  const m = new T.MeshStandardMaterial({ name: 'upper-market:flag', vertexColors: true, roughness: 0.85, side: T.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.fcTime = fcUniforms.fcTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float fcTime;\nconst float FLAG_W = ${FLAG.width.toFixed(2)};`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float fly = position.x / FLAG_W;
        float wave = sin(position.x * 0.9 - fcTime * 3.1 + position.y * 0.25) + 0.4 * sin(position.x * 1.9 - fcTime * 5.3);
        transformed.z += wave * 0.32 * fly;
        transformed.y -= 0.35 * fly * fly;`);
  };
  return m;
}

/** b.geometry() in steps: for the whole line at once it takes 18 ms and more the first time, longer than one picture. */
export function* geometrySteps(b) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
  yield;
  g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
  yield;
  // (no corner is shared, so a triangle's normal is that of its three corners: any stretch can be done by itself)
  const at = g.attributes.position.array, normal = new Float32Array(at.length), part = 9 * 4000;
  for (let from = 0; from < at.length; from += part) {
    const piece = new T.BufferGeometry();
    piece.setAttribute('position', new T.BufferAttribute(at.subarray(from, from + part), 3));
    piece.computeVertexNormals();
    normal.set(piece.attributes.normal.array, from);
    yield;
  }
  g.setAttribute('normal', new T.BufferAttribute(normal, 3));
  g.computeBoundingSphere();
  spendLists(b, 'p', 'c');
  return g;
}

/** All at once (tests, tools). The game builds it in steps: createUpperMarketSteps. */
export function createUpperMarket(scene, options) {
  const steps = createUpperMarketSteps(scene, options);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** In steps for the start queue (a generator returning the part): no step holds a frame up for long. */
export function* createUpperMarketSteps(scene, { ground, roads, world, params = new URLSearchParams(globalThis.location?.search ?? '') } = {}) {
  if (params.get('upperMarket') === '0') {
    const info = () => ({ on: false });
    return { replacedIds: [], object: null, site: null, update() {}, info, dispose() {} };
  }
  const root = new T.Group(); root.name = 'Upper Market'; root.visible = false;
  const on = true;
  const site = yield* upperMarketSiteSteps(roads, world ? (x, z, r) => circleBlocked(world, x, z, r) : undefined);
  let triangles = 0;
  {
    const b = new Builder();
    buildTracks(b, site, ground);
    yield;
    buildOverhead(b, site, ground);
    yield;
    triangles = b.triangles;
    const shape = yield* geometrySteps(b);
    yield;
    const line = new T.Mesh(shape, new T.MeshStandardMaterial({ name: 'upper-market:line', vertexColors: true, roughness: 0.75, metalness: 0.15,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    line.name = 'Upper Market streetcar line'; line.receiveShadow = true;
    root.add(line);
    yield;
    if (site.flag) {
      const { x, z } = site.flag, y = ground(x, z), pole = new Builder();
      pole.cylinder(x, y - 0.3, z, 0.22, FLAG.pole + 0.3, COL.flagPole, 10);
      pole.cylinder(x, y - 0.3, z, 0.55, 0.9, COL.flagPole, 12);
      pole.ball(x, y + FLAG.pole + 0.25, z, 0.28, COL.cap);
      triangles += pole.triangles;
      const poleMesh = new T.Mesh(pole.geometry(), new T.MeshStandardMaterial({ name: 'upper-market:flag-pole', vertexColors: true, roughness: 0.5, metalness: 0.4 }));
      poleMesh.name = 'Castro flag pole'; poleMesh.castShadow = true;
      // the flag flies east, downwind of the prevailing westerly, from the top of the pole
      const flag = new T.Mesh(flagGeometry(), flagMaterial());
      flag.name = 'Castro rainbow flag'; flag.castShadow = true;
      flag.position.set(x + 0.25, y + FLAG.pole - FLAG.height - 0.2, z);
      flag.rotation.y = -0.35;
      triangles += 16 * 12 * 2;
      yield;
      root.add(poleMesh, flag);
    }
  }
  scene.add(root);
  const anchors = site.middle.filter((_, i) => i % 50 === 0);
  const info = () => ({ on, tracks: site.tracks.length, metres: Math.round(site.middle.at(-1).s), poles: site.poles.length, spans: site.spans.length, flag: site.flag, triangles });
  if (typeof window !== 'undefined') { window.__upperMarket = { info, site }; window.__upperMarketObj = root; }
  return {
    replacedIds: [],
    object: root,
    site,
    update(eye) { root.visible = on && anchors.some((p) => Math.hypot(eye.x - p.x, eye.z - p.z) < SHOW_M); },
    info,
    dispose() { root.removeFromParent(); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); },
  };
}
