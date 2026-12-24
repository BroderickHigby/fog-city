// The houses on the other three sides of the square (Fulton, Scott, Hayes): the first row facing the park, in a
// lighter tier than Postcard Row. Three Victorian types of the Western Addition, each with its own proportions:
//  - Italianate (1870s-80s): flat roof behind a tall bracketed cornice and parapet, a slanted two-storey bay,
//    tall windows with pediment hoods, a porch between columns.
//  - Stick (1880s): square two-storey bay, vertical stick boards, a gable with a stick truss, brackets.
//  - Queen Anne (1890s): angled bay, front gable with fish-scale shingles, a recessed porch.
// Plus the Westerfeld house (1889) on the Fulton and Scott corner: three storeys, square bays, a bracketed
// cornice and the square belvedere tower with its mansard cap (photographs, SOURCES.md).
// Lots come from the city footprints they replace (neighbours.json). Each house is drawn near (about 1,500
// triangles) and as a far massing (about 60); chunks of houses switch at 150 m (THREE.LOD).
import * as T from 'three';
import data from './neighbours.json' with { type: 'json' };
import { Mesher, rgb, tone } from './mesher.js';
import { PAT, meshSteps } from './materials.js';
import { Face, rake, column } from './facade.js';
import { runSteps } from '../air-perf/steps.mjs';

const SCHEMES = [
  ['#7f8b78', '#ece5d2', '#4b3a2c', '#5e6a55'], ['#b3a07a', '#efe6cf', '#7b3a2a', '#8a7353'], ['#8e9aa1', '#eeeeea', '#2f4256', '#6f7f8a'],
  ['#a5826a', '#efe1c6', '#5c3326', '#7b5e4b'], ['#9a9a86', '#ece8da', '#6e3a2f', '#7a7a66'], ['#c8b896', '#f2ecdc', '#3f5a46', '#9b8a68'],
  ['#6d7d86', '#e9e6dc', '#9a6b2f', '#55626a'], ['#b9aa9a', '#f0e7d8', '#5a4a6a', '#8e7f71'], ['#8b6f5a', '#e8d9bd', '#2f3f2e', '#6c5444'],
  ['#a7b09a', '#f1efe4', '#6a2f2c', '#87907b'], ['#d2c3a3', '#fbf6ea', '#4e5f73', '#a99877'], ['#7c6a5c', '#e6d6b8', '#a8823c', '#5f5045'],
];
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const meshers = () => ({ paint: new Mesher(), roof: new Mesher(), glass: new Mesher(), metal: new Mesher() });
export const WESTERFELD = '201006.0012289';
const NEAR_M = 130; // measured from each chunk's middle: no house of a chunk is drawn in full beyond about 150 m

/** A plain window: recessed glass, a casing, a sill and a cap; light: lit at night. */
function lightWindow(f, a0, a1, y0, y1, c, lit, hood = 'cap') {
  f.rect('glass', a0, a1, y0, y1, -0.12, lit ? c.curtain : c.pane, PAT.plain, lit ? 1 : 0);
  for (const [b0, b1] of [[a0 - 0.1, a0], [a1, a1 + 0.1]]) f.box('paint', b0, b1, y0, y1 + 0.1, -0.12, 0.03, c.trim, PAT.plain, 'back bottom top');
  f.box('paint', a0, a1, y1, y1 + 0.1, -0.12, 0.03, c.trim, PAT.plain, 'back left right bottom');
  f.box('paint', a0 - 0.15, a1 + 0.15, y0 - 0.07, y0, -0.12, 0.08, c.trim, PAT.plain, 'back');
  f.box('paint', a0 - 0.02, a1 + 0.02, y0, y0 + 0.05, -0.12, -0.06, c.sash, PAT.plain, 'back');
  if (hood === 'pediment') {
    const m = (a0 + a1) / 2, h0 = y1 + 0.12, half = (a1 - a0) / 2 + 0.22;
    f.box('paint', a0 - 0.2, a1 + 0.2, h0, h0 + 0.1, 0, 0.12, c.trim, PAT.plain, 'back');
    f.m.paint.fan([f.pt(m - half, h0 + 0.1, 0.1), f.pt(m + half, h0 + 0.1, 0.1), f.pt(m, h0 + 0.55, 0.1)], c.accent2, PAT.plain);
  } else f.box('paint', a0 - 0.18, a1 + 0.18, y1 + 0.12, y1 + 0.26, 0, 0.12, c.accent, PAT.plain, 'back');
}

