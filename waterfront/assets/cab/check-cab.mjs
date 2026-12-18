// Sanity checks for waterfront/assets/cab/cab.glb. No dependencies, no network.
//   node waterfront/assets/cab/check-cab.mjs [path/to/cab.glb]
// Exits 1 when any check fails. Every number is read back from the GLB itself.
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ?? path.join(here, 'cab.glb');
const bytes = readFileSync(file);
const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });

// ---- parse the GLB container
const magic = bytes.toString('ascii', 0, 4);
const jsonLength = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
const binStart = 20 + jsonLength + 8;
const bin = bytes.subarray(binStart, binStart + bytes.readUInt32LE(20 + jsonLength));

const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function floats(index) {
  const acc = gltf.accessors[index];
  const view = gltf.bufferViews[acc.bufferView];
  const comps = SIZES[acc.type];
  const stride = view.byteStride ?? comps * 4;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = [];
  for (let i = 0; i < acc.count; i++) {
    const row = [];
    for (let c = 0; c < comps; c++) row.push(bin.readFloatLE(base + i * stride + c * 4));
    out.push(row);
  }
  return out;
}
function indices(index) {   // index accessors (unsigned byte, short or int)
  const acc = gltf.accessors[index];
  const view = gltf.bufferViews[acc.bufferView];
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const size = { 5121: 1, 5123: 2, 5125: 4 }[acc.componentType];
  const read = { 1: (o) => bin.readUInt8(o), 2: (o) => bin.readUInt16LE(o), 4: (o) => bin.readUInt32LE(o) }[size];
  return Array.from({ length: acc.count }, (_, i) => read(base + i * size));
}
// node transforms: every node but steering_wheel has an identity rest rotation (checked below);
// toWorld() applies the full translation, rotation and scale chain
const nodes = gltf.nodes;
const parentOf = new Map();
nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parentOf.set(c, i)));
function worldOffset(i) {
  const t = [0, 0, 0];
  for (let k = i; k !== undefined; k = parentOf.get(k)) {
    const tr = nodes[k].translation ?? [0, 0, 0];
    t[0] += tr[0]; t[1] += tr[1]; t[2] += tr[2];
  }
  return t;
}
const qrot = ([x, y, z, w], [vx, vy, vz]) => {   // rotate a vector by a unit quaternion
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
function toWorld(i, p) {
  let v = p;
  for (let k = i; k !== undefined; k = parentOf.get(k)) {
    const n = nodes[k], t = n.translation ?? [0, 0, 0];
    if (n.scale) v = v.map((c, j) => c * n.scale[j]);
    if (n.rotation) v = qrot(n.rotation, v);
    v = [v[0] + t[0], v[1] + t[1], v[2] + t[2]];
  }
  return v;
}
const isIdentity = (n) => (!n.rotation || (Math.abs(n.rotation[3]) > 0.99999)) && (!n.scale || n.scale.every((s) => Math.abs(s - 1) < 1e-6));
const byName = Object.fromEntries(nodes.map((n, i) => [n.name, i]));

const openTop = nodes[byName.cab]?.extras?.cabin?.bodyStyle === 'convertible';

// ---- gather geometry
let triangles = 0;
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
const matBounds = {};
const nodeVerts = {};
nodes.forEach((n, i) => {
  if (n.mesh === undefined) return;
  nodeVerts[n.name] = [];
  for (const prim of gltf.meshes[n.mesh].primitives) {
    if ((prim.mode ?? 4) !== 4) continue;
    triangles += (prim.indices !== undefined ? gltf.accessors[prim.indices].count : gltf.accessors[prim.attributes.POSITION].count) / 3;
    const mat = gltf.materials[prim.material]?.name ?? '(none)';
    const mb = (matBounds[mat] ??= { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
    for (const p of floats(prim.attributes.POSITION)) {
      const w = toWorld(i, p);
      nodeVerts[n.name].push(w);
      for (let c = 0; c < 3; c++) {
        lo[c] = Math.min(lo[c], w[c]); hi[c] = Math.max(hi[c], w[c]);
        mb.lo[c] = Math.min(mb.lo[c], w[c]); mb.hi[c] = Math.max(mb.hi[c], w[c]);
      }
    }
  }
});

// ---- checks
const size = statSync(file).size;
check('GLB container', magic === 'glTF' && bytes.readUInt32LE(4) === 2, `magic ${magic}`);
check('file size < 2 MB', size < 2_000_000, `${(size / 1e6).toFixed(2)} MB`);
check('triangles < 45,000', triangles < 45_000, `${triangles.toLocaleString('en-US')}`);
const exts = gltf.extensionsRequired ?? [];
check('no required extensions (plain GLTFLoader, no decoders)', exts.length === 0, exts.join(', ') || 'none');
check('no textures or images', !(gltf.images?.length) && !(gltf.textures?.length), `${gltf.images?.length ?? 0} images`);
check('floor at y = 0', Math.abs(lo[1]) < 0.003, `min y ${lo[1].toFixed(4)} m`);
check('overall length 4.6 to 4.8 m', hi[2] - lo[2] > 4.6 && hi[2] - lo[2] < 4.8, `${(hi[2] - lo[2]).toFixed(3)} m`);
const body = nodeVerts.body ?? [];
const band = (y0, y1) => {
  const pts = body.filter((p) => p[1] > y0 && p[1] < y1);
  return Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
};
const bodyWidth = band(0.6, 0.85), bumperWidth = band(0.3, 0.6);
check('body width 1.80 to 1.90 m (shell, between bumpers and mirrors)', bodyWidth > 1.8 && bodyWidth < 1.9,
  `${bodyWidth.toFixed(3)} m; bumpers and rub strips ${bumperWidth.toFixed(3)} m; mirrors ${(hi[0] - lo[0]).toFixed(3)} m`);
check('bumpers and rub strips within body-style envelope', bumperWidth < (openTop ? 1.95 : 1.92), `${bumperWidth.toFixed(3)} m`);
const roof = Math.max(...body.map((p) => p[1]));
check('roof or roadster header height', roof > (openTop ? 1.31 : 1.4) && roof < (openTop ? 1.43 : 1.52), `${roof.toFixed(3)} m`);
const roofTop = body.filter((p) => p[1] > roof - 0.01);
const roofSpan = Math.max(...roofTop.map((p) => p[2])) - Math.min(...roofTop.map((p) => p[2]));
check(openTop ? 'only windscreen header at roof height' : 'long roof crown', openTop ? roofSpan < .25 : roofSpan > .8, `top 1 cm spans ${roofSpan.toFixed(2)} m along the car`);
for (const name of ['paint', 'glass', 'light_taillight', 'light_headlight']) {
  check(`material "${name}" present`, gltf.materials.some((m) => m.name === name));
}
const glass = gltf.materials.find((m) => m.name === 'glass');
check('glass is see-through (alphaMode BLEND, alpha < 1)', glass?.alphaMode === 'BLEND' && glass.pbrMetallicRoughness.baseColorFactor[3] < 1,
  `${glass?.alphaMode} ${glass?.pbrMetallicRoughness?.baseColorFactor?.[3]?.toFixed(2)}`);
const emissive = gltf.materials.filter((m) => (m.emissiveFactor ?? [0, 0, 0]).some((v) => v > 0)).map((m) => m.name);
check('only light_* materials are emissive', emissive.every((n) => n.startsWith('light_')), emissive.join(', '));
// The roadster's swept housing extends from the nose over the front fender.
const frontLights = matBounds.light_headlight;
check('front lights reach the nose and stay ahead of the front wheels, tail lights face rearward',
  frontLights.lo[2] < -2 && frontLights.hi[2] < (openTop ? -1.65 : -2) && matBounds.light_taillight.lo[2] > 1,
  `headlights z ${matBounds.light_headlight.hi[2].toFixed(2)}, tail lights z from ${matBounds.light_taillight.lo[2].toFixed(2)}`);
check('node "body" exists (the runtime reads its bounds for the roof sign)', byName.body !== undefined);
for (const [name, side, front] of [['wheel_FL', -1, true], ['wheel_FR', 1, true], ['wheel_RL', -1, false], ['wheel_RR', 1, false]]) {
  const i = byName[name];
  if (i === undefined) { check(`${name} present`, false); continue; }
  const n = nodes[i], t = worldOffset(i), v = nodeVerts[name];
  const vlo = [0, 1, 2].map((c) => Math.min(...v.map((p) => p[c]) ) - t[c]);
  const vhi = [0, 1, 2].map((c) => Math.max(...v.map((p) => p[c]) ) - t[c]);
  const radius = (vhi[1] - vlo[1]) / 2;
  const hubOk = Math.abs(vhi[1] + vlo[1]) < 0.002 && Math.abs(vhi[2] + vlo[2]) < 0.002;
  check(`${name}: pivot at hub, identity rest, radius ~0.34, ${front ? 'front' : 'rear'} ${side < 0 ? 'left' : 'right'}`,
    hubOk && isIdentity(n) && Math.abs(radius - 0.34) < 0.005 && Math.abs(t[1] - 0.34) < 0.005
      && Math.sign(t[0]) === side && (front ? t[2] < 0 : t[2] > 0) && n.extras?.spinAxis?.[0] === 1,
    `hub (${t.map((x) => x.toFixed(3)).join(', ')}), r ${radius.toFixed(3)}, steer ${n.extras?.steer}`);
}
const names = JSON.stringify([gltf.nodes.map((n) => [n.name, n.extras]), gltf.materials.map((m) => m.name)]).toLowerCase();
const banned = ['ford', 'crown vic', 'toyota', 'chevrolet', 'chevy', 'dodge', 'checker', 'nissan', 'tesla', 'waymo', 'uber', 'lyft', 'yellow cab'];
check('no real make or brand names in nodes, extras or materials', !banned.some((b) => names.includes(b)));
check('plate text recorded', nodes[byName.cab]?.extras?.plateText === 'FOG CITY', nodes[byName.cab]?.extras?.plateText);

// ---- the curbside rear door (door_RR): a hinged part, and the only copy of its panel
const doorName = openTop ? 'door_FR' : 'door_RR';
const di = byName[doorName];
const door = nodes[di];
check('Passenger door: a mesh node under "cab", identity rest pose', door?.mesh !== undefined && parentOf.get(di) === byName.cab && isIdentity(door),
  door ? `translation (${(door.translation ?? []).map((v) => v.toFixed(3)).join(', ')})` : 'missing');
const dv = nodeVerts[doorName] ?? [];
const hinge = door ? worldOffset(di) : [0, 0, 0];
const local = dv.map((p) => [p[0] - hinge[0], p[1] - hinge[1], p[2] - hinge[2]]);
const dHi = [0, 1, 2].map((c) => Math.max(...local.map((p) => p[c])));
const dLo = [0, 1, 2].map((c) => Math.min(...local.map((p) => p[c])));
check('Passenger door: hinge at the front outboard edge (every vertex inboard of and behind the axis)',
  dv.length > 0 && hinge[0] > 0.92 && dHi[0] <= 1e-4 && dLo[2] >= -1e-4,
  `axis x ${hinge[0].toFixed(3)} z ${hinge[2].toFixed(3)}; door local x ${dLo[0].toFixed(3)}..${dHi[0].toFixed(3)}, z ${dLo[2].toFixed(3)}..${dHi[2].toFixed(3)}`);
const dx = door?.extras ?? {};
check('Passenger door: extras give the yaw axis and the closed and open angles',
  JSON.stringify(dx.hingeAxis) === '[0,1,0]' && dx.closedAngle === 0 && dx.openAngle > 1.0 && dx.openAngle < 1.35
    && dx.boardPoint?.length === 3 && dx.seatPoint?.length === 3,
  `axis ${JSON.stringify(dx.hingeAxis)}, closed ${dx.closedAngle}, open ${dx.openAngle} rad (${dx.openAngleDeg} deg)`);
const doorMats = new Set(door?.mesh !== undefined ? gltf.meshes[door.mesh].primitives.map((p) => gltf.materials[p.material]?.name) : []);
check('door_RR materials match its body style', (openTop ? ['paint','cab_door_stamp','trim_black','interior'] : ['paint','brightwork','trim_black','interior']).every((m) => doorMats.has(m)) && doorMats.has('glass') === !openTop,
  [...doorMats].join(', '));
const inPanel = (p) => p[0] > 0.86 && p[1] > 0.32 && p[1] < 0.88 && p[2] > 0.38 && p[2] < 0.88;
function triangleList(name) {   // [[a, b, c], material] in the model frame
  const i = byName[name], n = nodes[i], out = [];
  for (const prim of gltf.meshes[n.mesh].primitives) {
    const pos = floats(prim.attributes.POSITION).map((p) => toWorld(i, p));
    const idx = prim.indices !== undefined ? indices(prim.indices) : pos.map((_, k) => k);
    const mat = gltf.materials[prim.material]?.name ?? '(none)';
    for (let k = 0; k < idx.length; k += 3) out.push([[pos[idx[k]], pos[idx[k + 1]], pos[idx[k + 2]]], mat]);
  }
  return out;
}
const triCentres = (name) => triangleList(name).map(([t]) => [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3));
const bodyInPanel = triCentres('body').filter(inPanel).length, doorInPanel = door ? triCentres(doorName).filter(inPanel).length : 0;
check('no duplicated body behind the door: the body has no faces in the door panel', bodyInPanel === 0 && doorInPanel > 100,
  `body ${bodyInPanel}, door ${doorInPanel} triangles in the panel`);
check('Passenger door stays under the roof crown the runtime reads from "body"', dv.length > 0 && dHi[1] + hinge[1] < roof, `door top ${(dHi[1] + hinge[1]).toFixed(3)} m`);
const rev = gltf.materials.find((m) => m.name === 'light_reverse');
check('reverse lens: light_reverse, emissive colour baked, shipped dark (emissive strength 0)',
  rev && (rev.emissiveFactor ?? [0, 0, 0]).some((v) => v > 0) && rev.extensions?.KHR_materials_emissive_strength?.emissiveStrength === 0
    && (gltf.extensionsUsed ?? []).includes('KHR_materials_emissive_strength'),
  rev ? `emissive ${(rev.emissiveFactor ?? []).map((v) => v.toFixed(2)).join(', ')}, strength ${rev.extensions?.KHR_materials_emissive_strength?.emissiveStrength}` : 'missing');

// ---- the steering wheel (steering_wheel): rim, hub and spokes on their own pivot; the column stays
const si = byName.steering_wheel, sw = nodes[si] ?? {}, sx = sw.extras ?? {};
const swLocal = [];
if (sw.mesh !== undefined) for (const prim of gltf.meshes[sw.mesh].primitives) swLocal.push(...floats(prim.attributes.POSITION));
const swQ = sw.rotation ?? [0, 0, 0, 1];
const zAxis = qrot(swQ, [0, 0, 1]);
const close = (a, b, e) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < e);
check('steering_wheel: a mesh node under "cab"; rest rotation a pure tilt about X (restTiltX)',
  sw.mesh !== undefined && parentOf.get(si) === byName.cab && Math.abs(swQ[1]) < 1e-6 && Math.abs(swQ[2]) < 1e-6
    && Math.abs(2 * Math.atan2(swQ[0], swQ[3]) - sx.restTiltX) < 1e-5 && !sw.scale,
  `rotation [${swQ.map((v) => v.toFixed(4)).join(', ')}], tilt ${(2 * Math.atan2(swQ[0], swQ[3])).toFixed(4)} rad`);
check('steering_wheel: origin on extras.pivot; local +Z is extras.steerAxisModel (the column, toward the driver)',
  close(sw.translation ?? [], sx.pivot ?? [], 1e-6) && close(zAxis, sx.steerAxisModel ?? [], 1e-4) && zAxis[1] > 0.4 && zAxis[2] > 0.6
    && JSON.stringify(sx.steerAxis) === '[0,0,1]',
  `pivot (${(sw.translation ?? []).map((v) => v.toFixed(3)).join(', ')}), +Z (${zAxis.map((v) => v.toFixed(4)).join(', ')})`);
const rimR = sx.rimRadius ?? 0, tube = sx.rimTube ?? 0;
const swR = swLocal.map((p) => Math.hypot(p[0], p[1]));
const onTube = swLocal.filter((p) => Math.abs(Math.hypot(Math.hypot(p[0], p[1]) - rimR, p[2]) - tube) < 2e-4).length;
check('steering_wheel: a round rim about local Z (radius, tube) and nothing past it, so turning moves nothing else',
  swLocal.length > 0 && Math.max(...swR) < rimR + tube + 1e-4 && swLocal.every((p) => Math.abs(p[2]) < 0.03) && onTube >= 192,
  `${swLocal.length} vertices, ${onTube} on the rim tube; max radius ${Math.max(...swR).toFixed(4)} m`);
check('steering_wheel: extras give the steering rule (radPerSteer, maxSteer, maxTurnRad)',
  sx.radPerSteer < 0 && sx.maxSteer > 0 && Math.abs(Math.abs(sx.radPerSteer * sx.maxSteer) - sx.maxTurnRad) < 1e-6 && typeof sx.rule === 'string',
  `rotation.z = ${sx.radPerSteer} x car.steer, full lock ${sx.maxSteer} rad -> ${(sx.maxTurnRad * 180 / Math.PI).toFixed(1)} deg`);
const pivot = sw.translation ?? [0, 0, 0];
const rel = (p) => { const d = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]; const ax = d[0] * zAxis[0] + d[1] * zAxis[1] + d[2] * zAxis[2];
  return { ax, r: Math.hypot(d[0] - ax * zAxis[0], d[1] - ax * zAxis[1], d[2] - ax * zAxis[2]) }; };
const bodyTris = triangleList('body');
const rimLeft = bodyTris.filter(([t, m]) => m === 'trim_black' && t.every((p) => { const q = rel(p); return Math.abs(q.ax) < 0.02 && Math.abs(q.r - rimR) < tube + 1e-3; })).length;
const [c0, c1] = sx.columnInBody ?? [[0, 0, 0], [0, 0, 0]];
const toColumn = (p) => {   // distance from p to the column's axis segment
  const d = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]], v = [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]];
  const t = Math.max(0, Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
  return Math.hypot(v[0] - t * d[0], v[1] - t * d[1], v[2] - t * d[2]);
};
const column = bodyTris.filter(([t, m]) => m === 'trim_black' && t.every((p) => toColumn(p) < 0.026)).length;
check('the column stays in "body" and the rim is not duplicated there', rimLeft === 0 && column > 10, `body: ${column} column triangles, ${rimLeft} rim triangles`);

