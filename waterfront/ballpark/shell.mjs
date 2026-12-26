// Everything of the ballpark outside the bowl and the field: the brick street hall on King St,
// Willie Mays Plaza and 3rd St; the two 122 ft clock towers and two 47 ft towers; the cream
// precast arcade on McCovey Cove; the 24 ft right-field brick wall with its five arches and the
// arcade seats above it; left-field bleachers; outfield walls and foul poles; the centre-field
// videoboard and its two lattice light towers; the three roof light frames; the gate marquee
// arch; the brick perimeter on the north-east and east; and the four-fingered glove sculpture.
import { Builder, rgb, offsetLine, ringArea } from './geometry.mjs';
import { facade, BRICK, PRECAST, CREAM, RECESS } from './facade.mjs';
import { buildCenterField } from './center-field.mjs';
import { fieldFurniture } from './field-furniture.mjs';
import { buildFanLot } from './fan-lot.mjs';
import { graphicFace } from './graphics.js';
import { buildCoveArcade } from './cove-arcade.mjs';
import { gateFront, coveFurnishings, endPavilion, odoulEntrance } from './waterfront-front.mjs';
import { earclip } from './bowl.mjs';
import { FOOTPRINT, OUTFIELD_WALL, RIGHT_WALL_FROM, HOME } from './plan.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export const SHELL = Object.freeze({
  hallTop: 21, perimeterTop: 10, arcadeDepth: 3, arcadeTop: 8.6, rightWall: 7.32, rightCenterWall: 6.1,
  leftWall: 2.44, centerWall: 2.4,
  clockTower: Object.freeze({ height: 37.19, size: 11, flagpole: 13.7, clock: 2.44 }),
  smallTower: Object.freeze({ height: 14.33, size: 4.2, clock: 0.91 }),
  board: Object.freeze({ width: 46.63, height: 21.95, bottom: 9.5, x: 490.5, z: 1891, heading: (265 * Math.PI) / 180 }),
  lightTop: 54.25,
});

const STEEL = rgb(0x2b3c3f), STEEL_LIGHT = rgb(0x3b4f50), CONCRETE = rgb(0x8f8c85), ROOF = rgb(0x4b4e4d), PAD = rgb(0x1e3a2c);
const ROOF_METAL = rgb(0x56625e), CLOCK = rgb(0xf2eee2), HAND = rgb(0x1c1c1c), YELLOW = rgb(0xf0bf2a);
const SEAT = rgb(0x2f5a40), BOARD = rgb(0x111a24);
const WHITE = rgb(0xeae7de), DARK = rgb(0x1f2426);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** A flat roof over a ring (x,z) at height y1, walls (y0..y1) on the edges listed in `walls`
 * (indices into `ring`: edge i runs ring[i] -> ring[i+1]); null: every edge. Walls face out. */
export function prism(out, ring, y0, y1, { roofMat = 'solid', roofColor = ROOF, wallMat = 'solid', wallColor = CONCRETE, walls = null } = {}) {
  for (const [a, b, c] of earclip(ring)) {
    const A = ring[a], B = ring[b], C = ring[c];
    const cross = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    // A negative x,z cross product gives an upward normal.
    const [P, Q] = cross < 0 ? [B, C] : [C, B];
    out[roofMat].tri([A[0], y1, A[1]], [P[0], y1, P[1]], [Q[0], y1, Q[1]], roofColor);
  }
  const ccwMap = ringArea(ring) < 0; // the footprint's winding: inside on the left of travel
  for (let i = 0; i < ring.length; i++) {
    if (walls && !walls.has(i)) continue;
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (ccwMap) out[wallMat].wall(a[0], a[1], b[0], b[1], y0, y1, wallColor);
    else out[wallMat].wall(b[0], b[1], a[0], a[1], y0, y1, wallColor);
  }
}