/** Wall with windows on a face, floor by floor: [y0, y1] pairs, windows at [a0, a1] pairs. */
function windowWall(f, len, yBase, yTop, floors, bays, c, rand, hood, pat = PAT.siding) {
  const holes = [];
  for (const [y0, y1] of floors) for (const [a0, a1] of bays) holes.push([a0, a1, y0, y1]);
  f.wall(0, len, yBase, yTop, holes, c.body, pat);
  for (const [a0, a1, y0, y1] of holes) lightWindow(f, a0, a1, y0, y1, c, rand() < 0.4, hood);
}

/** A cornice: frieze band, a few scroll brackets and a projecting corona with a cap. */
function lightCornice(f, a0, a1, y, c, deep = 0.45, brackets = 4) {
  f.box('paint', a0, a1, y - 0.5, y - 0.05, 0, 0.04, c.accent2, PAT.relief, 'back');
  f.box('paint', a0 - 0.1, a1 + 0.1, y, y + 0.16, 0, deep, c.trim, PAT.plain, 'back', tone(c.trim, 0.8));
  f.box('paint', a0 - 0.14, a1 + 0.14, y + 0.16, y + 0.24, 0, deep + 0.05, c.accent, PAT.plain, 'back');
  for (let i = 0; i < brackets; i++) {
    const a = a0 + 0.15 + (i / Math.max(1, brackets - 1)) * (a1 - a0 - 0.3);
    f.box('paint', a - 0.06, a + 0.06, y - 0.45, y, 0, deep * 0.8, c.trim, PAT.plain, 'back');
  }
}

