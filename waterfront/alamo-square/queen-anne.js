// The six Kavanaugh row houses (710 to 720 Steiner, 1894 to 1896) and the corner house at 722 (1892), drawn
// from the 2022 photographs (SOURCES.md). One house in its own frame (house metres): x along the street from
// the north party wall, y up from the sidewalk at the garage, z toward the street from the back of the sidewalk.
// The row houses are drawn porch-left; 720 is the mirror image (porch-right), as on Steiner Street.
//
// Storeys (measured on the photographs with the 7.1 m lot as the scale): a garage storey of 2.65 m under a
// raised main floor, a 3.9 m main storey, a 3.55 m upper storey, a steep front gable of about 50 degrees.
// The front: a straight stair of 14 risers rising into a recessed porch between turned columns, a two-storey
// angled bay over the garage, belt and eave cornices with dentils and brackets, an overhanging gable with
// fish-scale shingles, a gable window, bargeboards and a finial.
import { Mesher, rgb, tone } from './mesher.js';
import { PAT } from './materials.js';
import { Face, windowUnit, rake, column, balustrade, cornice, brackets, dentils } from './facade.js';
import * as T from 'three';

export function palette(paint) {
  const c = {
    body: rgb(paint.body), trim: rgb(paint.trim), accent: rgb(paint.accent), accent2: rgb(paint.accent2), sash: rgb(paint.sash),
    roof: rgb(paint.roof), door: rgb(paint.door),
    pane: rgb('#3b454e'), curtain: rgb('#cfc7b8'), stained: rgb('#7a4a2c'), stone: rgb('#a19c94'), dark: rgb('#2a2724'),
    concrete: rgb('#9a958c'), iron: rgb('#24262a'), brick: rgb('#8a4a38'), tar: rgb('#55534f'), metalGrey: rgb('#8d9094'),
  };
  c.bodyShade = tone(c.body, 0.88); c.trimShade = tone(c.trim, 0.86); c.side = tone(c.body, 0.9, rgb('#9c968c'), 0.35);
  return c;
}

const meshers = () => ({ paint: new Mesher(), roof: new Mesher(), glass: new Mesher(), metal: new Mesher() });

/** A slab extruded along x from x0 to x1 from a polygon [[z, y], ...] in the side plane. */
function slab(m, x0, x1, poly, col, pat = PAT.plain, sideCol = col) {
  const tris = T.ShapeUtils.triangulateShape(poly.map(([z, y]) => new T.Vector2(z, y)), []);
  for (const [i, j, k] of tris) {
    const P = (x, n) => [x, poly[n][1], poly[n][0]];
    // Each side face turned outward (-x at x0, +x at x1).
    const a = P(x1, i), b = P(x1, j), c = P(x1, k);
    const cross = (b[2] - a[2]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[2] - a[2]); // x component of (b-a)x(c-a)
    if (cross > 0) { m.tri(a, b, c, sideCol, pat); m.tri(P(x0, i), P(x0, k), P(x0, j), sideCol, pat); }
    else { m.tri(a, c, b, sideCol, pat); m.tri(P(x0, i), P(x0, j), P(x0, k), sideCol, pat); }
  }
  // Perimeter faces, turned away from the polygon's centre.
  const cz = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  for (let i = 0; i < poly.length; i++) {
    const [z0, y0] = poly[i], [z1, y1] = poly[(i + 1) % poly.length];
    const dir = [0, (y0 + y1) / 2 - cy, (z0 + z1) / 2 - cz];
    m.quadFacing([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], col, dir, pat);
  }
}

/** A gable roof slab: eaves at height ye at x = xa and xb, ridge at yr over the middle, from z0 (front) to z1 (back). */
function gableRoof(m, c, xa, xb, ye, yr, z0, z1) {
  const xm = (xa + xb) / 2, th = 0.14;
  const L = [xa, ye, 0], R = [xb, ye, 0], M = [xm, yr, 0];
  const at = (p, z, dy = 0) => [p[0], p[1] + dy, z];
  // Top surfaces.
  m.roof.quadFacing(at(L, z0), at(L, z1), at(M, z1), at(M, z0), c.roof, [-(yr - ye), xm - xa, 0], PAT.shingle);
  m.roof.quadFacing(at(M, z0), at(M, z1), at(R, z1), at(R, z0), c.roof, [yr - ye, xb - xm, 0], PAT.shingle);
  // Ridge cap.
  m.roof.box(xm - 0.12, xm + 0.12, yr - 0.02, yr + 0.07, z1, z0, tone(c.roof, 0.8), PAT.plain);
  // Eave fascia and soffit edges.
  for (const [p, s] of [[L, -1], [R, 1]]) {
    m.paint.quadFacing(at(p, z0, -th - 0.12), at(p, z1, -th - 0.12), at(p, z1), at(p, z0), c.trim, [s, 0, 0], PAT.plain);
  }
  // Front edge of the roof (seen in the rake): a thin end face.
  m.paint.quadFacing(at(L, z0, -th), at(M, z0, -th), at(M, z0), at(L, z0), c.trimShade, [0, 0, 1]);
  m.paint.quadFacing(at(M, z0, -th), at(R, z0, -th), at(R, z0), at(M, z0), c.trimShade, [0, 0, 1]);
  // Underside, for the overhang seen from below.
  m.paint.quadFacing(at(L, z0, -th), at(M, z0, -th), at(M, z1, -th), at(L, z1, -th), tone(c.trimShade, 0.8), [0.5, -1, 0]);
  m.paint.quadFacing(at(M, z0, -th), at(R, z0, -th), at(R, z1, -th), at(M, z1, -th), tone(c.trimShade, 0.8), [-0.5, -1, 0]);
}

/**
 * A Kavanaugh row house, porch-left. dims: W, D (metres), tall (710's taller gable).
 * Returns { meshers, peak } in house metres.
 */
