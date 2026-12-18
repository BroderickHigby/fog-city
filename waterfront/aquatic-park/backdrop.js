// The backdrop of Aquatic Park seen from the beach: Ghirardelli Square (red brick, crenellated parapets, white
// trimmed windows, the clock tower and the big "Ghirardelli" sign on its open steel frame) and the two pale,
// curved Fontana towers with their continuous balconies. They replace the generic city footprints listed in
// BACKDROP_IDS (hidden through the landmark system: site.mjs AQUATIC_IDS).
// Footprints and heights: DataSF building records in public/tiles/sf/t-6_-3.collider.json (2025 lidar tops).
// Photographs (reference only): Commons "Ghiradelli Square sign from Aquatic Park Bathhouse, SF",
// "Looking south-east from Aquatic Park Historic District, SF", "Aquatic Cove beach - SF Maritime NHP".
import { rgb, ringArea } from '../marina-landmarks/geometry.js';
import { ensureAquatic } from './surface.js';

import { BACKDROP_IDS } from './site.mjs';
export { BACKDROP_IDS };

const r1 = (pts) => pts.map(([x, z]) => [x, z]);
// Ghirardelli Square's buildings: footprint, roof height (y), parapet style.
const BRICK = [
  { id: 'cocoa', top: 19.2, crenel: true, ring: r1([[-2532.7,-1178.9],[-2530.4,-1154],[-2512.9,-1156.8],[-2519.2,-1194.6],[-2539.5,-1200.3],[-2582.9,-1193.3],[-2601.3,-1188.1],[-2598.6,-1171.3],[-2590.6,-1170.5],[-2588.1,-1154],[-2552.2,-1159.5],[-2554,-1171],[-2544.8,-1178.2]]) },
  { id: 'cocoa-high', top: 25.0, crenel: true, ring: r1([[-2546.5,-1188.7],[-2569,-1185],[-2566.2,-1167.4],[-2553.8,-1169.5],[-2544.8,-1178.2]]) },
  { id: 'chocolate', top: 30.6, crenel: true, ring: r1([[-2568.2,-1160],[-2578.6,-1158.3],[-2576.6,-1146.4],[-2594.5,-1142.3],[-2593.1,-1133.7],[-2576.6,-1130.5],[-2573.5,-1109.7],[-2510.9,-1118.6],[-2515.8,-1144.1],[-2532.7,-1145],[-2545.8,-1154],[-2562.4,-1147.9]]) },
  { id: 'mustard', top: 31.2, crenel: false, ring: r1([[-2637,-1134.1],[-2631.6,-1099.5],[-2573.2,-1108.6],[-2576.6,-1130.5],[-2594.2,-1131.8],[-2614.8,-1128.2],[-2620.2,-1136.6]]) },
  { id: 'woolen-mill', top: 22.2, crenel: true, ring: r1([[-2644.4,-1181.7],[-2640.5,-1150.2],[-2596.9,-1146.6],[-2595.6,-1161.8],[-2613.4,-1167.2],[-2615.2,-1177.6],[-2606.7,-1178.9],[-2607.9,-1187.5]]) },
  { id: 'woolen-tower', top: 28.6, crenel: true, ring: r1([[-2628.5,-1159.5],[-2616,-1158.5],[-2615,-1171],[-2627.5,-1172]]) },
  { id: 'apse', top: 26.5, crenel: false, ring: r1([[-2639.1,-1149.4],[-2637,-1134.1],[-2628.4,-1135.4],[-2631.3,-1149.4]]) },
];
const CLOCK = { ring: r1([[-2555.4,-1126.3],[-2544.4,-1128],[-2546.1,-1138.9],[-2557.1,-1137.2]]), brick: 41.5, top: 51.5 };
// The street grid here runs about 9 degrees off east-west (Beach St): u along it (east), n toward the bay.
const U = [0.9866, -0.163], N = [-0.163, -0.9866];
/** The "Ghirardelli" sign on its open steel frame on the Mustard building's roof, facing the bay. */
export const SIGN = Object.freeze({ centre: [-2606, -1131.5], u: U, n: N, roof: 31.2, base: 36.2, cap: 4.3, length: 41, top: 45.0 });