// ---- the cabin contract (root extras.cabin): every number is confirmed by a ray against the mesh
const cab = nodes[byName.cab]?.extras?.cabin, rr = openTop ? cab?.frontRight : cab?.rearRight, dr = cab?.driver;
check('extras.cabin: the fare seat and the driver contract', rr && dr && rr.hip?.length === 3 && rr.cushion && rr.back && rr.head && rr.floor && rr.feet,
  rr ? `hip (${rr.hip.join(', ')})` : 'missing');
check('the curbside door seatPoint is the contract hip', JSON.stringify(dx.seatPoint) === JSON.stringify(rr?.hip), JSON.stringify(dx.seatPoint));
const allTris = [...bodyTris, ...triangleList(doorName)];
if(openTop)for(const node of ['bucket_passenger','bucket_driver'])allTris.push(...triangleList(node));
function ray(o, d) {   // first hit (distance, material) that is not glass, Moller-Trumbore
  let best = null;
  for (const [[a, b, c], mat] of allTris) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (Math.abs(det) < 1e-12) continue;
    const tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) / det; if (u < 0 || u > 1) continue;
    const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (t > 1e-6 && (!best || t < best.t) && (mat !== 'glass' || d.glass)) best = { t, mat };
  }
  return best;
}
const yAt = (line, z) => { const [[y0, z0], [y1, z1]] = line; return y0 + (y1 - y0) * (z - z0) / (z1 - z0); };
const zAt = (line, y) => { const [[y0, z0], [y1, z1]] = line; return z0 + (z1 - z0) * (y - y0) / (y1 - y0); };
const probes = [];
const probe = (what, o, d, axis, want, mat, tol = 0.003) => {
  const h = ray(o, d), got = h ? o[axis] + d[axis] * h.t : NaN;
  probes.push({ what, ok: !!h && (Array.isArray(mat) ? mat.includes(h.mat) : h.mat === mat) && Math.abs(got - want) < tol, got: +got.toFixed(4), want: +want.toFixed(4), mat: h?.mat });
};
if (openTop) {
  check('two individual buckets and no rear bench', cab.seatCount===2 && !cab.rearRight && nodes.filter(n=>n.name.startsWith('bucket_')).length===2);
  check('two optical heads on opposite front wings', ['lidar_left','lidar_right'].every((name,i)=>
    nodeVerts[name]?.every(([x,y,z]) => Math.sign(x)===(i?1:-1) && y>.8 && z<-.6)));
  const z=.673;
  for (const [name,x,raise] of [['passenger',rr.seatX,0],['driver',dr.seatX,.073]]) {
    const top=yAt([rr.cushion.bight,rr.cushion.flatTo],z)+raise;
    probe(name+' bucket', [x,1.27,z],[0,-1,0],1,top,['upholstery','seat_welt'],.013);
    probe(name+' footwell',[x,.72,.08],[0,-1,0],1,.270,'interior');
    check(name+' open sky',!ray([x,1.36,z],[0,1,0]));
  }
  check('driver and rider sit alongside each other above their open floor',probes.every(p=>p.ok),
    JSON.stringify(probes.filter(p=>!p.ok)));
} else {
  if (rr) {
    const x = rr.seatX, cu = [rr.cushion.bight, rr.cushion.flatTo];
    for (const z of [0.55, 0.65, 0.75, 0.85]) probe(`cushion top at z ${z}`, [x, 1.2, z], [0, -1, 0], 1, yAt(cu, z), 'upholstery');
    for (const y of [0.45, 0.6, 0.75, 0.9]) probe(`seat back at y ${y}`, [x, y, 0.6], [0, 0, 1], 2, zAt(rr.back.line, y), 'upholstery', .003);
    probe('headliner over the fare', [x, 1.2, 0.6], [0, 1, 0], 1, rr.head.headlinerY, 'interior');
    for (const [z, y] of rr.head.ceiling.filter(([z]) => z > 0.9 && z <= 1.0)) probe(`backlight over the fare at z ${z}`, [x, 1.25, z], Object.assign([0, 1, 0], { glass: true }), 1, y, 'glass', 0.006);
    probe('floor mat under the feet', [x, 0.5, 0.3], [0, -1, 0], 1, rr.floor.matTopY, 'graphite', 0.001);
    probe('floor mat in the toe pocket', [x, 0.4, -0.15], [0, -1, 0], 1, rr.floor.matTopY, 'graphite', 0.001);
    probe('toe pocket roof', [x, 0.3, -0.12], [0, 1, 0], 1, rr.feet.toePocket.roofY, 'interior');
    probe('toe space roof (the partition open below it)', [x, 0.35, 0.1], [0, 1, 0], 1, rr.feet.toeSpace.roofY, 'interior');
    probe('toe pocket front wall', [x, 0.32, 0.1], [0, 0, -1], 2, rr.feet.toePocket.z[0], 'interior');
    probe('knee recess trim', [x, 0.72, 0.6], [0, 0, -1], 2, rr.feet.kneeRecess.trimZ, 'upholstery');
    probe('partition above the knee recess', [x, 0.89, 0.6], [0, 0, -1], 2, rr.feet.partitionZ, 'interior');
    probe('rear headrest front', [x, rr.back.headrest.centre[1], 0.9], [0, 0, 1], 2, rr.back.headrest.front[1], 'upholstery', 0.004);
  }
  if (dr) for (const y of [1.02, 1.12]) probe(`driver seat back at y ${y}`, [dr.seatX, y, -0.3], [0, 0, 1], 2, zAt(dr.back.line, y), 'upholstery', .003);
  const bad = probes.filter((p) => !p.ok);
  check('extras.cabin matches the mesh (rays: cushion, back, headliner, backlight, floor, toe pocket, partition, headrest)',
    rr && dr && probes.length > 20 && bad.length === 0,
    bad.length ? bad.map((p) => `${p.what}: got ${p.got} ${p.mat}, want ${p.want}`).join('; ') : `${probes.length} rays within their surface tolerances`);
  check('seat backs recline (tops rearward: +z as they rise)', rr && dr && rr.back.line[1][1] > rr.back.line[0][1] && dr.back.line[1][1] > dr.back.line[0][1],
    rr ? `rear ${rr.back.angleDeg} deg, front ${dr.back.angleDeg} deg` : '');
  if (rr) {
    const top = yAt([rr.cushion.bight, rr.cushion.flatTo], rr.hip[2]);
    check('the contract hip sits on the cushion (above it, ahead of the back, under the headliner by a seated torso)',
      rr.hip[1] > top && rr.hip[1] - top < 0.12 && rr.hip[2] < zAt(rr.back.line, rr.hip[1]) - 0.1 && rr.head.headlinerY - rr.hip[1] > 0.9,
      `hip ${(rr.hip[1] - top).toFixed(3)} m over the cushion, ${(zAt(rr.back.line, rr.hip[1]) - rr.hip[2]).toFixed(3)} m ahead of the back, ${(rr.head.headlinerY - rr.hip[1]).toFixed(3)} m under the headliner`);
  }

}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? `: ${r.detail}` : ''}`);
}
console.log(failed ? `${failed} check(s) failed` : `all ${results.length} checks passed (${path.relative(process.cwd(), file)})`);
process.exit(failed ? 1 : 0);
