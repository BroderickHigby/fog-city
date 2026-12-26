// Draws the lots of plans.mjs with the Marina houses' kit: walls with real openings, sash and steel windows,
// great sliding doors, hipped and gabled roofs. `shell` is seen from far away, `near` holds the small parts.
import { rgb } from '../marina-landmarks/geometry.js';
import { lettering } from '../marina-landmarks/fitness-court.js';
import { place } from './plans.mjs';

const C = Object.fromEntries(Object.entries({
  wall: 0xf0ebe0, shade: 0xd9d3c6, base: 0xb9b3a6, trim: 0xf7f4ec, sand: 0xd3c6ac,
  roof: 0x7d3526, roofLight: 0x883b2a, seam: 0x65291d, roofBrown: 0x5d4238, tile: 0x744332, cream: 0xe6dcc0, metal: 0xc9c2b0, metalLine: 0xa49d8c, red: 0x8a2f25, amber: 0x8d8a4a, redDoor: 0x5a3128, flat: 0x8d8a83, soffit: 0xcfc9bb,
  steel: 0x3d4a48, frame: 0xe9e6dc, glass: 0x33424a, glassHigh: 0x41525b, door: 0x5d6b66, doorRib: 0x4a5753, dark: 0x22282a, wood: 0x6b2f24, concrete: 0xc9c4b8, pipe: 0xc4bfb2,
  // (Pier 70 and the Japan Center)
  brick: 0x76493d, zinc: 0xa3a69f, rust: 0x6e6057, sage: 0x8d9a8a, iron: 0x6d7374, pour: 0xb4aea1, putty: 0xcbc3b0, panel: 0xc7c2b6, bronze: 0x3a322b, roofZinc: 0x7c807c, roofRust: 0x665850,
}).map(([k, v]) => [k, rgb(v)]));
const EAVE = 0.7, REVEAL = 0.2;

/** Evenly spaced middles along a wall of `length`, `every` meters apart, `edge` meters free at both ends. */
export function spaced(length, every, width, edge = 0.7) {
  const n = Math.floor((length - 2 * edge - width) / every) + 1;
  return n < 1 ? [] : Array.from({ length: n }, (_, i) => length / 2 + (i - (n - 1) / 2) * every);
}

/** The openings of one wall: [{ u0, u1, y0, y1, kind }], u along the wall, y above the lot's floor. */
export function openings(face, length, eave, base = 0) {
  if (!face) return [];
  if (Array.isArray(face)) return face.flatMap((f) => openings(f, length, eave, base));
  const out = [], add = (mid, width, y0, y1, kind, more = {}) => {
    if (y1 <= eave - 0.25 + (more.gable ?? 0) && y1 - y0 > 0.4) out.push({ u0: mid - width / 2, u1: mid + width / 2, y0, y1, kind, ...more });
  };
  const { kind, every, width } = face;
  if (kind === 'steel') {
    const mids = spaced(length, every, width), story = (eave - base) / (face.floors ?? 1);
    for (let f = 1; f < (face.floors ?? 1); f++) mids.forEach((mid) => add(mid, width, base + f * story + face.sill, base + f * story + Math.min(face.sill + face.height, story - 0.5), 'steel', { frame: face.frame }));
    mids.forEach((mid, i) => face.doorEvery && i % face.doorEvery === Math.floor(face.doorEvery / 2)
      ? add(mid, width, base, base + Math.min(3.6, eave - 0.6), 'roller')
      : add(mid, width, base + face.sill, base + Math.min(face.sill + face.height, (face.floors ? story : eave) - 0.5), 'steel', { frame: face.frame }));
  } else if (kind === 'sash') {
    const story = (eave - base) / face.floors, mids = spaced(length, every, width, 0.8), middle = Math.floor(mids.length / 2);
    for (let f = face.from ? face.from - 1 : 0; f < face.floors; f++) mids.forEach((mid, i) => {
      const y = base + f * story + (face.up ?? Math.min(1.05, story * 0.32));
      if (face.door && f === 0 && i === middle) add(mid, 1.3, base, base + 2.35, 'door');
      else add(mid, width, y, Math.min(y + Math.min(1.9, story * 0.56), eave - 0.35), 'sash');
    });
  } else if (kind === 'garage' || kind === 'freight') {
    spaced(length, every, width).forEach((mid, i, all) => {
      add(mid, width, base, base + face.height, 'roller', { door: face.door });
      if (kind === 'freight' && !face.plain && i < all.length - 1) add(mid + every / 2, 1.8, base + 1.4, base + face.height - 0.1, 'steel');
    });
  } else if (kind === 'slide') {
    for (const mid of spaced(length, every, width)) add(mid, width, base, base + face.height, 'slide');
  } else if (kind === 'hangar') {
    out.push({ u0: length / 2 - face.width / 2, u1: length / 2 + face.width / 2, y0: base, y1: base + face.height, kind: face.shut ? 'slide' : 'glassdoor' });
    const side = (length - face.width) / 2;
    if (side > 4) for (const mid of [side / 2, length - side / 2]) add(mid, Math.min(4, side - 2.2), base + 1.6, base + 4.4, 'steel');
  } else if (kind === 'curtain') {
    const low = base + face.sill, tall = (eave - 0.7 - low) / face.rows;
    for (const mid of spaced(length, every, every - 0.45, 0.3)) for (let k = 0; k < face.rows; k++) add(mid, every - 0.45, low + k * tall, low + (k + 1) * tall - 0.45, 'curtain');
  } else if (kind === 'porch') {
    for (const mid of spaced(length, every, width, 0.35)) add(mid, width, base + face.y0, base + face.y1, 'open', { rail: true });
  } else if (kind === 'arches') {
    const mids = spaced(length, every, width, 0.35);
    mids.forEach((mid, i) => {
      if (mid < length * (face.from ?? 0) || mid > length * (face.to ?? 1)) return;
      const glazed = face.glazed || (face.open && Math.abs(i - (mids.length - 1) / 2) > face.open / 2);
      add(mid, width, glazed && !face.glazed ? base + 0.6 : base, base + Math.min(face.height, eave - 0.5), face.square ? 'open' : 'arch', { glazed });
    });
  }
  return out;
}

