// Street-tree crowns built like real trees, for FoliageLayer.setCrowns(). Synchronous and Node-safe
// (pure geometry, no DOM): a clear trunk that forks into scaffold limbs and twigs you can see from
// below, then leaf-cluster cards from the 2048 px leaf atlas (public/textures/vegetation/
// leaf-atlas-broadleaf.webp, original Cycles renders of modelled sprays with CC0 leaf scans) hung on an
// irregular union of crown lobes. Card normals lean toward the lobe surface so the crown shades as a
// soft volume; inner cards are darker (occlusion in vertex colour). Road clearance, measured on the
// finished 6.6 m prototype: leaves hang to 2.3 - 2.9 m at the trunk, and from 1.4 m radius outward no
// leaf corner is under 4.3 m (the carriageway line; the tree files in public/models/vegetation/ keep
// the same line). Both levels of a habit have one width, the width of its tree file.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Prototype } from "./foliage.ts";

/** Cells of leaf-atlas-broadleaf.webp: 4 x 4, row 0 at the top. [row, col, size m, anchor u, anchor v from the bottom]. */
export const BROADLEAF_ATLAS: { grid: number; cells: Record<string, readonly [number, number, number, number, number]> } = {
  grid: 4,
  cells: {
    "ficus-spray-a": [0, 0, 0.7748, 0.3718, 0.1001], "ficus-spray-b": [0, 1, 0.6875, 0.5736, 0.0173],
    "ficus-rosette": [0, 2, 0.6134, 0.4548, 0.4915], "ficus-bough": [0, 3, 1.0217, 0.4961, 0.0345],
    "pear-spray-a": [1, 0, 0.7388, 0.5063, 0.0457], "pear-spray-b": [1, 1, 0.7187, 0.4410, 0.0167],
    "pear-rosette": [1, 2, 0.6398, 0.5063, 0.5876], "pear-bough": [1, 3, 1.1054, 0.5006, 0.0481],
    "magnolia-spray-a": [2, 0, 1.0745, 0.5019, 0.0173], "magnolia-spray-b": [2, 1, 0.9150, 0.5205, 0.0175],
    "magnolia-rosette": [2, 2, 0.8696, 0.5003, 0.4946], "magnolia-bough": [2, 3, 1.6070, 0.5243, 0.0862],
    "plane-spray-a": [3, 0, 1.1557, 0.5588, 0.1159], "plane-spray-b": [3, 1, 1.0366, 0.4074, 0.0174],
    "plane-rosette": [3, 2, 0.8674, 0.5198, 0.5096], "plane-bough": [3, 3, 1.6899, 0.5073, 0.0947],
  },
};

/** No leaf corner sits under CROWN_CLEAR_M from CROWN_CLEAR_RADIUS_M outward (prototype metres, 6.6 m tree). */
export const CROWN_CLEAR_M = 4.3;
export const CROWN_CLEAR_RADIUS_M = 1.5;
/** Crown width per habit, both levels (m). The same as broadleaf-<habit>.glb, so the swap to the models keeps the size. */
export const CROWN_WIDTH_M: Readonly<Record<"round" | "spreading" | "upright" | "young", number>> = { round: 5.5, spreading: 5.5, upright: 4.2, young: 3 };
const PROTO_TOP = 6.6, CLEAR_FROM = CROWN_CLEAR_RADIUS_M - .1, CLEAR_LINE = CROWN_CLEAR_M + .002;

export type CrownHabit = "round" | "spreading" | "upright" | "young";
/** The variants species 0 (default broadleaf) cycles through; species 3 and 4 use one habit each. */
export const BROADLEAF_HABITS: readonly CrownHabit[] = ["round", "spreading", "upright", "young"];

interface Habit {
  radius: number; fork: number; limbs: number; twigs: number; leaf: string; card: number; nearCards: number; farCards: number;
  /** Leaf floor at the trunk (m) and the radius where it starts to rise to the road line, reached at CLEAR_FROM. */
  clear: readonly [number, number]; lobes: (random: () => number) => Array<[THREE.Vector3, THREE.Vector3]>; bark: number; seed: number;
}

