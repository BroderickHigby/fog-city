// Real street trees from the pipeline's street-trees.json (pipeline/lib/street-trees.ts).
// Broadleaf and conifer trees are handed to the foliage layer (foliage.ts owns their look: leaf
// cards, bark, wind, distance tiers); palms, which it has no prototype for, are drawn here as
// instanced trunks and frond crowns. Render-only. Ids are `tree:<treeid>`.

import * as THREE from "three";
import { leafLook } from "./leaf-look.ts";
import { foliageMipmaps, STREET_CROWN_DIAMETER, type PlacementSpecies } from "./foliage.ts";
import { LocalInstances, type InstanceBlock, type InstanceSink } from "./instance-pool.ts";
import { hashId } from "./street-furniture.ts";

/** Inventory tuple. The render layer can add the crown width and trunk diameter in metres. */
export type TreeRecord = [number, number, number, number, number];
export type RenderTreeRecord = [...TreeRecord, crownDiameter?: number, trunkDiameter?: number, depthDiameter?: number, crownHeading?: number];

/** Heights of foliage.ts's prototypes: broadleaf 6.6 m, cypress 10.5 m. */
const PROTO_H: Record<PlacementSpecies, number> = { 0: 6.6, 1: 10.5, 2: 6.6, 3: 6.6, 4: 6.6, 5: 6.6 };

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  widthScale?: number;
  depthScale?: number;
  species: PlacementSpecies;
  tint: THREE.Color;
}

export function foliageSpecies(name: string | undefined): PlacementSpecies | undefined {
  if (name === "broadleaf") return 0;
  if (name === "conifer") return 1;
  if (name === "london-plane") return 2;
  if (name === "upright-broadleaf") return 3;
  if (name === "spreading-broadleaf") return 4;
  if (name === "southern-magnolia") return 5;
  return undefined;
}

/** Resolve the tree class and measured crown axes used by the active foliage pools. */
export function foliagePlacements(trees: readonly RenderTreeRecord[], classes: readonly string[], ground: (x: number, z: number) => number): TreePlacement[] {
  const out: TreePlacement[] = [];
  for (const [id, x, z, cls, h, diameter, , depth, heading] of trees) {
    const species = foliageSpecies(classes[cls]);
    if (species === undefined) continue;
    const v = (hashId(`tree:${id}`) % 1000) / 1000;
    const crownWidth = species === 2 ? 7.2 : species === 5 ? 4.2 : species === 3 || species === 4 ? STREET_CROWN_DIAMETER[species] : undefined;
    out.push({
      x, y: ground(x, z), z,
      heading: heading ?? v * Math.PI * 2,
      scale: Math.max(0.35, h / PROTO_H[species]),
      ...(diameter && crownWidth ? { widthScale: diameter / crownWidth } : {}),
      ...(depth && crownWidth ? { depthScale: depth / crownWidth } : {}),
      species,
      // The same light tint range the procedural trees used, so neighbours differ.
      tint: species === 3 ? new THREE.Color(.90 + .23*v, .98 + .17*v, .64 + .20*v)
        : species === 4 ? new THREE.Color(.64 + .21*v, .80 + .19*v, .76 + .22*v)
        : new THREE.Color(0.78 + v * 0.35, 0.86 + v * 0.2, 0.74 + (1 - v) * 0.22),
    });
  }
  return out;
}

interface PalmProtos {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
  fan: THREE.BufferGeometry;
  trunkMat: THREE.MeshStandardMaterial;
  crownMat: THREE.MeshStandardMaterial;
  fanMat: THREE.MeshStandardMaterial;
}

let palms: PalmProtos | null = null;

