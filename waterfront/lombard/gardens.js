// The planting of the beds: hydrangeas (the street's own flower: pink, white, blue and lavender mopheads) as
// instanced shrubs, each a leafy dome whose flower heads are painted from far away and modelled near the camera.
// (The trees are the game's own models: props.js.)
// 468 plants with 64,000 heads and leaves are 0.1 to 0.2 s of work on a slow computer, and the block is built while one drives toward it:
// so it goes in steps (air-perf/steps.mjs), PLANTS_A_STEP plants each.
import * as T from 'three';
import { hash } from './mesher.js';
import { runSteps } from '../air-perf/steps.mjs';
import { CENTRE, BLOCK_U0, BLOCK_U1, KERB_WIDTH, STAIR_NORTH, STAIR_SOUTH, fromUV, halfWidthAt, bedSpan, bedLift, ROAD_LIFT, inMontclair, MONTCLAIR } from './site.mjs';

/** Flower colours of the photographs (sRGB): pinks, whites, blues and lavenders, a few deep rose. */
const FLOWERS = ['#e8a3c0', '#de88ad', '#f0c6d6', '#f3eee3', '#eee7d6', '#f5f1ea', '#9db0e2', '#b3a6e0', '#8ea2da', '#cdb0e2', '#c85c84', '#e8b5c8'];
/** A mophead's radius, metres: 12 to 19 cm across, as on the real plants. */
export const HEAD_R = Object.freeze([0.06, 0.092]);
const HEADS = 17, LEAVES = 120;
/** Plants between two pauses: with their heads and leaves, and as bare domes. */
const PLANTS_A_STEP = 4, DOMES_A_STEP = 60;
/** Metres from a chunk's middle: round heads and single leaves near the car, plain heads to HEAD_RANGE. */
const CLOSE_RANGE = 17, HEAD_RANGE = 30;

/** Where the shrubs stand: [{u, v, lift, r, h, colour, seed, side}], clear of the hedges and the kerbs. A pause after each row. */
export function* shrubPlanSteps() {
  // the two roadway edges as points, to keep a shrub's foot clear of the hedge behind the kerb
  const edges = [];
  for (const p of CENTRE) for (const side of [1, -1]) { const d = side * (halfWidthAt(p.s) + KERB_WIDTH); edges.push([p.u - p.dv * d, p.v + p.du * d]); }
  const clear = (u, v) => { let best = Infinity; for (const [eu, ev] of edges) { const d = (eu - u) * (eu - u) + (ev - v) * (ev - v); if (d < best) best = d; } return Math.sqrt(best); };
  const out = [], PITCH = 1.26;
  let row = 0;
  for (let v = STAIR_SOUTH[1] + 0.3; v < STAIR_NORTH[0] - 0.3; v += PITCH * 0.866, row++) {
    for (let u = BLOCK_U0 + 0.8 + (row % 2) * PITCH / 2; u < BLOCK_U1 - 0.6; u += PITCH) {
      const ju = u + (hash(u, v, 1) - 0.5) * 0.5, jv = v + (hash(u, v, 2) - 0.5) * 0.5;
      for (const side of [1, -1]) {
        const span = bedSpan(side, ju);
        if (!span || jv < span[0] + 0.25 || jv > span[1] - 0.25) continue;
        const stairGap = side > 0 ? span[1] - jv : jv - span[0], wide = span[1] - span[0] > 2.3;
        if (wide && stairGap < 0.95) continue;        // the hedge along the stairway
        const room = clear(ju, jv);
        if (room < 1.12) continue;                     // the hedge behind the kerb
        if (side > 0 && (inMontclair(ju, jv) || (ju > MONTCLAIR.road[0] - 1 && ju < MONTCLAIR.gap[1] + 1 && inMontclair(ju + 0.9, jv)) || inMontclair(ju - 0.9, jv))) continue;
        const size = 0.44 + 0.16 * hash(u, v, 3);
        // colour in drifts, as the gardeners plant them: a slow noise picks the family, a fast one the plant
        const drift = hash(Math.floor(ju / 6.5), Math.floor((jv + 30) / 4.2), side), pick = hash(u, v, 5);
        const family = drift < 0.36 ? [0, 1, 2, 11] : drift < 0.66 ? [3, 4, 5, 2] : drift < 0.9 ? [6, 7, 8, 9] : [10, 1, 0, 3];
        const colour = pick < 0.82 ? family[Math.floor(hash(u, v, 6) * family.length)] : Math.floor(hash(u, v, 7) * FLOWERS.length);
        out.push({ u: ju, v: jv, side, lift: bedLift(side, ju, jv), r: Math.min(size, room - 0.55), h: 0.7 + 0.32 * hash(u, v, 4), colour, seed: hash(u, v, 8) });
      }
    }
    yield;
  }
  return out;
}
/** shrubPlanSteps, all its steps at once. */
export function shrubPlan() { return runSteps(shrubPlanSteps()); }