// Fontana West and East: curved slabs along a spine, with rounded ends; tops from the lidar.
const FONTANA = [
  { id: 'fontana-west', spine: [[-2721, -1109], [-2738, -1102], [-2752, -1094], [-2764, -1085]], width: 15, top: 81.6 },
  { id: 'fontana-east', spine: [[-2706, -1112], [-2690, -1110.5], [-2674, -1107], [-2658, -1100]], width: 13.5, top: 81.0 },
];
const FLOOR = 3.05;

const brick = rgb(0x93452f), brickDark = rgb(0x7b3a29), trim = rgb(0xe8e2d4), pane = rgb(0x2a2a29), litPane = rgb(0x3a3126);
const slate = rgb(0x4f5559), steel = rgb(0x5e6466), cream = rgb(0xf0ebdd), roofTar = rgb(0x5d5650);
const pale = rgb(0xeeeae0), rail = rgb(0xe2ded3), core = rgb(0x5a6670), coreLit = rgb(0x6a5a44), shadowSlab = rgb(0xc9c3b4);
const up = [0, 1, 0];
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

function sides(ring) {
  const r = ringArea(ring) > 0 ? ring : [...ring].reverse();
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const ux = dx / length, uz = dz / length;
    return { a, b, length, ux, uz, out: [uz, 0, -ux] };
  });
}
const lowest = (ring, ground) => Math.min(...ring.map(([x, z]) => ground(x, z)));
function plate(builder, side, s0, s1, y0, y1, col, o) {
  const p = (s, y) => [side.a[0] + side.ux * s + side.out[0] * o, y, side.a[1] + side.uz * s + side.out[2] * o];
  builder.quadFacing(p(s0, y0), p(s1, y0), p(s1, y1), p(s0, y1), col, side.out);
}

function brickBuilding(kit, detail, b, ground) {
  const base = lowest(b.ring, ground) - 1;
  kit.matte.prism(b.ring, base, b.top, b.id === 'cocoa' || b.id === 'woolen-mill' ? brickDark : brick, { top: roofTar });
  for (const side of sides(b.ring)) {
    if (side.length < 4) continue;
    // Windows only where they can be seen from the cove and the streets round the square.
    const facing = side.out[2] < 0.55;
    const g0 = Math.max(ground(...side.a), ground(...side.b)) + 1.2;
    // A white band course under the parapet, and the parapet itself (crenellated on the old mill buildings).
    plate(detail.matte, side, 0, side.length, b.top - 1.55, b.top - 1.3, trim, 0.04);
    if (b.crenel) {
      const n = Math.floor(side.length / 1.6);
      for (let k = 0; k < n; k++) {
        const s = (k + 0.5) * side.length / n;
        const p = (q, o) => [side.a[0] + side.ux * q + side.out[0] * o, side.a[1] + side.uz * q + side.out[2] * o];
        detail.matte.prism([p(s - .4, -.05), p(s + .4, -.05), p(s + .4, .4), p(s - .4, .4)], b.top, b.top + .75, brick, { top: trim });
      }
    }
    if (!facing) continue;
    const cols = Math.max(1, Math.floor((side.length - 1.5) / 2.7));
    for (let y = g0; y + 2.0 < b.top - 1.7; y += 3.7) {
      for (let k = 0; k < cols; k++) {
        const s = (k + 0.5) * side.length / cols;
        const lit = hash(s + side.a[0], y) > 0.83;
        plate(kit.b.apGlass, side, s - .55, s + .55, y, y + 2.0, lit ? litPane : pane, 0.03);
        plate(detail.matte, side, s - .7, s + .7, y - .14, y, trim, 0.06);
        plate(detail.matte, side, s - .7, s + .7, y + 2.0, y + 2.28, trim, 0.06);
      }
    }
  }
}