/** Whether a point of the lot's frame is inside another block that is at least `y` tall. */
const covered = (blocks, own, s, t, y) => blocks.some((b) => b !== own && !b.base && s > b.s[0] + 0.01 && s < b.s[1] - 0.01 && t > b.t[0] + 0.01 && t < b.t[1] - 0.01 && y < b.eave);

export function buildLot(shell, near, lot) {
  const y0 = lot.foot;
  for (const block of lot.blocks) {
    const wallColor = C[block.skinTone ?? block.skin ?? lot.tone] ?? C.wall, brick = lot.brick && !block.skin && !block.skinTone;
    const { s: [s0, s1], t: [t0, t1], eave, base = 0 } = block;
    const gabled = block.roof === 'gable';
    const walls = [
      ['-t', [s0, t0], [s1, t0], [0, -1]], ['+s', [s1, t0], [s1, t1], [1, 0]],
      ['+t', [s1, t1], [s0, t1], [0, 1]], ['-s', [s0, t1], [s0, t0], [-1, 0]],
    ];
    for (const [key, a, b, n] of walls) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]), ds = (b[0] - a[0]) / length, dt = (b[1] - a[1]) / length;
      const onGable = gabled && (block.ridgeOn === 's' ? n[0] !== 0 : n[1] !== 0);
      const at = (u, y, out = 0) => { const [x, z] = place(lot.frame, a[0] + ds * u + n[0] * out, a[1] + dt * u + n[1] * out); return [x, y0 + y, z]; };
      const p = place([0, 0, lot.frame[2], lot.frame[3]], n[0], n[1]), dir = [p[0], 0, p[1]];
      const l = place([0, 0, lot.frame[2], lot.frame[3]], ds, dt), along = [l[0], 0, l[1]];
      const top = (u) => (onGable ? eave + (block.ridge - eave) * (1 - Math.abs(u / length * 2 - 1)) : eave);
      const holes = openings(block.faces?.[key], length, eave, base).filter((h) => {
        const mid = (h.u0 + h.u1) / 2;
        return !covered(lot.blocks, block, a[0] + ds * mid + n[0] * 0.3, a[1] + dt * mid + n[1] * 0.3, h.y1 - 0.2);
      });
      wall(shell, near, { at, dir, along, length, top, holes, base, wallColor, kink: onGable, metal: block.skin === 'metal', metalLine: block.skinTone ? wallColor.map((v) => v * 0.72) : C.metalLine, panels: block.panels, brick, below: block.base ? 0 : lot.below });
      if (block.tileEdge) shell.b.matte.quadFacing(at(-0.5, eave + 0.05, 0.5), at(length + 0.5, eave + 0.05, 0.5), at(length, eave + 0.7, 0), at(0, eave + 0.7, 0), C.tile, [dir[0], 1, dir[2]]);
      if (block.mission?.includes(key)) missionTop(shell, at, dir, along, length, eave, block.ridge, wallColor);
      if (block.sign?.on === key) letters(near, block.sign, length, at, dir, along, !lot.tone);
    }
    roof(shell, near, lot, block, y0);
  }
}

