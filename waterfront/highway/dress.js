// What stands along the highway: signs over the lanes, lamp posts, lane reflectors, the toll plaza's roof and
// the light of the lamps on the road at night. Everything goes into the blocks of view.js, so it adds one draw call
// for the signs and none for the rest.
import * as T from 'three';
import { rgb } from '../marina-landmarks/geometry.js';
import { DECK, TUNNEL, highwayLines } from './index.mjs';
import { laneLines, sections } from './sections.mjs';

const STEEL = rgb('#9aa09f'), DARK = rgb('#5c625f'), GLOW = rgb('#fff3d6'), REFLECT = { white: rgb('#f4f4ec'), yellow: rgb('#f0b52e') };
const ROOF = [rgb('#c7bfae'), rgb('#a5493a')], POOL = [.21, .165, .1];

/**
 * Signs over the lanes: line, station (5 m each), and panels from left to right.
 * route: 'us' or 'state' shield with its number; `to`: arrow ('up', 'right'); `only`: the yellow exit band.
 */
export const SIGNS = [
  { line: 'south', at: 66, panels: [{ route: ['us', 101], dir: 'SOUTH', rows: ['Lombard St'], to: 'up' }, { route: ['state', 1], dir: 'SOUTH', rows: ['19th Ave'], to: 'right' }] },
  { line: 'south', at: 104, panels: [{ route: ['us', 101], dir: 'SOUTH', rows: ['Lombard St'], to: 'up' }, { route: ['state', 1], dir: 'SOUTH', rows: ['19th Ave'], to: 'right', only: true }] },
  { line: 'south', at: 330, panels: [{ route: ['us', 101], dir: 'SOUTH', rows: ['Lombard St'], to: 'up' }, { rows: ['Girard Rd', 'Marina Blvd'], to: 'right', only: true }] },
  { line: 'north', at: 24, panels: [{ route: ['us', 101], dir: 'NORTH', rows: ['Golden Gate Br'], to: 'up' }, { rows: ['Marina Blvd'], to: 'right' }] },
  { line: 'north', at: 350, panels: [{ route: ['us', 101], dir: 'NORTH', rows: ['Golden Gate Br'], to: 'up' }, { route: ['state', 1], dir: 'SOUTH', rows: ['19th Ave'], to: 'right' }] },
  { line: 'north', at: 490, panels: [{ route: ['us', 101], dir: 'NORTH', rows: ['Golden Gate Br'], to: 'up' }, { rows: ['Last SF Exit'], to: 'right' }] },
  { line: 'one-north', at: 290, panels: [{ route: ['us', 101], dir: 'NORTH', rows: ['Golden Gate Br'], to: 'left' }, { route: ['us', 101], dir: 'SOUTH', rows: ['Lombard St'], to: 'up' }] },
];
const CELL_W = 512, CELL_H = 256, COLUMNS = 2;

function drawPanel(g, x, y, p) {
  const box = (r, fill, inset) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x + inset, y + inset, CELL_W - inset * 2, CELL_H - inset * 2, r); g.fill(); };
  box(26, '#f2f4ef', 4); box(20, '#0b6b45', 11);
  const low = p.only ? 62 : 0;
  if (p.only) { g.fillStyle = '#f2c230'; g.fillRect(x + 22, y + CELL_H - 76, CELL_W - 44, 54); g.fillStyle = '#161616'; g.font = '700 42px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EXIT  ONLY', x + CELL_W / 2, y + CELL_H - 48); }
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#f7f8f3';
  const right = p.to ? 106 : 24, room = CELL_W - 48 - right;
  let top = y + 26;
  if (p.route) {
    const [kind, n] = p.route, cx = x + 78, cy = top + 40;
    g.fillStyle = kind === 'us' ? '#ffffff' : '#f7f8f3'; g.beginPath();
    if (kind === 'us') { g.moveTo(cx - 44, cy - 30); g.quadraticCurveTo(cx - 20, cy - 24, cx, cy - 38); g.quadraticCurveTo(cx + 20, cy - 24, cx + 44, cy - 30); g.quadraticCurveTo(cx + 54, cy + 14, cx, cy + 42); g.quadraticCurveTo(cx - 54, cy + 14, cx - 44, cy - 30); }
    else { g.moveTo(cx, cy - 40); g.quadraticCurveTo(cx + 46, cy, cx + 34, cy + 38); g.lineTo(cx - 34, cy + 38); g.quadraticCurveTo(cx - 46, cy, cx, cy - 40); }
    g.fill(); g.fillStyle = '#12201a'; g.textAlign = 'center'; g.font = `700 ${n > 99 ? 40 : 50}px Arial, sans-serif`; g.fillText(String(n), cx, cy + 4);
    g.textAlign = 'left'; g.fillStyle = '#f7f8f3'; g.font = '700 44px Arial, sans-serif'; g.fillText(p.dir, x + 142, cy + 2);
    top += 84;
  }
  const space = y + CELL_H - 22 - low - top, step = space / p.rows.length;
  p.rows.forEach((row, i) => { let size = Math.min(66, step * .86); g.font = `700 ${size}px Arial, sans-serif`; const w = g.measureText(row).width; if (w > room) g.font = `700 ${size * room / w}px Arial, sans-serif`; g.fillText(row, x + 32, top + step * (i + .5)); });
  if (p.to) { // the arrow
    g.save(); g.translate(x + CELL_W - 66, y + (CELL_H - low) / 2 + 4); g.rotate({ up: 0, right: Math.PI / 4, left: -Math.PI / 4 }[p.to]);
    g.fillRect(-9, -26, 18, 78); g.beginPath(); g.moveTo(0, -60); g.lineTo(36, -14); g.lineTo(-36, -14); g.fill(); g.restore();
  }
}
/** One texture for all the panels, and where each one lies in it. */
function signSheet() {
  const all = SIGNS.flatMap(s => s.panels), rows = Math.ceil(all.length / COLUMNS), cell = i => [i % COLUMNS / COLUMNS, 1 - (Math.floor(i / COLUMNS) + 1) / rows, 1 / COLUMNS, 1 / rows];
  if (typeof document === 'undefined') return { map: null, cell }; // (tests in Node have no canvas)
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLUMNS; canvas.height = CELL_H * rows;
  const g = canvas.getContext('2d');
  all.forEach((p, i) => drawPanel(g, i % COLUMNS * CELL_W, Math.floor(i / COLUMNS) * CELL_H, p));
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  return { map, cell };
}