function clockTower(kit, detail, ground) {
  const ring = CLOCK.ring, base = lowest(ring, ground) - 1;
  const cx = ring.reduce((s, p) => s + p[0], 0) / 4, cz = ring.reduce((s, p) => s + p[1], 0) / 4;
  kit.matte.prism(ring, base, CLOCK.brick, brick, { top: roofTar });
  const out = (p, k) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k];
  // Cornice, the steep slate roof and its lantern.
  kit.matte.prism(ring.map((p) => out(p, 1.08)), CLOCK.brick - .6, CLOCK.brick, trim);
  const apex = [cx, CLOCK.top - 2.4, cz];
  const eave = ring.map((p) => { const q = out(p, 1.04); return [q[0], CLOCK.brick, q[1]]; });
  for (let i = 0; i < 4; i++) {
    const a = eave[i], b = eave[(i + 1) % 4];
    kit.matte.triFacing(a, b, apex, slate, [(a[0] + b[0]) / 2 - cx, .4, (a[2] + b[2]) / 2 - cz]);
  }
  detail.matte.cylinder(cx, CLOCK.top - 2.9, cz, .9, 1.6, trim, 8);
  detail.matte.cylinder(cx, CLOCK.top - 1.3, cz, .12, 1.3, steel, 6);
  for (const side of sides(ring)) {
    // Corner pinnacles, a white clock face on every side, tall arched windows below it.
    detail.matte.cylinder(side.a[0], CLOCK.brick, side.a[1], .45, 2.6, brick, 6);
    detail.matte.ball(side.a[0], CLOCK.brick + 2.8, side.a[1], .42, slate, 1.4, 0);
    const m = side.length / 2, face = [];
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8;
      face.push([side.a[0] + side.ux * (m + 1.8 * Math.cos(a)) + side.out[0] * .08, CLOCK.brick - 3.2 + 1.8 * Math.sin(a), side.a[1] + side.uz * (m + 1.8 * Math.cos(a)) + side.out[2] * .08]);
    }
    detail.b.lit.polygonFacing(face, rgb(0xf3efe2), side.out);
    for (let y = CLOCK.brick - 12; y > base + 6; y -= 5) plate(kit.b.apGlass, side, m - 1.1, m + 1.1, y, y + 3.2, pane, .03);
    plate(detail.matte, side, 0, side.length, CLOCK.brick - 6.2, CLOCK.brick - 5.8, trim, .05);
  }
}

function signFrame(detail) {
  const { centre, u, n, roof, top, length } = SIGN;
  const at = (s, back, y) => [centre[0] + u[0] * s - n[0] * back, y, centre[1] + u[1] * s - n[1] * back];
  const half = length / 2;
  for (let s = -half; s <= half + .01; s += length / 16) {
    detail.metal.rod(at(s, 0, roof), at(s, 0, top), .09, steel, 4);
    detail.metal.rod(at(s, 3.2, roof), at(s, 0, top - 1.5), .07, steel, 4);
  }
  for (const y of [roof + 2.5, SIGN.base - .3, SIGN.base + SIGN.cap * .55, top - .2]) detail.metal.rod(at(-half, 0, y), at(half, 0, y), .08, steel, 4);
  for (let k = 0; k < 16; k++) {
    const a = -half + k * length / 16, b = a + length / 16;
    detail.metal.rod(at(a, 0, roof + 2.5), at(b, 0, SIGN.base - .3), .045, steel, 3);
  }
  detail.metal.rod(at(-half, .6, top - .2), at(half, .6, top - .2), .06, steel, 4);
}