/** One house in its frame: x along the street (left as seen from the park), y up, z toward the street. */
export function neighbourHouse(style, W, D, H, setback, scheme, rand) {
  const m = meshers();
  const c = {
    body: rgb(scheme[0]), trim: rgb(scheme[1]), accent: rgb(scheme[2]), accent2: rgb(scheme[3]), sash: rgb(scheme[1]),
    roof: rgb(style === 'italianate' ? '#4f4c48' : ['#5d5752', '#6e5446', '#4c4f55'][Math.floor(rand() * 3)]),
    pane: rgb('#3a434b'), curtain: rgb('#cfc7b8'), stone: rgb('#a29d94'), door: rgb(scheme[2]),
  };
  c.side = tone(c.body, 0.88, rgb('#9c968c'), 0.35);
  const zF = -setback, foot = -0.9;
  const gable = style !== 'italianate';
  const base = H >= 12 ? 2.4 : 1.2;                 // a garage storey, or a raised basement
  const storeys = Math.max(1, Math.min(3, Math.round((H - base - (gable ? 3.2 : 1.0)) / 3.5)));
  const sh = (H - base - (gable ? 3.2 : 1.0)) / storeys;
  const eave = base + storeys * sh;
  // Body: sides, back, roof.
  m.paint.quadFacing([0, foot, -D], [0, foot, zF], [0, eave, zF], [0, eave, -D], c.side, [-1, 0, 0], PAT.siding);
  m.paint.quadFacing([W, foot, zF], [W, foot, -D], [W, eave, -D], [W, eave, zF], c.side, [1, 0, 0], PAT.siding);
  m.paint.quadFacing([W, foot, -D], [0, foot, -D], [0, eave, -D], [W, eave, -D], c.side, [0, 0, -1], PAT.siding);
  // Front: base storey (garage or basement), then the upper storeys with a bay.
  const front = new Face(m, 0, zF, 1, 0, W);
  const porchW = Math.min(2.6, W * 0.32), bayL = porchW + 0.25, bayR = W - 0.25;
  const bayType = style === 'italianate' ? 'angled' : style === 'stick' ? 'square' : 'angled';
  const bd = 0.7;
  if (base > 2) {
    front.wall(porchW, W, foot, base, [[bayL + 0.3, bayR - 0.3, 0.05, 2.15]], c.body, PAT.channel);
    front.rect('paint', bayL + 0.3, bayR - 0.3, 0.05, 2.15, -0.14, c.trim, PAT.panel);
  } else front.wall(porchW, W, foot, base, [], c.accent2, PAT.channel);
  // Porch: stair, two columns, the door in a recess, a cornice over it.
  const pf = new Face(m, 0, zF, 1, 0, porchW);
  const n = Math.max(4, Math.round(base / 0.19)), rise = base / n;
  for (let i = 0; i < n; i++) m.paint.box(0.3, porchW - 0.3, foot, (i + 1) * rise, zF + 0.2 + (n - 1 - i) * 0.25, zF + 0.45 + (n - 1 - i) * 0.25, c.stone, PAT.stone, 'back');
  pf.rect('paint', 0.15, porchW - 0.15, base, base + sh - 0.5, -1.4, tone(c.body, 0.55), PAT.siding);
  pf.rect('paint', porchW / 2 - 0.5, porchW / 2 + 0.5, base, base + 2.4, -1.38, c.door, PAT.panel);
  pf.rect('glass', porchW / 2 - 0.5, porchW / 2 + 0.5, base + 2.45, base + 2.85, -1.37, rgb('#7a4a2c'), PAT.plain, 1);
  m.paint.quadFacing([0.15, base, zF - 1.4], [0.15, base, zF], [0.15, base + sh - 0.5, zF], [0.15, base + sh - 0.5, zF - 1.4], tone(c.body, 0.6), [1, 0, 0], PAT.siding);
  m.paint.quadFacing([porchW - 0.15, base, zF], [porchW - 0.15, base, zF - 1.4], [porchW - 0.15, base + sh - 0.5, zF - 1.4], [porchW - 0.15, base + sh - 0.5, zF], tone(c.body, 0.6), [-1, 0, 0], PAT.siding);
  m.paint.box(0.1, porchW - 0.1, base - 0.15, base, zF - 1.4, zF + 0.1, c.stone, PAT.stone, '');
  for (const a of [0.28, porchW - 0.28]) column(pf, a, base, base + sh - 0.55, 0.06, 0.08, c.trim, c.accent);
  lightCornice(pf, 0, porchW, base + sh - 0.05, c, 0.3, 2);
  // Upper storeys above the porch: one window each.
  const floors = Array.from({ length: storeys }, (_, i) => [base + i * sh + 0.75, base + (i + 1) * sh - 0.55]);
  const upper = new Face(m, 0, zF, 1, 0, porchW);
  windowWall(upper, porchW, base + sh, eave, floors.slice(1), [[porchW / 2 - 0.42, porchW / 2 + 0.42]], c, rand, style === 'italianate' ? 'pediment' : 'cap');
  if (storeys === 1) upper.rect('paint', 0, porchW, base + sh, eave, 0, c.body, PAT.siding);
  // The bay, all storeys above the base.
  const bw = bayR - bayL, plan = bayType === 'square'
    ? [[bayL, zF, bayL, zF + bd], [bayL, zF + bd, bayR, zF + bd], [bayR, zF + bd, bayR, zF]]
    : [[bayL, zF, bayL + bd, zF + bd], [bayL + bd, zF + bd, bayR - bd, zF + bd], [bayR - bd, zF + bd, bayR, zF]];
  for (const [i, [x0, z0, x1, z1]] of plan.entries()) {
    const len = Math.hypot(x1 - x0, z1 - z0), f = new Face(m, x0, z0, (x1 - x0) / len, (z1 - z0) / len, len);
    const bays = i === 1 ? (bayType === 'square' && bw > 3.2 ? [[0.3, len / 2 - 0.15], [len / 2 + 0.15, len - 0.3]] : [[0.3, len - 0.3]]) : (bayType === 'square' ? [] : [[0.18, len - 0.18]]);
    windowWall(f, len, base, eave, floors, bays, c, rand, style === 'italianate' && i === 1 ? 'pediment' : 'cap', style === 'stick' ? PAT.boards : PAT.siding);
    if (style === 'stick') for (const a of [0.05, len - 0.13]) f.box('paint', a, a + 0.08, base, eave, 0, 0.04, c.trim, PAT.plain, 'back');
    for (let s = 1; s < storeys; s++) f.box('paint', 0, len, base + s * sh - 0.12, base + s * sh + 0.1, 0, 0.1, c.accent2, PAT.panel, 'back');
    if (!gable) lightCornice(f, 0, len, eave - 0.1, c, 0.5, i === 1 ? 3 : 1);
  }
  front.rect('paint', porchW, bayL, base, eave, 0, c.body, PAT.siding);
  front.rect('paint', bayR, W, base, eave, 0, c.body, PAT.siding);
  if (!gable) {
    // Italianate: a tall bracketed cornice across the whole front and a parapet hiding the flat roof.
    lightCornice(new Face(m, 0, zF + bd, 1, 0, W), 0, W, eave + 0.3, c, 0.55, 6);
    m.paint.box(-0.05, W + 0.05, eave, eave + 0.95, zF + bd - 0.02, zF + bd + 0.02, c.body, PAT.siding, 'back');
    m.paint.box(0, W, eave, eave + 0.95, zF, zF + bd, c.body, PAT.siding, 'front back');
    m.roof.quadFacing([0, eave + 0.3, -D], [0, eave + 0.3, zF + bd], [W, eave + 0.3, zF + bd], [W, eave + 0.3, -D], tone(c.roof, 0.9), [0, 1, 0], PAT.gravel);
    return { meshers: m, eave, peak: eave + 1.2, base };
  }
  // Gabled types: the front gable over the bay line, roof slopes back two thirds of the depth, a flat rear roof.
  const yG = eave + 0.25, half = W / 2 + 0.25, pitch = style === 'stick' ? 0.95 : 1.15, peak = yG + half * pitch, zG = zF + bd + 0.15;
  m.paint.box(-0.25, W + 0.25, eave, yG, zF - 0.05, zG + 0.1, c.trim, PAT.plain, 'back', tone(c.trim, 0.75));
  const gf = new Face(m, 0, zG, 1, 0, W);
  m.paint.tri(gf.pt(-0.25, yG, 0), gf.pt(W + 0.25, yG, 0), gf.pt(W / 2, peak, 0), c.body, style === 'stick' ? PAT.boards : PAT.fishScale);
  lightWindow(gf, W / 2 - 0.45, W / 2 + 0.45, yG + 0.5, yG + 1.45, c, rand() < 0.3);
  if (style === 'stick') {
    // The stick truss: a king post and two struts in the peak.
    gf.box('paint', W / 2 - 0.05, W / 2 + 0.05, yG + 1.6, peak - 0.1, 0, 0.06, c.trim);
    rake(gf, W / 2 - 1.2, yG + 1.65, W / 2, peak - 0.25, 0.08, 0.06, c.trim);
    rake(gf, W / 2, peak - 0.25, W / 2 + 1.2, yG + 1.65, 0.08, 0.06, c.trim);
  }
  rake(gf, -0.35, yG - 0.05, W / 2, peak + 0.05, -0.3, 0.16, c.trim);
  rake(gf, W / 2, peak + 0.05, W + 0.35, yG - 0.05, -0.3, 0.16, c.trim);
  const zR = -D * 0.6;
  m.roof.quadFacing([-0.3, yG - 0.05, zG + 0.35], [-0.3, yG - 0.05, zR], [W / 2, peak + 0.1, zR], [W / 2, peak + 0.1, zG + 0.35], c.roof, [-1, 1, 0], PAT.shingle);
  m.roof.quadFacing([W / 2, peak + 0.1, zG + 0.35], [W / 2, peak + 0.1, zR], [W + 0.3, yG - 0.05, zR], [W + 0.3, yG - 0.05, zG + 0.35], c.roof, [1, 1, 0], PAT.shingle);
  m.paint.fan([[W + 0.3, yG - 0.05, zR], [-0.3, yG - 0.05, zR], [W / 2, peak, zR]], c.side, PAT.siding);
  m.roof.quadFacing([0, eave, -D], [0, eave, zR], [W, eave, zR], [W, eave, -D], tone(c.roof, 0.85), [0, 1, 0], PAT.gravel);
  m.paint.quadFacing([-0.3, eave, zR], [W + 0.3, eave, zR], [W + 0.3, yG - 0.05, zR], [-0.3, yG - 0.05, zR], c.side, [0, 0, -1]);
  return { meshers: m, eave, peak, base };
}