/** A repeatable 0..1 value for an integer pair (leaflet, frond or stub index). */
function rand(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** The frond atlas: u 0..0.5 a green frond, u 0.5..1 an older, yellowing one; v runs base to tip. */
const FROND_ATLAS = 1024, FROND_M = 4.4, FROND_HALF_M = 0.48;

/**
 * Two feathered leaves, drawn leaflet by leaflet: each leaflet is a tapered blade with its own
 * length, angle and tone, a pale midrib, and gaps toward its tip. The bare petiole carries short
 * spines. A small opaque block of leaf-base fibre in the lower left corner textures the stubs
 * under the crown. The mip levels preserve the gaps between leaflets on a distant crown.
 */
function frondTexture(): THREE.DataTexture {
  const size = FROND_ATLAS, data = new Uint8Array(size * size * 4);
  const half = size / 2, pitch = 0.028, widthM = 0.029, lengthM = 0.56;
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  const step = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Every leaflet once: [attach point, sin, cos, length, half width, tone, kind, spine] per leaf, side and index.
  const perSide = Math.ceil(FROND_M / pitch) + 3, F = 8, leaflets = new Float32Array(4 * perSide * F);
  for (let group = 0; group < 4; group++) for (let n = 0; n < perSide; n++) {
    const old = group >= 2, side = group % 2, key = n * 4 + side * 2 + (old ? 1 : 0), o = (group * perSide + n) * F;
    const base = (n + (side ? 0.5 : 0) + (rand(key, 1) - 0.5) * 0.5) * pitch, baseAlong = base / FROND_M, kind = rand(key, 3);
    const spine = baseAlong < 0.115;
    if (n * pitch < 0.2 || n * pitch > FROND_M * 0.992 || (spine && n % 3 !== 0) || (old && kind < 0.07)) continue;
    const angle = (70 - 44 * Math.pow(baseAlong, 1.2) + (rand(key, 4) - 0.5) * 9 + (spine ? 9 : 0)) * Math.PI / 180;
    const grown = (0.22 + 0.78 * step(0.07, 0.40, baseAlong)) * (1 - 0.60 * step(0.55, 1, baseAlong));
    leaflets[o] = base; leaflets[o + 1] = Math.sin(angle); leaflets[o + 2] = Math.cos(angle);
    leaflets[o + 3] = spine ? 0.05 + 0.10 * step(0.04, 0.115, baseAlong) : lengthM * grown * (0.90 + 0.18 * rand(key, 5)) * (old && kind > 0.91 ? 0.55 : 1);
    leaflets[o + 4] = 0.5 * (spine ? 0.008 : widthM * (0.72 + 0.28 * grown));
    leaflets[o + 5] = rand(key, 2); leaflets[o + 6] = kind; leaflets[o + 7] = spine ? 1 : 0;
  }
  for (let y = 0; y < size; y++) {
    const along = (y + 0.5) / size, s = along * FROND_M;
    // Leaflets lean forward more toward the tip of the leaf.
    const cot = 1 / Math.tan((70 - 44 * Math.pow(along, 1.2)) * Math.PI / 180);
    const ribHalf = (0.025 * Math.pow(1 - along, 0.8) + 0.003) / FROND_HALF_M;
    for (let x = 0; x < size; x++) {
      const old = x >= half;
      const across = ((x % half) + 0.5) / half * 2 - 1, lateral = Math.abs(across) * FROND_HALF_M;
      const at = (y * size + x) * 4, group = (old ? 2 : 0) + (across < 0 ? 0 : 1);
      let alpha = 0, r = 0, g = 0, b = 0;
      // The leaflets that can reach this texel attach a little below it on the midrib.
      const first = Math.round((s - lateral * cot) / pitch);
      for (let n = Math.max(0, first - 2); n <= first + 2 && n < perSide && alpha < 1; n++) {
        const o = (group * perSide + n) * F, length = leaflets[o + 3]!;
        if (length === 0) continue;
        const sin = leaflets[o + 1]!, off = Math.abs((s - leaflets[o]!) * sin - lateral * leaflets[o + 2]!);
        if (off > leaflets[o + 4]! + 0.0009) continue; // (beside its widest part: nothing of it here)
        const q = lateral / (length * sin);
        if (q > 1) continue;
        const profile = (0.5 + 0.5 * Math.sin(Math.min(q / 0.25, 1) * Math.PI / 2)) * (1 - Math.pow(Math.max(0, (q - 0.25) / 0.75), 1.15));
        const halfWidth = leaflets[o + 4]! * profile;
        const cover = Math.min(1, Math.max(0, (halfWidth - off) / 0.0016 + 0.5));
        if (cover <= alpha) continue;
        alpha = cover;
        // Green blade, pale fold line, straw tip. The older leaf yellows and browns from the tips.
        const tone = leaflets[o + 5]!, kind = leaflets[o + 6]!;
        const rib = Math.max(0, 1 - off / (halfWidth * 0.3 + 1e-4)) * 0.5, shade = 0.80 + 0.36 * tone;
        let br = mix(47, 74, tone) * shade, bg = mix(79, 110, tone) * shade, bb = mix(38, 49, tone) * shade;
        if (leaflets[o + 7]) { br = 170; bg = 165; bb = 88; }
        if (old) {
          const yellow = kind > 0.62 ? 1 : 0.35, brown = step(kind > 0.5 ? 0.45 + 0.4 * tone : 0.94, 1, q);
          br = mix(mix(br, 132, 0.55 * yellow), 140, brown); bg = mix(mix(bg, 128, 0.45 * yellow), 108, brown); bb = mix(mix(bb, 56, 0.4 * yellow), 62, brown);
        } else { const tip = step(0.95, 1, q); br = mix(br, 154, tip); bg = mix(bg, 138, tip); bb = mix(bb, 74, tip); }
        r = mix(br, 138, rib); g = mix(bg, 160, rib); b = mix(bb, 78, rib);
      }
      // The midrib: orange at the base, yellow-green toward the tip.
      if (Math.abs(across) < ribHalf) {
        const k1 = step(0.02, 0.22, along), k2 = step(0.3, 0.9, along), lit = 0.82 + 0.18 * (1 - Math.abs(across) / ribHalf);
        r = mix(mix(185, 163, k1), 127, k2) * lit; g = mix(mix(140, 165, k1), 154, k2) * lit; b = mix(mix(66, 80, k1), 72, k2) * lit; alpha = 1;
      }
      // Fibre for the trimmed leaf bases (crownGeometry maps its stubs here).
      if (x < 64 && y < 32) { const f = 0.72 + 0.4 * rand(x >> 1, y >> 3); r = 124 * f; g = 104 * f; b = 78 * f; alpha = 1; }
      data[at] = Math.round(r); data[at + 1] = Math.round(g); data[at + 2] = Math.round(b); data[at + 3] = Math.round(255 * alpha);
    }
  }
  // Give the empty texels the green of the leaf so filtered edges do not darken.
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) { const older = ((i >> 2) & (size - 1)) >= half; data[i] = older ? 96 : 60; data[i + 1] = older ? 104 : 92; data[i + 2] = older ? 50 : 42; }
  const map = new THREE.DataTexture(data, size, size);
  map.name = "palm leaflets"; map.colorSpace = THREE.SRGBColorSpace;
  map.mipmaps = foliageMipmaps(data, size); map.generateMipmaps = false;
  map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8; map.needsUpdate = true;
  return map;
}

