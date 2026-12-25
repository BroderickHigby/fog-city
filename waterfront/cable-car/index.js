// The Powell–Hyde cable car line: track and slot, six instanced cars with their riders, the
// two hand-turned turntables with their crews and waiting lines, and the API main.js uses.
//
//   const cable = createCablecars(scene, { roads, ground, terrain, site, quality, seed });
//   step():   obstacles ...cable.nearby(point)   then   cable.update({ dt, vehicles, people, aspect, driven })
//   frame():  cable.view(camera, dt, rider)      sounds: cable.events(), cable.trackDistance(x, z)
// See README.md for the route, the service rules and the limits.
import { trackBand, trackBandMaterial } from './track.mjs';
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { buildCableRoute, poseAt, GAUGE, CABLE_SPEED } from './route.mjs';
import { initialCableState, stepCableCars, cablePose, tableHeadings, carAt, cableInfo, spacings, SERVICE } from './service.mjs';
import { lerpMetre } from '../cablecar-jump/run.mjs';
import { createRealRiders, footOf, poleFor } from './real-riders.js';
import { standingCrowd } from '../park-life/near-crowd.js';
import { buildCablecarParts, boardTexture, personParts, CLOTHES, SKIN, UNIFORM, CAR } from './model.js';

const NEAR_M = 170, PEOPLE_M = 140, VIEW_M = 1400;
/** A body this far over the roof clears it (m): its circles are not obstacles (nearby). */
export const ROOF_CLEAR = 0.1;
const silver = rgb('#8e908b'), slotDark = rgb('#141413'), slotSteel = rgb('#6c6d68'), seam = rgb('#4d4c48');
const wood = rgb('#6d5541'), plank = rgb('#5c4736'), ring = rgb('#8d918c'), iron = rgb('#3b3d3a');

/** Rail-top lift over the drawn ground: the street, or the raised Hyde & Beach platform. */
export function makeLift(site) {
  const [hx, hz] = site.turntable;
  return (x, z) => {
    const d = Math.hypot(x - hx, z - hz);
    const w = d < 44 ? 1 : d > 60 ? 0 : 1 - (d - 44) / 16;
    return 0.245 + 0.205 * w;
  };
}

function hash(a, b) {
  let h = (a * 374761393 + b * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h >>> 8) / 16777216;
}

/** Riders of one car in local coordinates: [kind, x, y, z, yaw, role]. */
export function riderLayout(id) {
  const out = [['stand', 0, 0.72, -2.32, 0, 'gripman'], ['stand', 0.38, 0.72, 3.78, -Math.PI / 2, 'conductor']];
  let k = 0;
  for (const s of [-1, 1]) {
    for (const z of [-3.55, -2.95, -2.35, -1.75, -1.15]) if (hash(id, k++) < 0.72) out.push(['sit', s * 0.98, 1.08, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, 'rider']);
    for (const z of [-3.25, -1.95, -0.85, 3.25]) if (hash(id, k++) < 0.55) out.push(['stand', s * 1.43, 0.49, z, s > 0 ? -Math.PI / 2 + 0.5 * s : Math.PI / 2 + 0.5 * s, 'board']);
  }
  return out;
}
/** The player's place on the running board (local), and the gripman's place. */
export const PLAYER_SPOT = Object.freeze({ board: [1.43, 0.49, -1.45], grip: [0, 0.72, -2.32] });