/** Flat letters 15 cm in front of a wall, read from outside. */
function letters(near, { text, at: where, y, size }, length, at, dir, along) {
  const { quads, width } = lettering(text, size);
  // (from outside, a wall runs to the left when its own direction is left of its face)
  const left = dir[0] * along[2] - dir[2] * along[0] > 0 ? -1 : 1;
  for (const q of quads) near.b.matte.quadFacing(...q.map(([s, h]) => at(length * where + left * (s - width / 2), y + h, 0.15)), C.dark, dir);
}

/** The curved top of a Mission front: shoulders, a concave sweep and a round head with a small opening. */
const MISSION = [[1, 0.32], [0.8, 0.32], [0.74, 0.42], [0.62, 0.62], [0.5, 0.74], [0.42, 0.78], [0.4, 0.95], [0.3, 1.13], [0.16, 1.24], [0, 1.28]];
function missionTop(shell, at, dir, along, length, eave, ridge, color) {
  const m = shell.b.matte, half = length / 2 + 0.25, rise = ridge - eave + 0.7, back = dir.map((v) => -v), thick = 0.4, o = 0.1;
  for (const side of [-1, 1]) for (let i = 0; i < MISSION.length - 1; i++) {
    const [p, q] = [MISSION[i], MISSION[i + 1]].map(([u, h]) => [length / 2 + side * half * u, eave + rise * h]), low = eave - 0.35;
    m.quadFacing(at(p[0], low, o), at(q[0], low, o), at(q[0], q[1], o), at(p[0], p[1], o), color, dir);
    m.quadFacing(at(p[0], low, o - thick), at(q[0], low, o - thick), at(q[0], q[1], o - thick), at(p[0], p[1], o - thick), C.shade, back);
    m.quadFacing(at(p[0], p[1], o + 0.08), at(q[0], q[1], o + 0.08), at(q[0], q[1], o - thick - 0.08), at(p[0], p[1], o - thick - 0.08), C.trim, [side * along[0] * 0.3, 1, side * along[2] * 0.3]);
    m.quadFacing(at(p[0], p[1] - 0.18, o + 0.08), at(q[0], q[1] - 0.18, o + 0.08), at(q[0], q[1], o + 0.08), at(p[0], p[1], o + 0.08), C.trim, dir);
  }
  const ring = Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2; return at(length / 2 + 0.5 * Math.cos(a), eave + rise * 0.72 + 0.5 * Math.sin(a), o + 0.02); });
  m.polygonFacing(ring, C.dark, dir);
}

