// Sculpts the two bathing bodies of 1896 (bare arms, calves and feet, a wool suit) and writes bathers.glb.
// Offline: node waterfront/sutro-baths/make-bathers.mjs. The game puts the heads and hands of its crowd on them.
//
// Each body is one closed surface in the crowd skeleton's rest pose (metres, +y up, facing -z). Its shape is a
// signed distance: a torso of measured cross sections joined smoothly to limbs and muscles. Skin weights come
// from the nearest points of a clothed crowd body, so the joints bend as the crowd's do.
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BODIES } from './bather-suit.mjs';

const CELL = .005, TRIANGLES = 11000;
const here = path => fileURLToPath(new URL(path, import.meta.url));
const { abs, hypot, max, min, sin, cos, sqrt, floor } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const join = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4; };

function ball(p, c, r) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = hypot(x, y, z), k1 = hypot(x / r[0], y / r[1], z / r[2]);
  return k1 < 1e-6 ? -min(...r) : k0 * (k0 - 1) / k1;
}
// A limb from a to b. Stations are [share of the length, radius, shift in z].
function limb(p, a, b, stations) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = clamp((v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2));
  let i = 1;
  while (i < stations.length - 1 && t > stations[i][0]) i++;
  const [t0, r0, z0] = stations[i - 1], [t1, r1, z1] = stations[i], k = ease(t0, t1, t);
  return hypot(v[0] - d[0] * t, v[1] - d[1] * t, v[2] - d[2] * t - z0 - (z1 - z0) * k) - r0 - (r1 - r0) * k;
}
// Rows are [y, half width, front z, back z].
function torso(p, rows) {
  const y = clamp(p[1], rows[0][0], rows.at(-1)[0]);
  let i = 1;
  while (i < rows.length - 1 && y > rows[i][0]) i++;
  const at = j => rows[clamp(j, 0, rows.length - 1)], [a, b, c, d] = [at(i - 2), at(i - 1), at(i), at(i + 1)];
  const t = (y - b[0]) / (c[0] - b[0]);
  const [w, front, back] = [1, 2, 3].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t
    + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3));
  const z = (front + back) / 2, deep = (back - front) / 2;
  const n = (abs(p[0] / w) ** 2.3 + abs((p[2] - z) / deep) ** 2.3) ** (1 / 2.3);
  return hypot(max(0, (n - 1) * min(w, deep)), p[1] - y) + min(0, (n - 1) * min(w, deep));
}

const hash = (x, y, z) => { const v = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - floor(v); };
function noise(x, y, z) {
  const i = [floor(x), floor(y), floor(z)], f = [x - i[0], y - i[1], z - i[2]].map(v => v * v * (3 - 2 * v));
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const o = [k & 1, k >> 1 & 1, k >> 2];
    n += hash(i[0] + o[0], i[1] + o[1], i[2] + o[2]) * o.reduce((w, v, j) => w * (v ? f[j] : 1 - f[j]), 1);
  }
  return n;
}
// Wet wool gathers at the waist, the arm holes and the crotch, and hangs in long soft folds between.
function folds(x, y, z, b) {
  const across = noise(x * 7 + 3, y * 34 + 5 * noise(x * 6, y * 5, z * 6), z * 7);
  const along = noise(x * 30 + 4 * noise(y * 5, x * 4, z * 3), y * 6, z * 30);
  const waist = Math.exp(-(((y - b.waist) / .07) ** 2)), crotch = Math.exp(-(((y - b.crotch - .03) / .06) ** 2));
  const hem = .8 * ease(b.knee + .16, b.knee + .03, y);
  return (abs(across - .5) * (.9 * waist + .8 * crotch + .35) + abs(along - .5) * (.45 + hem)) * .0095;
}