/**
 * Canary Island date palm head. New leaves stand in the bud, mature leaves arch out and the
 * oldest hang below the joint; each leaf is folded in a V along its midrib and has its own
 * length, droop, twist and tone. A head of trimmed leaf bases (the "pineapple") sits under the
 * leaves. Normals lean outward from the crown centre so the head shades as one volume. The
 * bounding box keeps the size the placement code and the road-clearance pipeline were built on
 * (top 2.34 m above the joint, 7.36 m across, nothing lower than -1.95 m).
 */
function crownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [], bend: number[] = [];
  const count = 72, steps = 6;
  const tangent = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), radial = new THREE.Vector3(), at = new THREE.Vector3(), v = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  for (let f = 0; f < count; f++) {
    const age = (f + 0.5) / count, hanging = f === 60 || f === 66 || f === 70;
    const azimuth = f * 2.399963 + (rand(f, 11) - 0.5) * 0.4;
    const length = hanging ? 1.25 + 0.5 * rand(f, 12) : 3.3 * (0.5 + 0.5 * THREE.MathUtils.smoothstep(age, 0, 0.3)) * (0.93 + 0.14 * rand(f, 12));
    const start = 86 - 86 * Math.pow(age, 0.7) + (rand(f, 13) - 0.5) * 9 * THREE.MathUtils.smoothstep(age, 0.03, 0.2);
    const droop = (22 + 26 * Math.pow(age, 1.15)) * (0.8 + 0.4 * rand(f, 14)), tipDrop = (14 + 22 * age) * (0.6 + 0.8 * rand(f, 15));
    const twist = (rand(f, 16) - 0.5) * (40 + 90 * age) * (hanging ? 2.5 : 1), yaw = (rand(f, 17) - 0.5) * 24, power = 1.05 + 0.5 * rand(f, 18);
    const fold = hanging ? -12 : 14 + 44 * (1 - THREE.MathUtils.smoothstep(age, 0.03, 0.5));
    const older = hanging || (age > 0.88 ? rand(f, 19) < 0.7 : age > 0.7 && rand(f, 19) < 0.3);
    const tone = 0.90 + 0.12 * rand(f, 20), halfWidth = FROND_HALF_M * (length / FROND_M) * (hanging ? 1 : 1.28) * (FROND_M / 4.37);
    const tint = hanging ? [0.62 * tone, 0.50 * tone, 0.36 * tone] : age < 0.1 ? [1, 1, 0.84] : [0.94 * tone, 0.96 * tone, 0.90 * tone];
    const dir = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    at.copy(dir).multiplyScalar(0.07 + 0.25 * Math.pow(age, 0.8)).addScaledVector(Y, 0.40 - 0.50 * age);
    const base = pos.length / 3;
    let before = 0;
    for (let k = 0; k <= steps; k++) {
      const t = Math.pow(k / steps, 0.92), s = t * length;
      let pitch = start - droop * Math.pow(t, power) - tipDrop * THREE.MathUtils.smoothstep(t, 0.62, 1);
      if (hanging && t > 0.22) pitch = Math.min(pitch, -78) - 6 * (t - 0.22);
      pitch = Math.max(pitch, -84) * Math.PI / 180;
      radial.copy(dir).applyAxisAngle(Y, yaw * Math.PI / 180 * t * t);
      v.copy(tangent);
      tangent.copy(radial).multiplyScalar(Math.cos(pitch)).addScaledVector(Y, Math.sin(pitch));
      if (k > 0) at.addScaledVector(v, (s - before) / 2).addScaledVector(tangent, (s - before) / 2);
      before = s;
      up.copy(radial).multiplyScalar(-Math.sin(pitch)).addScaledVector(Y, Math.cos(pitch));
      side.crossVectors(up, tangent).applyAxisAngle(tangent, twist * Math.PI / 180 * Math.pow(t, 1.6));
      up.crossVectors(tangent, side);
      const lift = (fold * (1 - 0.45 * t) - (10 + 40 * age) * THREE.MathUtils.smoothstep(t, 0.08, 0.6) / 2) * Math.PI / 180;
      for (const across of [-1, 0, 1]) {
        v.copy(at).addScaledVector(side, across * halfWidth * Math.cos(lift)).addScaledVector(up, Math.abs(across) * halfWidth * Math.sin(lift));
        pos.push(v.x, v.y, v.z);
        // Outward lean of the normal, blended with the surface normal below.
        radial.copy(v).sub(new THREE.Vector3(0, 0.25, 0)).normalize(); bend.push(radial.x, radial.y, radial.z);
        const shade = 0.62 + 0.38 * Math.min(1, v.length() / 2.2);
        col.push(tint[0]! * shade, tint[1]! * shade, tint[2]! * shade);
        uv.push((older ? 0.5 : 0) + (across + 1) / 4, 0.004 + 0.992 * t);
      }
      if (k > 0) for (let n = 0; n < 2; n++) {
        const i = base + (k - 1) * 3 + n;
        idx.push(i, i + 3, i + 4, i, i + 4, i + 1);
      }
    }
  }
  // The pineapple: a bulb of old leaf bases, then stubs of the most recently cut leaves. The first
  // ring closes the bulb under the trunk top, so from below it is dark fibre, not its pale inside.
  const profile: [number, number][] = [[-1.16, 0.03], [-1.10, 0.36], [-0.95, 0.44], [-0.70, 0.50], [-0.42, 0.53], [-0.16, 0.49], [0.06, 0.39], [0.24, 0.26]];
  const sides = 12, bulb = pos.length / 3;
  for (let ring = 0; ring < profile.length; ring++) for (let n = 0; n <= sides; n++) {
    const [y, r] = profile[ring]!, a = n / sides * Math.PI * 2, bump = 1 + 0.07 * ((n + ring) % 2 ? 1 : -1), tone = (0.44 + 0.22 * rand(ring, n % sides)) * (ring === 0 ? 0.6 : 1);
    pos.push(Math.cos(a) * r * bump, y, Math.sin(a) * r * bump); bend.push(Math.cos(a), -0.2, Math.sin(a));
    col.push(tone, tone * 0.96, tone * 0.9); uv.push(0.004 + 0.054 * ((n % 2) ? 1 : 0), 0.002 + 0.027 * (ring % 2));
    if (ring > 0 && n > 0) { const i = bulb + ring * (sides + 1) + n; idx.push(i - sides - 2, i - 1, i, i - sides - 2, i, i - sides - 1); }
  }
  for (let stub = 0; stub < 40; stub++) {
    const a = stub * 2.399963, y = -0.98 + 1.05 * (stub + 0.5) / 40, r = THREE.MathUtils.lerp(0.45, 0.53, Math.sin(Math.PI * (y + 1.1) / 1.4)) * (y > -0.16 ? 1 - 0.6 * (y + 0.16) : 1);
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), around = new THREE.Vector3(-out.z, 0, out.x);
    const reach = 0.10 + 0.10 * rand(stub, 31), wide = 0.07 + 0.03 * rand(stub, 32), tone = 0.7 + 0.35 * rand(stub, 33), first = pos.length / 3;
    const root = out.clone().multiplyScalar(r - 0.02).addScaledVector(Y, y), tip = root.clone().addScaledVector(out, reach * 0.55).addScaledVector(Y, reach * 0.85);
    for (const [p, w, lit] of [[root, wide, 0.75], [tip, wide * 0.6, 1.1]] as const) for (const sgn of [-1, 1]) for (const thick of [0, 1]) {
      v.copy(p).addScaledVector(around, sgn * w).addScaledVector(out, thick * 0.04);
      pos.push(v.x, v.y, v.z); bend.push(out.x, 0.25, out.z); col.push(tone * lit, tone * lit * 0.95, tone * lit * 0.88);
      uv.push(0.004 + 0.054 * (sgn > 0 ? 1 : 0), 0.002 + 0.027 * thick);
    }
    // Outer face, cut end and both edges of the stub (vertices: root 0..3, tip 4..7; odd = outer).
    for (const [p, q, m, n] of [[1, 3, 7, 5], [5, 7, 6, 4], [0, 1, 5, 4], [3, 2, 6, 7]] as const) idx.push(first + p, first + q, first + m, first + p, first + m, first + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // Fit the box the placement code expects, then lean the normals outward.
  g.computeBoundingBox();
  const box = g.boundingBox!, sy = 2.34 / box.max.y, sxz = 7.36 / Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  g.scale(sxz, sy, sxz);
  const normal = g.getAttribute("normal");
  for (let i = 0; i < normal.count; i++) {
    v.fromBufferAttribute(normal, i).multiplyScalar(0.58).add(at.set(bend[i * 3]!, bend[i * 3 + 1]! + 0.25, bend[i * 3 + 2]!).multiplyScalar(0.42)).normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/** Slender Washingtonia palms carry pleated fan leaves at the ends of long stalks. */
function fanGeometry(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [];
  const green = new THREE.Color(0x5f8040), light = new THREE.Color(0x79964c), older = new THREE.Color(0x8e895a), dead = new THREE.Color(0x8a7550);
  const count = 38;
  for (let f = 0; f < count; f++) {
    const a = 2.39996 * f + (rand(f, 41) - 0.5) * 0.3, dx = Math.cos(a), dz = Math.sin(a), age = f / (count - 1);
    const skirt = f >= count - 7;
    const rise = (skirt ? -0.25 - 0.5 * rand(f, 42) : 1.25 - 2.18 * age) * (0.9 + 0.2 * rand(f, 43)), reach = (skirt ? 0.42 : 0.38 + 0.84 * age) * (0.9 + 0.2 * rand(f, 44));
    const pitch = skirt ? -1.35 : 1.12 - 1.94 * age, roll = 0.34 * Math.sin(1.7 * f), size = skirt ? 0.82 : 0.86 + 0.26 * rand(f, 45);
    const color = skirt ? dead : f > count - 11 ? older : rand(f, 46) < 0.3 ? light : green;
    function point(radial: number, sideways: number, height: number, shade: number): void {
      positions.push(dx * radial - dz * sideways, height, dz * radial + dx * sideways);
      colors.push(color.r * shade, color.g * shade, color.b * shade);
    }
    point(0, -0.044, 0, 0.70); point(0, 0.044, 0, 0.76); point(reach, 0.028, rise, 0.94);
    point(0, -0.044, 0, 0.70); point(reach, 0.028, rise, 0.94); point(reach, -0.028, rise, 0.84);
    // Webbing joins the inner fan. The outer portion splits into individual
    // blades, each with a raised central fold and a bent tip.
    const rays = 13;
    for (let ray = 0; ray < rays; ray++) {
      const spread = skirt ? 1.1 : 2.65;
      const angle = (ray / rays - 0.5) * spread;
      const next = ((ray + 1) / rays - 0.5) * spread;
      const mid = (angle + next) / 2;
      const tip = (1.02 + 0.14 * Math.sin(4.3 * ray + f)) * size, web = 0.75 * size;
      function blade(theta: number, length: number, fold: number, shade: number): void {
        const along = length * Math.cos(theta);
        const across = length * Math.sin(theta);
        // Older fans turn outward and then hang. A small twist gives the
        // sidewalk a view of each pleated face between the upright spears.
        point(reach + Math.cos(pitch) * along, across * Math.cos(roll),
          rise + Math.sin(pitch) * along + across * Math.sin(roll) + fold, shade);
      }
      point(reach, 0, rise, 0.71); blade(angle, web, -0.035, 0.82); blade(mid, tip, 0.03, 1.06);
      point(reach, 0, rise, 0.71); blade(mid, tip, 0.03, 1.06); blade(next, web, -0.035, 0.82);
      blade(angle, web, -0.035, 0.82); blade(mid, tip + 0.13, -0.18 - 0.24 * age, 0.85); blade(mid, tip, 0.03, 1.06);
      blade(mid, tip, 0.03, 1.06); blade(mid, tip + 0.13, -0.18 - 0.24 * age, 0.85); blade(next, web, -0.035, 0.82);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  // Keep the box the placement code and the clearance pipeline were built on.
  geom.computeBoundingBox();
  const box = geom.boundingBox!;
  geom.scale(4.31 / Math.max(box.max.x - box.min.x, box.max.z - box.min.z), 1, 4.31 / Math.max(box.max.x - box.min.x, box.max.z - box.min.z));
  geom.translate(0, 0, 0).scale(1, Math.min(2.28 / box.max.y, 2.31 / -box.min.y), 1);
  // Lean the flat face normals outward so the head reads as a ball of leaves.
  const position = geom.getAttribute("position"), normal = geom.getAttribute("normal"), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    p.fromBufferAttribute(position, i).normalize();
    n.fromBufferAttribute(normal, i).multiplyScalar(0.62).addScaledVector(p, 0.38).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  geom.computeBoundingBox(); geom.computeBoundingSphere(); return geom;
}

/** Diamond leaf scars: each old leaf base is a wide shield with a pale lip above a dark seam. */
function trunkTexture(): THREE.DataTexture {
  const width = 256, height = 256, data = new Uint8Array(width * height * 4);
  const around = 9, rows = 8;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x + 0.5) / width, v = (y + 0.5) / height, row = v * rows;
    let relief = 0, shade = 0.8, lip = 0;
    for (let r = Math.floor(row) - 1; r <= Math.floor(row) + 2; r++) {
      const odd = ((r % 2) + 2) % 2, column = u * around - 0.5 * odd;
      for (let c = Math.floor(column); c <= Math.floor(column) + 1; c++) {
        const id = (((r % rows) + rows) % rows) * around + (((c % around) + around) % around);
        const a = (column - (c + 0.5 + (rand(id, 51) - 0.5) * 0.14)) / 0.56, b = row - (r + (rand(id, 52) - 0.5) * 0.2);
        if (Math.abs(a) >= 1 || Math.abs(b) >= 1) continue;
        const d = Math.pow(Math.pow(Math.abs(a), 1.35) + Math.pow(Math.abs(b), 1.35), 1 / 1.35);
        if (d >= 1) continue;
        const ramp = THREE.MathUtils.smoothstep(b, -0.95, 0.45), h = Math.pow(1 - d, 0.55) * (0.30 + 0.70 * ramp) * (0.72 + 0.28 * rand(id, 53));
        if (h > relief) { relief = h; shade = 0.70 + 0.42 * rand(id, 54); lip = THREE.MathUtils.smoothstep(b, 0.25, 0.6) * THREE.MathUtils.smoothstep(h, 0.25, 0.75); }
      }
    }
    const grain = rand(x, y >> 3), seam = 1 - THREE.MathUtils.smoothstep(relief, 0.05, 0.34);
    const tint = (shade * (1 - 0.3 * lip) + 1.28 * 0.3 * lip) * (1 - 0.78 * seam) * (0.86 + 0.28 * grain);
    const i = (y * width + x) * 4;
    data[i] = Math.min(255, 118 * tint); data[i + 1] = Math.min(255, 104 * tint); data[i + 2] = Math.min(255, 90 * tint);
    // The alpha channel holds the relief, so the same image is the bump map.
    data[i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, width, height);
  map.name = "palm leaf scars"; map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1, 9);
  map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter; map.anisotropy = 4; map.needsUpdate = true;
  return map;
}

/** Root flare and weathered shaft. The head of trimmed leaf bases belongs to the crown. */
function trunkGeometry(): THREE.BufferGeometry {
  const profile: [number, number][] = [[0.31, 0], [0.24, 0.03], [0.20, 0.06], [0.20, 0.72], [0.204, 0.92], [0.20, 1]];
  const g = new THREE.LatheGeometry(profile.map(([radius, h]) => new THREE.Vector2(radius, h)), 16);
  const pos = g.getAttribute("position"), colors = [], uv = g.getAttribute("uv");
  g.computeVertexNormals();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Physical height drives the bark scale even where the profile has close rings.
    uv.setY(i, y);
    // Soil stain at the foot and shade under the head.
    const foot = 1 - THREE.MathUtils.smoothstep(y, 0, 0.07), head = THREE.MathUtils.smoothstep(y, 0.86, 1);
    const shade = 1 - 0.35 * foot - 0.30 * head;
    colors.push(shade, shade, shade);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

function getPalms(): PalmProtos {
  if (palms) return palms;
  const bark = trunkTexture();
  palms = {
    trunk: trunkGeometry(),
    crown: crownGeometry(), fan: fanGeometry(),
    trunkMat: new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 0.05, vertexColors: true, roughness: 0.93, name: "fc:palm-trunk" }),
    fanMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, name: "fc:palm-fans" }),
    // tree-leaves (2026-11-30): sun through the fronds and no grey sky sheen (leaf-look.ts); frond normals stay their own
    crownMat: leafLook(new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.42, alphaToCoverage: true, vertexColors: true, roughness: 0.82, side: THREE.DoubleSide, name: "fc:palm-fronds" }), { volume: false, through: 0.6 }),
  };
  return palms;
}