function wall(shell, near, w) {
  const { at, dir, along, length, top, holes, base, wallColor } = w, m = shell.b.matte, bottom = base ? base - 1.6 : -(w.below ?? 0.7);
  const skin = (w.brick && shell.b.brick) || m; // (brick walls carry their courses: brick.js)
  const back = along.map((v) => -v), up = [0, 1, 0], down = [0, -1, 0];
  const cuts = [...new Set([0, length, ...(w.kink ? [length / 2] : []), ...holes.flatMap((h) => [h.u0, h.u1])])].sort((p, q) => p - q);
  for (let i = 0; i < cuts.length - 1; i++) {
    const u0 = cuts[i], u1 = cuts[i + 1], mid = (u0 + u1) / 2;
    if (u1 - u0 < 1e-4) continue;
    let y = bottom;
    for (const h of holes.filter((o) => mid > o.u0 && mid < o.u1).sort((p, q) => p.y0 - q.y0)) {
      if (h.y0 > y) skin.quadFacing(at(u0, y), at(u1, y), at(u1, h.y0), at(u0, h.y0), wallColor, dir);
      y = h.y1;
    }
    skin.quadFacing(at(u0, y), at(u1, y), at(u1, top(u1)), at(u0, top(u0)), wallColor, dir);
  }
  // A low concrete foot, and a drain pipe at both ends.
  if (!base) near.b.matte.quadFacing(at(0, bottom, 0.03), at(length, bottom, 0.03), at(length, 0.45, 0.03), at(0, 0.45, 0.03), C.base, dir);
  if (length > 12 && !base) for (const u of [0.35, length - 0.35]) near.b.matte.rod(at(u, 0.2, 0.09), at(u, top(0) - 0.1, 0.09), 0.055, C.pipe, 5);
  const free = (u, pad) => !holes.some((h) => u > h.u0 - pad && u < h.u1 + pad);
  // Joints of the metal sheets, or the shallow posts between wall panels.
  if (w.metal || w.panels) for (let k = 1, n = Math.round(length / (w.panels ?? 0.9)); k < n; k++) {
    const u = length * k / n, wide = w.panels ? 0.2 : 0.035, out = w.panels ? 0.12 : 0.03;
    if (!free(u, wide)) continue;
    near.b.matte.quadFacing(at(u - wide, base, out), at(u + wide, base, out), at(u + wide, top(u), out), at(u - wide, top(u), out), w.metal ? w.metalLine : wallColor, dir);
    if (w.panels) for (const s of [-1, 1]) near.b.matte.quadFacing(at(u + s * wide, base, out), at(u + s * wide, top(u), out), at(u + s * wide, top(u), 0), at(u + s * wide, base, 0), wallColor, s < 0 ? back : along);
  }
  if (w.panels) near.b.matte.quadFacing(at(0, 4.4, 0.05), at(length, 4.4, 0.05), at(length, 4.65, 0.05), at(0, 4.65, 0.05), C.base, dir);
  for (const h of holes) {
    const deep = h.glazed ? 0.35 : h.kind === 'arch' || h.kind === 'open' ? 1.5 : h.kind === 'slide' ? 0.35 : REVEAL, { u0, u1, y0, y1 } = h;
    const box = (b, a0, a1, b0, b1, out, color) => b.quadFacing(at(a0, b0, out), at(a1, b0, out), at(a1, b1, out), at(a0, b1, out), color, dir);
    m.quadFacing(at(u0, y0), at(u0, y1), at(u0, y1, -deep), at(u0, y0, -deep), C.shade, along);
    m.quadFacing(at(u1, y0), at(u1, y1), at(u1, y1, -deep), at(u1, y0, -deep), C.shade, back);
    m.quadFacing(at(u0, y1), at(u1, y1), at(u1, y1, -deep), at(u0, y1, -deep), C.shade, down);
    m.quadFacing(at(u0, y0), at(u1, y0), at(u1, y0, -deep), at(u0, y0, -deep), C.concrete, up);
    const pane = (a0, a1, b0, b1) => {
      const g = shell.b.glass, from = g.triangles, out = -deep;
      // Darker at the foot than under the lintel, as a room behind glass is.
      g.triFacing(at(a0, b0, out), at(a1, b0, out), at(a1, b1, out), C.glass, dir);
      g.triFacing(at(a0, b0, out), at(a1, b1, out), at(a0, b1, out), C.glassHigh, dir);
      g.recordRoom(from, at((a0 + a1) / 2, (b0 + b1) / 2));
    };
    const grid = (nu, ny, wide, color, out = -deep + 0.05) => {
      for (let k = 0; k <= nu; k++) { const u = u0 + (u1 - u0) * k / nu; box(near.b.matte, Math.max(u0, u - wide), Math.min(u1, u + wide), y0, y1, out, color); }
      for (let k = 0; k <= ny; k++) { const y = y0 + (y1 - y0) * k / ny; box(near.b.matte, u0, u1, Math.max(y0, y - wide), Math.min(y1, y + wide), out + 0.005, color); }
    };
    const wide = u1 - u0, tall = y1 - y0;
    if (h.kind === 'steel') { pane(u0, u1, y0, y1); grid(Math.max(2, Math.round(wide / 0.62)), Math.max(2, Math.round(tall / 0.6)), 0.028, C[h.frame] ?? C.steel); }
    else if (h.kind === 'curtain' || h.kind === 'glassdoor') {
      const bays = Math.max(1, Math.round(wide / 3));
      for (let k = 0; k < bays; k++) pane(u0 + wide * k / bays, u0 + wide * (k + 1) / bays, y0, y1);
      grid(Math.round(wide / 0.95), Math.max(3, Math.round(tall / 0.8)), h.kind === 'curtain' ? 0.03 : 0.05, C.steel);
    } else if (h.kind === 'sash') {
      pane(u0, u1, y0, y1); grid(2, 2, 0.035, C.wood);
      const n = near.b.matte;
      n.quadFacing(at(u0 - 0.12, y0 - 0.12, 0.1), at(u1 + 0.12, y0 - 0.12, 0.1), at(u1 + 0.12, y0, 0.1), at(u0 - 0.12, y0, 0.1), C.trim, dir);
      n.quadFacing(at(u0 - 0.12, y0, 0), at(u1 + 0.12, y0, 0), at(u1 + 0.12, y0, 0.1), at(u0 - 0.12, y0, 0.1), C.trim, up);
    } else if (h.kind === 'door') { box(m, u0, u1, y0, y1, -deep, C.wood); box(near.b.matte, u0 + 0.25, u1 - 0.25, y0 + 1.2, y1 - 0.2, -deep + 0.03, C.dark); }
    else if (h.kind === 'roller') {
      box(m, u0, u1, y0, y1, -deep, C[h.door] ?? C.door);
      if (!h.door) for (let y = y0 + 0.45; y < y1; y += 0.45) box(near.b.matte, u0, u1, y, y + 0.05, -deep + 0.02, C.doorRib);
    } else if (h.kind === 'slide') {
      // Leaves that slide past each other, each with a row of panes at the height of a face and above.
      const n = Math.max(4, Math.round(wide / 2.9));
      for (let k = 0; k < n; k++) {
        const a0 = u0 + wide * k / n, a1 = u0 + wide * (k + 1) / n, out = -deep + (k % 2) * 0.16;
        box(m, a0, a1, y0, y1, out, C.door);
        m.quadFacing(at(a0, y0, out), at(a0, y1, out), at(a0, y1, -deep), at(a0, y0, -deep), C.doorRib, back);
        m.quadFacing(at(a1, y0, out), at(a1, y1, out), at(a1, y1, -deep), at(a1, y0, -deep), C.doorRib, along);
        const g = shell.b.glass, from = g.triangles, b0 = y0 + tall * 0.42, b1 = y1 - 0.45, w0 = a0 + 0.3, w1 = a1 - 0.3;
        g.quadFacing(at(w0, b0, out + 0.02), at(w1, b0, out + 0.02), at(w1, b1, out + 0.02), at(w0, b1, out + 0.02), C.glass, dir);
        g.recordRoom(from, at((w0 + w1) / 2, b0));
        for (let q = 1; q < 3; q++) box(near.b.matte, w0 + (w1 - w0) * q / 3 - 0.03, w0 + (w1 - w0) * q / 3 + 0.03, b0, b1, out + 0.04, C.doorRib);
        for (let q = 1; q < 4; q++) box(near.b.matte, w0, w1, b0 + (b1 - b0) * q / 4 - 0.03, b0 + (b1 - b0) * q / 4 + 0.03, out + 0.045, C.doorRib);
      }
      box(near.b.matte, u0 - 1.5, u1 + 1.5, y1 + 0.02, y1 + 0.3, 0.14, C.steel); // the rail the leaves hang on
    } else {
      if (h.glazed) { pane(u0, u1, y0, y1); grid(3, 3, 0.04, C.wood); } else box(m, u0, u1, y0, y1, -deep, C.dark);
      if (h.rail) {
        box(near.b.matte, u0, u1, y0 + 0.95, y0 + 1.03, -0.1, C.wood);
        for (let u = u0 + 0.12; u < u1; u += 0.24) box(near.b.matte, u - 0.02, u + 0.02, y0, y0 + 0.95, -0.1, C.wood);
      }
      if (h.kind === 'arch') {
        // The wall fills the corners above a round head.
        const r = wide / 2, spring = y1 - r, mid = (u0 + u1) / 2, n = 6;
        for (const side of [-1, 1]) for (let k = 0; k < n; k++) {
          const p = (j) => { const q = Math.PI / 2 * j / n; return at(mid + side * r * Math.cos(q), spring + r * Math.sin(q), 0.005); };
          skin.triFacing(at(mid + side * r, y1, 0.005), p(k), p(k + 1), wallColor, dir);
        }
      }
    }
  }
}

