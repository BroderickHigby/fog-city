// The Bay's moving boats, built from the models already in the game:
//   ferry  waterfront/ferries/model.js (the 41 m catamaran)
//   sail   waterfront/harbor/models.js sloop (near detail) plus raised sails (here)
//   motor  waterfront/harbor/models.js cruiser (near detail)
//   ship   a 262 m container ship drawn here from boxes (no file; about 1,100 triangles)
// One InstancedMesh per kind and one per tack for the sails (6 draw calls), plus one Points draw for the night navigation lights.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoatGeometries } from '../harbor/models.js';
import { ferryModel } from '../ferries/model.js';
import { LANES, SIZE, laneTrack, boatState } from './lanes.mjs';

function colored(geometry, hex) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new T.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}

function box(parts, x, y, z, w, h, d, hex) {
  const g = new T.BoxGeometry(w, h, d); g.translate(x, y, z); parts.push(colored(g, hex));
}

/** Container ship: bow toward -z, waterline y = 0, 262 m x 32 m. */
export function shipGeometry() {
  const parts = [];
  const L = 262, B = 32, half = B / 2;
  // Hull: a lofted section from a fine bow to a full transom stern.
  const stations = [[-131, 0.5, 2], [-124, 7, 6], [-112, 13.5, 10], [-95, 16, 13], [100, 16, 13], [122, 14.5, 11], [131, 13, 9]];
  const top = 13, bottom = -11, pos = [], col = [];
  const hull = new T.Color(0x1d2b36), anti = new T.Color(0x6b2a22), deck = new T.Color(0x56595a);
  const quad = (a, b, c, d, color) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); col.push(color.r, color.g, color.b); } };
  for (let i = 0; i < stations.length - 1; i++) {
    const [z0, w0, k0] = stations[i], [z1, w1, k1] = stations[i + 1];
    for (const s of [-1, 1]) {
      const a = [s * w0, top, z0], b = [s * w1, top, z1], c = [s * Math.min(w1, k1 + 3), bottom, z1], d = [s * Math.min(w0, k0 + 3), bottom, z0];
      const m0 = [s * w0, 0.6, z0], m1 = [s * w1, 0.6, z1];
      if (s > 0) { quad(a, b, m1, m0, hull); quad(m0, m1, c, d, anti); } else { quad(b, a, m0, m1, hull); quad(m1, m0, d, c, anti); }
    }
    quad([-w0, top, z0], [w0, top, z0], [w1, top, z1], [-w1, top, z1], deck);
  }
  const [zt, wt] = stations[stations.length - 1];
  quad([wt, top, zt], [-wt, top, zt], [-wt, bottom, zt], [wt, bottom, zt], hull);
  const shell = new T.BufferGeometry();
  shell.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  shell.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  shell.computeVertexNormals();
  parts.push(shell);
  // Container stacks: 19 bays of 40 ft boxes, each bay three colour blocks across the beam.
  const boxes = [0xa33a2a, 0x2f5d8a, 0x8a8f93, 0x3f7a4e, 0xc27b2c, 0x6c3b5e, 0xd8d6cf, 0x2b3d4f, 0x9c2f36, 0x4c6f8c];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 19; k++) {
    const z = -104 + k * 12.6 + (k > 15 ? 26 : 0);
    if (z > 112) break;
    const taper = z < -90 ? 0.7 : 1;
    for (let j = -1; j <= 1; j++) {
      const tiers = 3 + Math.floor(rnd() * 4);
      box(parts, j * half * 0.62 * taper, top + tiers * 1.3, z, half * 0.6 * taper, tiers * 2.6, 12.1, boxes[Math.floor(rnd() * boxes.length)]);
    }
  }
  // Deckhouse aft: white accommodation block, bridge wings, funnel.
  box(parts, 0, top + 11, 99, 22, 22, 13, 0xe9eae6);
  box(parts, 0, top + 22.8, 97, B - 1, 1.6, 8, 0xe9eae6);
  box(parts, 0, top + 20.5, 92.4, 21, 2.2, 0.3, 0x1d2f3c);
  box(parts, 0, top + 9, 116, 8, 18, 9, 0x2a2f33);
  box(parts, 0, top + 18.5, 116, 8.4, 1.4, 9.4, 0xb8312a);
  box(parts, 0, top + 4.5, -126, 6, 3, 6, 0xe9eae6);
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** Mainsail and jib for the harbor sloop, trimmed for a reach with the boom to port. */
export function sailGeometry(side = 1) {
  const pos = [];
  const mz = -1.25, foot = 2.0, head = 12.85, clewZ = 3.3;
  const trim = 0.42; // boom angle off the centreline, radians
  const rot = (x, y, z, ang) => { const dz = z - mz; return [side * (x * Math.cos(ang) - dz * Math.sin(ang)), y, mz + x * Math.sin(ang) + dz * Math.cos(ang)]; };
  const tri = (a, b, c) => { pos.push(...a, ...b, ...c, ...a, ...c, ...b); }; // both faces
  // Main: a cambered triangle from the mast to the boom end (port side is -x).
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    const y0 = foot + ((head - foot) * r) / rows, y1 = foot + ((head - foot) * (r + 1)) / rows;
    const w0 = (clewZ - mz) * (1 - r / rows), w1 = (clewZ - mz) * (1 - (r + 1) / rows);
    const bag = (w) => -0.12 * w;
    const p = (y, w, u) => rot(bag(w) * Math.sin(Math.PI * u), y, mz + w * u, trim);
    for (let k = 0; k < 2; k++) {
      const u0 = k / 2, u1 = (k + 1) / 2;
      tri(p(y0, w0, u0), p(y0, w0, u1), p(y1, w1, u1));
      tri(p(y0, w0, u0), p(y1, w1, u1), p(y1, w1, u0));
    }
  }
  // Jib: tack at the bow, head up the forestay, clew sheeted to port beside the shrouds.
  const tack = [0, 1.25, -4.85], headJ = [0, 10.6, -1.75], clew = [-1.05 * side, 1.75, -0.2];
  const mid = [(tack[0] + headJ[0]) / 2 - 0.35 * side, (tack[1] + headJ[1]) / 2, (tack[2] + headJ[2]) / 2 + 0.25];
  tri(tack, clew, mid); tri(mid, clew, headJ);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return colored(g, 0xf2efe6);
}