/** The Westerfeld house (1889): three storeys over a raised basement, square bays, the belvedere tower. */
export function westerfeld(W, D, setback, rand) {
  const m = meshers();
  const c = { body: rgb('#6c6b48'), trim: rgb('#a8844a'), accent: rgb('#4a3424'), accent2: rgb('#5a4a30'), sash: rgb('#e6dcc0'), roof: rgb('#4c4a46'),
    pane: rgb('#3a434b'), curtain: rgb('#cfc7b8'), stone: rgb('#a29d94'), door: rgb('#3e2a1c') };
  c.side = tone(c.body, 0.92);
  const zF = -setback, foot = -0.9, base = 1.6, sh = 4.0, eave = base + 3 * sh;
  const floors = [0, 1, 2].map((i) => [base + i * sh + 0.8, base + (i + 1) * sh - 0.6]);
  for (const [x, dir] of [[0, -1], [W, 1]]) {
    const f = dir < 0 ? new Face(m, 0, -D, 0, 1, D + zF) : new Face(m, W, zF, 0, -1, D + zF);
    windowWall(f, D + zF, foot, eave, floors, [[3, 3.9], [7.5, 8.4], [12, 12.9], [16.5, 17.4]], c, rand, 'pediment', PAT.siding);
    lightCornice(f, 0, D + zF, eave, c, 0.7, 8);
    void x;
  }
  m.paint.quadFacing([W, foot, -D], [0, foot, -D], [0, eave, -D], [W, eave, -D], c.side, [0, 0, -1], PAT.siding);
  // Front: the entrance porch on the left, a square three-storey bay on the right, windows between.
  const front = new Face(m, 0, zF, 1, 0, W), bay0 = W * 0.55, bayD = 0.9;
  windowWall(front, bay0, base, eave, floors, [[2.6, 3.5], [4.4, 5.3]], c, rand, 'pediment');
  front.rect('paint', 0, bay0, foot, base, 0, c.accent2, PAT.channel);
  front.rect('paint', 0.5, 2.1, base, base + 2.9, -0.1, c.door, PAT.panel);
  const porch = new Face(m, 0.2, zF + 1.6, 1, 0, 2.2);
  for (const a of [0.15, 2.05]) column(porch, a, base, base + 3.3, 0, 0.13, c.trim, c.accent);
  porch.box('paint', -0.1, 2.3, base + 3.3, base + 3.8, -1.6, 0.1, c.trim, PAT.relief, '');
  for (let i = 0; i < 8; i++) m.paint.box(0.3, 2.3, foot, (i + 1) * base / 8, zF + 1.6 + (7 - i) * 0.3, zF + 1.9 + (7 - i) * 0.3, c.stone, PAT.stone, 'back');
  const bf = new Face(m, bay0, zF + bayD, 1, 0, W - bay0 - 0.2);
  windowWall(bf, W - bay0 - 0.2, foot, eave, floors, [[0.35, 1.45], [1.9, 3.0], [3.45, 4.55]].filter(([, b]) => b < W - bay0 - 0.4), c, rand, 'cap');
  for (const [x, s] of [[bay0, -1], [W - 0.2, 1]]) m.paint.quadFacing([x, foot, zF], [x, foot, zF + bayD], [x, eave, zF + bayD], [x, eave, zF], c.body, [s, 0, 0], PAT.siding);
  lightCornice(new Face(m, 0, zF, 1, 0, bay0), 0, bay0, eave, c, 0.75, 5);
  lightCornice(bf, 0, W - bay0 - 0.2, eave, c, 0.75, 4);
  m.roof.quadFacing([0, eave + 0.3, -D], [0, eave + 0.3, zF + bayD], [W, eave + 0.3, zF + bayD], [W, eave + 0.3, -D], c.roof, [0, 1, 0], PAT.gravel);
  // Low mansard caps at the front corners.
  for (const x0 of [0, W - 3.2]) {
    m.roof.quadFacing([x0, eave + 0.3, zF + 0.4], [x0 + 3.2, eave + 0.3, zF + 0.4], [x0 + 2.8, eave + 1.6, zF - 0.4], [x0 + 0.4, eave + 1.6, zF - 0.4], c.roof, [0, 0.6, 1], PAT.shingle);
  }
  // The belvedere: a square tower with windows on every side, a bracketed cornice, a mansard cap and finial.
  const tx = W / 2 - 2.3, tz = zF - 5.5, tw = 4.6, t0 = eave + 0.3, t1 = t0 + 4.2;
  const sidesT = [[tx, tz + tw, tx + tw, tz + tw, [0, 0, 1]], [tx + tw, tz + tw, tx + tw, tz, [1, 0, 0]], [tx + tw, tz, tx, tz, [0, 0, -1]], [tx, tz, tx, tz + tw, [-1, 0, 0]]];
  for (const [x0, z0, x1, z1] of sidesT) {
    const len = Math.hypot(x1 - x0, z1 - z0), f = new Face(m, x0, z0, (x1 - x0) / len, (z1 - z0) / len, len);
    windowWall(f, len, t0, t1, [[t0 + 1.0, t1 - 0.8]], [[0.7, 2.0], [2.6, 3.9]], c, rand, 'cap');
    lightCornice(f, 0, len, t1, c, 0.55, 4);
  }
  const top = t1 + 0.24;
  const R = [[tx - 0.5, tz + tw + 0.5], [tx + tw + 0.5, tz + tw + 0.5], [tx + tw + 0.5, tz - 0.5], [tx - 0.5, tz - 0.5]];
  const C2 = [[tx + 0.6, tz + tw - 0.6], [tx + tw - 0.6, tz + tw - 0.6], [tx + tw - 0.6, tz + 0.6], [tx + 0.6, tz + 0.6]];
  for (let i = 0; i < 4; i++) {
    const a = R[i], b = R[(i + 1) % 4], p = C2[(i + 1) % 4], q = C2[i], mid = [(a[0] + b[0]) / 2 - (tx + tw / 2), 0.7, (a[1] + b[1]) / 2 - (tz + tw / 2)];
    m.roof.quadFacing([a[0], top, a[1]], [b[0], top, b[1]], [p[0], top + 2.4, p[1]], [q[0], top + 2.4, q[1]], tone(c.roof, 0.9), mid, PAT.shingle);
  }
  m.roof.quadFacing([C2[0][0], top + 2.4, C2[0][1]], [C2[1][0], top + 2.4, C2[1][1]], [C2[2][0], top + 2.4, C2[2][1]], [C2[3][0], top + 2.4, C2[3][1]], c.roof, [0, 1, 0]);
  m.metal.lathe(tx + tw / 2, tz + tw / 2, [[0.12, top + 2.4], [0.06, top + 3.2], [0.0, top + 3.6]], c.trim, 6);
  return { meshers: m, eave, peak: top + 3.6, base };
}