/** A curved slab along `spine`, `width` wide, with rounded ends, outset `o`: a ring of points. */
function slabRing(spine, width, o = 0) {
  const w = width / 2 + o, left = [], right = [];
  const dir = (i) => { const a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  spine.forEach((p, i) => { const [dx, dz] = dir(i); left.push([p[0] - dz * w, p[1] + dx * w]); right.push([p[0] + dz * w, p[1] - dx * w]); });
  const cap = (p, [dx, dz], sign) => {
    const pts = [];
    for (let k = 1; k < 8; k++) {
      const a = k * Math.PI / 8, nx = -dz, nz = dx;
      // from the left side round the end to the right side
      const c = Math.cos(a), s = Math.sin(a);
      pts.push([p[0] + (nx * c + dx * s * sign) * w, p[1] + (nz * c + dz * s * sign) * w]);
    }
    return pts;
  };
  const last = spine.length - 1;
  return [...left, ...cap(spine[last], dir(last), 1), ...right.reverse(), ...cap(spine[0], dir(0), -1).reverse()];
}

function fontana(kit, detail, f, ground) {
  const base = lowest(slabRing(f.spine, f.width), ground) - 1;
  const ground0 = Math.max(...f.spine.map(([x, z]) => ground(x, z))) + 1.2;
  const floors = Math.floor((f.top - 3 - ground0) / FLOOR);
  const coreRing = slabRing(f.spine, f.width, -1.0);
  kit.matte.prism(slabRing(f.spine, f.width, -1.1), base, ground0, rgb(0xb9b3a3));
  const coreSides = sides(coreRing);
  for (let i = 0; i < floors; i++) {
    const y = ground0 + i * FLOOR;
    // Dark glass behind the balconies, a few rooms lit at night.
    for (const [k, side] of coreSides.entries()) {
      const lit = hash(i * 1.3 + k, f.top) > 0.78;
      plate(kit.b.apGlass, side, 0, side.length, y, y + FLOOR, lit ? coreLit : core, 0);
    }
    kit.matte.prism(slabRing(f.spine, f.width, .45), y + FLOOR - .3, y + FLOOR, pale, { top: pale, bottom: shadowSlab });
    // The balcony rail: a pale solid lower panel, as it reads from the beach.
    kit.matte.prism(slabRing(f.spine, f.width, .3), y + FLOOR, y + FLOOR + 1.0, rail, { top: false });
  }
  const roof = ground0 + floors * FLOOR + .55;
  kit.matte.prism(slabRing(f.spine, f.width, .35), roof - .55, roof + .7, pale, { top: rgb(0xa9a497) });
  // Rooftop plant room.
  const mid = f.spine[Math.floor(f.spine.length / 2)];
  kit.matte.prism([[mid[0] - 6, mid[1] - 3], [mid[0] + 6, mid[1] - 3], [mid[0] + 6, mid[1] + 3], [mid[0] - 6, mid[1] + 3]], roof, Math.min(f.top, roof + 3.2), pale);
  return floors;
}

export function buildBackdrop(kit, detail, ground) {
  ensureAquatic(kit); ensureAquatic(detail);
  for (const b of BRICK) brickBuilding(kit, detail, b, ground);
  clockTower(kit, detail, ground);
  signFrame(detail);
  const floors = FONTANA.map((f) => fontana(kit, detail, f, ground));
  return { brick: BRICK.length, fontanaFloors: floors, hidden: BACKDROP_IDS.length };
}

/** The far tier: plain masses of the square and the towers, the sign as a pale bar. */
export function addDistantBackdrop(out, ground) {
  for (const b of BRICK) out.prism(b.ring, lowest(b.ring, ground) - 1, b.top, brick, { top: roofTar });
  out.prism(CLOCK.ring, lowest(CLOCK.ring, ground) - 1, CLOCK.top - 4, brick, { top: slate });
  for (const f of FONTANA) {
    const ring = slabRing(f.spine, f.width, 0), base = lowest(ring, ground) - 1;
    for (let y = base, k = 0; y < f.top; y += 9, k++) out.prism(ring, y, Math.min(f.top, y + 9), k % 2 ? pale : rgb(0xcfcabd), { top: pale, walls: true });
  }
  const { centre, u, length } = SIGN, half = length / 2;
  const a = [centre[0] - u[0] * half, centre[1] - u[1] * half], b = [centre[0] + u[0] * half, centre[1] + u[1] * half];
  out.quadFacing([a[0], SIGN.base, a[1]], [b[0], SIGN.base, b[1]], [b[0], SIGN.base + SIGN.cap, b[1]], [a[0], SIGN.base + SIGN.cap, a[1]], cream, [SIGN.n[0], 0, SIGN.n[1]]);
}