/** Oriented square tower with clock faces, cornice and pyramid roof. */
function clockTower(out, x, z, heading, base, spec, { flag = true, bands = [] } = {}) {
  const { height, size } = spec, half = size / 2;
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading);
  const P = (a, b) => [x + fx * a + rx * b, z + fz * a + rz * b];
  const corniceY = base + height * 0.78, roofY = corniceY + height * 0.035;
  // Shaft (brick), corner piers proud by 0.25 m.
  out.brick.box(x, z, heading, size, size, base, corniceY, BRICK, { top: false });
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const [px, pz] = P(a * (half - 0.7), b * (half - 0.7));
    out.brick.box(px, pz, heading, 1.9, 1.9, base, corniceY - 0.6, BRICK, { top: false });
  }
  // Precast bands, cornice and plinth.
  out.solid.box(x, z, heading, size + 0.5, size + 0.5, base, base + 1.4, PRECAST, { top: false });
  for (const yb of bands) out.solid.box(x, z, heading, size + 0.7, size + 0.7, base + yb, base + yb + 0.6, PRECAST);
  out.solid.box(x, z, heading, size + 1.4, size + 1.4, corniceY, roofY, PRECAST);
  // Pyramid roof (standing-seam metal).
  const apex = [x, base + height, z];
  const c = [P(half + 0.6, -half - 0.6), P(half + 0.6, half + 0.6), P(-half - 0.6, half + 0.6), P(-half - 0.6, -half - 0.6)];
  for (let k = 0; k < 4; k++) {
    const a = c[k], b = c[(k + 3) % 4];
    out.steel.tri([a[0], roofY, a[1]], apex, [b[0], roofY, b[1]], ROOF_METAL);
  }
  if (flag && spec.flagpole) out.steel.cylinder(x, z, 0.12, 0.07, base + height, base + height + spec.flagpole, 6, WHITE);
  // Clock faces on all four sides, near the top, and tall slot windows below.
  const clockY = corniceY - spec.clock * 0.9 - 0.8;
  for (let k = 0; k < 4; k++) {
    const ang = heading + (k * Math.PI) / 2;
    const ox = Math.sin(ang), oz = -Math.cos(ang), sx = Math.cos(ang), sz = Math.sin(ang);
    const cx = x + ox * (half + 0.06), cz = z + oz * (half + 0.06);
    const n = 16, r = spec.clock / 2;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a, rr) => [cx + sx * Math.cos(a) * rr, clockY + Math.sin(a) * rr, cz + sz * Math.cos(a) * rr];
      out.solid.tri(p(a0, r), [cx, clockY, cz], p(a1, r), CLOCK);
      out.solid.quad(p(a0, r + 0.22), p(a0, r), p(a1, r), p(a1, r + 0.22), PRECAST);
    }
    for(let tick=0;tick<12;tick++){
      const a=tick*Math.PI/6, co=Math.cos(a), si=Math.sin(a);
      const mark=(radius, side)=>[cx+ox*.024+sx*(co*radius-si*side),clockY+si*radius+co*side,cz+oz*.024+sz*(co*radius-si*side)];
      const w=r*.024;
      out.solid.quad(mark(r*.79,w),mark(r*.96,w),mark(r*.96,-w),mark(r*.79,-w),HAND);
    }
    // Hands at ten past ten (no numerals or text).
    const hand = (ang2, len, w) => {
      const dx = Math.cos(ang2), dy = Math.sin(ang2), px = -dy * w, py = dx * w;
      const q = (u, v) => [cx + ox * 0.03 + sx * (u * dx + v * px), clockY + u * dy + v * py, cz + oz * 0.03 + sz * (u * dx + v * px)];
      out.solid.quad(q(0, 1), q(len, 1), q(len, -1), q(0, -1), HAND);
    };
    hand(Math.PI * 0.5 + Math.PI / 3, r * 0.62, 0.07);
    hand(Math.PI * 0.5 - Math.PI * 0.33, r * 0.9, 0.05);
    // Windows: two tall slots per face, dark glazing proud of nothing (inset quads in front).
    for (const sgn of [-1, 1]) {
      const wx = cx + sx * sgn * size * 0.2, wz = cz + sz * sgn * size * 0.2;
      for (const [y0, y1] of [[base + 3, base + height * 0.3], [base + height * 0.36, base + height * 0.56]]) {
        out.solid.quad([wx - sx * 0.6, y0, wz - sz * 0.6], [wx + sx * 0.6, y0, wz + sz * 0.6], [wx + sx * 0.6, y1, wz + sz * 0.6], [wx - sx * 0.6, y1, wz - sz * 0.6], RECESS);
      }
    }
  }
}

/** Lattice mast between two heights: four chords and zig-zag bracing (steel). */
function lattice(out, x, z, heading, w, d, y0, y1, color = STEEL, step = 3.2) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading);
  const P = (a, b) => [x + fx * a + rx * b, z + fz * a + rz * b];
  const corners = [P(d / 2, -w / 2), P(d / 2, w / 2), P(-d / 2, w / 2), P(-d / 2, -w / 2)];
  for (const [cx, cz] of corners) out.steel.box(cx, cz, heading, 0.4, 0.4, y0, y1, color, { top: true });
  const strut = (a, ya, b, yb) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], h = Math.atan2(dx, -dz);
    const nx = Math.cos(h) * 0.09, nz = Math.sin(h) * 0.09;
    out.steel.quad([a[0] - nx, ya, a[1] - nz], [b[0] - nx, yb, b[1] - nz], [b[0] + nx, yb, b[1] + nz], [a[0] + nx, ya, a[1] + nz], color);
    out.steel.quad([a[0] + nx, ya, a[1] + nz], [b[0] + nx, yb, b[1] + nz], [b[0] - nx, yb, b[1] - nz], [a[0] - nx, ya, a[1] - nz], color);
  };
  let flip = false;
  for (let y = y0; y + step <= y1 + 0.01; y += step) {
    for (let k = 0; k < 4; k++) {
      const a = corners[k], b = corners[(k + 1) % 4];
      if (flip) strut(a, y, b, y + step); else strut(b, y, a, y + step);
    }
    flip = !flip;
  }
}