const LIGHTS = { // local offsets of the navigation lights: [x, y, z, colour]
  ferry: [[0, 10.6, -5.4, 0xfff4dc], [-5.3, 4.2, -14, 0xff3020], [5.3, 4.2, -14, 0x30ff60], [0, 6.3, 0, 0xffd9a0], [0, 3.3, 8, 0xffd9a0]],
  ship: [[0, 46, -126, 0xfff4dc], [0, 50, 97, 0xfff4dc], [-15.5, 37, 97, 0xff3020], [15.5, 37, 97, 0x30ff60], [0, 33, 92, 0xffe2b0]],
  sail: [[0, 13.3, -1.25, 0xfff4dc], [0, 1.3, -4.9, 0xff8040]],
  motor: [[0, 4.4, 1.5, 0xfff4dc], [-1.9, 1.6, -2.5, 0xff3020], [1.9, 1.6, -2.5, 0x30ff60]],
};

export function createBoats() {
  const harbor = createBoatGeometries();
  const ferry = ferryModel();
  const geometries = {
    ferry: ferry.geometry,
    ship: shipGeometry(),
    sail: harbor.sail.near,
    sailsPort: sailGeometry(1),
    sailsStarboard: sailGeometry(-1),
    motor: harbor.motor.near,
  };
  const hullMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, name: 'bay-boats' });
  const sailMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, name: 'bay-sails' });
  const lanes = LANES.map((lane) => ({ lane, track: lane.mode === 'pingpong' ? laneTrack(lane) : null }));
  const count = (kind) => lanes.filter((l) => l.lane.kind === kind).length;
  const group = new T.Group();
  group.name = 'bay-boats';
  const meshes = {};
  for (const kind of ['ferry', 'ship', 'sail', 'sailsPort', 'sailsStarboard', 'motor']) {
    const sails = kind.startsWith('sails');
    const n = count(sails ? 'sail' : kind);
    const material = kind === 'ferry' ? ferry.material : sails ? sailMaterial : hullMaterial;
    const mesh = new T.InstancedMesh(geometries[kind], material, n);
    mesh.name = `bay-boats-${kind}`;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    meshes[kind] = mesh;
    group.add(mesh);
  }
  // Night lights: one point per lamp, faded in when the sun is down.
  const lampCount = lanes.reduce((n, l) => n + LIGHTS[l.lane.kind].length, 0);
  const lampPos = new Float32Array(lampCount * 3), lampCol = new Float32Array(lampCount * 3);
  const lampGeo = new T.BufferGeometry();
  lampGeo.setAttribute('position', new T.BufferAttribute(lampPos, 3).setUsage(T.DynamicDrawUsage));
  lampGeo.setAttribute('color', new T.BufferAttribute(lampCol, 3));
  const lampMat = new T.PointsMaterial({ size: 2.2, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0,
    depthWrite: false, blending: T.AdditiveBlending, fog: true, name: 'bay-boat-lights' });
  // At least 2.5 px, so a lamp reads from the air at night.
  lampMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = max(gl_PointSize, 2.5);\n#include <logdepthbuf_vertex>');
  };
  const lamps = new T.Points(lampGeo, lampMat);
  lamps.name = 'bay-boat-lights';
  lamps.frustumCulled = false;
  lamps.visible = false;
  group.add(lamps);

  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), v = new T.Vector3(), s = new T.Vector3(1, 1, 1);
  const c = new T.Color(), ZERO = new T.Matrix4().makeScale(0, 0, 0);
  const states = [];
  let triangles = 0;
  for (const [kind, mesh] of Object.entries(meshes)) {
    const g = mesh.geometry, tri = (g.index ? g.index.count : g.attributes.position.count) / 3;
    triangles += tri * mesh.count * (kind.startsWith('sails') ? 0.5 : 1); // one tack's sails show
  }

  /** Move every boat to time t (seconds); night 0..1 lights the lamps. */
  function update(t, night = 0, eye = null) {
    const next = { ferry: 0, ship: 0, sail: 0, motor: 0 };
    let lamp = 0;
    states.length = 0;
    for (const { lane, track } of lanes) {
      const st = boatState(lane, t, track);
      const kind = lane.kind, size = SIZE[kind], i = next[kind]++;
      const phase = i * 1.7 + lane.id.length;
      const heel = kind === 'sail' ? 0.2 * st.tack : 0;
      e.set(0.006 * Math.sin(t * 0.8 + phase) * (kind === 'ship' ? 0.3 : 1), -st.heading, heel + 0.01 * Math.sin(t * 0.63 + phase));
      q.setFromEuler(e);
      const bob = kind === 'ship' ? 0 : 0.05 * Math.sin(t * 1.1 + phase);
      v.set(st.x, bob + (kind === 'ferry' ? 0.09 : 0), st.z);
      // gg-air: past 1.4 km a sloop or launch grows (up to 1.8x at 2.5 km) so it stays a few pixels
      // long from the air, as the white sails do in the aerial photographs; near the camera it is true size.
      const grow = eye && (kind === 'sail' || kind === 'motor') ? Math.min(1.8, Math.max(1, Math.hypot(st.x - eye.x, st.z - eye.z, eye.y) / 1400)) : 1;
      s.set(grow, grow, grow);
      m.compose(v, q, s);
      meshes[kind].setMatrixAt(i, m);
      if (kind === 'sail') { // the sails swing to the lee side: one mesh per tack, the other hidden
        meshes.sailsPort.setMatrixAt(i, st.tack > 0 ? m : ZERO);
        meshes.sailsStarboard.setMatrixAt(i, st.tack > 0 ? ZERO : m);
      }
      if (night > 0) {
        for (const [lx, ly, lz, hex] of LIGHTS[kind]) {
          const p = new T.Vector3(lx, ly, lz).applyQuaternion(q).add(v);
          lampPos.set([p.x, p.y, p.z], lamp * 3);
          c.setHex(hex); lampCol.set([c.r, c.g, c.b], lamp * 3);
          lamp++;
        }
      }
      states.push({ id: lane.id, kind, x: st.x, z: st.z, heading: st.heading, speed: st.speed, length: size.length, beam: size.beam, wake: size.wake });
    }
    for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = true;
    lamps.visible = night > 0.02;
    lampMat.opacity = Math.min(1, night);
    if (night > 0) { lampGeo.attributes.position.needsUpdate = true; lampGeo.attributes.color.needsUpdate = true; }
    return states;
  }

  return { group, update, meshes, triangles, states };
}