/** The palm trunk and crown placements of one cell. */
function palmMatrices(trees: readonly RenderTreeRecord[], classes: readonly string[], ground: (x: number, z: number) => number): { trunks: THREE.Matrix4[]; crowns: THREE.Matrix4[]; fans: THREE.Matrix4[] } {
  const trunks: THREE.Matrix4[] = [], crowns: THREE.Matrix4[] = [], fans: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(), lean = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0), pos = new THREE.Vector3(), s = new THREE.Vector3(), top = new THREE.Vector3();
  for (const [id, x, z, cls, h, diameter, trunkDiameter] of trees) {
    const fan = classes[cls] === "fan-palm";
    if (!fan && classes[cls] !== "palm") continue;
    const v = (hashId(`tree:${id}`) % 1000) / 1000;
    const y = ground(x, z);
    // A slight lean, the same way up the trunk.
    q.setFromAxisAngle(up, v * Math.PI * 2).multiply(lean.setFromAxisAngle(side, (v - 0.5) * 0.12));
    const girth = trunkDiameter ? trunkDiameter / 0.40 : fan ? 0.9 : 0.8 + Math.min(1.6, h / 12);
    // The inventory height estimate includes the crown. Set the bud below the top leaves and
    // vary spread independently of height so neighbouring silhouettes differ.
    const spread = ((hashId(`palm-crown:${id}`) % 997) / 996 - 0.5) * 0.20 + 1;
    const k = Math.min(h / 6, 0.75 + Math.min(0.7, h / 20));
    const prototype = fan ? getPalms().fan : getPalms().crown;
    if (!prototype.boundingBox) prototype.computeBoundingBox();
    const box = prototype.boundingBox!;
    const width = diameter && diameter > 0
      ? diameter / Math.max(box.max.x - box.min.x, box.max.z - box.min.z)
      : k * spread;
    const shaft = h - k * box.max.y;
    trunks.push(new THREE.Matrix4().compose(pos.set(x, y - 0.1, z), q, s.set(girth, shaft + 0.1, girth)));
    top.set(0, shaft + 0.1, 0).applyQuaternion(q);
    (fan ? fans : crowns).push(new THREE.Matrix4().compose(pos.set(x + top.x, y - 0.1 + top.y, z + top.z), q, s.set(width, k, width)));
  }
  return { trunks, crowns, fans };
}