function rng(seed: number): () => number {
  let n = seed >>> 0;
  return () => { n = Math.imul(n, 1664525) + 1013904223 >>> 0; return n / 4294967296; };
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
function ring(random: () => number, n: number, reach: number, y: [number, number], r: [number, number], a0 = 0): Array<[THREE.Vector3, THREE.Vector3]> {
  const out: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + i * 2 * Math.PI / n + (random() - .5) * .5, d = reach * (.85 + random() * .27), s = .88 + random() * .24;
    out.push([v3(Math.cos(a) * d, y[0] + random() * (y[1] - y[0]), Math.sin(a) * d), v3(r[0] * s, r[1] * s, r[0] * s)]);
  }
  return out;
}

const HABITS: Record<CrownHabit, Habit> = {
  // Indian laurel fig: dense dark dome on a vase of pale limbs.
  round: { radius: 2.75, fork: 2.45, limbs: 5, twigs: 3, leaf: "ficus", card: 1.1, nearCards: 620, farCards: 22, clear: [2.75, .45], bark: 0x8f8a7d, seed: 11,
    lobes: (r) => [[v3(0, 4.75, 0), v3(2.1, 1.6, 2.1)], ...ring(r, 6, 1.35, [4.1, 5.0], [1.15, .95]), ...ring(r, 3, .7, [5.4, 5.6], [1.0, .9], .6), ...ring(r, 4, 1.1, [3.85, 4.0], [.9, .7], .3)] },
  // London plane habit: wide dome on heavy limbs.
  spreading: { radius: 2.75, fork: 2.6, limbs: 4, twigs: 3, leaf: "plane", card: 1.0, nearCards: 560, farCards: 22, clear: [2.9, .5], bark: 0x9a9179, seed: 37,
    lobes: (r) => [[v3(0, 4.85, 0), v3(2.45, 1.45, 2.45)], ...ring(r, 7, 1.75, [4.3, 4.9], [1.05, .85]), ...ring(r, 4, 1.3, [3.95, 4.0], [.9, .66], .4), ...ring(r, 3, .8, [5.5, 5.6], [1.05, .8], 1)] },
  // Callery pear street form: narrow ascending crown on a central leader.
  upright: { radius: 2.1, fork: 2.4, limbs: 6, twigs: 2, leaf: "pear", card: 1.05, nearCards: 480, farCards: 22, clear: [2.7, .4], bark: 0x7d7468, seed: 23,
    lobes: (r) => [[v3(0, 4.6, 0), v3(1.55, 1.95, 1.55)], ...ring(r, 5, .8, [3.8, 5.5], [.9, 1.1]), ...ring(r, 3, .85, [3.55, 3.6], [.75, .7], .8)] },
  // Recently planted: thin leader, short limbs, an open crown you can see through.
  young: { radius: 1.5, fork: 2.3, limbs: 7, twigs: 1, leaf: "pear", card: .8, nearCards: 260, farCards: 20, clear: [2.3, .4], bark: 0x80776a, seed: 41,
    lobes: (r) => [[v3(0, 4.55, 0), v3(1.15, 1.85, 1.15)], ...ring(r, 4, .55, [3.5, 5.3], [.65, .85])] },
};

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

class Lobes {
  readonly lobes: Array<[THREE.Vector3, THREE.Vector3]>;
  constructor(lobes: Array<[THREE.Vector3, THREE.Vector3]>) { this.lobes = lobes; }
  /** > 0 inside the union: 1 at a lobe centre, 0 on its surface. */
  depth(p: THREE.Vector3): number {
    let d = -Infinity;
    for (const [c, r] of this.lobes) d = Math.max(d, 1 - Math.hypot((p.x - c.x) / r.x, (p.y - c.y) / r.y, (p.z - c.z) / r.z));
    return d;
  }
  /** Soft outward direction: the main lobe's gradient blended with the lobes the point sits in. */
  normal(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(0, 0, 0);
    let w = 0;
    this.lobes.forEach(([c, r], i) => {
      const q = v3((p.x - c.x) / (r.x * r.x), (p.y - c.y) / (r.y * r.y), (p.z - c.z) / (r.z * r.z));
      const s = Math.hypot((p.x - c.x) / r.x, (p.y - c.y) / r.y, (p.z - c.z) / r.z);
      const k = (i === 0 ? .55 : 1) * Math.exp(-Math.max(0, s - .7) * 5);
      if (q.lengthSq() > 1e-9) { out.addScaledVector(q.normalize(), k); w += k; }
    });
    return w > 0 ? out.normalize() : out.set(0, 1, 0);
  }
}