const at = (c, off, up, along = 0) => { const p = c.p(off, up); return [p[0] + c.dx * along, p[1], p[2] + c.dz * along]; };
/** A square bar between two points. */
function bar(k, a, b, r, color, caps = false) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), u = d.map(v => v / l), s = Math.abs(u[1]) > .9 ? [1, 0, 0] : [-u[2] / Math.hypot(u[0], u[2]), 0, u[0] / Math.hypot(u[0], u[2])];
  const t = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]];
  k.extrude([[-r, -r], [r, -r], [r, r], [-r, r]], (p, q, e) => [0, 1, 2].map(i => a[i] + d[i] * e + s[i] * p + t[i] * q), color, { caps });
}

function gantry(k, c, faces, panels, cell, first) {
  const left = -c.left - .75, right = c.right + .75, low = 6.4, W = 5.2, H = 2.6;
  for (const o of [left, right]) bar(k.stone, at(c, o, -.6), at(c, o, low + 1.9), .17, STEEL);
  for (const [y, along] of [[low + 1.7, 0], [low + .5, 0], [low + 1.7, .9], [low + .5, .9]]) bar(k.stone, at(c, left, y, along), at(c, right, y, along), .075, STEEL);
  for (let i = 0, n = 10; i < n; i++) { const o = left + (right - left) * i / n, q = left + (right - left) * (i + 1) / n; bar(k.stone, at(c, o, low + (i % 2 ? 1.7 : .5), 0), at(c, q, low + (i % 2 ? .5 : 1.7), 0), .04, STEEL); }
  const gap = .5, total = panels.length * W + (panels.length - 1) * gap, start = Math.max(left + .3, Math.min(0 - total / 2 + 1.2, right - .3 - total));
  panels.forEach((p, i) => {
    const o0 = start + i * (W + gap), o1 = o0 + W, y0 = low - .35, y1 = y0 + H, [u, v, du, dv] = cell(first + i), n = faces.p.length / 3;
    faces.p.push(...at(c, o0, y0, -.18), ...at(c, o1, y0, -.18), ...at(c, o1, y1, -.18), ...at(c, o0, y1, -.18));
    faces.uv.push(u, v, u + du, v, u + du, v + dv, u, v + dv); faces.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    k.stone.quadFacing(at(c, o0, y0, -.12), at(c, o1, y0, -.12), at(c, o1, y1, -.12), at(c, o0, y1, -.12), DARK, [c.dx, 0, c.dz]);
  });
}
function lampPost(k, c, side) {
  const o = side * ((side < 0 ? c.left : c.right) + .62), top = 9.6, reach = side * -2.6;
  bar(k.stone, at(c, o, c.kind === DECK ? -.5 : -1), at(c, o, top), .085, STEEL);
  bar(k.stone, at(c, o, top - .05), at(c, o + reach, top + .35), .05, STEEL);
  const h = o + reach;
  k.stone.quadFacing(at(c, h - .34, top + .46, -.17), at(c, h + .34, top + .46, -.17), at(c, h + .34, top + .46, .17), at(c, h - .34, top + .46, .17), STEEL, [0, 1, 0]);
  for (const s of [-1, 1]) k.stone.quadFacing(at(c, h - .34, top + .3, .17 * s), at(c, h + .34, top + .3, .17 * s), at(c, h + .34, top + .46, .17 * s), at(c, h - .34, top + .46, .17 * s), STEEL, [c.dx * s, 0, c.dz * s]);
  k.heads.quadFacing(at(c, h - .32, top + .3, -.16), at(c, h + .32, top + .3, -.16), at(c, h + .32, top + .3, .16), at(c, h - .32, top + .3, .16), GLOW, [0, -1, 0]);
}