// ---------------------------------------------------------------------------------- GLB palms
// palm-models.ts loads public/models/vegetation/palm-*.glb in the browser and calls setPalmModels().
// Until then, and always in Node (pipeline clearance, tests), the procedural palms above are drawn.

export type PalmSpecies = "feather" | "fan";

/** One palm variant at one distance tier: crown, trunk flare and a stackable trunk segment. */
export interface PalmModel {
  crown: THREE.BufferGeometry;
  crownMat: THREE.Material;
  base: THREE.BufferGeometry;
  seg: THREE.BufferGeometry;
  trunkMat: THREE.Material;
  /** Height of one trunk segment and of the flare (metres, before instance scale). */
  segHeight: number;
  baseHeight: number;
  /** Radius of a segment's top over its bottom; the next segment starts at that radius. */
  taper: number;
  /** The near tier's crown joint height and span at scale 1 (file extras). Every tier of a variant carries the
   *  same two numbers, so a palm keeps its height and width when its tier changes (far cards are padded). */
  crownMaxY: number;
  crownSpan: number;
  /** A stacked segment may turn about the trunk by a whole number of these steps (0 or 1: never). */
  segYawSteps: number;
}

/** [variant][tier] per species; tier 0 near, 1 mid, 2 far (crossed cards). A species that is missing is still on its way: its palms are not placed.
 *  null: its files failed, and its palms are the procedural ones. */