function roof(shell, near, lot, block, y0) {
  const { s: [s0, s1], t: [t0, t1], eave, ridge } = block, m = shell.b.matte, trim = C[block.trim] ?? C.trim, tint = C[block.tint] ?? C.roof, light = block.tint ? tint.map((v) => v * 1.12) : C.roofLight, seam = block.tint ? tint.map((v) => v * 0.72) : C.seam;
  const P = (s, t, y) => { const [x, z] = place(lot.frame, s, t); return [x, y0 + y, z]; };
  const D = (s, t, y = 0) => { const [x, z] = place([0, 0, lot.frame[2], lot.frame[3]], s, t); return [x, y, z]; };
  if (block.roof === 'flat') {
    // A deck behind a low parapet with a pale cap.
    const h = block.eave > 5 ? 0.55 : 0.3, k = 0.3;
    m.quadFacing(P(s0, t0, eave), P(s1, t0, eave), P(s1, t1, eave), P(s0, t1, eave), C.flat, [0, 1, 0]);
    if (block.eaves) { const e = block.eaves; m.prism([[s0 - e, t0 - e], [s1 + e, t0 - e], [s1 + e, t1 + e], [s0 - e, t1 + e]].map(([s, t]) => place(lot.frame, s, t)), y0 + eave, y0 + eave + 0.35, trim, { top: C.flat, bottom: C.soffit }); return; }
    for (const [a, b, n] of [[[s0, t0], [s1, t0], [0, -1]], [[s1, t0], [s1, t1], [1, 0]], [[s1, t1], [s0, t1], [0, 1]], [[s0, t1], [s0, t0], [-1, 0]]]) {
      const inn = ([s, t]) => [s === s0 ? s0 + k : s1 - k, t === t0 ? t0 + k : t1 - k], [ai, bi] = [inn(a), inn(b)];
      m.quadFacing(P(...a, eave), P(...b, eave), P(...b, eave + h), P(...a, eave + h), C[block.skinTone ?? block.skin ?? lot.tone] ?? C.wall, D(...n));
      m.quadFacing(P(...a, eave + h), P(...b, eave + h), P(...bi, eave + h), P(...ai, eave + h), trim, [0, 1, 0]);
      m.quadFacing(P(...ai, eave), P(...bi, eave), P(...bi, eave + h), P(...ai, eave + h), C.shade, D(-n[0], -n[1]));
    }
    return;
  }
  // Work along the ridge: a runs with it, c across. `Q` puts a point of that frame on the map.
  const onS = block.roof === 'hip' ? s1 - s0 >= t1 - t0 : block.ridgeOn === 's';
  const [a0, a1, c0, c1] = onS ? [s0, s1, t0, t1] : [t0, t1, s0, s1], mid = (c0 + c1) / 2, half = (c1 - c0) / 2;
  const Q = (a, c, y) => (onS ? P(a, c, y) : P(c, a, y)), N = (a, c, y) => (onS ? D(a, c, y) : D(c, a, y));
  const slope = (ridge - eave) / half, over = EAVE, low = eave - slope * over, hip = block.roof === 'hip', thick = 0.24;
  const past = (side) => (hip ? over : block.mission?.includes(side) ? -0.1 : 0.45); // (a Mission front stands before its roof)
  const end0 = a0 - past(onS ? '-s' : '-t'), end1 = a1 + past(onS ? '+s' : '+t'), run = hip ? half + over : 0;
  const r0 = Math.min(end0 + run, (a0 + a1) / 2), r1 = Math.max(end1 - run, (a0 + a1) / 2), top = ridge + thick;
  for (const side of [-1, 1]) {
    const c = mid + side * (half + over);
    m.quadFacing(Q(end0, c, low + thick), Q(end1, c, low + thick), Q(r1, mid, top), Q(r0, mid, top), side < 0 ? tint : light, N(0, side * slope, 1));
    m.quadFacing(Q(end0, c, low), Q(end1, c, low), Q(end1, c, low + thick), Q(end0, c, low + thick), trim, N(0, side));
    m.quadFacing(Q(end0, c, low), Q(end1, c, low), Q(end1, mid + side * half, eave), Q(end0, mid + side * half, eave), C.soffit, [0, -1, 0]);
    // Raised rows down the slope, the tiles' and the metal sheets' lines from the street.
    const length = end1 - end0, rows = Math.round(length / (hip || length < 45 ? 0.62 : 0.9));
    for (let k = 1; k < rows; k++) {
      const a = end0 + length * k / rows, reach = hip ? Math.min(1, (a - end0) / Math.max(run, 0.01), (end1 - a) / Math.max(run, 0.01)) : 1;
      const c2 = mid + side * (half + over) * (1 - reach), y2 = low + thick + (top - low - thick) * reach, h = 0.05;
      near.b.matte.triFacing(Q(a - 0.09, c, low + thick), Q(a, c, low + thick + h), Q(a, c2, y2 + h), light, N(-1, 0, 0.8));
      near.b.matte.triFacing(Q(a - 0.09, c, low + thick), Q(a, c2, y2 + h), Q(a - 0.09, c2, y2), light, N(-1, 0, 0.8));
      near.b.matte.triFacing(Q(a + 0.09, c, low + thick), Q(a, c, low + thick + h), Q(a, c2, y2 + h), seam, N(1, 0, 0.8));
      near.b.matte.triFacing(Q(a + 0.09, c, low + thick), Q(a, c2, y2 + h), Q(a + 0.09, c2, y2), seam, N(1, 0, 0.8));
    }
  }
  for (const [end, r, side] of [[end0, r0, -1], [end1, r1, 1]]) {
    const L = mid - half - over, R = mid + half + over;
    if (hip) {
      m.triFacing(Q(end, L, low + thick), Q(end, R, low + thick), Q(r, mid, top), side < 0 ? tint : light, N(side * slope, 0, 1));
      m.quadFacing(Q(end, L, low), Q(end, R, low), Q(end, R, low + thick), Q(end, L, low + thick), trim, N(side, 0));
      m.quadFacing(Q(end, L, low), Q(end, R, low), Q(side < 0 ? a0 : a1, mid + half, eave), Q(side < 0 ? a0 : a1, mid - half, eave), C.soffit, [0, -1, 0]);
    } else for (const [c, s] of [[L, -1], [R, 1]]) {
      // The verge board along the gable, and the underside of its overhang.
      m.quadFacing(Q(end, c, low - 0.08), Q(end, mid, ridge - 0.08), Q(end, mid, top), Q(end, c, low + thick), trim, N(side, 0));
      m.quadFacing(Q(end, c, low), Q(end, mid, ridge), Q(side < 0 ? a0 : a1, mid, ridge), Q(side < 0 ? a0 : a1, c, low), C.soffit, N(0, s * 0.01, -1));
    }
  }
  if (block.monitor) {
    // The raised strip along the ridge, glass on both sides, lights the hall from above.
    const { half: w, rise, inset, panes, tint: strip } = block.monitor, skin = C[block.skinTone ?? block.skin] ?? C.wall, foot = top - slope * w, head = top + rise * 0.55, m0 = a0 + inset, m1 = a1 - inset, peak = head + 0.75;
    for (const side of [-1, 1]) {
      const c = mid + side * w, n = panes, gap = strip ? 0.08 : (m1 - m0) / n * 0.36;
      for (let k = 0; k < n; k++) {
        const g = shell.b.glass, from = g.triangles, p = m0 + (m1 - m0) * k / n + gap, q = m0 + (m1 - m0) * (k + 1) / n - gap;
        g.quadFacing(Q(p, c + side * 0.02, foot + 0.3), Q(q, c + side * 0.02, foot + 0.3), Q(q, c + side * 0.02, head - 0.1), Q(p, c + side * 0.02, head - 0.1), C[strip] ?? C.glassHigh, N(0, side));
        g.recordRoom(from, Q((p + q) / 2, c, head));
      }
      m.quadFacing(Q(m0, c, foot - 0.2), Q(m1, c, foot - 0.2), Q(m1, c, head), Q(m0, c, head), skin, N(0, side));
      m.quadFacing(Q(m0 - 0.3, mid + side * (w + 0.4), head - 0.1), Q(m1 + 0.3, mid + side * (w + 0.4), head - 0.1), Q(m1 + 0.3, mid, peak), Q(m0 - 0.3, mid, peak), side < 0 ? tint : light, N(0, side * 0.3, 1));
      m.quadFacing(Q(m0 - 0.3, mid + side * (w + 0.4), head - 0.28), Q(m1 + 0.3, mid + side * (w + 0.4), head - 0.28), Q(m1 + 0.3, mid + side * (w + 0.4), head - 0.1), Q(m0 - 0.3, mid + side * (w + 0.4), head - 0.1), trim, N(0, side));
    }
    for (const [a, side] of [[m0, -1], [m1, 1]]) m.polygonFacing([Q(a, mid - w, foot - 0.2), Q(a, mid + w, foot - 0.2), Q(a, mid + w, head), Q(a, mid, peak), Q(a, mid - w, head)], skin, N(side, 0));
  }
  for (let k = 0; k < (block.vents ?? 0); k++) {
    const p = Q(a0 + (a1 - a0) * (k + 1) / (block.vents + 1), mid, top);
    m.cylinder(p[0], p[1] - 0.2, p[2], 0.3, 0.75, C.metal, 8); m.cylinder(p[0], p[1] + 0.6, p[2], 0.46, 0.16, C.metalLine, 8);
  }
  // Walls that cut the roof into parts, standing a little above it.
  for (const a of block.walls ?? []) for (const s of [-1, 1]) {
    m.polygonFacing([Q(a + s * 0.2, c0, eave - 0.2), Q(a + s * 0.2, c1, eave - 0.2), Q(a + s * 0.2, c1 + 0.3, eave + 0.7), Q(a + s * 0.2, mid, top + 0.7), Q(a + s * 0.2, c0 - 0.3, eave + 0.7)], C.wall, N(s, 0));
    m.quadFacing(Q(a - 0.28, mid + s * (half + 0.4), eave + 0.7), Q(a + 0.28, mid + s * (half + 0.4), eave + 0.7), Q(a + 0.28, mid, top + 0.7), Q(a - 0.28, mid, top + 0.7), trim, N(0, s * slope, 1));
  }
  // The field's name for the pilots, one word on each half, on both slopes.
  if (block.roofText) for (const side of [-1, 1]) block.roofText.split(' ').forEach((word, i) => {
    const size = half * 0.62, { quads, width } = lettering(word, size, 0.2), from = side < 0 ? 1 - i : i, on = (from ? 1 : -1) * (a1 - a0) * 0.29;
    for (const q of quads) m.quadFacing(...q.map(([s, h]) => { const c = mid + side * (half * 0.82 - h), a = on + side * (s - width / 2); return Q(a, c, ridge + thick - Math.abs(c - mid) * slope + 0.09); }), trim, N(0, side * slope, 1));
  });
  for (let k = 0; k < (block.dormers ?? 0); k++) {
    // A small gabled window in the front slope.
    const a = (a0 + a1) / 2 + (k - (block.dormers - 1) / 2) * 5, c = mid + half * 0.72, y = eave + thick + slope * half * 0.28, h = 1.25, w = 0.85, cb = mid + half * 0.72 - (h + 0.5) / slope;
    m.polygonFacing([Q(a - w, c, y - 0.1), Q(a + w, c, y - 0.1), Q(a + w, c, y + h), Q(a, c, y + h + 0.5), Q(a - w, c, y + h)], C.wall, N(0, 1));
    const g = shell.b.glass; g.quadFacing(Q(a - 0.5, c + 0.03, y + 0.15), Q(a + 0.5, c + 0.03, y + 0.15), Q(a + 0.5, c + 0.03, y + h - 0.05), Q(a - 0.5, c + 0.03, y + h - 0.05), C.glass, N(0, 1));
    for (const s of [-1, 1]) {
      m.triFacing(Q(a + s * w, c, y - 0.1), Q(a + s * w, c, y + h), Q(a + s * w, c - (h + 0.1) / slope, y + h), C.wall, N(s, 0));
      m.quadFacing(Q(a + s * (w + 0.2), c + 0.25, y + h - 0.1), Q(a, c + 0.25, y + h + 0.6), Q(a, cb, y + h + 0.6), Q(a + s * (w + 0.2), cb, y + h - 0.1), tint, N(s * 0.5, 0, 1));
    }
  }
}