export function rowHouse(h, W, D, rand) {
  const m = meshers(), c = palette(h.paint);
  const yF1 = 2.6, yB = 6.4, yE = h.tall ? 10.25 : 9.85;
  const P = 2.6, zW = -1.95, bd = h.bay === 'square' ? 0.6 : 0.72, zBay = zW + bd, zG = zBay + 0.24;
  const foot = -0.9;
  const bw = W - P - 0.18, bc = P + (W - P) / 2, bf = h.bay === 'square' ? bw : bw - 2 * bd;
  const lit = () => rand() < 0.42;
  const curtain = () => rand() < 0.72;

  // ---------------------------------------------------------------- body: sides, back, rear roof
  const zR = -D * 0.62; // the gable roof runs back to here; behind it a flat roof
  const pitch = h.tall ? 1.32 : 1.2;
  const yG = yE + 0.3, half = W / 2 + 0.28, peak = yG + half * pitch;
  const roofAt = (x) => yG - 0.05 + (Math.min(x + 0.28, W + 0.28 - x)) * pitch; // gable roof height over x (front plane)
  // Party walls: plain siding in a duller body colour, up to the eave and the gable roof's side.
  for (const [x, dir] of [[0, -1], [W, 1]]) m.paint.quadFacing([x, foot, -D], [x, foot, zW], [x, yE + 0.12, zW], [x, yE + 0.12, -D], c.side, [dir, 0, 0], PAT.siding);
  // The garage storey's return at the bay-side party wall (seen at the ends of the row).
  m.paint.quadFacing([W, foot, zW], [W, foot, zBay], [W, yF1, zBay], [W, yF1, zW], c.body, [1, 0, 0], PAT.channel);
  // Back wall with two windows a floor.
  const back = new Face(m, W, -D, -1, 0, W);
  const backHoles = [];
  for (const [y0, y1] of [[yF1 + 0.7, yB - 0.55], [yB + 0.6, yE - 0.6]]) for (const a of [W * 0.22, W * 0.62]) backHoles.push([a, a + 0.85, y0, y1]);
  back.wall(0, W, foot, yE + 0.5, backHoles, c.side, PAT.siding);
  for (const [a0, a1, y0, y1] of backHoles) windowUnit(back, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), casing: 0.08 });
  // Rear flat roof with a parapet.
  m.roof.quad([0, yE + 0.12, -D], [0, yE + 0.12, zR], [W, yE + 0.12, zR], [W, yE + 0.12, -D], c.tar, PAT.gravel);
  m.paint.box(0, W, yE + 0.12, yE + 0.5, -D, -D + 0.18, c.trim, PAT.plain, 'front');
  // Rear end of the gable roof: a siding triangle over the flat roof.
  m.paint.fan([[W + 0.28, yG - 0.05, zR + 0.01], [-0.28, yG - 0.05, zR + 0.01], [W / 2, peak, zR + 0.01]], c.side, PAT.siding);
  m.paint.quadFacing([-0.28, yE + 0.12, zR], [W + 0.28, yE + 0.12, zR], [W + 0.28, yG - 0.05, zR], [-0.28, yG - 0.05, zR], c.side, [0, 0, -1], PAT.siding);
  // The gable roof.
  gableRoof(m, c, -0.28, W + 0.28, yG - 0.05, peak + 0.12, zG + 0.45, zR);
  // Side eaves between the wall top and the roof edge.
  for (const x of [0, W]) m.paint.box(x - 0.14, x + 0.14, yE + 0.12, yG + 0.25, zR, zW, c.trimShade, PAT.plain, 'top bottom');
  // Chimney and vent pipes.
  // A brick chimney through the roof slope near the party wall, its top about a metre above the roof there.
  const chx = h.chimney === 'left' ? 0.55 : W - 0.75, chz = -D * 0.42, chTop = roofAt(chx) + 1.05;
  m.paint.box(chx - 0.3, chx + 0.3, yE, chTop, chz - 0.42, chz + 0.42, c.brick, PAT.brick);
  m.paint.box(chx - 0.37, chx + 0.37, chTop, chTop + 0.12, chz - 0.5, chz + 0.5, c.stone, PAT.stone);
  for (const [vx, vz, vh] of [[W * 0.7, -D * 0.5, 1.9], [W * 0.3, -D * 0.47, 1.1]]) m.metal.lathe(vx, vz, [[0.06, roofAt(vx) - 0.3], [0.06, roofAt(vx) + vh], [0.09, roofAt(vx) + vh], [0.09, roofAt(vx) + vh + 0.12]], c.metalGrey, 6);

  // ---------------------------------------------------------------- foundation and garage storey (bay side)
  const front = new Face(m, 0, zW, 1, 0, W);
  // Plinth under the whole front, below the sidewalk line.
  m.paint.box(-0.02, W + 0.02, foot, 0.06, zBay - 0.02, zBay + 0.04, c.stone, PAT.stone, 'back');
  const gf = new Face(m, P - 0.05, zBay, 1, 0, W - P + 0.05);
  const gw = gf.length, gx0 = 0.32, gx1 = gw - 0.32, gTop = 2.28;
  gf.wall(0, gw, 0.06, yF1 - 0.05, [[gx0, gx1, 0.06, gTop]], c.body, PAT.channel);
  // Garage door: recessed, panelled, in its casing.
  gf.rect('paint', gx0, gx1, 0.06, gTop, -0.14, h.garage ? rgb(h.garage) : c.trim, PAT.panel);
  gf.m.paint.quad(gf.pt(gx0, 0.06, 0), gf.pt(gx0, 0.06, -0.14), gf.pt(gx0, gTop, -0.14), gf.pt(gx0, gTop, 0), c.trimShade);
  gf.m.paint.quad(gf.pt(gx1, 0.06, -0.14), gf.pt(gx1, 0.06, 0), gf.pt(gx1, gTop, 0), gf.pt(gx1, gTop, -0.14), c.trimShade);
  gf.m.paint.quad(gf.pt(gx0, gTop, 0), gf.pt(gx0, gTop, -0.14), gf.pt(gx1, gTop, -0.14), gf.pt(gx1, gTop, 0), c.trimShade);
  gf.box('paint', gx0 - 0.1, gx0, 0.06, gTop + 0.1, 0, 0.03, c.trim);
  gf.box('paint', gx1, gx1 + 0.1, 0.06, gTop + 0.1, 0, 0.03, c.trim);
  gf.box('paint', gx0, gx1, gTop, gTop + 0.1, 0, 0.03, c.trim, PAT.plain, 'back left right');
  // A row of small glazed lights in the garage door.
  for (let i = 0; i < 4; i++) {
    const a = gx0 + 0.18 + i * (gx1 - gx0 - 0.36) / 4;
    gf.rect('glass', a + 0.04, a + (gx1 - gx0 - 0.36) / 4 - 0.04, gTop - 0.55, gTop - 0.25, -0.12, c.pane);
  }
  // The bay's apron between the garage head and the main floor: panels.
  gf.box('paint', 0.05, gw - 0.05, gTop + 0.12, yF1 - 0.08, 0, 0.04, c.accent2, PAT.panel);
  // Side return of the garage block toward the stair.
  m.paint.quadFacing([P - 0.05, foot, zW], [P - 0.05, foot, zBay], [P - 0.05, yF1, zBay], [P - 0.05, yF1, zW], c.body, [-1, 0, 0], PAT.channel);
  // Ground under the porch side: the solid base behind the stair.
  const stairX0 = 0.45, stairX1 = P - 0.45;

  // ---------------------------------------------------------------- stair, cheek walls, pedestals, newels
  const n = 14, rise = yF1 / n, run = 0.235, zs = 0.38;
  for (let i = 0; i < n; i++) {
    const zf = zs - i * run, y = (i + 1) * rise;
    m.paint.quad([stairX0, y - rise, zf], [stairX1, y - rise, zf], [stairX1, y, zf], [stairX0, y, zf], tone(c.stone, 0.82), PAT.stone);
    m.paint.quad([stairX0, y, zf], [stairX1, y, zf], [stairX1, y, zf - run], [stairX0, y, zf - run], c.stone, PAT.stone);
    m.paint.box(stairX0, stairX1, y - 0.02, y + 0.015, zf - 0.02, zf + 0.025, tone(c.stone, 1.05), PAT.plain, 'back');
  }
  const zTop = zs - (n - 1) * run; // the top tread edge
  const zP = zTop - 1.2;           // door wall
  m.paint.quad([0.15, yF1, zTop], [P - 0.15, yF1, zTop], [P - 0.15, yF1, zP], [0.15, yF1, zP], tone(c.stone, 0.9), PAT.boards);
  const slope = rise / run;
  for (const [x0, x1] of [[0.18, stairX0], [stairX1, P - 0.18]]) {
    const top = (z) => (zs - z) * slope + 0.95;
    slab(m.paint, x0, x1, [[zs + 0.06, foot], [zW + 0.05, foot], [zW + 0.05, top(zW + 0.05)], [zs - 0.25, top(zs - 0.25)], [zs + 0.06, top(zs - 0.25)]], c.trim, PAT.panel, c.body);
    m.paint.box(x0 - 0.03, x1 + 0.03, top(zs - 0.25), top(zs - 0.25) + 0.06, zs - 0.27, zs + 0.09, c.accent, PAT.plain, '');
    // Newel post at the foot.
    m.paint.box(x0 - 0.04, x1 + 0.04, 0, 1.25, zs - 0.28, zs + 0.1, c.trim, PAT.panel);
    m.paint.box(x0 - 0.08, x1 + 0.08, 1.25, 1.35, zs - 0.32, zs + 0.14, c.accent, PAT.plain);
    m.paint.lathe((x0 + x1) / 2, zs - 0.09, [[0.1, 1.35], [0.12, 1.42], [0.05, 1.55], [0.0, 1.62]], c.trim, 6);
    // Pedestal under each column, at the facade line.
    m.paint.box(x0 - 0.04, x1 + 0.04, foot, yF1 + 0.55, zW - 0.3, zW + 0.08, c.trim, PAT.panel);
    m.paint.box(x0 - 0.08, x1 + 0.08, yF1 + 0.55, yF1 + 0.65, zW - 0.34, zW + 0.12, c.accent);
    // Iron handrail along the cheek.
    const hx = x0 < 1 ? x1 + 0.06 : x0 - 0.06;
    const rail = [[zs - 0.2, top(zs - 0.2) + 0.08], [zW + 0.2, top(zW + 0.2) + 0.08]];
    m.metal.box(hx - 0.02, hx + 0.02, rail[1][1] - 0.02, rail[1][1] + 0.02, zW + 0.1, zW + 0.3, c.iron);
    for (let k = 0; k < 2; k++) {
      const o = k ? 0.025 : -0.025;
      m.metal.quad([hx + o, rail[0][1] - 0.02, rail[0][0]], [hx + o, rail[1][1] - 0.02, rail[1][0]], [hx + o, rail[1][1] + 0.03, rail[1][0]], [hx + o, rail[0][1] + 0.03, rail[0][0]], c.iron);
    }
  }

  // ---------------------------------------------------------------- porch: columns, opening head, recess, door
  const cy0 = yF1 + 0.65, cy1 = yB - 0.95;
  for (const x of [0.25 + (stairX0 - 0.25) / 2 - 0.02, P - 0.25 - (stairX0 - 0.25) / 2 + 0.02]) column(front, x, cy0, cy1, -0.12, 0.085, c.trim, c.accent);
  // Head over the porch opening: an arch or a spindle frieze, then the porch cornice (balcony floor).
  const pf = new Face(m, 0, zW, 1, 0, P);
  if (h.porchArch) {
    const ca = P / 2, r = (P - 0.4) / 2, spring = cy1 - 0.15, top = yB - 0.42;
    const arc = [];
    for (let i = 0; i <= 12; i++) { const t = Math.PI * i / 12; arc.push([ca - Math.cos(t) * r, spring + Math.sin(t) * Math.min(r, top - spring - 0.05)]); }
    // Spandrels: the wall between the arch and its square frame.
    for (let i = 0; i < 12; i++) {
      const [a0, y0] = arc[i], [a1, y1] = arc[i + 1];
      pf.m.paint.quad(pf.pt(a0, y0, 0.02), pf.pt(a1, y1, 0.02), pf.pt(a1, top, 0.02), pf.pt(a0, top, 0.02), c.body, PAT.siding);
      // The arch soffit and its moulded edge.
      pf.m.paint.quadFacing(pf.pt(a0, y0, 0.02), pf.pt(a1, y1, 0.02), pf.pt(a1, y1, -0.3), pf.pt(a0, y0, -0.3), c.trimShade, [0, -1, 0]);
      const k = 0.09, ma = (a0 + a1) / 2 - ca, my = (y0 + y1) / 2 - spring, ml = Math.hypot(ma, my) || 1;
      pf.m.paint.quad(pf.pt(a0, y0, 0.05), pf.pt(a1, y1, 0.05), pf.pt(a1 + (ma / ml) * k, y1 + (my / ml) * k, 0.05), pf.pt(a0 + (ma / ml) * k, y0 + (my / ml) * k, 0.05), c.trim);
    }
    pf.rect('paint', 0.15, ca - r, cy1, spring, 0.02, c.body, PAT.siding);
    pf.rect('paint', ca + r, P - 0.15, cy1, spring, 0.02, c.body, PAT.siding);
    pf.box('paint', ca - 0.12, ca + 0.12, top - 0.28, top + 0.02, 0.02, 0.1, c.accent); // keystone
  } else {
    // Spindle frieze between the columns, with a row of balls and corner brackets.
    pf.box('paint', 0.2, P - 0.2, cy1 + 0.04, cy1 + 0.34, -0.14, -0.08, c.trim, PAT.spindle, 'back');
    pf.box('paint', 0.2, P - 0.2, cy1 + 0.34, cy1 + 0.42, -0.16, -0.04, c.trim, PAT.plain, '');
    pf.box('paint', 0.2, P - 0.2, cy1, cy1 + 0.05, -0.16, -0.04, c.trim, PAT.plain, '');
    pf.rect('paint', 0.15, P - 0.15, cy1 + 0.42, yB - 0.42, 0.02, c.body, PAT.siding);
    brackets(pf, [0.34, P - 0.34], cy1 - 0.25, cy1, 0.0, c.trim, 0.06);
  }
  // Porch cornice: frieze, dentils and a projecting cap that is the floor of the balcony above.
  cornice(pf, 0.0, P, yB - 0.12, c, { frieze: 0.32, proj: h.balcony ? 0.42 : 0.3, friezeCol: c.accent2 });
  if (h.balcony) balustrade(pf, 0.08, P - 0.08, yB + 0.21, 0.62, 0.34, c);
  // The recess: side walls, ceiling, the door wall with the front door and a porch light.
  m.paint.quadFacing([0.15, yF1, zP], [0.15, yF1, zW], [0.15, yB - 0.42, zW], [0.15, yB - 0.42, zP], tone(c.body, 0.62), [1, 0, 0], PAT.siding);
  m.paint.quadFacing([P - 0.15, yF1, zW], [P - 0.15, yF1, zP], [P - 0.15, yB - 0.42, zP], [P - 0.15, yB - 0.42, zW], tone(c.body, 0.62), [-1, 0, 0], PAT.siding);
  m.paint.quadFacing([0.15, yB - 0.42, zP], [0.15, yB - 0.42, zW], [P - 0.15, yB - 0.42, zW], [P - 0.15, yB - 0.42, zP], tone(c.trim, 0.55), [0, -1, 0], PAT.boards);
  const df = new Face(m, 0.15, zP, 1, 0, P - 0.3), dw = 1.05, da = (P - 0.3 - dw) / 2, dTop = yF1 + 2.45;
  df.wall(0, P - 0.3, yF1, yB - 0.42, [[da, da + dw, yF1, dTop + 0.55]], tone(c.body, 0.66), PAT.siding);
  df.rect('paint', da, da + dw, yF1, dTop, -0.06, tone(c.door, 0.8), PAT.panel);
  df.rect('glass', da + 0.2, da + dw - 0.2, yF1 + 1.3, dTop - 0.2, -0.05, c.curtain, PAT.plain, rand() < 0.5 ? 1 : 0);
  df.rect('glass', da, da + dw, dTop + 0.08, dTop + 0.5, -0.06, c.stained, PAT.plain, 1);
  df.box('paint', da - 0.1, da + dw + 0.1, dTop, dTop + 0.08, -0.06, 0.03, c.trim, PAT.plain, 'back');
  df.box('paint', da - 0.12, da, yF1, dTop + 0.58, -0.06, 0.03, c.trim, PAT.plain, 'back');
  df.box('paint', da + dw, da + dw + 0.12, yF1, dTop + 0.58, -0.06, 0.03, c.trim, PAT.plain, 'back');
  df.box('paint', da - 0.15, da + dw + 0.15, dTop + 0.55, dTop + 0.66, -0.06, 0.06, c.accent, PAT.plain, 'back');
  // Porch lamp beside the door.
  df.box('metal', da + dw + 0.22, da + dw + 0.34, dTop - 0.5, dTop - 0.12, 0, 0.14, c.iron, PAT.plain, 'back');
  df.box('glass', da + dw + 0.235, da + dw + 0.325, dTop - 0.46, dTop - 0.18, 0.02, 0.13, rgb('#f3e2b8'), PAT.plain, 'back');
  m.glass.tri(...[df.pt(da + dw + 0.235, dTop - 0.46, 0.13), df.pt(da + dw + 0.325, dTop - 0.46, 0.13), df.pt(da + dw + 0.28, dTop - 0.18, 0.13)], rgb('#f3e2b8'), 0, 2);

  // ---------------------------------------------------------------- main and upper storeys: bay, porch-side wall
  // Bay plan (x, z) points, left to right.
  const bl = bc - bw / 2, br = bc + bw / 2;
  const bayFaces = h.bay === 'square'
    ? [[bl, zW, bl, zBay], [bl, zBay, br, zBay], [br, zBay, br, zW]]
    : [[bl, zW, bl + bd, zBay], [bl + bd, zBay, br - bd, zBay], [br - bd, zBay, br, zW]];
  const storeys = [[yF1, yB - 0.12, 'main'], [yB, yE - 0.12, 'upper']];
  for (const [y0, y1, storey] of storeys) {
    for (const [i, [x0, z0, x1, z1]] of bayFaces.entries()) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.05) continue;
      const f = new Face(m, x0, z0, (x1 - x0) / len, (z1 - z0) / len, len);
      const front = i === 1, main = storey === 'main';
      const wy0 = y0 + (main ? 0.72 : 0.55), wy1 = y1 - (main ? 0.6 : 0.55);
      let holes;
      if (h.bay === 'square' && front) {
        const k = 3, gap = 0.22, ww = (len - 0.5 - gap * (k - 1)) / k;
        holes = Array.from({ length: k }, (_, j) => [0.25 + j * (ww + gap), 0.25 + j * (ww + gap) + ww, wy0, wy1]);
      } else if (front) holes = [[0.28, len - 0.28, wy0, wy1]];
      else if (h.bay === 'square') holes = [];
      else holes = [[0.2, len - 0.2, wy0, wy1]];
      f.wall(0, len, y0, y1, holes, c.body, PAT.siding);
      for (const [a0, a1, hy0, hy1] of holes) windowUnit(f, a0, a1, hy0, hy1, c, { lit: lit(), curtain: curtain(), transom: front && main, hood: main, apron: main, wide: front && !main, casing: 0.09 });
      // Corner boards at the bay's angles.
      f.box('paint', -0.02, 0.07, y0, y1, 0, 0.03, c.trim, PAT.plain, 'back');
      f.box('paint', len - 0.07, len + 0.02, y0, y1, 0, 0.03, c.trim, PAT.plain, 'back');
      // Belt cornice (main storey) or eave frieze (upper storey) along this face.
      cornice(f, 0, len, y1, c, { frieze: main ? 0.3 : 0.45, proj: main ? 0.18 : 0.26, friezeCol: c.accent2, dentils: !main || front });
      // Panels under the main storey windows (the bay's apron) and the floor line under the upper ones.
      if (!main) f.box('paint', 0, len, y0, y0 + 0.18, 0, 0.05, c.trim, PAT.plain, 'back');
    }
    // Wall between the bay and the porch side at the main wall plane, and right of the bay.
    for (const [a0, a1] of [[P - 0.05, bl], [br, W]]) if (a1 - a0 > 0.01) front.rect('paint', a0, a1, y0, y1 + 0.33, 0, c.body, PAT.siding);
  }
  // Return walls of the bay's sides into the main wall (where the bay is narrower than its storey).
  // Upper storey over the porch: one tall window, with a pediment hood.
  {
    const f = new Face(m, 0, zW, 1, 0, P - 0.05);
    const a0 = (P - 0.05) / 2 - 0.45, a1 = (P - 0.05) / 2 + 0.45, y0 = yB + 0.62, y1 = yE - 0.68;
    f.wall(0, P - 0.05, yB, yE - 0.12, [[a0, a1, y0, y1]], c.body, PAT.siding);
    windowUnit(f, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), hood: true, pediment: h.gable !== 'lattice', casing: 0.1 });
    cornice(f, 0, P - 0.05, yE - 0.12, c, { frieze: 0.45, proj: 0.26, friezeCol: c.accent2 });
  }
  // Main storey wall above the porch opening is the porch head (drawn above); the porch side at the main storey
  // otherwise is open.

  // ---------------------------------------------------------------- the overhang: soffit, corner brackets
  const so = yE + 0.21;
  m.paint.quadFacing([-0.15, so, zW], [W + 0.15, so, zW], [W + 0.15, so, zG], [-0.15, so, zG], tone(c.trimShade, 0.7), [0, -1, 0], PAT.boards);
  // The gable's floor: a moulded band from side to side at the gable face.
  const gface = new Face(m, -0.28, zG, 1, 0, W + 0.56);
  gface.box('paint', 0, W + 0.56, yE + 0.08, yG, 0, 0.14, c.trim, PAT.plain, 'back');
  gface.box('paint', 0.05, W + 0.51, yE - 0.06, yE + 0.08, 0, 0.08, c.accent, PAT.relief, 'back');
  dentils(gface, 0.1, W + 0.46, yE - 0.15, yE - 0.06, 0.06, c.trim);
  // Corner brackets carrying the overhang over the bay's angled corners and at the party walls.
  const cornerFace = new Face(m, -0.28, zW, 1, 0, W + 0.56);
  brackets(cornerFace, [0.36, bl + 0.28, br + 0.28, W + 0.2], yE - 0.55, so, zG - zW - 0.05, c.trim, 0.12);
  if (h.bay !== 'square') for (const x of [bl, br]) {
    // Pendant drops where the angled bay leaves the square corner.
    m.paint.lathe(x, zBay + 0.05, [[0.0, yE - 0.95], [0.07, yE - 0.85], [0.05, yE - 0.6], [0.08, yE - 0.4], [0.06, so]], c.trim, 6);
    m.paint.quadFacing([x - 0.02, yE - 0.12, zW], [x, yE - 0.12, zBay], [x, so, zBay], [x - 0.02, so, zW], c.accent2, [x < bc ? -1 : 1, 0, 0.3], PAT.relief);
  }

  // ---------------------------------------------------------------- the gable
  const gl = -0.28, gr = W + 0.28, gm = W / 2;
  const gfz = new Face(m, 0, zG, 1, 0, W);
  const gPat = h.gable === 'panels' ? PAT.panel : h.gable === 'lattice' ? PAT.siding : PAT.fishScale;
  // Gable window: a pair of sashes in one frame.
  const gwW = h.gable === 'lattice' ? 1.2 : 1.0, gwy0 = yG + 0.55, gwy1 = yG + (h.tall ? 1.75 : 1.5);
  const gwa0 = gm - gwW / 2, gwa1 = gm + gwW / 2;
  // Wall of the gable with the window cut out: split into the triangle's parts around the hole.
  {
    const hole = [gwa0 - 0.1, gwa1 + 0.1, gwy0 - 0.06, gwy1 + 0.1];
    const xAt = (y, side) => side < 0 ? gl + (y - yG) / pitch : gr - (y - yG) / pitch;
    // Below the window: full-width band.
    const band = (y0, y1, a0f, a1f) => {
      const p = [[a0f(y0), y0], [a1f(y0), y0], [a1f(y1), y1], [a0f(y1), y1]];
      gfz.m.paint.quad(...p.map(([a, y]) => gfz.pt(a, y, 0)), c.body, gPat);
    };
    band(yG, hole[2], (y) => xAt(y, -1), (y) => xAt(y, 1));
    band(hole[2], hole[3], (y) => xAt(y, -1), () => hole[0]);
    band(hole[2], hole[3], () => hole[1], (y) => xAt(y, 1));
    gfz.m.paint.tri(gfz.pt(xAt(hole[3], -1), hole[3], 0), gfz.pt(xAt(hole[3], 1), hole[3], 0), gfz.pt(gm, peak, 0), c.body, gPat);
    windowUnit(gfz, gwa0, gm - 0.03, gwy0, gwy1, c, { lit: lit(), curtain: true, casing: 0.07, depth: 0.12 });
    windowUnit(gfz, gm + 0.03, gwa1, gwy0, gwy1, c, { lit: false, curtain: true, casing: 0.07, depth: 0.12 });
    gfz.box('paint', gm - 0.06, gm + 0.06, gwy0, gwy1, -0.02, 0.05, c.trim);
    gfz.box('paint', gwa0 - 0.18, gwa1 + 0.18, gwy1 + 0.07, gwy1 + 0.2, 0, 0.12, c.accent, PAT.plain, 'back');
    gfz.box('paint', gwa0 - 0.22, gwa1 + 0.22, gwy1 + 0.2, gwy1 + 0.27, 0, 0.17, c.trim, PAT.plain, 'back');
    gfz.box('paint', gwa0 - 0.14, gwa1 + 0.14, gwy0 - 0.3, gwy0 - 0.06, 0, 0.05, c.accent2, PAT.panel, 'back');
    // Ornament.
    const orn = (pts, col, pat = PAT.plain, d = 0.03) => gfz.m.paint.fan(pts.map(([a, y]) => gfz.pt(a, y, d)), col, pat);
    if (h.gable === 'triangles') {
      // Inverted triangles flanking the window, in the accent colour inside trim frames (716 and 714).
      for (const s of [-1, 1]) {
        const ax = gm + s * (gwW / 2 + 0.25), bx = gm + s * (gwW / 2 + 0.25 + 0.95);
        const tri = s < 0 ? [[bx + 0.18, gwy0 + 0.05], [ax, gwy0 + 0.05], [ax, gwy1 - 0.15]] : [[ax, gwy0 + 0.05], [bx - 0.18, gwy0 + 0.05], [ax, gwy1 - 0.15]];
        orn(tri, c.accent, PAT.plain, 0.035);
        for (let k = 0; k < 3; k++) { const p0 = tri[k], p1 = tri[(k + 1) % 3]; if (p1[0] < p0[0] || (p1[0] === p0[0] && p1[1] < p0[1])) rake(gfz, p1[0], p1[1], p0[0], p0[1], 0.05, 0.05, c.trim); else rake(gfz, p0[0], p0[1], p1[0], p1[1], 0.05, 0.05, c.trim); }
      }
    } else if (h.gable === 'sunburst' || h.gable === 'lattice') {
      // A fan of rays in the peak above the window.
      const fy = gwy1 + 0.3, r = h.gable === 'lattice' ? 0.48 : 0.62, k = 9;
      for (let i = 0; i < k; i++) {
        const t0 = Math.PI * i / k, t1 = Math.PI * (i + 1) / k;
        orn([[gm, fy], [gm + Math.cos(t0) * r, fy + Math.sin(t0) * r], [gm + Math.cos(t1) * r, fy + Math.sin(t1) * r]], i % 2 ? c.trim : (h.gable === 'lattice' ? c.accent : c.accent2), PAT.plain, 0.04);
      }
      orn([[gm - 0.14, fy], [gm + 0.14, fy], [gm, fy + 0.14]], c.accent, PAT.plain, 0.05);
      if (h.gable === 'lattice') {
        // Lattice panels each side of the window (710).
        for (const s of [-1, 1]) {
          const a0 = s < 0 ? gl + 0.75 : gwa1 + 0.22, a1 = s < 0 ? gwa0 - 0.22 : gr - 0.75;
          const ly0 = gwy0 - 0.1, ly1 = gwy1 + 0.1;
          gfz.box('paint', a0, a1, ly0, ly1, 0, 0.04, c.trim, PAT.lattice, 'back');
        }
      } else {
        // Diagonal sticks from the window frame to the bargeboards (718 and 712).
        for (const s of [-1, 1]) rake(gfz, ...(s < 0 ? [gl + 0.95, yG + 0.12, gwa0 - 0.2, gwy1 - 0.1] : [gwa1 + 0.2, gwy1 - 0.1, gr - 0.95, yG + 0.12]), 0.05, 0.05, c.accent);
      }
    } else if (h.gable === 'panels') {
      for (const s of [-1, 1]) {
        const a0 = s < 0 ? gl + 0.7 : gwa1 + 0.25, a1 = s < 0 ? gwa0 - 0.25 : gr - 0.7;
        gfz.box('paint', a0, a1, yG + 0.2, gwy0 + 0.35, 0, 0.04, c.accent2, PAT.panel, 'back');
      }
    }
  }
  // Bargeboards: a broad board under each roof edge with an accent band, and a finial at the peak.
  const bb = 0.34;
  rake(gfz, gl - 0.05, yG - 0.08, gm, peak + 0.02, -bb, 0.2, c.trim, PAT.plain, 0);
  rake(gfz, gm, peak + 0.02, gr + 0.05, yG - 0.08, -bb, 0.2, c.trim, PAT.plain, 0);
  rake(gfz, gl + 0.18, yG + 0.08, gm, peak - 0.32, -0.08, 0.22, c.accent, PAT.plain, 0.18);
  rake(gfz, gm, peak - 0.32, gr - 0.18, yG + 0.08, -0.08, 0.22, c.accent, PAT.plain, 0.18);
  {
    const [x, , z] = gfz.pt(gm, 0, 0.12);
    m.paint.lathe(x, z, [[0.0, peak - 0.85], [0.07, peak - 0.7], [0.05, peak - 0.45], [0.09, peak - 0.2], [0.11, peak + 0.1], [0.06, peak + 0.35], [0.09, peak + 0.55], [0.03, peak + 0.85], [0.0, peak + 0.95]], c.trim, 8);
  }
  // A row of rosettes on 710's bargeboards.
  if (h.gable === 'lattice') {
    for (let i = 1; i < 9; i++) for (const s of [-1, 1]) {
      const t = i / 9, a = s < 0 ? gl + (gm - gl) * t : gr - (gr - gm) * t, y = yG + (peak - yG) * t - 0.2;
      gfz.box('paint', a - 0.05, a + 0.05, y - 0.05, y + 0.05, 0.2, 0.25, c.accent, PAT.plain, 'back');
    }
  }
  // Gable sides under the roof edge (seen at the front corners).
  for (const s of [-1, 1]) {
    const x = s < 0 ? gl : gr;
    m.paint.quadFacing([x, yE - 0.06, zW], [x, yE - 0.06, zG + 0.14], [x, yG, zG + 0.14], [x, yG, zW], c.trimShade, [s, 0, 0]);
  }
  return { meshers: m, peak, eave: yE };
}