/** A light bank: an open steel grid of lamp rows facing `heading`, tilted down toward the field
 * (lamps emissive at night). Bars are faced both ways so the grid reads from behind too. */
function lightBank(out, cx, cz, heading, width, height, yBottom, tilt = 0.25) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading);
  const at = (s, v, d) => [cx + rx * s + fx * (d + v * tilt), yBottom + v, cz + rz * s + fz * (d + v * tilt)];
  const bar2 = (a, b, c, d, color) => { out.steel.quad(a, b, c, d, color); out.steel.quad(d, c, b, a, color); };
  const rows = Math.max(3, Math.round(height / 1.6)), cols = Math.max(4, Math.round(width / 1.5));
  // Rails: one under each lamp row and the top; posts at the ends and every few lamps.
  for (let j = 0; j <= rows; j++) {
    const v = (j / rows) * height;
    bar2(at(-width / 2, v - 0.14, 0), at(width / 2, v - 0.14, 0), at(width / 2, v + 0.14, 0), at(-width / 2, v + 0.14, 0), STEEL);
  }
  for (let i = 0; i <= cols; i += Math.max(1, Math.floor(cols / 4))) {
    const s = -width / 2 + (i / cols) * width;
    bar2(at(s - 0.16, 0, 0), at(s + 0.16, 0, 0), at(s + 0.16, height, 0), at(s - 0.16, height, 0), STEEL);
  }
  // Lamp heads: dark housings with a lit face toward the field.
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const s = -width / 2 + (i + 0.5) * (width / cols), v = (j + 0.5) * (height / rows), h = 0.42;
    out.steel.quad(at(s + h, v - h, -0.35), at(s - h, v - h, -0.35), at(s - h, v + h, -0.35), at(s + h, v + h, -0.35), STEEL);
    out.lamp.quad(at(s - h, v - h, 0.08), at(s + h, v - h, 0.08), at(s + h, v + h, 0.08), at(s - h, v + h, 0.08), [1, 0.97, 0.9]);
  }
}

/** Roof light frame ("goalpost"): two lattice legs on the bowl rim carrying a wide light bank. */
function roofFrame(out, x, z, alongHeading, faceHeading, base, top) {
  const ax = Math.sin(alongHeading), az = -Math.cos(alongHeading);
  const span = 16, bankH = 3.65, bankW = 23;
  for (const s of [-span / 2, 0, span / 2]) lattice(out, x + ax * s, z + az * s, alongHeading, 1.5, 1.5, base-.44, top - .98, STEEL, 2.7);
  lightBank(out, x, z, faceHeading, bankW, bankH, top - bankH - 0.4, 0.2);
}

/**
 * Build the shell. y0: field level; ground(x, z): drawn ground; bowl: buildBowl(y0) output.
 * Returns { builders, detail, info, sites }.
 */