function shape(b) {
  const { shoulder, elbow, wrist, hip, kneeJoint, ankle } = b, sub = b.muscles;
  const foot = p => {
    const [ax, , az] = ankle, side = .19; // toes point a little outward
    const u = (p[0] - ax) * cos(side) + (p[2] - az) * sin(side), v = (p[2] - az) * cos(side) - (p[0] - ax) * sin(side), k = b.foot;
    const q = [u / k, p[1] / k, v / k];
    let d = limb(q, [0, .034, .037], [.004, .045, -.03], [[0, .031, 0], [1, .036, 0]]);
    d = join(d, limb(q, [.0, .05, -.02], [-.004, .022, -.115], [[0, .036, 0], [1, .021, 0]]), .03);
    d = join(d, limb(q, [.012, .03, -.02], [.026, .017, -.1], [[0, .028, 0], [1, .016, 0]]), .03);
    for (const [x, z, r] of [[-.024, -.163, .0135], [-.002, -.163, .0098], [.0145, -.155, .0092], [.029, -.144, .0088], [.041, -.13, .0085]])
      d = join(d, limb(q, [x * .92, .017, -.105], [x, r, z], [[0, .0125, 0], [1, r, 0]]), .009);
    return max(d, .002 - q[1]) * k;
  };
  return q => {
    const p = [abs(q[0]), q[1], q[2]];
    let d = torso(p, b.torso);
    for (const [c, r, k] of sub) d = join(d, ball(p, c, r), k);
    let arm = limb(p, shoulder, elbow, b.upperArm);
    arm = join(arm, limb(p, elbow, wrist, b.forearm), .02);
    d = join(d, arm, .055);
    // The two legs meet the hips, never each other.
    let leg = limb(p, hip, kneeJoint, b.thigh);
    leg = join(leg, limb(p, kneeJoint, ankle, b.calf), .03);
    leg = join(leg, ball(p, [kneeJoint[0], kneeJoint[1] + .012, kneeJoint[2] - .028], [.030, .040, .026]), .04);
    leg = join(leg, foot(p), .03);
    d = join(d, leg, .045);
    if (b.skirt) {
      // A short skirt over the drawers.
      const [low, high, w0, w1, z0, f0, f1] = b.skirt, t = ease(high, low, p[1]);
      const w = w0 + (w1 - w0) * t, deep = f0 + (f1 - f0) * t, a = Math.atan2(p[2] - z0, q[0]);
      const pleat = 1 + .045 * t * sin(a * 11 + 2 * sin(a * 3)) ;
      const n = hypot(p[0] / w, (p[2] - z0) / deep) / pleat;
      d = join(d, max((n - 1) * min(w, deep), low + .006 * sin(a * 5) - p[1], p[1] - high), .03);
    }
    const cloth = b.cloth(...q);
    if (cloth > 0) d -= (.0045 + folds(q[0], q[1], q[2], b)) * clamp(cloth / .007);
    return d;
  };
}

function polygonise(f, lo, hi) {
  const n = lo.map((v, k) => Math.ceil((hi[k] - v) / CELL) + 1), at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const field = new Float32Array(n[0] * n[1] * n[2]).fill(1), coarse = 4;
  // Skip blocks that the surface cannot reach.
  for (let k = 0; k < n[2]; k += coarse) for (let j = 0; j < n[1]; j += coarse) for (let i = 0; i < n[0]; i += coarse) {
    const mid = [i, j, k].map((v, a) => lo[a] + (v + coarse / 2) * CELL), far = f(mid);
    for (let c = k; c < min(n[2], k + coarse); c++) for (let e = j; e < min(n[1], j + coarse); e++) for (let a = i; a < min(n[0], i + coarse); a++)
      field[at(a, e, c)] = abs(far) > .05 ? far : f([lo[0] + a * CELL, lo[1] + e * CELL, lo[2] + c * CELL]);
  }
  const cell = new Int32Array(field.length).fill(-1), points = [], index = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const s = [0, 0, 0]; let hits = 0;
    for (let axis = 0; axis < 3; axis++) for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
      const a = [0, 0, 0]; a[(axis + 1) % 3] = u; a[(axis + 2) % 3] = v;
      const e = [...a]; e[axis] = 1;
      const da = field[at(i + a[0], j + a[1], k + a[2])], de = field[at(i + e[0], j + e[1], k + e[2])];
      if (da < 0 === de < 0) continue;
      a[axis] = da / (da - de); hits++;
      for (let m = 0; m < 3; m++) s[m] += a[m];
    }
    if (!hits) continue;
    cell[at(i, j, k)] = points.length / 3;
    points.push(...[i, j, k].map((v, m) => lo[m] + (v + s[m] / hits) * CELL));
  }
  const step = [1, n[0], n[0] * n[1]];
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) for (let axis = 0; axis < 3; axis++) {
    const here = at(i, j, k), inside = field[here] < 0;
    if (inside === field[here + step[axis]] < 0) continue;
    const u = step[(axis + 1) % 3], v = step[(axis + 2) % 3];
    const q = [cell[here - u - v], cell[here - v], cell[here], cell[here - u]];
    index.push(...inside ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]]);
  }
  return { points: new Float32Array(points), index: new Uint32Array(index) };
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const out = new Document(), buffer = out.createBuffer(), scene = out.createScene();
out.createExtension(KHRMeshQuantization).setRequired(true);
out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