/** A tapered bark tube from a to b whose uv repeats every metre (u around, v along). */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number, colour: THREE.Color, open = true): THREE.BufferGeometry {
  const axis = b.clone().sub(a), length = axis.length();
  const g = new THREE.CylinderGeometry(r1, r0, length, sides, 1, open);
  const uv = g.getAttribute("uv"), around = Math.max(1, Math.round(2 * Math.PI * r0 / .9));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, uv.getY(i) * length);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), axis.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  const p = g.getAttribute("position"), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const ground = .62 + .38 * smooth(0, .6, p.getY(i)), k = ground * (.93 + .07 * Math.sin(p.getY(i) * 7 + p.getX(i) * 5));
    c[i * 3] = colour.r * k; c[i * 3 + 1] = colour.g * k; c[i * 3 + 2] = colour.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}

/**
 * Crown prototype for one habit. near: about 2 x nearCards + 300 triangles (824 to 1,564); far: at most 64.
 * Top at exactly 6.6 m (PROTO_H), width CROWN_WIDTH_M, root at the origin, +Y up; attributes position, normal, uv, color.
 * No leaf corner is under CROWN_CLEAR_M from CROWN_CLEAR_RADIUS_M outward.
 */
export function streetCrownV2(habit: CrownHabit, far: boolean, atlas = BROADLEAF_ATLAS, barkMapped = true): Prototype {
  const H = HABITS[habit], random = rng(0x5eed + H.seed * 977 + (far ? 1 : 0));
  const shape = rng(0x7ee + H.seed * 131);                 // the same lobes and limbs in both levels
  const lobes = new Lobes(H.lobes(shape));
  const clear = (r: number): number => H.clear[0] + (CLEAR_LINE - H.clear[0]) * smooth(H.clear[1], CLEAR_FROM, r);
  // With a bark map the vertex colour carries only occlusion (and a warm cast); without one it is the bark colour.
  const barkColour = barkMapped ? new THREE.Color(1, .96, .9) : new THREE.Color(H.bark).convertSRGBToLinear();
  const bark: THREE.BufferGeometry[] = [];
  const root = v3(0, -.1, 0), fork = v3(.03, H.fork, .02);
  const trunkR = habit === "young" ? .07 : habit === "upright" ? .14 : .19;
  bark.push(limb(root, fork, trunkR * 1.25, trunkR, far ? 4 : 12, barkColour));
  const tips: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < (far ? 2 : H.limbs); i++) {
    const lobe = lobes.lobes[1 + i % (lobes.lobes.length - 1)]!, a = i * golden + shape() * .4;
    const end = v3(lobe[0].x * .9, 0, lobe[0].z * .9);
    end.y = Math.max(lobe[0].y, H.fork + .9, clear(Math.hypot(end.x, end.z)) + .15);   // limb ends and twig tips stay inside the leaves
    const knee = fork.clone().lerp(end, .45).add(v3(0, .35, 0));
    if (far) { bark.push(limb(fork, end, trunkR * .55, .03, 3, barkColour)); continue; }
    bark.push(limb(fork, knee, trunkR * .62, trunkR * .42, 8, barkColour));
    bark.push(limb(knee, end, trunkR * .42, .025, 6, barkColour));
    for (let t = 0; t < H.twigs; t++) {
      const b = a + (t - (H.twigs - 1) / 2) * .9, len = H.radius * (.28 + shape() * .22);
      const tip = end.clone().add(v3(Math.cos(b) * len, .2 + shape() * .5, Math.sin(b) * len));
      tip.y = Math.max(tip.y, clear(Math.hypot(tip.x, tip.z)) + .3);
      bark.push(limb(end, tip, .024, .007, 4, barkColour));
      tips.push(tip);
    }
    tips.push(end);
  }
  // ---- leaf cards
  const pos: number[] = [], nrm: number[] = [], uvs: number[] = [], col: number[] = [], idx: number[] = [];
  const up = v3(0, 1, 0), n = new THREE.Vector3(), p = new THREE.Vector3(), side = new THREE.Vector3(), vdir = new THREE.Vector3(), tmp = new THREE.Vector3();
  const card = (cell: string, anchor: THREE.Vector3, face: THREE.Vector3, along: THREE.Vector3, scale: number, shade: number): void => {
    const c = atlas.cells[`${H.leaf}-${cell}`];
    if (!c) return;
    const [row, colI, size, ax, ay] = c, S = size * scale, mirror = random() < .5;
    side.crossVectors(along, face).normalize();
    const base = pos.length / 3;
    for (const [cu, cv] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const x = (cu - (mirror ? 1 - ax : ax)) * S, y = (cv - ay) * S, e = Math.abs(cu - .5) * 2;
      tmp.copy(anchor).addScaledVector(side, x).addScaledVector(along, y).addScaledVector(face, -.12 * S * e * e);
      pos.push(tmp.x, tmp.y, tmp.z);
      lobes.normal(tmp, n).multiplyScalar(.7).addScaledVector(face, .3).addScaledVector(up, .2).normalize();
      nrm.push(n.x, n.y, n.z);
      const u = mirror ? 1 - cu : cu;
      uvs.push((colI + u) / atlas.grid, (row + 1 - cv) / atlas.grid);      // v from the image top (flipY = false)
      const depth = Math.max(0, lobes.depth(tmp)), ao = (.42 + .58 * (1 - smooth(0, .55, depth))) * (.82 + .18 * smooth(2.5, 6.4, tmp.y)) * shade;
      col.push(ao * 1.0, ao * .99, ao * .93);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const count = far ? Math.min(H.farCards, 22) : H.nearCards;    // far: 22 cards + 20 bark = 64 triangles
  const weights = lobes.lobes.map(([, r]) => r.x * r.z + r.x * r.y);
  const total = weights.reduce((a, b) => a + b, 0);
  for (let i = 0, guard = 0; i < count && guard < count * 40; guard++) {
    // a point on one lobe's surface (area-weighted), kept only where it is on the outside of the union
    let k = 0, pick = random() * total;
    while (k < weights.length - 1 && (pick -= weights[k]!) > 0) k++;
    const [c, r] = lobes.lobes[k]!;
    const z = random() * 2 - 1 + .25, a = random() * Math.PI * 2, rr = Math.sqrt(Math.max(0, 1 - Math.min(1, z * z)));
    const inner = !far && random() < .28;
    const reach = inner ? .55 + random() * .3 : .86 + random() * .14;
    p.set(c.x + Math.cos(a) * rr * r.x * reach, c.y + Math.min(1, z) * r.y * reach, c.z + Math.sin(a) * rr * r.z * reach);
    if (!inner && lobes.depth(p) > .16) continue;
    // Under the road line: a near card is dropped (624 others fill the crown); a far card is kept and stands on the
    // line, or the 22 far cards would all lie on top of the crown and the far level would lose its depth.
    const line = clear(Math.hypot(p.x, p.z)) + .25;
    if (p.y < line) { if (far) p.y = line; else continue; }
    lobes.normal(p, n);
    // A far card stands upright and faces out at a random yaw: with the road line under them, level cards would
    // show edge-on from the street and the far crown would read as a plate.
    const face = far ? v3(n.x + (random() - .5) * .9, .12, n.z + (random() - .5) * .9).normalize()
      : n.clone().addScaledVector(up, .35).add(v3(random() - .5, random() - .5, random() - .5).multiplyScalar(.6)).normalize();
    vdir.copy(up).addScaledVector(n, .6).add(v3(random() - .5, 0, random() - .5).multiplyScalar(.7));
    vdir.addScaledVector(face, -vdir.dot(face));
    if (vdir.lengthSq() < 1e-4) vdir.set(1, 0, 0).addScaledVector(face, -face.x);
    vdir.normalize();
    const top = n.y > .62;
    const cell = far ? "bough" : top ? (random() < .6 ? "rosette" : "spray-b") : (random() < .5 ? "spray-a" : "spray-b");
    const scale = H.card * (far ? 1.35 + random() * .25 : .9 + random() * .35);
    const anchor = p.clone().addScaledVector(vdir, cell === "rosette" ? 0 : -.18);
    if (far) {                                                   // centre the card on the lobe, between the road line and the top
      const size = (atlas.cells[`${H.leaf}-${cell}`]?.[2] ?? 1) * scale;
      anchor.y = Math.max(line - .25, Math.min(p.y - size * .45, PROTO_TOP - size * vdir.y));
    }
    card(cell, anchor, face, vdir, scale, inner ? .72 : .9 + random() * .16);
    i++;
  }
  if (!far) for (const tip of tips) {                          // sprays at the twig ends, facing the light
    lobes.normal(tip, n);
    const face = n.clone().addScaledVector(up, .5).normalize(), along = tmp.copy(n).addScaledVector(up, .3);
    along.addScaledVector(face, -along.dot(face)).normalize();
    card(random() < .5 ? "spray-a" : "spray-b", tip.clone(), face, along.clone(), H.card, .85);
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  leaves.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  leaves.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  leaves.setIndex(idx);
  const barkGeometry = mergeGeometries(bark, false)!;
  for (const g of bark) g.dispose();
  barkGeometry.computeBoundingBox(); leaves.computeBoundingBox();
  // Fit both levels to one box: top at 6.6 m and the habit's crown width, so near, far and the tree files agree.
  const box = leaves.boundingBox!;
  const ky = PROTO_TOP / Math.max(barkGeometry.boundingBox!.max.y, box.max.y);
  const kr = CROWN_WIDTH_M[habit] / Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  for (const g of [barkGeometry, leaves]) {
    const position = g.getAttribute("position"), normal = g.getAttribute("normal");
    for (let j = 0; j < position.count; j++) {
      position.setXYZ(j, position.getX(j) * kr, Math.max(-.1, position.getY(j) * ky), position.getZ(j) * kr);
      n.set(normal.getX(j) / kr, normal.getY(j) / ky, normal.getZ(j) / kr).normalize();
      normal.setXYZ(j, n.x, n.y, n.z);
    }
  }
  // Road clearance comes last, in finished metres, because the fit above moves every height. Lift a card until
  // none of its corners is under the line; squeeze it if that puts it over the top; then hold each corner on the line.
  const lp = leaves.getAttribute("position"), radius = (j: number): number => Math.hypot(lp.getX(j), lp.getZ(j));
  for (let q = 0; q < lp.count; q += 4) {
    let lift = 0, low = Infinity, high = -Infinity;
    for (let j = q; j < q + 4; j++) lift = Math.max(lift, clear(radius(j)) - lp.getY(j));
    if (lift <= 0) continue;
    for (let j = q; j < q + 4; j++) { const y = lp.getY(j) + lift; lp.setY(j, y); low = Math.min(low, y); high = Math.max(high, y); }
    const squeeze = high > PROTO_TOP ? (PROTO_TOP - low) / (high - low) : 1;
    for (let j = q; j < q + 4; j++) lp.setY(j, Math.max(low + (lp.getY(j) - low) * squeeze, clear(radius(j))));
  }
  for (const g of [barkGeometry, leaves]) { g.getAttribute("position").needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); }
  return { bark: barkGeometry, leaves };
}

/** A CrownSet-ready variant list for FoliageLayer.setCrowns(). */
export function streetCrownVariants(habits: readonly CrownHabit[] = BROADLEAF_HABITS, barkMapped = true): Array<{ near: Prototype; far: Prototype }> {
  return habits.map(h => ({ near: streetCrownV2(h, false, BROADLEAF_ATLAS, barkMapped), far: streetCrownV2(h, true, BROADLEAF_ATLAS, barkMapped) }));
}