export function* shellSteps({ y0, ground, bowl }) {
  const names = ['solid', 'steel', 'brick', 'glass', 'lamp', 'seats', 'screen', 'sign', 'graphics', 'coveSurface'];
  const out = Object.fromEntries(names.map((n) => [n, new Builder('shell-' + n)]));
  const detail = { steel: new Builder('shell-detail-steel') };
  const S = SHELL;
  const streetAt = (a, b) => ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const footAt = (a, b) => Math.min(ground(a[0], a[1]), ground(b[0], b[1]), streetAt(a, b)) - 0.5;
  const sites = {};

  yield;
  // ---- Hall: King St, Willie Mays Plaza and 3rd St, from the footprint to the bowl rim. ----
  const st0 = bowl.stations[0];
  const t0 = [st0.nz, -st0.nx]; // station tangent (left field toward home)
  const lfPole = [st0.x, st0.z];
  const lfWall = unit(sub(OUTFIELD_WALL[1], OUTFIELD_WALL[0]));
  const lfOut = [lfWall[1], -lfWall[0]]; // away from the field
  const bleacherDepth = 22;
  const bleacherEnd = [lfPole[0] + lfOut[0] * bleacherDepth - lfWall[0] * 0.3, lfPole[1] + lfOut[1] * bleacherDepth - lfWall[1] * 0.3];
  const corner = [lfPole[0] - t0[0] * 0.3 - lfWall[0] * 0.3, lfPole[1] - t0[1] * 0.3 - lfWall[1] * 0.3];
  const rim0 = [bowl.rim[0][0] - t0[0] * 0.3, bowl.rim[0][1] - t0[1] * 0.3];
  const seEdge = unit(sub(FOOTPRINT[40], FOOTPRINT[39]));
  const seIn = [seEdge[1], -seEdge[0]];
  const seCorner = [FOOTPRINT[39][0] + seIn[0] * S.arcadeDepth, FOOTPRINT[39][1] + seIn[1] * S.arcadeDepth];
  const outerChain = [corner, bleacherEnd, ...FOOTPRINT.slice(0, 39)];
  const hall = [...outerChain, seCorner, ...bowl.rim.slice().reverse().slice(0, -1), rim0];
  // Walls: the bleacher-facing side and the cove-facing south end; the rest is facade or bowl.
  prism(out, hall, y0 - 0.6, y0 + S.hallTop, { walls: new Set() });
  // Rooftop plant: a few units and a parapet line on the hall roof (seeded, inside the ring).
  {
    let k = 0;
    for (let i = 0; i + 1 < FOOTPRINT.length && i < 39; i += 3) {
      const a = FOOTPRINT[i], b = FOOTPRINT[i + 1], len = Math.hypot(...sub(b, a));
      if (len < 25) continue;
      const dir = unit(sub(b, a)), inn = [dir[1], -dir[0]];
      for (let s = 12; s < len - 10; s += 26) {
        k++;
        const x = a[0] + dir[0] * s + inn[0] * 6.5, z = a[1] + dir[1] * s + inn[1] * 6.5;
        out.solid.box(x, z, Math.atan2(dir[0], -dir[1]), 6 + (k % 3) * 2, 3.2, y0 + S.hallTop, y0 + S.hallTop + 1.6 + (k % 2), rgb(0x9a9893), { topColor: rgb(0x8a8984) });
      }
    }
  }
  const hallWall = (a, b, top = S.hallTop) => facade(out, a, b, {
    base: footAt(a, b), top: y0 + top, street: Math.max(streetAt(a, b), y0), bay: 8, pier: 2.6, plinth: 1.2,
    tiers: [{ kind: 'rect', sill: 0, spring: 0, rise: 3.2, width: 5.6, mullions: [3, 2] }, { kind: 'rect', sill: 4.6, spring: 4.6, rise: 8.8, width: 3.6, mullions: [2, 4] }],
    belt: [3.7], cornice: 1.1,
  });
  hallWall(corner, bleacherEnd);
  hallWall(bleacherEnd, FOOTPRINT[0]);
  hallWall(FOOTPRINT[38], seCorner);
  gateFront(out,seCorner,bowl.rim.at(-1),Math.max(y0,streetAt(seCorner,bowl.rim.at(-1))),y0-.45,y0,false);
  endPavilion(out,seCorner,bowl.rim.at(-1),y0);
  // Street facades along the footprint (King St, the plaza gate, 3rd St, Lefty O'Doul Plaza).
  let u = 0;
  for (let i = 0; i < 39; i++) {
    const a = FOOTPRINT[i], b = FOOTPRINT[i + 1];
    yield;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const street = Math.max(streetAt(a, b), y0 - 0.5);
    if(i>=30){
      gateFront(out,a,b,street,footAt(a,b),y0,i===30);
      if(i===30)odoulEntrance(out,a,b,street);
      continue;
    }
    const tiers = len < 4 ? [] : [
      { kind: 'rect', sill: 1.2, spring: 1.2, rise: 4.4, width: 5.2, mullions: [3, 2] },
      { kind: 'rect', sill: 7.2, spring: 7.2, rise: 9.4, width: 4.7, mullions: [3, 4] },
    ];
    u = facade(out, a, b, { base: footAt(a, b), top: y0 + S.hallTop, street, bay: 7.65, pier: 2.10, plinth: 1.2, tiers, belt: [5.9], cornice: .60, frontage: 'street', u0: u });
  }

  yield;
  // ---- Clock towers (122 ft) at Willie Mays Plaza and at 2nd St; small towers on the bay side. ----
  const kingHeading = Math.atan2(FOOTPRINT[13][0] - FOOTPRINT[12][0], -(FOOTPRINT[13][1] - FOOTPRINT[12][1]));
  sites.plazaTower = { x: 250.6, z: 1898.6 };
  sites.kingTower = { x: 386.0, z: 1759.4 };
  const marqueeOffset = S.clockTower.size / 2 + .35;
  sites.secondStreetMarquee = {
    x: sites.kingTower.x + Math.cos(kingHeading) * marqueeOffset,
    z: sites.kingTower.z + Math.sin(kingHeading) * marqueeOffset,
    yaw: Math.PI / 2 - kingHeading,
    y: ground(sites.kingTower.x, sites.kingTower.z) + 6.0,
  };
  for (const t of [sites.plazaTower, sites.kingTower]) clockTower(out, t.x, t.z, kingHeading, ground(t.x, t.z) - 0.4, S.clockTower, { bands: [S.hallTop - 1.0, 9.5] });
  // Steel entrance grille under the photographed ribbon on the King Street face.
  const marquee = sites.secondStreetMarquee;
  const gateBase = marquee.y - 5.9, gateTop = marquee.y - 2.2;
  const alongX = Math.sin(kingHeading), alongZ = -Math.cos(kingHeading);
  const outX = Math.cos(kingHeading), outZ = Math.sin(kingHeading);
  out.solid.box(marquee.x, marquee.z, kingHeading, 7.8, .08, gateBase, gateTop, DARK);
  const grilleX = marquee.x + .12 * outX, grilleZ = marquee.z + .12 * outZ;
  for (let i = 0; i <= 30; i++) {
    const along = -3.83 + i * (7.66 / 30);
    out.steel.box(grilleX + alongX * along, grilleZ + alongZ * along,
      kingHeading, i % 10 === 0 ? .13 : .045, .075, gateBase, gateTop, STEEL_LIGHT);
  }
  for (const height of [1.05, 2.85, gateTop - gateBase - .12]) {
    out.steel.box(grilleX, grilleZ, kingHeading, 7.8, .09, gateBase + height, gateBase + height + .09, STEEL);
  }
  sites.marinaTower = { x: 500.5, z: 1912.5 };
  sites.odoulTower = { x: 318.5, z: 2001.5 };
  for (const t of [sites.marinaTower, sites.odoulTower]) clockTower(out, t.x, t.z, kingHeading, ground(t.x, t.z) - 0.3, S.smallTower, { flag: false });

  yield;
  // ---- Arcade on McCovey Cove: cream precast round arches over the Portwalk. ----
  const arcadeRing = [FOOTPRINT[39], FOOTPRINT[40], [FOOTPRINT[40][0] + seIn[0] * S.arcadeDepth, FOOTPRINT[40][1] + seIn[1] * S.arcadeDepth], seCorner];
  prism(out, arcadeRing, y0 - 0.6, y0 + S.arcadeTop, { walls: new Set([1, 3]), wallColor: CREAM });
  buildCoveArcade(out,detail,FOOTPRINT[39],FOOTPRINT[40],y0+S.arcadeTop);
  coveFurnishings(out,FOOTPRINT[39],FOOTPRINT[40],y0,y0+S.arcadeTop);

  yield;
  // ---- Right-field wall (24 ft brick, five arches) and the arcade seats above it. ----
  const rcBend = OUTFIELD_WALL[RIGHT_WALL_FROM], rfPole = OUTFIELD_WALL[4];
  facade(out, rcBend, rfPole, {
    base: y0 - 0.6, top: y0 + S.rightWall, street: y0, bay: 7.42, pier: 2.4, plinth: 0.4, corniceOut: 0.2, cornice: 0.5,
    tiers: [{ kind: 'arch', sill: 0.5, spring: 2.6, width: 3.6, open: true, mullions: [8, 4], recess: rgb(0x1a2422), steelColor: rgb(0x9aa3a0) }], belt: [],
  });
  // Fountain pillars between the arches, rising above the wall.
  const rfLen = Math.hypot(...sub(rfPole, rcBend)), rfDir = unit(sub(rfPole, rcBend));
  for (let k = 1; k < 5; k++) {
    const [px, pz] = lerp(rcBend, rfPole, k / 5);
    out.brick.box(px - rfDir[1] * 0.3, pz + rfDir[0] * 0.3, Math.atan2(rfDir[0], -rfDir[1]), 1.8, 1.4, y0 + S.rightWall - 0.5, y0 + S.rightWall + 2.2, BRICK, { top: false });
    out.solid.box(px - rfDir[1] * 0.3, pz + rfDir[0] * 0.3, Math.atan2(rfDir[0], -rfDir[1]), 2.1, 1.7, y0 + S.rightWall + 2.2, y0 + S.rightWall + 2.6, PRECAST);
  }
  // Arcade seats: four rows on top of the wall, then a walkway to the arcade.
  {
    const n = 12, rows = 4;
    const awayN = [rfDir[1], -rfDir[0]]; // away from the field (toward the cove)
    const stations = Array.from({ length: n + 1 }, (_, i) => {
      const [x, z] = lerp(rcBend, rfPole, i / n);
      // Depth to the arcade's inner face.
      const rel = sub([x, z], FOOTPRINT[39]);
      const perp = -(rel[0] * seIn[0] + rel[1] * seIn[1]);
      return { x, z, D: Math.max(4.5, -perp - S.arcadeDepth - 0.2) };
    });
    for (let i = 0; i < n; i++) {
      const A = stations[i], B = stations[i + 1];
      const prof = (st) => {
        const p = [[0, S.rightWall], [0.4, S.rightWall]];
        let d = 0.4, h = S.rightWall;
        for (let r = 0; r < rows; r++) { h += 0.42; p.push([d, h]); d += 0.85; p.push([d, h]); }
        p.push([st.D, h]);
        return p;
      };
      const pa = prof(A), pb = prof(B);
      for (let k = 1; k < pa.length; k++) {
        const W = (st, [d, h]) => [st.x + awayN[0] * d, y0 + h, st.z + awayN[1] * d];
        const isSeat = k >= 2 && k < 2 + rows * 2;
        out[isSeat ? 'seats' : 'solid'].quad(W(B, pb[k - 1]), W(B, pb[k]), W(A, pa[k]), W(A, pa[k - 1]), isSeat ? SEAT : CONCRETE,
          isSeat ? [[i * 3, 400 + k], [i * 3, 400 + k + 0.999], [i * 3 + 3, 400 + k + 0.999], [i * 3 + 3, 400 + k]] : undefined);
      }
    }
  }
  // Right-centre wall (20 ft, brick) and the block behind it to the arcade.
  const rcStart = OUTFIELD_WALL[2];
  facade(out, rcStart, rcBend, { base: y0 - 0.6, top: y0 + S.rightCenterWall, street: y0, bay: 9, plinth: 0.4, cornice: 0.4, corniceOut: 0.15, tiers: [] });
  {
    const arcIn = (p) => { const rel = sub(p, FOOTPRINT[39]); const along = rel[0] * seEdge[0] + rel[1] * seEdge[1]; return [FOOTPRINT[39][0] + seEdge[0] * along + seIn[0] * S.arcadeDepth, FOOTPRINT[39][1] + seEdge[1] * along + seIn[1] * S.arcadeDepth]; };
    const back = [rcStart, rcBend, arcIn(rcBend), arcIn(rcStart)];
    prism(out, back.map((p, i) => (i < 2 ? [p[0] + seIn[0] * -0.25, p[1] + seIn[1] * -0.25] : p)), y0 - 0.6, y0 + S.rightCenterWall - 0.6, { walls: new Set([3]), wallColor: CONCRETE });
    // Hand-turned out-of-town scoreboard panel on the right-centre wall: green field, white tiles.
    const len = Math.hypot(...sub(rcBend, rcStart)), dir = unit(sub(rcBend, rcStart)), nrm = [-dir[1], dir[0]];
    const at = (s, y) => [rcStart[0] + dir[0] * s + nrm[0] * 0.08, y0 + y, rcStart[1] + dir[1] * s + nrm[1] * 0.08];
    out.solid.quad(at(1.5, 1.2), at(len - 1.5, 1.2), at(len - 1.5, 5.4), at(1.5, 5.4), rgb(0x1d3b2c));
    for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) {
      const s0 = 2.4 + c * ((len - 4.8) / 9), y = 1.6 + r * 0.78;
      out.solid.quad(at(s0, y).map((v, j) => (j === 0 ? v + nrm[0] * 0.02 : j === 2 ? v + nrm[1] * 0.02 : v)), at(s0 + 0.9, y).map((v, j) => (j === 0 ? v + nrm[0] * 0.02 : j === 2 ? v + nrm[1] * 0.02 : v)), at(s0 + 0.9, y + 0.5).map((v, j) => (j === 0 ? v + nrm[0] * 0.02 : j === 2 ? v + nrm[1] * 0.02 : v)), at(s0, y + 0.5).map((v, j) => (j === 0 ? v + nrm[0] * 0.02 : j === 2 ? v + nrm[1] * 0.02 : v)), (r + c) % 3 ? WHITE : rgb(0xc8c3b4));
    }
  }

  yield;
  // ---- Outfield walls (padded) and foul poles. ----
  const padWall = (a, b, h) => {
    const dir = unit(sub(b, a)), back = [dir[1] * -0.35, -dir[0] * -0.35];
    out.solid.wall(a[0], a[1], b[0], b[1], y0 - 0.3, y0 + h, PAD);
    out.solid.wall(b[0] - back[0], b[1] - back[1], a[0] - back[0], a[1] - back[1], y0 - 0.3, y0 + h, PAD);
    out.solid.quad([a[0], y0 + h, a[1]], [a[0] - back[0], y0 + h, a[1] - back[1]], [b[0] - back[0], y0 + h, b[1] - back[1]], [b[0], y0 + h, b[1]], rgb(0xc9a23a));
  };
  // The centre wall runs left-centre to right-centre; the left wall is the bleachers' front.
  padWall(OUTFIELD_WALL[2], OUTFIELD_WALL[1], S.centerWall);
  for (const p of [OUTFIELD_WALL[0], OUTFIELD_WALL[4]]) {
    out.solid.cylinder(p[0], p[1], 0.22, 0.16, y0, y0 + 26, 8, YELLOW, true);
    sites[p === OUTFIELD_WALL[0] ? 'leftPole' : 'rightPole'] = { x: p[0], z: p[1] };
  }

  yield;
  // ---- Left-field bleachers: 22 rows from the 8 ft wall, open behind to the fan lot. ----
  {
    const a = OUTFIELD_WALL[0], b = OUTFIELD_WALL[1], n = 16, rows = 22;
    const prof = () => {
      const p = [[0, -0.6], [0, S.leftWall], [0.35, S.leftWall]];
      let d = 0.35, h = S.leftWall;
      for (let r = 0; r < rows; r++) { h += 0.36; p.push([d, h, r]); d += 0.9; p.push([d, h, r]); }
      p.push([d, h + 1.1]); p.push([d + 0.4, h + 1.1]); p.push([d + 0.4, -0.6]);
      return p;
    };
    const pr = prof();
    const W = (s, [d, h]) => { const [x, z] = lerp(a, b, s); return [x + lfOut[0] * d, y0 + h, z + lfOut[1] * d]; };
    const L = Math.hypot(...sub(b, a));
    for (let i = 0; i < n; i++) {
      const s0 = i / n, s1 = (i + 1) / n;
      for (let k = 1; k < pr.length; k++) {
        const seat = pr[k].length === 3 && k >= 3 && k < 3 + rows * 2;
        const row = Math.floor((k - 3) / 2), tread = (k - 3) % 2 === 1;
        out[seat ? 'seats' : 'solid'].quad(W(s0, pr[k - 1]), W(s1, pr[k - 1]), W(s1, pr[k]), W(s0, pr[k]), seat ? SEAT : (k === 1 ? PAD : CONCRETE),
          seat ? [[s0 * L, 500 + row + (tread ? 0 : 0.9)], [s1 * L, 500 + row + (tread ? 0 : 0.9)], [s1 * L, 500 + row + (tread ? 0.999 : 0.9)], [s0 * L, 500 + row + (tread ? 0.999 : 0.9)]] : undefined);
      }
    }
    // End caps.
    for (const [s, facing] of [[0, -1], [1, 1]]) {
      const ring = [...pr.map(([d, h]) => [d, h]), [0, -0.6]];
      for (const [i, j, k] of earclip(ring)) {
        const A = W(s, ring[i]), B = W(s, ring[j]), C = W(s, ring[k]);
        if (facing > 0) out.solid.tri(A, B, C, CONCRETE); else out.solid.tri(A, C, B, CONCRETE);
      }
    }
    sites.bleachers = { depth: pr.at(-1)[0] };
  }

  yield;
  // ---- North-east and east perimeter: brick, lower, with gates. ----
  {
    const chain = FOOTPRINT.slice(40, 53).concat([FOOTPRINT[0]]);
    const inner = offsetLine(chain, -4); // left of travel = inside
    const ring = [...chain, ...inner.slice().reverse()];
    prism(out, ring, y0 - 0.6, y0 + S.perimeterTop, { walls: new Set([chain.length * 2 - 1, chain.length - 1]), wallColor: BRICK, wallMat: 'brick' });
    // Inner face toward the fan lot and the centre-field plaza.
    for (let i = inner.length - 1; i > 0; i--) out.brick.wall(inner[i][0], inner[i][1], inner[i - 1][0], inner[i - 1][1], y0 - 0.6, y0 + S.perimeterTop, BRICK, i * 7);
    for (let i = 0; i + 1 < chain.length; i++) {
      const a = chain[i], b = chain[i + 1];
      const len = Math.hypot(...sub(b, a));
      facade(out, a, b, {
        base: footAt(a, b), top: y0 + S.perimeterTop, street: Math.max(streetAt(a, b), y0 - 0.5), bay: 7.6, pier: 2.6, plinth: 1.6,
        tiers: len < 4 ? [] : [{ kind: 'arch', sill: 0, spring: 3.4, width: 4.2, mullions: [3, 2] }], belt: [6.6], cornice: 0.9,
      });
    }
  }

  yield;
  // ---- Centre field: videoboard with an LED ring, two lattice light towers, bullpens, garden. ----
  {
    const B = S.board, fx = Math.sin(B.heading), fz = -Math.cos(B.heading), rx = Math.cos(B.heading), rz = Math.sin(B.heading);
    const bottom = y0 + B.bottom, top = bottom + B.height;
    out.steel.box(B.x - fx * 2.2, B.z - fz * 2.2, B.heading, 3.4, B.width + 1.2, bottom - 0.8, top + 0.8, STEEL);
    // Screen face (toward home): a generic graphic, no logos or text.
    const at = (s, v, d = 0) => [B.x + rx * s + fx * (d - 0.5), bottom + v, B.z + rz * s + fz * (d - 0.5)];
    const w = B.width / 2;
    // Positive s points to the field viewer's left, so order the face from their left edge.
    graphicFace(out.graphics,'score',[at(w,.06,.34),at(-w,.06,.34),at(-w,B.height-.06,.34),at(w,B.height-.06,.34)]);
    // The cove sees the face nearly edge-on and the rear gantry. Build its gridded back and service decks.
    const rear=-3.5;
    for(let j=0;j<5;j++){
      const v=j*B.height*.245;
      out.steel.beam(at(-w,v,rear),at(w,v,rear),.27,STEEL_LIGHT);
    }
    for(let j=0;j<=8;j++)out.steel.beam(at((j/8-.5)*B.width,0,rear),at((j/8-.5)*B.width,B.height,rear),.32,STEEL_LIGHT);
    // LED ring above the board.
    const ry = top + 3.6, rr = 2.75;
    for (let i = 0; i < 18; i++) {
      const a0 = (i / 18) * Math.PI * 2, a1 = ((i + 1) / 18) * Math.PI * 2;
      const p = (a, r) => [B.x + rx * Math.cos(a) * r + fx * -0.7, ry + Math.sin(a) * r, B.z + rz * Math.cos(a) * r + fz * -0.7];
      out.lamp.quad(p(a0, rr), p(a1, rr), p(a1, rr - 0.45), p(a0, rr - 0.45), [1, 0.82, 0.55]);
    }
    out.steel.box(B.x - fx * 0.9, B.z - fz * 0.9, B.heading, 0.6, 1.2, top + 0.8, ry - rr, STEEL);
    // Legs and back truss to the plaza.
    for (const s of [-w + 2, -w / 3, w / 3, w - 2]) lattice(out, B.x + rx * s - fx * 4.5, B.z + rz * s - fz * 4.5, B.heading, 2, 2, y0 - 0.4, top, STEEL, 3.6);
    // Two lattice light towers beside the board.
    for (const s of [-w - 6, w + 6]) {
      const x = B.x + rx * s - fx * 3, z = B.z + rz * s - fz * 3;
      lattice(out, x, z, B.heading, 2.6, 2.6, y0 - 0.4, y0 + S.lightTop - 9, STEEL, 3.4);
      lightBank(out, x + fx * 1.2, z + fz * 1.2, B.heading, 11, 8, y0 + S.lightTop - 9, 0.22);
      (sites.cfTowers ??= []).push({ x, z });
    }
    sites.board = { x: B.x, z: B.z };
    buildCenterField(out,y0);
  }

  Object.assign(sites, buildFanLot(out,detail,y0));
  fieldFurniture(out,detail,y0);

  yield;
  // ---- Roof light frames on the rim (two on the King St side, one on the 3rd St side). ----
  {
    const tops = y0 + S.lightTop;
    for (const [px, pz] of [[305.3, 1833.9], [351.6, 1796.5], [317.5, 1970.4]]) {
      // Nearest rim station: stand the frame on its parapet, facing the field.
      let best = bowl.stations[0], bd = Infinity;
      for (const st of bowl.stations) {
        const rx = st.x + st.nx * st.depth, rz = st.z + st.nz * st.depth, d = Math.hypot(rx - px, rz - pz);
        if (d < bd) { bd = d; best = st; }
      }
      const rx = best.x + best.nx * (best.depth - 2.5), rz = best.z + best.nz * (best.depth - 2.5);
      const along = Math.atan2(best.nz, best.nx); // tangent heading
      const face = Math.atan2(-best.nx, best.nz);
      roofFrame(out, rx, rz, along, face, y0 + bowl.info.rimTop, tops);
      (sites.roofFrames ??= []).push({ x: rx, z: rz });
    }
  }

  yield;
  // ---- Upper deck rear: exposed steel truss on the bowl's back wall above the hall roof. ----
  {
    const st = bowl.stations, top = y0 + bowl.info.rimTop, bottom = y0 + S.hallTop;
    for (let i = 0; i + 2 < st.length; i += 2) {
      const A = st[i], B = st[i + 2];
      const pa = [A.x + A.nx * (A.depth + 0.7), A.z + A.nz * (A.depth + 0.7)], pb = [B.x + B.nx * (B.depth + 0.7), B.z + B.nz * (B.depth + 0.7)];
      // A flat bar in the wall plane, faces both ways (normal: the station's outward normal).
      const bar = (p, ya, q, yb, w = 0.22) => {
        const d = [q[0] - p[0], yb - ya, q[1] - p[1]], n = [A.nx, 0, A.nz];
        let wx = n[1] * d[2] - n[2] * d[1], wy = n[2] * d[0] - n[0] * d[2], wz = n[0] * d[1] - n[1] * d[0];
        const l = Math.hypot(wx, wy, wz) || 1; wx *= w / l; wy *= w / l; wz *= w / l;
        const P0 = [p[0] - wx, ya - wy, p[1] - wz], P1 = [q[0] - wx, yb - wy, q[1] - wz], P2 = [q[0] + wx, yb + wy, q[1] + wz], P3 = [p[0] + wx, ya + wy, p[1] + wz];
        out.steel.quad(P0, P1, P2, P3, STEEL);
        out.steel.quad(P3, P2, P1, P0, STEEL);
      };
      bar(pa, bottom, pb, top);
      bar(pa, top, pb, bottom);
      bar(pa, top - 0.2, pb, top - 0.2, 0.3);
      bar(pa, bottom + 0.3, pb, bottom + 0.3, 0.3);
      bar(pa, bottom, pa, top, 0.35);
    }
  }

  const tri = Object.values(out).reduce((n, b) => n + b.triangles, 0);
  return { builders: out, detail, sites, info: { triangles: tri, hallPoints: hall.length } };
}
/** buildShell, all its steps at once. */
export function buildShell(...args) { return runSteps(shellSteps(...args)); }