export type PalmModelSet = Partial<Record<PalmSpecies, PalmModel[][] | null>>;

/** Distance limits (metres from the viewpoint) of tiers 0 and 1; tier 2 beyond. */
export const PALM_TIER_M = [65, 260] as const;

let palmModels: PalmModelSet | null = null;
let palmModelsVersion = 0;
let palmModelsDue = false;

/** The palm files are on their way: a street places no palm until setPalmModels() (nobody sees the procedural ones for that moment, and they
 *  cost the start 90 ms and two programs). */
export function expectPalmModels(): void { palmModelsDue = true; }
export function palmModelsAreDue(): boolean { return palmModelsDue; }

/** Use GLB palms from now on (null: back to the procedural palms). Cells re-place on the next update. */
export function setPalmModels(set: PalmModelSet | null): void { palmModels = set; palmModelsDue = false; palmModelsVersion++; }
/** Bumped by every setPalmModels(); street-detail re-places its palm cells when it changes. */
export function palmModelVersion(): number { return palmModelsVersion; }
/** The palm set in use now (null: procedural palms), for a module that stands its own palms from the same files. */
export function currentPalmModels(): PalmModelSet | null { return palmModels; }

/** The number of palms (either family) among `trees`. */
export function countPalms(trees: readonly RenderTreeRecord[], classes: readonly string[]): number {
  let n = 0;
  for (const t of trees) if (classes[t[3]] === "palm" || classes[t[3]] === "fan-palm") n++;
  return n;
}