for (const [name, b] of Object.entries(BODIES)) {
  const root = (await io.read(here(`../../public/models/crowd/${b.like}.glb`))).getRoot();
  const donor = root.listMeshes()[0].listPrimitives()[0], bones = root.listSkins()[0].listJoints().map(j => j.getName());
  const [P, J, W] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map(s => donor.getAttribute(s));
  const samples = Array.from({ length: P.getCount() }, (_, i) => [P, J, W].map(a => a.getElement(i, [])));
  const f = shape(b), mesh = polygonise(f, [-.66, -.012, -.27], [.66, b.top + .03, .23]);
  // Onto the surface, with the true normal.
  const normals = new Float32Array(mesh.points.length), e = .0012;
  for (let i = 0; i < mesh.points.length; i += 3) {
    const p = [...mesh.points.subarray(i, i + 3)], g = [0, 0, 0];
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < 3; k++) { const a = [...p], c = [...p]; a[k] += e; c[k] -= e; g[k] = f(a) - f(c); }
      const l = hypot(...g) || 1, d = clamp(f(p), -.003, .003);
      for (let k = 0; k < 3; k++) { g[k] /= l; if (!pass) p[k] -= g[k] * d; }
    }
    mesh.points.set(p, i); normals.set(g, i);
  }
  const [small, error] = MeshoptSimplifier.simplifyWithAttributes(mesh.index, mesh.points, 3, normals, 3, [.35, .35, .35], null, TRIANGLES * 3, .02);
  const map = new Map(), index = Uint16Array.from(small, v => map.get(v) ?? (map.set(v, map.size), map.size - 1));
  const count = map.size, pos = new Int16Array(count * 3), nor = new Int8Array(count * 3), joints = new Uint8Array(count * 4), weights = new Uint8Array(count * 4);
  for (const [from, to] of map) {
    const p = mesh.points.subarray(from * 3, from * 3 + 3);
    for (let k = 0; k < 3; k++) { pos[to * 3 + k] = Math.round(p[k] / 2 * 32767); nor[to * 3 + k] = Math.round(normals[from * 3 + k] * 127); }
    // Left never borrows from right: thighs that touch would drag each other along.
    const near = samples.filter(([s]) => s[0] * p[0] > -1e-4 || abs(p[0]) < .012)
      .map(([s, j, w]) => [(s[0] - p[0]) ** 2 + (s[1] - p[1]) ** 2 + (s[2] - p[2]) ** 2, j, w]).sort((a, c) => a[0] - c[0]).slice(0, 10);
    const sum = new Map();
    for (const [d, j, w] of near) for (let k = 0; k < 4; k++) if (w[k]) sum.set(j[k], (sum.get(j[k]) ?? 0) + w[k] / (d + 2e-4));
    const best = [...sum].sort((a, c) => c[1] - a[1]).slice(0, 4), total = best.reduce((s, v) => s + v[1], 0);
    let left = 255;
    best.forEach(([j, w], k) => { const v = k === best.length - 1 ? left : Math.round(w / total * 255); joints[to * 4 + k] = j; weights[to * 4 + k] = v; left -= v; });
  }
  const accessor = (type, array, normalized) => out.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const prim = out.createPrimitive().setIndices(accessor('SCALAR', index, false)).setAttribute('POSITION', accessor('VEC3', pos, true))
    .setAttribute('NORMAL', accessor('VEC3', nor, true)).setAttribute('_JOINT', accessor('VEC4', joints, false)).setAttribute('_WEIGHT', accessor('VEC4', weights, true));
  scene.addChild(out.createNode(name).setScale([2, 2, 2]).setExtras({ bones }).setMesh(out.createMesh(name).addPrimitive(prim)));
  console.log(name, count, 'points', index.length / 3, 'triangles', 'error', error.toFixed(4));
}
await io.write(here('./bathers.glb'), out);