/**
 * 722 Steiner, the Shannon-Kavanaugh house (1892) on the Grove corner: a raised two-storey house under a
 * hipped roof, set back behind a garden wall. A squared two-storey bay on the right of the Steiner front, an
 * enclosed glazed entry on the left (north) corner with a balustrade on its roof, diamond shingles on the
 * upper storey, a relief frieze under the eaves. Its north side faces Grove Street and is drawn as a front.
 */
export function cornerHouse(h, W, D, rand) {
  const m = meshers(), c = palette(h.paint);
  const set = -2.0; // the wall stands 2 m behind the sidewalk, over a front garden
  const yF1 = 1.75, yB = 5.55, yE = 9.25, foot = -0.9, ridge = yE + 5.1;
  const lit = () => rand() < 0.45, curtain = () => rand() < 0.75;
  // Walls: Steiner front (z = set), Grove side (x = 0), south party wall (x = W), back (z = -D).
  const fFront = new Face(m, 0, set, 1, 0, W);
  const fGrove = new Face(m, 0, -D, 0, 1, D + set); // faces -x (north) ... origin at the back, running toward the street
  const fBack = new Face(m, W, -D, -1, 0, W);
  // Squared bay on the right of the Steiner front, both storeys.
  const bx0 = W * 0.42, bx1 = W - 0.35, bz = set + 0.75;
  // Steiner front: basement band, main storey, upper storey.
  const frontHoles = [];
  for (const [y0, y1] of [[yF1 + 0.75, yB - 0.65], [yB + 0.6, yE - 0.75]]) frontHoles.push([1.7, 2.55, y0, y1]);
  fFront.wall(0, bx0, foot, yF1, [[0.25, 1.35, 0.2, yF1 + 0.02]], c.accent2, PAT.channel);
  fFront.wall(bx1, W, foot, yE, [], c.body, PAT.diamond);
  fFront.wall(0, bx0, yF1, yE, frontHoles, c.body, PAT.diamond);
  for (const [a0, a1, y0, y1] of frontHoles) windowUnit(fFront, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), hood: y0 < yB, casing: 0.1 });
  // The bay.
  const bay = new Face(m, bx0, bz, 1, 0, bx1 - bx0);
  const bl = bx1 - bx0, bayHoles = [];
  for (const [y0, y1] of [[yF1 + 0.7, yB - 0.6], [yB + 0.55, yE - 0.7]]) {
    const k = 4, ww = (bl - 0.5 - 0.18 * 3) / k;
    for (let j = 0; j < k; j++) bayHoles.push([0.25 + j * (ww + 0.18), 0.25 + j * (ww + 0.18) + ww, y0, y1]);
  }
  bay.wall(0, bl, foot, yE, bayHoles, c.body, PAT.diamond);
  bay.rect('paint', 0, bl, foot, yF1, 0.01, c.accent2, PAT.channel);
  for (const [a0, a1, y0, y1] of bayHoles) windowUnit(bay, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), casing: 0.08 });
  for (const [x, s] of [[bx0, -1], [bx1, 1]]) {
    m.paint.quadFacing([x, foot, set], [x, foot, bz], [x, yE, bz], [x, yE, set], c.body, [s, 0, 0], PAT.diamond);
  }
  cornice(bay, 0, bl, yB - 0.05, c, { frieze: 0.35, proj: 0.2, friezeCol: c.accent });
  cornice(bay, 0, bl, yE, c, { frieze: 0.55, proj: 0.5, friezeCol: c.body, friezePat: PAT.relief, dentilCol: c.trim });
  // Enclosed glazed entry on the north corner, with a balustrade on its roof.
  const ex0 = -0.05, ex1 = 1.45, ez = set + 1.15, ey1 = yB - 0.35;
  const entry = new Face(m, ex0, ez, 1, 0, ex1 - ex0);
  entry.wall(0, ex1 - ex0, yF1, ey1, [[0.18, 1.32, yF1 + 0.55, ey1 - 0.5]], c.trim, PAT.plain);
  windowUnit(entry, 0.18, 1.32, yF1 + 0.55, ey1 - 0.5, c, { lit: lit(), curtain: false, casing: 0.06, wide: true });
  const eside = new Face(m, ex0, set, 0, 1, ez - set);
  eside.wall(0, ez - set, yF1, ey1, [[0.2, ez - set - 0.15, yF1 + 0.5, yF1 + 2.6]], c.trim, PAT.plain);
  // The red door in the entry's north face.
  eside.rect('paint', 0.2, ez - set - 0.15, yF1, yF1 + 2.6, -0.05, c.door, PAT.panel);
  m.paint.box(ex0, ex1, yF1 - 0.3, yF1, set, ez, c.accent2, PAT.panel, 'back');
  cornice(entry, 0, ex1 - ex0, ey1, c, { frieze: 0.3, proj: 0.15, friezeCol: c.accent });
  balustrade(entry, 0.05, ex1 - ex0 - 0.05, ey1 + 0.33, 0.6, 0.0, c);
  m.paint.box(ex0, ex1, ey1 + 0.15, ey1 + 0.33, set, ez + 0.15, c.trim, PAT.plain, 'back');
  // Steps up to the entry from the Grove side of the garden.
  for (let i = 0; i < 8; i++) {
    const y = (i + 1) * yF1 / 8, xa = -1.6 + i * 0.27;
    m.paint.box(xa, xa + 0.3, foot, y, set + 0.2, set + 1.4, c.stone, PAT.stone, '');
  }
  // Grove side: windows on both storeys, diamond shingles, basement band.
  const groveHoles = [];
  for (const [y0, y1] of [[yF1 + 0.75, yB - 0.65], [yB + 0.6, yE - 0.75]]) for (const a of [3.2, 6.6, 10.0, 13.6]) groveHoles.push([a, a + 0.9, y0, y1]);
  // A squared two-storey bay in the middle of the Grove side.
  const gb0 = 7.6, gb1 = 10.4, gbD = 0.7;
  fGrove.wall(0, D + set, yF1, yE, groveHoles.filter(([a0]) => a0 < 7.4 || a0 > 10.4).concat([[gb0, gb1, yF1, yE - 0.01]]), c.body, PAT.diamond);
  {
    const gbay = new Face(m, -gbD, -D + gb0, 0, 1, gb1 - gb0), holes = [];
    for (const [y0, y1] of [[yF1 + 0.7, yB - 0.6], [yB + 0.55, yE - 0.7]]) holes.push([0.25, 1.25, y0, y1], [1.55, 2.55, y0, y1]);
    gbay.wall(0, gb1 - gb0, foot, yE, holes, c.body, PAT.diamond);
    gbay.rect('paint', 0, gb1 - gb0, foot, yF1, 0.01, c.accent2, PAT.channel);
    for (const [a0, a1, y0, y1] of holes) windowUnit(gbay, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), casing: 0.08, hood: y0 < yB });
    cornice(gbay, 0, gb1 - gb0, yB - 0.05, c, { frieze: 0.3, proj: 0.16, friezeCol: c.accent, dentils: false });
    for (const [z, s] of [[-D + gb0, -1], [-D + gb1, 1]]) m.paint.quadFacing([0, foot, z], [-gbD, foot, z], [-gbD, yE, z], [0, yE, z], c.body, [0, 0, s], PAT.diamond);
  }
  fGrove.rect('paint', 0, D + set, foot, yF1, 0, c.accent2, PAT.channel);
  for (const [a0, a1, y0, y1] of groveHoles.filter(([a]) => a < 7.4 || a > 10.4)) windowUnit(fGrove, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), hood: y0 < yB, casing: 0.1 });
  cornice(fGrove, 0, D + set, yE, c, { frieze: 0.55, proj: 0.5, friezeCol: c.body, friezePat: PAT.relief });
  cornice(fGrove, 0, D + set, yB - 0.05, c, { frieze: 0.3, proj: 0.16, friezeCol: c.accent, dentils: false });
  cornice(fFront, 0, bx0, yE, c, { frieze: 0.55, proj: 0.5, friezeCol: c.body, friezePat: PAT.relief });
  cornice(fFront, 0, bx0, yB - 0.05, c, { frieze: 0.3, proj: 0.16, friezeCol: c.accent, dentils: false });
  // Party wall and back.
  m.paint.quadFacing([W, foot, set], [W, foot, -D], [W, yE, -D], [W, yE, set], c.side, [1, 0, 0], PAT.siding);
  const backHoles = [[2.0, 2.9, yF1 + 0.7, yB - 0.6], [5.5, 6.4, yF1 + 0.7, yB - 0.6], [2.0, 2.9, yB + 0.6, yE - 0.7], [5.5, 6.4, yB + 0.6, yE - 0.7]];
  fBack.wall(0, W, foot, yE, backHoles, c.side, PAT.siding);
  for (const [a0, a1, y0, y1] of backHoles) windowUnit(fBack, a0, a1, y0, y1, c, { lit: lit(), curtain: curtain(), casing: 0.08 });
  // Hipped roof over the whole house, eaves 0.5 m out.
  const o = 0.5, x0 = -o, x1 = W + o, z0 = set + 0.75 + o, z1 = -D - o, y0 = yE + 0.33;
  const rx0 = W * 0.5 - 0.6, rx1 = W * 0.5 + 0.6, rz0 = set - 3.6, rz1 = -D + 4.2;
  const corners = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], tops = [[rx0, ridge, rz0], [rx1, ridge, rz0], [rx1, ridge, rz1], [rx0, ridge, rz1]];
  const faces = [[0, 1, [0, 0.5, 1]], [1, 2, [1, 0.5, 0]], [2, 3, [0, 0.5, -1]], [3, 0, [-1, 0.5, 0]]];
  for (const [i, j, dir] of faces) m.roof.quadFacing(corners[i], corners[j], tops[j], tops[i], c.roof, dir, PAT.shingle);
  m.roof.box(rx0, rx1, ridge - 0.02, ridge + 0.08, rz1, rz0, tone(c.roof, 0.8));
  for (const [i, j, dir] of faces) {
    const a = corners[i], b = corners[j];
    m.paint.quadFacing([a[0], a[1] - 0.2, a[2]], [b[0], b[1] - 0.2, b[2]], b, a, c.trim, dir.map((v, k) => (k === 1 ? 0 : v)));
    m.paint.quadFacing([a[0], a[1] - 0.2, a[2]], [b[0], b[1] - 0.2, b[2]], [b[0] * 0.98 + W * 0.01, b[1] - 0.2, b[2] * 0.98 - D * 0.01], [a[0] * 0.98 + W * 0.01, a[1] - 0.2, a[2] * 0.98 - D * 0.01], tone(c.trimShade, 0.7), [0, -1, 0]);
  }
  // Soffit under the eaves.
  m.paint.quadFacing([x0, y0 - 0.2, z0], [x1, y0 - 0.2, z0], [x1, y0 - 0.2, z1], [x0, y0 - 0.2, z1], tone(c.trimShade, 0.65), [0, -1, 0], PAT.boards);
  // A small front dormer and the finial on the hip.
  const dorm = new Face(m, W * 0.5 - 0.7, set - 1.2, 1, 0, 1.4);
  dorm.wall(0, 1.4, y0 + 0.4, y0 + 1.5, [[0.3, 1.1, y0 + 0.55, y0 + 1.3]], c.body, PAT.fishScale);
  windowUnit(dorm, 0.3, 1.1, y0 + 0.55, y0 + 1.3, c, { lit: lit(), curtain: true, casing: 0.06 });
  m.roof.quadFacing([W * 0.5 - 0.85, y0 + 1.45, set - 1.0], [W * 0.5, y0 + 2.2, set - 1.0], [W * 0.5, y0 + 2.2, set - 2.8], [W * 0.5 - 0.85, y0 + 1.45, set - 2.8], c.roof, [-1, 1, 0], PAT.shingle);
  m.roof.quadFacing([W * 0.5, y0 + 2.2, set - 1.0], [W * 0.5 + 0.85, y0 + 1.45, set - 1.0], [W * 0.5 + 0.85, y0 + 1.45, set - 2.8], [W * 0.5, y0 + 2.2, set - 2.8], c.roof, [1, 1, 0], PAT.shingle);
  m.paint.fan([[W * 0.5 - 0.7, y0 + 1.5, set - 1.19], [W * 0.5 + 0.7, y0 + 1.5, set - 1.19], [W * 0.5, y0 + 2.15, set - 1.19]], c.trim, PAT.fishScale);
  m.paint.lathe(W * 0.5, (rz0 + rz1) / 2, [[0.1, ridge], [0.08, ridge + 0.3], [0.04, ridge + 0.6], [0.0, ridge + 0.75]], c.trim, 6);
  // Chimney.
  m.paint.box(W - 1.3, W - 0.6, yE, ridge + 0.8, -D * 0.55, -D * 0.55 + 0.9, c.brick, PAT.brick);
  // Garden: a low dark wall along the sidewalk and planting behind it.
  m.paint.box(-0.2, W - 0.05, foot, 0.55, -0.25, 0.0, c.accent2, PAT.stone, 'back');
  m.paint.box(-0.2, W - 0.05, 0.55, 0.62, -0.3, 0.05, tone(c.accent2, 0.8), PAT.plain);
  m.metal.box(-0.2, W - 0.05, 0.62, 1.05, -0.14, -0.11, c.iron);
  m.paint.box(1.5, W - 0.1, -0.2, 0.42, set + 0.05, -0.25, rgb('#4e5d3a'), PAT.turf, 'back');
  return { meshers: m, peak: ridge, eave: yE };
}