/** A palm's tier from the viewpoint: 0 near, 1 mid, 2 far. */
export function palmTier(x: number, z: number, view: { x: number; z: number }): number {
  const d = Math.hypot(x - view.x, z - view.z);
  return d < PALM_TIER_M[0] ? 0 : d < PALM_TIER_M[1] ? 1 : 2;
}

/** The tier of every palm of `trees` from `view`, as a string ("" without GLB palms); a cell re-places when it changes. */
export function palmTierKey(trees: readonly RenderTreeRecord[], classes: readonly string[], view: { x: number; z: number }): string {
  if (!palmModels) return "";
  let key = "";
  for (const t of trees) if (classes[t[3]] === "palm" || classes[t[3]] === "fan-palm") key += palmTier(t[1], t[2], view);
  return key;
}

function modelPalms(models: PalmModelSet, trees: readonly RenderTreeRecord[], classes: readonly string[], ground: (x: number, z: number) => number, sink: InstanceSink, view: { x: number; z: number }): InstanceBlock[] {
  const groups = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; name: string; matrices: THREE.Matrix4[] }>();
  const put = (key: string, geometry: THREE.BufferGeometry, material: THREE.Material, name: string, m: THREE.Matrix4): void => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { geometry, material, name, matrices: [] }));
    g.matrices.push(m);
  };
  const q = new THREE.Quaternion(), lean = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0), pos = new THREE.Vector3(), s = new THREE.Vector3(), off = new THREE.Vector3();
  const qs = new THREE.Quaternion(), yaw = new THREE.Quaternion();
  for (const [id, x, z, cls, h, diameter, trunkDiameter] of trees) {
    const fan = classes[cls] === "fan-palm";
    if (!fan && classes[cls] !== "palm") continue;
    const species: PalmSpecies = fan ? "fan" : "feather", own = models[species];
    if (!own) continue;
    const v = (hashId(`tree:${id}`) % 1000) / 1000;
    const y = ground(x, z);
    // The same lean, girth, crown scale and spread as the procedural palms (palmMatrices).
    q.setFromAxisAngle(up, v * Math.PI * 2).multiply(lean.setFromAxisAngle(side, (v - 0.5) * 0.12));
    // Fan palms without a surveyed trunk are the booted plaza palms: 0.6 to 0.7 m over the leaf bases.
    // A survey measures a date palm's wood; the cut leaf bases round it add about a fifth.
    const girth = trunkDiameter ? trunkDiameter / 0.40 * (fan ? 1 : 1.2) : fan ? 1.6 : 0.8 + Math.min(1.6, h / 12);
    const crownHash = hashId(`palm-crown:${id}`);
    const spread = ((crownHash % 997) / 996 - 0.5) * 0.20 + 1;
    const k = Math.min(h / 6, 0.75 + Math.min(0.7, h / 20));
    const variant = Math.floor(crownHash / 997) % own.length;
    const tier = palmTier(x, z, view);
    const model = own[variant]![Math.min(tier, own[variant]!.length - 1)]!;
    const width = diameter && diameter > 0 ? diameter / model.crownSpan : k * spread;
    const shaft = h - k * model.crownMaxY;
    const tag = `${species}-${tier}`;
    // Flare, then whole segments stretched a little to meet the crown; each segment's radius
    // follows the taper of the one below it.
    const baseY = Math.min(1, shaft / model.baseHeight);
    put(`${tag}:base`, model.base, model.trunkMat, `palm trunk base ${tag}`, new THREE.Matrix4().compose(pos.set(x, y, z), q, s.set(girth, baseY, girth)));
    const rest = shaft - model.baseHeight * baseY;
    const n = rest > 0.05 ? Math.max(1, Math.round(rest / model.segHeight)) : 0;
    const sy = n ? rest / (n * model.segHeight) : 1;
    for (let i = 0; i < n; i++) {
      const g = girth * Math.pow(model.taper, i);
      off.set(0, model.baseHeight * baseY + i * model.segHeight * sy, 0).applyQuaternion(q);
      // Each segment turns by whole scar columns, so the pattern of one segment does not line up with the next.
      qs.copy(q);
      if (i > 0 && model.segYawSteps > 1) qs.multiply(yaw.setFromAxisAngle(up, (((i * 7 + 3) % model.segYawSteps) * 2 * Math.PI) / model.segYawSteps));
      put(`${tag}:seg`, model.seg, model.trunkMat, `palm trunk ${tag}`, new THREE.Matrix4().compose(pos.set(x + off.x, y + off.y, z + off.z), qs, s.set(g, sy, g)));
    }
    off.set(0, shaft, 0).applyQuaternion(q);
    put(`${tag}:crown:${variant}`, model.crown, model.crownMat, `palm crown ${species}-${"abc"[variant] ?? variant} ${tier}`,
      new THREE.Matrix4().compose(pos.set(x + off.x, y + off.y, z + off.z), q, s.set(width, k, width)));
  }
  const blocks: InstanceBlock[] = [];
  for (const g of groups.values()) {
    const block = sink.add(g.geometry, g.material, g.matrices, { name: g.name, castShadow: true, receiveShadow: true });
    if (block) blocks.push(block);
  }
  return blocks;
}