/** The far massing of a house: a box with a roof and dark window bands, about 60 triangles. */
function farHouse(built, W, D, setback, scheme, style) {
  const m = new Mesher(), g = new Mesher(), body = rgb(scheme[0]), trim = rgb(scheme[1]), roof = rgb(style === 'italianate' ? '#4f4c48' : '#5d5752');
  const zF = -setback + 0.5, top = built.eave;
  m.box(0, W, -0.9, top + (style === 'italianate' ? 1.2 : 0), -D, zF, body, PAT.plain, 'bottom', roof);
  if (style !== 'italianate' && style !== 'westerfeld') {
    m.tri([-0.25, top, zF + 0.3], [W + 0.25, top, zF + 0.3], [W / 2, built.peak, zF + 0.3], body);
    m.quadFacing([-0.3, top, -D * 0.6], [-0.3, top, zF + 0.5], [W / 2, built.peak, zF + 0.5], [W / 2, built.peak, -D * 0.6], roof, [-1, 1, 0]);
    m.quadFacing([W / 2, built.peak, -D * 0.6], [W / 2, built.peak, zF + 0.5], [W + 0.3, top, zF + 0.5], [W + 0.3, top, -D * 0.6], roof, [1, 1, 0]);
  }
  m.quad([0, top - 0.5, zF + 0.02], [W, top - 0.5, zF + 0.02], [W, top, zF + 0.02], [0, top, zF + 0.02], trim);
  const floors = style === 'westerfeld' ? 3 : Math.round((top - built.base) / 3.5);
  for (let i = 0; i < floors; i++) {
    const y0 = built.base + i * ((top - built.base) / floors) + 0.8, y1 = y0 + 2.0;
    for (const a of [W * 0.18, W * 0.5, W * 0.72]) g.quad([a, y0, zF + 0.03], [a + 0.9, y0, zF + 0.03], [a + 0.9, y1, zF + 0.03], [a, y1, zF + 0.03], rgb('#3a434b'), 0, (i + a) % 3 < 1 ? 1 : 0);
  }
  return { paint: m, glass: g };
}