/** Raised reflectors between the lane dashes and along the yellow line. */
function reflectors(k, cs, i) {
  const c = cs[i];
  for (const [off, color, dashed] of laneLines(c)) {
    if (color === 'white' && !dashed || off < -c.drawLeft || off > c.drawRight) continue;
    const o = off + (dashed ? 0 : .14), w = .055, h = .022, d = .05, along = dashed ? 1.2 : 0;
    k.heads.quadFacing(at(c, o - w, .02, along - d), at(c, o + w, .02, along - d), at(c, o + w * .8, .02 + h, along), at(c, o - w * .8, .02 + h, along), REFLECT[color], [-c.dx, 0, -c.dz]);
  }
}
/** The roof over the lanes of the toll plaza, on posts beside the road. */
function tollRoof(k, c) {
  const l = -c.left - .8, r = c.right + .8, y = 6.2, deep = 5;
  for (const o of [l, r]) for (const a of [-deep * .7, deep * .7]) bar(k.stone, at(c, o, -.5, a), at(c, o, y, a), .26, ROOF[0]);
  k.stone.extrude([[-deep, 0], [deep, 0], [deep, .75], [deep * .8, 1.05], [-deep * .8, 1.05], [-deep, .75]], (p, q, t) => at(c, l - .6 + (r - l + 1.2) * t, y + q, p), ROOF[0]);
  for (const s of [-1, 1]) k.stone.quadFacing(at(c, l - .6, y + .18, (deep + .02) * s), at(c, r + .6, y + .18, (deep + .02) * s), at(c, r + .6, y + .5, (deep + .02) * s), at(c, l - .6, y + .5, (deep + .02) * s), ROOF[1], [c.dx * s, 0, c.dz * s]);
  for (let i = 0; i < c.lanes; i++) { const o = -c.left + (i + .5) * (c.left + c.right) / c.lanes; k.heads.quadFacing(at(c, o - .6, y - .02, -.5), at(c, o + .6, y - .02, -.5), at(c, o + .6, y - .02, .5), at(c, o - .6, y - .02, .5), GLOW, [0, -1, 0]); }
}
const TOLL = [['south', 20], ['north', 548]];
/** The light of a lamp on the road at night: a soft oval that follows the road, added to what is there. */
function pool(k, cs, i, side) {
  const c = cs[i], mid = side * ((side < 0 ? c.left : c.right) - 2.6), ALONG = 3, ACROSS = 4, n = k.pools.p.length / 3;
  for (let a = -ALONG; a <= ALONG; a++) for (let q = 0; q <= ACROSS; q++) {
    const d = cs[Math.max(0, Math.min(cs.length - 1, i + a))], from = -d.left, to = d.right, off = from + (to - from) * q / ACROSS;
    const r = Math.hypot(a / ALONG, (off - mid) / 13), light = Math.max(0, 1 - r) ** 1.5;
    k.pools.p.push(...at(d, off, .035)); k.pools.c.push(POOL[0] * light, POOL[1] * light, POOL[2] * light);
    if (a < ALONG && q < ACROSS) { const v = n + (a + ALONG) * (ACROSS + 1) + q; k.pools.index.push(v, v + 1, v + ACROSS + 2, v, v + ACROSS + 2, v + ACROSS + 1); }
  }
}

/** Put it all into the blocks; yields between lines. `low`: without the light on the road. Returns the mesh of the signs. */
export function* dressHighway(block, { low = false } = {}) {
  const lines = new Map(highwayLines().map(l => [l.id, sections(l)])), faces = { p: [], uv: [], index: [] }, sheet = signSheet();
  const near = c => block(c.x, c.z);
  let first = 0;
  for (const s of SIGNS) { const c = lines.get(s.line)[s.at]; gantry(near(c), c, faces, s.panels, sheet.cell, first); first += s.panels.length; }
  for (const [id, i] of TOLL) { const c = lines.get(id)[i]; tollRoof(near(c), c); }
  yield;
  for (const line of highwayLines()) {
    const cs = lines.get(line.id), main = /^(south|north|one-)/.test(line.id);
    cs.forEach((c, i) => {
      if (main && i % 3 === 1) reflectors(near(c), cs, i);
      // a lamp every 50 m on the outer side, where a barrier stands and no roof is over the road
      if (main && i % 10 === 5 && c.kind !== TUNNEL && c.wall & 2 && ![-2, -1, 1, 2].some(d => cs[i + d]?.kind === TUNNEL) && !SIGNS.some(s => s.line === line.id && Math.abs(s.at - i) < 3)) { lampPost(near(c), c, 1); if (!low) pool(near(c), cs, i, 1); }
    });
    yield;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(faces.p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(faces.uv, 2)); g.setIndex(faces.index); g.computeVertexNormals();
  const material = new T.MeshStandardMaterial({ name: 'highway:signs', map: sheet.map, roughness: .55, metalness: 0, emissive: '#ffffff', emissiveMap: sheet.map, emissiveIntensity: .12, side: T.DoubleSide });
  const mesh = new T.Mesh(g, material); mesh.name = 'highway signs';
  return mesh;
}