export function createCablecars(scene, options) {
  const { roads, ground, site, quality = 'high', start = null } = options;
  const high = quality !== 'low';
  const lift = makeLift(site);
  const route = buildCableRoute(roads, ground, site);
  const headings = tableHeadings(route);
  const fresh = () => {
    let s = initialCableState(route, { cars: 6 });
    // ?perf&cableAt=<s or hyde:turn or powell:turn>,... places cars for still captures.
    if (start) s = { ...s, cars: start.split(',').map((tok, i) => {
      const [where, turn] = tok.split(':');
      if (where === 'hyde') return carAt(route, i + 1, route.outbound, turn === undefined ? null : +turn);
      if (where === 'powell') return carAt(route, i + 1, route.length, turn === undefined ? null : +turn);
      return carAt(route, i + 1, +where);
    }) };
    return s;
  };
  let railHold = null;
  // (cablecar-jump/: a trailer pins a car where its script wants it; board riders drawn by that module instead)
  let pins = null;
  // (R4: a pinned car is drawn between sim steps: its last two pinned metres and the frame's alpha, null in a step)
  const pinPrev = new Map(), pinNow = new Map();
  let alpha = null;
  const boardHidden = new Set();
  let state = fresh(), stepMs = 0, events = [], lastBell = new Map(), lastClack = new Map();
  const group = new T.Group();
  group.name = 'Powell–Hyde cable car line';
  scene.add(group);

  // Track: two rails and the cable slot (its steel slot rails and the dark gap), flush in the street.
  const track = new Builder();
  const P = route.path;
  function ribbon(i0, i1, offset, width, extra, col) {
    let prev = null;
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(i0, i - 1), b = Math.min(i1, i + 1);
      const dx = P.xs[b] - P.xs[a], dz = P.zs[b] - P.zs[a], l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      const at = (o) => { const x = P.xs[i] + nx * o, z = P.zs[i] + nz * o; return [x, ground(x, z) + lift(x, z) + extra, z]; };
      const cur = [at(offset - width / 2), at(offset + width / 2)];
      if (prev) track.quad(prev[0], prev[1], cur[1], cur[0], col); // faces up
      prev = cur;
    }
  }
  const legs = [[0, P.s.findIndex((v) => v >= route.outbound)], [P.s.findIndex((v) => v >= route.outbound), P.count - 1]];
  // (a phone keeps these plain strips; else the band of track.mjs, with fewer triangles, takes their place)
  if (!high) for (const [i0, i1] of legs) {
    ribbon(i0, i1, 0, 0.16, -0.004, slotSteel);
    ribbon(i0, i1, 0, 0.026, 0.002, slotDark);
    for (const s of [-1, 1]) {
      ribbon(i0, i1, s * GAUGE / 2, 0.064, 0.001, silver);
      ribbon(i0, i1, s * (GAUGE / 2 + 0.06), 0.03, -0.003, seam);
    }
  }
  const trackMaterial = high ? trackBandMaterial() : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const trackMesh = new T.Mesh(high ? trackBand(P, legs, (x, z) => ground(x, z) + lift(x, z) + 0.001) : track.geometry(), trackMaterial);
  trackMesh.receiveShadow = high;
  trackMesh.name = 'cable-car-track';
  group.add(trackMesh);

  // Turntables: a wooden deck with its rails and a steel ring; the deck turns with the car.
  const tables = route.tables.map((t) => {
    const y = ground(t.x, t.z) + lift(t.x, t.z) - 0.012;
    const k = new Builder(), r = 4.65, flat = () => 0;
    k.disc(0, 0, 0, r, flat, 0, wood, 48);
    k.disc(0, 0, r - 0.12, r + 0.08, flat, 0.004, ring, 48);
    for (let i = -16; i <= 16; i++) {
      const u = i * 0.27, half = Math.sqrt(Math.max(0, (r - 0.14) ** 2 - u * u));
      k.stripe([u, -half], [u, half], 0.022, flat, 0.003, plank, 9);
    }
    for (const o of [-GAUGE / 2, GAUGE / 2]) k.stripe([o, -r], [o, r], 0.075, flat, 0.008, silver, 9);
    k.stripe([0, -r], [0, r], 0.05, flat, 0.007, slotDark, 9);
    // The centre pivot plate and two push bars' sockets at the deck edge.
    k.disc(0, 0, 0, 0.28, flat, 0.009, iron, 12);
    const mesh = new T.Mesh(k.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    mesh.position.set(t.x, y, t.z);
    mesh.rotation.y = -headings[t.id].depart;
    mesh.receiveShadow = high;
    mesh.name = 'turntable ' + t.name;
    group.add(mesh);
    return { ...t, y, mesh };
  });

  // Cars: one instanced mesh per material, near and far.
  const parts = buildCablecarParts();
  const n = state.cars.length;
  const paintMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.04 });
  const metalMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 });
  const glassMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.3, emissive: '#ffcf8a', emissiveIntensity: 0 });
  // Route boards: outbound cars show Hyde & Beach ahead, inbound cars Powell & Market.
  const boardMaterials = [false, true].map((inbound) => {
    const m = new T.MeshStandardMaterial({ map: boardTexture(0, inbound), roughness: 0.7, side: T.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0 });
    m.emissiveMap = m.map;
    return m;
  });
  const farMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const instanced = (geometry, material, count, shadow) => {
    const m = new T.InstancedMesh(geometry, material, count);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = shadow && high;
    m.receiveShadow = high;
    m.count = 0;
    group.add(m);
    return m;
  };
  const near = [instanced(parts.paint, paintMaterial, n, true), instanced(parts.metal, metalMaterial, n, true),
    instanced(parts.glass, glassMaterial, n, false)];
  const boards = boardMaterials.map((m) => instanced(parts.boards, m, n, false));
  const far = instanced(parts.far, farMaterial, n, true);

  // People: riders, crews and the waiting lines (clothes and skin tinted per instance).
  const people = personParts();
  const personMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const MAXP = n * 16 + 40;
  const pm = {
    stand: [instanced(people.standing.clothes, personMaterial, MAXP, true), instanced(people.standing.skin, personMaterial, MAXP, false)],
    sit: [instanced(people.seated.clothes, personMaterial, MAXP, true), instanced(people.seated.skin, personMaterial, MAXP, false)],
  };
  const layouts = state.cars.map((c) => riderLayout(c.id));
  // Waiting lines: along the Hyde & Beach queue rail, and on the west side of Powell at Market.
  const queues = [];
  {
    const q = site.queue;
    let left = 0.4, made = 0;
    for (let i = 1; i < q.length && made < 11; i++) {
      const a = q[i - 1], b = q[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
      for (; left < l && made < 11; left += 0.92, made++) {
        const x = a[0] + ux * left - uz * 0.75, z = a[1] + uz * left + ux * 0.75;
        queues.push({ x, z, y: ground(x, z) + 0.38, yaw: -Math.atan2(-ux, uz) });
      }
      left -= l;
    }
    const pt = route.tables.find((t) => t.id === 'powell'), p = poseAt(route, 6);
    for (let k = 0; k < 9; k++) {
      const x = pt.x - p.tz * -7.2 + p.tx * (2 + k * 0.9), z = pt.z + p.tx * -7.2 + p.tz * (2 + k * 0.9);
      queues.push({ x, z, y: ground(x, z) + 0.2, yaw: -Math.atan2(-p.tx, p.tz) });
    }
  }
  // Near the camera both lines are real people, and `waiting` tells the simple ones below to stay out.
  const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);
  const waiting = [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {
    const far = { visible: true }, { x, z } = line[line.length >> 1];
    standingCrowd(group, 'cable car line ' + n, line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.yaw - Math.sin((k + n * rail) * 2.3) * 0.4, seed: 63000 + n * 9001 + k * 1123 })), [x, z], far);
    return far;
  });
  const color = new T.Color(), m4 = new T.Matrix4(), local = new T.Matrix4(), q4 = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ');
  const v3 = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  let rider = null;
  // The people of the nearest car, for the real bodies: filled by draw(), in the world's frame.
  const beside = [], besideAt = [0, 0], spot = new T.Vector3(), polePoint = new T.Vector3();
  const riders = createRealRiders(group, () => beside, besideAt);
  const carMatrices = state.cars.map(() => new T.Matrix4());
  function poseOf(c) {
    const p = cablePose(route, c, headings);
    return { ...p, y: p.y + lift(p.x, p.z) };
  }
  // The drawn pose of car c (raw: its pose at the last step): between steps for a pinned car (frame side only).
  function drawnOf(c, raw) {
    if (alpha === null || !pins?.has(c.id) || !pinPrev.has(c.id)) return raw;
    const s = lerpMetre(pinPrev.get(c.id), c.s, alpha);
    return s === c.s ? raw : poseOf({ ...carAt(route, c.id, s), v: c.v });
  }
  // Poses once per service state: nearby() runs for every collision query of a tick.
  let poseState = null, poseList = [];
  function poses() {
    if (poseState !== state) { poseList = state.cars.map(poseOf); poseState = state; }
    return poseList;
  }
  // A pinned car stands where the script puts it ({ s, v }: route metre and speed), other cars as they are.
  function applyPins() {
    state = { ...state, cars: state.cars.map((c) => {
      const p = pins.get(c.id);
      return p ? { ...carAt(route, c.id, p.s), v: p.v ?? 0, bell: c.bell, clack: c.clack } : c;
    }) };
  }
  function addPerson(kind, matrix, clothes, skin, idx) {
    const [cl, sk] = pm[kind];
    const i = idx[kind]++;
    if (i >= MAXP) return;
    cl.setMatrixAt(i, matrix); sk.setMatrixAt(i, matrix);
    cl.setColorAt(i, color.set(clothes)); sk.setColorAt(i, color.set(skin));
  }
  let lastView = { x: 0, z: 0 }, visible = true, tablesTurn = {};
  function draw(observer, time) {
    const idx = { stand: 0, sit: 0 };
    let nn = 0, nf = 0;
    const nb = [0, 0];
    const list = poses();
    // The nearest car's people are real bodies (real-riders.js): the simple ones stay out of that car.
    let nearest = -1, least = Infinity;
    if (riders) list.forEach((p, i) => { const d = Math.hypot(p.x - observer.x, p.z - observer.z); if (d < least) { least = d; nearest = i; } });
    if (riders) { beside.length = 0; if (nearest >= 0) { besideAt[0] = list[nearest].x; besideAt[1] = list[nearest].z; } }
    const real = !!riders && nearest >= 0 && riders.shown(observer);
    state.cars.forEach((c, i) => {
      const put = (id, kind, role, wh, hold = null) => {
        if (i !== nearest || !riders) return;
        const pole = hold && polePoint.set(...poleFor(...hold)).applyMatrix4(carMatrices[i]).toArray();
        beside.push({ id: c.id * 64 + id, kind, role, pole, wx: spot.x, wy: spot.y, wz: spot.z, wh });
      };
      const p = drawnOf(c, list[i]);
      e.set(p.pitch, -p.heading, 0, 'YXZ');
      q4.setFromEuler(e);
      v3.set(p.x, p.y, p.z);
      carMatrices[i].compose(v3, q4, one);
      const d = Math.hypot(p.x - observer.x, p.z - observer.z);
      if (d < NEAR_M) {
        for (const m of near) m.setMatrixAt(nn, carMatrices[i]);
        // A car on a table shows the board of the leg it leaves on once it has turned.
        const inbound = c.mode === 'table' ? (c.table.id === 'hyde') === (c.table.turn > 0.5) : c.s > route.outbound;
        const b = boards[inbound ? 1 : 0];
        b.setMatrixAt(nb[inbound ? 1 : 0]++, carMatrices[i]);
        nn++;
      }
      else if (d < VIEW_M) far.setMatrixAt(nf++, carMatrices[i]);
      if (c.mode === 'table') tablesTurn[c.table.id] = p.heading;
      if (d > PEOPLE_M) return;
      const pushing = c.mode === 'table' && c.table.phase === 'turn';
      layouts[i].forEach(([kind, x, y, z, yaw, role], k) => {
        if (pushing && (role === 'gripman' || role === 'conductor')) return;
        if (rider && rider.id === c.id && ((rider.grip && role === 'gripman'))) return;
        if (role === 'board' && boardHidden.has(c.id)) return;
        spot.set(x, footOf(kind, y), z).applyMatrix4(carMatrices[i]);
        put(k, kind, role, p.heading - yaw, role === 'board' ? [x, y, z] : null);
        if (real && i === nearest) return;
        local.makeRotationY(yaw).setPosition(x, y, z);
        m4.multiplyMatrices(carMatrices[i], local);
        const uniform = role === 'gripman' || role === 'conductor';
        addPerson(kind, m4, uniform ? UNIFORM : CLOTHES[(c.id * 7 + k * 3) % CLOTHES.length], SKIN[(c.id * 5 + k) % SKIN.length], idx);
      });
      // The player: on the running board holding a pole, or at the grip.
      if (rider && rider.id === c.id && rider.figure) {
        const [x, y, z] = rider.grip ? PLAYER_SPOT.grip : PLAYER_SPOT.board;
        spot.set(x, y, z).applyMatrix4(carMatrices[i]);
        put(60, 'stand', rider.grip ? 'gripman' : 'player', p.heading - (rider.grip ? 0 : -Math.PI / 2 + 0.55), rider.grip ? null : [x, y, z]);
        local.makeRotationY(rider.grip ? 0 : -Math.PI / 2 + 0.55).setPosition(x, y, z);
        if (!(real && i === nearest)) addPerson('stand', m4.multiplyMatrices(carMatrices[i], local), '#c8553d', SKIN[0], idx);
      }
      // Two crew push the car round at its ends while the table turns.
      if (pushing) {
        for (const end of [-1, 1]) {
          const lz = end * 4.55, lx = end * 0.95, h = p.heading;
          const wx = p.x + Math.cos(h) * lx - Math.sin(h) * lz, wz = p.z + Math.sin(h) * lx + Math.cos(h) * lz;
          // Tangent of the end's path as the car turns clockwise.
          const rx = wx - p.x, rz = wz - p.z, tx = -rz, tz = rx, face = Math.atan2(tx, -tz);
          const bob = Math.abs(Math.sin(time * 3.2 + end)) * 0.03;
          e.set(-0.32, -face, 0, 'YXZ');
          q4.setFromEuler(e);
          v3.set(wx, p.y + 0.0 + bob, wz);
          spot.set(wx, p.y, wz);
          put(62 + (end > 0 ? 1 : 0), 'stand', 'pusher', face);
          m4.compose(v3, q4, one);
          if (!(real && i === nearest)) addPerson('stand', m4, UNIFORM, SKIN[(c.id + end + 2) % SKIN.length], idx);
        }
      }
    });
    near.forEach((m) => { m.count = nn; m.instanceMatrix.needsUpdate = true; });
    boards.forEach((m, k) => { m.count = nb[k]; m.instanceMatrix.needsUpdate = true; });
    far.count = nf;
    far.instanceMatrix.needsUpdate = true;
    for (const t of tables) if (tablesTurn[t.id] !== undefined) t.mesh.rotation.y = -tablesTurn[t.id];
    // Crews idle at the table edge when no car turns; the waiting lines.
    for (const t of tables) {
      if (Math.hypot(t.x - observer.x, t.z - observer.z) > PEOPLE_M) continue;
      const busy = state.cars.some((c) => c.mode === 'table' && c.table.id === t.id && c.table.phase === 'turn');
      if (busy) continue;
      for (const k of [0, 1]) {
        const a = t.mesh.rotation.y + Math.PI / 2 + k * Math.PI + 0.35;
        const x = t.x + Math.cos(a) * 5.4, z = t.z + Math.sin(a) * 5.4;
        if (riders && Math.hypot(t.x - besideAt[0], t.z - besideAt[1]) < 25) { beside.push({ id: 900 + k, kind: 'stand', role: 'conductor', wx: x, wy: t.y, wz: z, wh: -a }); if (real) continue; }
        local.makeRotationY(a).setPosition(x, t.y, z);
        addPerson('stand', local, UNIFORM, SKIN[(k + 3) % SKIN.length], idx);
      }
    }
    queues.forEach((qp, k) => {
      if (!waiting[k < rail ? 0 : 1].visible) return; // (real people stand there: standingCrowd below)
      if (Math.hypot(qp.x - observer.x, qp.z - observer.z) > PEOPLE_M) return;
      local.makeRotationY(qp.yaw + Math.sin(k * 2.3) * 0.4).setPosition(qp.x, qp.y, qp.z);
      addPerson('stand', local, CLOTHES[(k * 3 + 1) % CLOTHES.length], SKIN[(k * 2) % SKIN.length], idx);
    });
    for (const kind of ['stand', 'sit']) for (const m of pm[kind]) {
      m.count = Math.min(MAXP, idx[kind]);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  let time = 0;
  const api = {
    route,
    get state() { return state; },
    lift,
    /** Fixed circles for the cab's step: each car within reach (rail-bound, it does not yield). */
    nearby(point) {
      const out = [];
      for (const p of poses()) {
        if (Math.abs(p.x - point.x) > 30 || Math.abs(p.z - point.z) > 30) continue;
        for (const a of [-3.15, -1.05, 1.05, 3.15]) {
          const x = p.x + p.tx * a, z = p.z + p.tz * a;
          // (a car in the air over the roof passes above: cablecar-jump/, the taxi over the Hyde St crest)
          if (point.y !== undefined && point.y > ground(x, z) + lift(x, z) + CAR.height + ROOF_CLEAR) continue;
          out.push({ x, z, r: 1.24, person: false });
        }
      }
      return out;
    },
    /** Points along each car body for traffic to yield to (as it yields to people). */
    yieldPoints() {
      const out = [], list = poses();
      for (let i = 0; i < list.length; i++) {
        const p = list[i], c = state.cars[i];
        for (const a of [-4, 0, 4]) out.push({ x: p.x + p.tx * a, z: p.z + p.tz * a, heading: p.heading, v: c.v, cable: true });
      }
      return out;
    },
    /** One fixed tick. vehicles: [{x,z,r}], people: [{x,z}], aspect(node, edge), driven: {id, grip, brake}. */
    /** The street lamps light the band as they light the road (night-lights/road-light.js). Once, before the first frame. */
    lightTrack(roadLight) { if (high) roadLight?.bind(trackMaterial); },
    /** A race holds the street where held(x, z) is true (null: no hold): race/rail-hold.mjs. */
    setHold(fn) { railHold = typeof fn === 'function' ? fn : null; },
    /** cablecar-jump/ trailer: pin cars by id ({ id: { s, v } }); null releases them. */
    pin(map) {
      pins = map ? new Map(Object.entries(map).map(([k, v]) => [Number(k), v])) : null;
      alpha = null;
      if (pins) {
        for (const [id, p] of pins) { pinPrev.set(id, pinNow.has(id) ? pinNow.get(id) : p.s); pinNow.set(id, p.s); }
        applyPins();
      } else { pinPrev.clear(); pinNow.clear(); }
    },
    /** cablecar-jump/ (R4): where between sim steps this frame draws (0..1); a pinned car is drawn there. */
    setAlpha(a) { alpha = pins && Number.isFinite(a) ? a : null; },
    /** cablecar-jump/: the running-board riders of car id are drawn by that module (true), or here again (false). */
    hideBoard(id, hidden = true) { if (hidden) boardHidden.add(id); else boardHidden.delete(id); },
    update(input) {
      const t0 = performance.now();
      alpha = null;
      state = stepCableCars(route, state, { ...input, held: railHold });
      if (pins) applyPins();
      const list = poses();
      for (let i = 0; i < state.cars.length; i++) {
        const c = state.cars[i], p = list[i];
        if ((lastBell.get(c.id) ?? c.bell) < c.bell) events.push({ kind: 'bell', id: c.id, x: p.x, y: p.y, z: p.z, count: c.bell - lastBell.get(c.id) });
        if ((lastClack.get(c.id) ?? c.clack) < c.clack) events.push({ kind: 'clack', id: c.id, x: p.x, y: p.y, z: p.z, v: c.v });
        lastBell.set(c.id, c.bell);
        lastClack.set(c.id, c.clack);
      }
      if (events.length > 40) events = events.slice(-40);
      stepMs = performance.now() - t0;
    },
    /** The gripman's bell on car id (H). */
    ring(id) {
      const c = state.cars.find((k) => k.id === id);
      if (!c) return;
      const p = poseOf(c);
      events.push({ kind: 'bell', id, x: p.x, y: p.y, z: p.z, count: 2, player: true });
    },
    /** Sound events since the last call. */
    events() { const out = events; events = []; return out; },
    /** Distance (m) from (x, z) to the nearest slot, for the cable's hum. */
    trackDistance(x, z) {
      let best = Infinity;
      for (let i = 0; i < P.count; i += 6) { const d = (P.xs[i] - x) ** 2 + (P.zs[i] - z) ** 2; if (d < best) best = d; }
      return Math.sqrt(best);
    },
    /** Once per frame. observer: camera position (or anything with x/z). rider: the player aboard. */
    view(observer, dt = 0, aboard = null) {
      time += dt;
      rider = aboard;
      const o = observer?.position ?? observer ?? lastView;
      lastView = { x: o.x, y: o.y, z: o.z };
      visible = api.trackDistance(o.x, o.z) < VIEW_M;
      group.visible = visible;
      if (visible) draw(lastView, time);
    },
    /** The car a walker at `at` can board: within reach of its body, slower than maxSpeed. */
    boardable(at, reach = 2.5, maxSpeed = 2) {
      let best = null;
      for (const c of state.cars) {
        if (c.mode === 'table' && c.table.phase === 'turn') continue;
        const p = poseOf(c);
        const dx = at.x - p.x, dz = at.z - p.z;
        const along = dx * p.tx + dz * p.tz, across = dx * -p.tz + dz * p.tx;
        const hl = CAR.length / 2, hw = CAR.width / 2 + 0.3;
        const d = Math.hypot(Math.max(0, Math.abs(along) - hl), Math.max(0, Math.abs(across) - hw));
        if (d > reach || Math.abs(c.v) >= maxSpeed || (best && d >= best.d)) continue;
        const side = across < 0 ? -1 : 1, a = -1.45;
        best = { id: c.id, d, speed: c.v, pose: p, side, door: { x: p.x + p.tx * a - p.tz * side * (hw + 0.35), z: p.z + p.tz * a + p.tx * side * (hw + 0.35), y: p.y } };
      }
      return best;
    },
    /** The world pose and speed of one car, or null. */
    pose(id) {
      const c = state.cars.find((k) => k.id === id);
      return c ? { ...drawnOf(c, poseOf(c)), v: c.v, mode: c.mode, hold: c.hold, s: c.s, table: c.table } : null;
    },
    /** World point of a local spot on car id (for the player's eye). */
    worldSpot(id, [x, y, z]) {
      const p = api.pose(id);
      if (!p) return null;
      const m = new T.Matrix4().compose(new T.Vector3(p.x, p.y, p.z), new T.Quaternion().setFromEuler(new T.Euler(p.pitch, -p.heading, 0, 'YXZ')), one);
      return new T.Vector3(x, y, z).applyMatrix4(m);
    },
    halfWidth: CAR.width / 2 + 0.3,
    halfLength: CAR.length / 2,
    reset() { state = fresh(); lastBell.clear(); lastClack.clear(); events = []; },
    setWeather(id) {
      const lit = id !== 'clear';
      glassMaterial.emissiveIntensity = lit ? 0.55 : 0;
      for (const m of boardMaterials) m.emissiveIntensity = lit ? 0.35 : 0;
    },
    /** The built line (route.mjs buildCableRoute): path, stops, crossings, signals, tables, length, outbound. Read only. */
    route: () => route,
    info() {
      return {
        cars: cableInfo(route, state), spacing: spacings(route, state).map((g) => +g.toFixed(1)), holds: state.holds, tick: state.tick, stepMs,
        length: +route.length.toFixed(1), outbound: +route.outbound.toFixed(1), stops: route.stops.length, crossings: route.crossings.length,
        carTriangles: parts.triangles, farTriangles: parts.farTriangles, trackTriangles: trackMesh.geometry.attributes.position.count / 3,
        visible, near: near[0].count, far: far.count, people: pm.stand[0].count + pm.sit[0].count, cableSpeed: CABLE_SPEED, service: SERVICE,
        tables: tables.map((t) => ({ id: t.id, x: +t.x.toFixed(2), z: +t.z.toFixed(2), angle: +(-t.mesh.rotation.y).toFixed(3) })),
      };
    },
    dispose() {
      scene.remove(group);
      group.traverse((o) => o.geometry?.dispose());
    },
  };
  draw({ x: 0, z: 0 }, 0);
  return api;
}