function domeGeometry() {
  // a lumpy three-ring dome on a unit sphere: the shader reads the object position as the sphere direction
  const g = new T.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.16 * (hash(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50)) - 0.5) * (y < 0.95 ? 1 : 0);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** One leaf, 1 long (+z) and 0.6 wide, oval with a point, bent down along its length: 4 triangles. */
function leafGeometry() {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, 0, -0.27, 0.05, 0.28, 0.27, 0.05, 0.28, -0.25, 0.03, 0.64, 0.25, 0.03, 0.64, 0, -0.12, 1]), 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  g.computeVertexNormals();
  return g;
}

/**
 * The hydrangeas. Returns { group, shrubs, heads, triangles }: one instanced mesh of domes for the block, and the
 * modelled flower heads and leaves in chunks, each drawn only within HEAD_RANGE of the camera (THREE.LOD).
 */
export function* hydrangeaSteps(materials, ground, { shadows = true, leaves: single = true } = {}) {
  const group = new T.Group(); group.name = 'lombard:hydrangeas';
  const plan = yield* shrubPlanSteps();
  const dome = domeGeometry(), leaf = leafGeometry();
  // the heads: round near the car, 20 faces beyond; normals along the radius
  const [head, headFar] = [1, 0].map((detail) => { const g = new T.IcosahedronGeometry(1, detail); g.setAttribute('normal', g.getAttribute('position').clone()); return g; });
  const domes = new T.InstancedMesh(dome, materials.domePlain, plan.length);
  domes.name = 'lombard:hydrangea domes'; domes.castShadow = false; domes.receiveShadow = true;
  const M = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), Sc = new T.Vector3(), colour = new T.Color(), up = new T.Vector3(0, 1, 0), out = new T.Vector3(), across = new T.Vector3(), face = new T.Vector3();
  const colours = FLOWERS.map((h) => new T.Color(h));
  const chunks = new Map();
  for (const [i, s] of plan.entries()) {
    if (i % DOMES_A_STEP === 0) yield;
    const [x, z] = fromUV(s.u, s.v), y = ground(x, z) + ROAD_LIFT + s.lift;
    Q.setFromAxisAngle(up, s.seed * Math.PI * 2);
    M.compose(V.set(x, y + s.h * 0.30, z), Q, Sc.set(s.r * 1.08, s.h * 0.74, s.r * 1.08));
    domes.setMatrixAt(i, M);
    domes.setColorAt(i, colour.copy(colours[s.colour]));
    const key = Math.floor(s.u / 11) * 2 + (s.side > 0 ? 1 : 0);
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push({ ...s, x, y, z });
  }
  domes.instanceMatrix.needsUpdate = true; domes.instanceColor.needsUpdate = true;
  domes.computeBoundingSphere();
  group.add(domes);
  // (the loops over a plant's heads and leaves are functions of their own: inside a function that pauses they took twice as long)
  /** The heads of one plant, from the mesh's place n on. Returns the next free place. */
  const plantHeads = (s, mesh, n) => {
    for (let k = 0; k < HEADS; k++) {
      // heads over the upper part of the dome, on a golden-angle spiral, pushed out by their own size
      const t = (k + 0.5) / HEADS, polar = 0.18 + 1.12 * Math.sqrt(t) * (0.9 + 0.2 * hash(s.seed, k, 1)), az = k * 2.39996 + s.seed * 6.283;
      const r = HEAD_R[0] + (HEAD_R[1] - HEAD_R[0]) * hash(s.seed, k, 2), sx = Math.sin(polar) * Math.cos(az), sy = Math.cos(polar), sz = Math.sin(polar) * Math.sin(az);
      V.set(s.x + sx * (s.r * 1.02 + r * 0.25), s.y + s.h * 0.30 + sy * (s.h * 0.74 + r * 0.2), s.z + sz * (s.r * 1.02 + r * 0.25));
      Q.setFromUnitVectors(up, Sc.set(sx, sy + 0.35, sz).normalize());
      M.compose(V, Q, Sc.set(r * (0.92 + 0.2 * hash(s.seed, k, 5)), r * 0.8, r * (0.92 + 0.2 * hash(s.seed, k, 6))));
      mesh.setMatrixAt(n, M);
      // a head is a shade lighter or deeper than its plant; a few have gone cream or green
      const fade = hash(s.seed, k, 3);
      colour.copy(colours[s.colour]);
      if (fade > 0.86) colour.lerp(new T.Color('#dfe3b4'), 0.6); else colour.multiplyScalar(0.9 + 0.22 * fade);
      mesh.setColorAt(n, colour);
      n++;
    }
    return n;
  };
  /** Its leaves, in the same way. */
  const plantLeaves = (s, leaves, nl) => {
    for (let k = 0; k < LEAVES; k++) {
      // leaves over the whole dome, each pointing out and down from its foot on the dome
      const polar = 0.1 + 1.6 * Math.sqrt((k + 0.5) / LEAVES) + 0.12 * (hash(s.seed, k, 15) - 0.5), az = k * 2.39996 + s.seed * 9.1 + 1.3;
      const sx = Math.sin(polar) * Math.cos(az), sy = Math.cos(polar), sz = Math.sin(polar) * Math.sin(az), l = 0.13 + 0.07 * hash(s.seed, k, 11);
      const droop = 0.25 + 0.5 * hash(s.seed, k, 12), turn = az + (hash(s.seed, k, 13) - 0.5) * 1.6;
      V.set(s.x + sx * s.r * 1.02, s.y + s.h * 0.30 + sy * s.h * 0.72, s.z + sz * s.r * 1.02);
      out.set(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(0.3 + 0.75 * Math.max(0.2, sy)).add(Sc.set(sx * 0.35, 0.1 - droop - 0.8 * (1 - sy), sz * 0.35)).normalize();
      across.crossVectors(Sc.set(sx, sy + 0.6, sz), out).normalize();
      face.crossVectors(out, across);
      M.makeBasis(across, face, out).scale(Sc.set(l, l, l)).setPosition(V);
      leaves.setMatrixAt(nl, M);
      const light = hash(s.seed, k, 14);
      colour.setRGB(0.045 + 0.09 * light, 0.14 + 0.17 * light, 0.032 + 0.03 * light).multiplyScalar(0.55 + 0.5 * Math.max(0, sy) + 0.15);
      leaves.setColorAt(nl++, colour);
    }
    return nl;
  };
  let heads = 0, planted = 0;
  for (const list of chunks.values()) {
    const mesh = new T.InstancedMesh(head, materials.head, list.length * HEADS);
    const leaves = new T.InstancedMesh(leaf, materials.leaf, single ? list.length * LEAVES : 0);
    leaves.name = 'lombard:hydrangea leaves'; leaves.castShadow = false; leaves.receiveShadow = true;
    let nl = 0;
    mesh.name = 'lombard:hydrangea heads'; mesh.castShadow = false; mesh.receiveShadow = true;
    let n = 0, cx = 0, cy = 0, cz = 0;
    for (const s of list) {
      if (planted++ % PLANTS_A_STEP === 0) yield;
      cx += s.x; cy += s.y; cz += s.z;
      n = plantHeads(s, mesh, n);
      if (single) nl = plantLeaves(s, leaves, nl);
    }
    mesh.count = n; heads += n;
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    const lod = new T.LOD();
    lod.name = 'lombard:hydrangea heads chunk';
    // the LOD stands at the chunk's middle; the instances keep their world places
    lod.position.set(cx / list.length, cy / list.length, cz / list.length);
    leaves.instanceMatrix.needsUpdate = true; if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true; // (no leaves at the low quality)
    leaves.computeBoundingSphere();
    // the same heads with fewer faces (they share the places and colours)
    const plain = new T.InstancedMesh(headFar, materials.head, 0);
    plain.name = mesh.name + ' far'; plain.count = n; plain.instanceMatrix = mesh.instanceMatrix; plain.instanceColor = mesh.instanceColor;
    plain.boundingSphere = mesh.boundingSphere; plain.receiveShadow = true;
    const close = new T.Group(); close.add(single ? mesh : plain.clone()); if (single) close.add(leaves);
    for (const o of [close, plain]) o.position.copy(lod.position).multiplyScalar(-1);
    lod.addLevel(close, 0);
    lod.addLevel(plain, CLOSE_RANGE);
    lod.addLevel(new T.Object3D(), HEAD_RANGE);
    group.add(lod);
  }
  const domeTris = dome.index.count / 3, headTris = headFar.getAttribute('position').count / 3;
  return { group, shrubs: plan.length, heads, triangles: plan.length * domeTris, headTriangles: heads * headTris, plan };
}
/** hydrangeaSteps, all its steps at once. */
export function createHydrangeas(...args) { return runSteps(hydrangeaSteps(...args)); }