/**
 * One cell's palms as instances in `sink`; empty when it has none. Procedural palms: the trunks
 * block first, then the crowns. With GLB models set and a viewpoint given, each palm gets one of
 * three crown variants (by tree id) at the tier its distance from `view` asks for.
 */
export function addPalms(trees: readonly RenderTreeRecord[], classes: readonly string[], ground: (x: number, z: number) => number, sink: InstanceSink, view?: { x: number; z: number }): InstanceBlock[] {
  const set = view ? palmModels : null, own = set ? modelPalms(set, trees, classes, ground, sink, view!) : [];
  const plain = set ? trees.filter((t) => set[classes[t[3]] === "fan-palm" ? "fan" : "feather"] === null) : trees;
  const { trunks, crowns, fans } = palmMatrices(plain, classes, ground);
  if (!trunks.length) return own;
  const p = getPalms();
  return [
    ...own,
    sink.add(p.trunk, p.trunkMat, trunks, { name: "palm trunks", castShadow: true, receiveShadow: true })!,
    sink.add(p.crown, p.crownMat, crowns, { name: "palm crowns", castShadow: true, receiveShadow: true }),
    sink.add(p.fan, p.fanMat, fans, { name: "fan palm crowns", castShadow: true, receiveShadow: true }),
  ].filter((block): block is InstanceBlock => block !== null);
}

/** Instanced palms for one cell in their own group; null when it has none. `view` as for addPalms. */
export function buildPalms(trees: readonly RenderTreeRecord[], classes: readonly string[], ground: (x: number, z: number) => number, view?: { x: number; z: number }): THREE.Group | null {
  const g = new THREE.Group();
  if (!addPalms(trees, classes, ground, new LocalInstances(g), view).length) return null;
  g.name = "palms";
  return g;
}