/** Frame of a lot on a side: origin at the lot's left front corner (seen from the park) on the back of the walk. */
function sideFrame(side, s0, s1) {
  const { a, b } = data.sides[side], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const park = [-3610, 2125];
  let n = [-u[1], u[0]]; if ((park[0] - a[0]) * n[0] + (park[1] - a[1]) * n[1] > 0) n = [-n[0], -n[1]];
  const toward = [-n[0], -n[1]], along = [toward[1], -toward[0]]; // along x up = toward
  const leftS = along[0] * u[0] + along[1] * u[1] > 0 ? s0 : s1;
  const p = [a[0] + u[0] * leftS + n[0] * 8.5, a[1] + u[1] * leftS + n[1] * 8.5];
  return { x: p[0], z: p[1], along, toward, width: s1 - s0 };
}

/** All far-side houses, in chunks of about six with a near and a far tier each. */
export function* neighboursSteps(materials, ground, { shadows = true } = {}) {
  const group = new T.Group(); group.name = 'Alamo Square, Fulton, Scott and Hayes houses';
  const chunks = new Map();
  let nearTriangles = 0, farTriangles = 0;
  // First the lots and their chunk (about 55 m of street each), then each chunk is built round its middle, so
  // the LOD measures the camera's distance from the middle of its houses.
  const lots = data.houses.map(([id, side, s0, s1, d0, d1, h]) => {
    const key = side + Math.floor(s0 / 55), f = sideFrame(side, s0 + 0.05, s1 - 0.05);
    if (!chunks.has(key)) chunks.set(key, { near: meshers(), far: { paint: new Mesher(), glass: new Mesher() }, xs: 0, zs: 0, n: 0 });
    const ch = chunks.get(key); ch.xs += f.x; ch.zs += f.z; ch.n++;
    return { id, side, s0, s1, d0, d1, h, key, f };
  });
  for (const ch of chunks.values()) { const x = ch.xs / ch.n, z = ch.zs / ch.n; ch.origin = [x, ground(x, z), z]; }
  for (const { id, d0, d1, h, key, f } of lots) {
    yield;
    const ch = chunks.get(key);
    const W = f.width, D = Math.max(10, d1 - 8.5), setback = Math.max(0, d0 - 8.5);
    const rand = (() => { let s = Math.floor(hash(id) * 4294967296) >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); })();
    const style = id === WESTERFELD ? 'westerfeld' : (['italianate', 'stick', 'queen'])[Math.floor(hash(id + 's') * 3)];
    const scheme = SCHEMES[Math.floor(hash(id + 'c') * SCHEMES.length)];
    const built = style === 'westerfeld' ? westerfeld(W, D, setback, rand) : neighbourHouse(style, W, D, h, setback, scheme, rand);
    const datum = ground(f.x + f.along[0] * W / 2 + f.toward[0] * 1.5, f.z + f.along[1] * W / 2 + f.toward[1] * 1.5);
    const o = ch.origin;
    const place = ([x, y, z]) => [f.x + f.along[0] * x + f.toward[0] * z - o[0], datum + y - o[1], f.z + f.along[1] * x + f.toward[1] * z - o[2]];
    for (const k of Object.keys(ch.near)) ch.near[k].append(built.meshers[k], place);
    const far = farHouse(built, W, D, setback, style === 'westerfeld' ? ['#6c6b48', '#a8844a'] : scheme, style);
    ch.far.paint.append(far.paint, place); ch.far.glass.append(far.glass, place);
  }
  const lods = [];
  for (const [key, ch] of chunks) {
    const nearG = new T.Group(), farG = new T.Group();
    nearTriangles += yield* meshSteps(nearG, ch.near, materials, 'Alamo Square neighbours ' + key, { shadows });
    farTriangles += yield* meshSteps(farG, ch.far, materials, 'Alamo Square neighbours far ' + key, { shadows: false });
    const lod = new T.LOD(); lod.name = 'Alamo Square neighbours ' + key;
    lod.position.set(ch.origin[0], ch.origin[1], ch.origin[2]);
    lod.addLevel(nearG, 0); lod.addLevel(farG, NEAR_M);
    group.add(lod); lods.push(lod);
  }
  return { group, ids: data.houses.map((r) => r[0]), info: () => ({ houses: data.houses.length, chunks: chunks.size, nearTriangles, farTriangles }) };
}
/** createNeighbours, all its steps at once. */
export function createNeighbours(...args) { return runSteps(neighboursSteps(...args)); }
