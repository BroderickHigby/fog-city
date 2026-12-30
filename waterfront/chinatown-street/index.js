// San Francisco's Chinatown past the Dragon Gate: Grant Avenue from Bush St to Broadway and Waverly Place. The city
// drew these blocks as any downtown street (grey fronts, the city's own small shop signs, awnings). This adds what
// people know them by: a bilingual board over every shop (the real shop name in English, its Chinese words above),
// upright Chinese signs hung off the upper floors, balconies painted red and jade (Waverly's in its brighter colours)
// with red lanterns under them, green tiled pagoda eaves with yellow ridges along the roof lines, produce and dried
// goods on the sidewalk outside the grocers, and Tin How Temple's lantern balcony on Waverly Place.
//
// Render only: no collision, and no city building is hidden or replaced. Everything stands on the game's own ground
// (`ground(x, z)`, read at build time) or hangs off the building's own walls, so a change to the street's height
// moves it with the street. It keeps clear of the street: nothing reaches more than 1.25 m out from a wall above the
// awnings (3.4 m), boards over the city's own name signs lie flat on the wall, and the stalls stand within 1.4 m of the shop.
//
// Draw calls: per part, one textured mesh for the signs (lit at night) and the vertex-coloured batches (matte, metal, lit),
// so four. One 2048 x 1024 canvas atlas (1024 x 512 on Low). In three PARTS along Grant, each drawn only within PART_M.
import * as T from 'three';
import { Kit, rgb } from '../marina-landmarks/geometry.js';
import { runSteps } from '../air-perf/steps.mjs';
import {
  CHINATOWN_SITE, BLADE_WORDS, SIGN_COLORS, RAILINGS, EAVE, TIN_HOW, STALL_CATEGORIES,
  housesNear, dressedFronts, boardWords, tradeWord, hashString,
} from './sites.mjs';
import SHOPS from './shops.json' with { type: 'json' };

export const VISIBLE_M = 700;
/** The parts along Grant (from the gate north) and how near the camera must be to one for it to be drawn. */
export const PARTS = [{ name: 'gate to California', z0: 300 }, { name: 'California to Washington', z0: 60 }, { name: 'Washington to Broadway', z0: -Infinity }];
export const PART_M = 380;

const hex = (s) => rgb(parseInt(s.slice(1), 16));
const C = {
  wood: rgb(0x7a5232), crate: rgb(0x9a7448), metal: rgb(0x2c2c2e), lantern: rgb(0xd0201c), gold: rgb(0xd9a93a),
  orange: rgb(0xe88a1e), green: rgb(0x4f9a35), leafy: rgb(0x2f7d2c), red: rgb(0xc2271f), yellow: rgb(0xe8c13a), brown: rgb(0x6b4024),
};

// ---- faces -------------------------------------------------------------------------------------
/** A vertical face: u along it, y up from `base`, d out of it (toward the street). */
function makeFace(origin, along, out, width, base) {
  const point = (u, y, d = 0) => [origin[0] + along[0] * u + out[0] * d, base + y, origin[1] + along[1] * u + out[1] * d];
  // Text reads left to right for a viewer facing the wall (looking along -out): their right is (out.z, -out.x).
  const flip = along[0] * out[1] + along[1] * -out[0] < 0;
  return { point, width, base, normal: [out[0], 0, out[1]], flip, along, out };
}
function block(builder, f, l, r, b, t, d0, d1, color) {
  if (r <= l || t <= b) return;
  const ring = [f.point(l, 0, d0), f.point(r, 0, d0), f.point(r, 0, d1), f.point(l, 0, d1)].map(([x, , z]) => [x, z]);
  builder.prism(ring, f.base + b, f.base + t, color, { bottom: color });
}
function slope(builder, f, l, r, y0, d0, y1, d1, color) {
  const q = [f.point(l, y0, d0), f.point(r, y0, d0), f.point(r, y1, d1), f.point(l, y1, d1)];
  builder.quadFacing(...q, color, [0, 1, 0]);
  builder.quadFacing(...q, color, [0, -1, 0]);
}

export const BOARD = [320, 72], BLADE = [48, 192];

// ---- the atlas ---------------------------------------------------------------------------------
class Atlas {
  constructor(w, h, scale) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.g = this.canvas.getContext('2d');
    this.scale = scale; this.slots = new Map(); this.first = null; this.full = 0;
    // Two shelves: the boards from the top, the upright signs in one row along the bottom.
    const bladeRow = Math.round(BLADE[1] * scale);
    this.shelves = { board: { x: 0, y: 0, row: 0, end: h - bladeRow }, blade: { x: 0, y: h - bladeRow, row: 0, end: h } };
  }
  /** The slot of `key`, painted by paint(g, w, h) in a w x h area of the design size; the first slot once full. */
  add(key, w, h, paint) {
    if (this.slots.has(key)) return this.slots.get(key);
    const pw = Math.round(w * this.scale), ph = Math.round(h * this.scale), at = this.shelves[h === BLADE[1] ? 'blade' : 'board'];
    if (at.x + pw > this.canvas.width) { at.x = 0; at.y += at.row; at.row = 0; }
    if (at.y + ph > at.end) { this.full++; return this.first; }
    const g = this.g;
    g.save(); g.translate(at.x, at.y); g.beginPath(); g.rect(0, 0, pw, ph); g.clip(); g.scale(pw / w, ph / h);
    paint(g, w, h); g.restore();
    const W = this.canvas.width, H = this.canvas.height, pad = 1.5;
    const slot = { u0: (at.x + pad) / W, u1: (at.x + pw - pad) / W, v0: 1 - (at.y + ph - pad) / H, v1: 1 - (at.y + pad) / H };
    this.slots.set(key, slot);
    this.first ??= slot;
    at.x += pw; at.row = Math.max(at.row, ph);
    return slot;
  }
}
/** Textured quads into one geometry (positions, normals, uvs). */
class Quads {
  constructor() { this.p = []; this.n = []; this.uv = []; }
  get triangles() { return this.p.length / 9; }
  /** A rectangle on face f from (l, b) to (r, t) at d out, showing `slot` the right way round. */
  rect(f, l, r, b, t, d, slot) {
    const [a, z] = f.flip ? [r, l] : [l, r];
    const p0 = f.point(a, b, d), p1 = f.point(z, b, d), p2 = f.point(z, t, d), p3 = f.point(a, t, d), n = f.normal;
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ok = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0;
    const V = [[p0, slot.u0, slot.v0], [p1, slot.u1, slot.v0], [p2, slot.u1, slot.v1], [p3, slot.u0, slot.v1]];
    for (const i of ok ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.p.push(...V[i][0]); this.n.push(...n); this.uv.push(V[i][1], V[i][2]); }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    this.p = []; this.n = []; this.uv = [];
    return g;
  }
}

// ---- painted signs -----------------------------------------------------------------------------
// Traditional characters, in the fonts each system has for them (macOS and iOS, Windows, Android and Linux).
const HAN = '"PingFang TC", "Heiti TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC", "Source Han Sans TC", sans-serif';
const LATIN = '"Trebuchet MS", "Avenir Next Condensed", Arial, sans-serif';
function frame(g, w, h, [ground, , border], line) {
  g.fillStyle = ground; g.fillRect(0, 0, w, h);
  g.strokeStyle = border; g.lineWidth = line; g.strokeRect(line, line, w - 2 * line, h - 2 * line);
}
function text(g, words, x, y, size, color, font, max) {
  g.font = `bold ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  g.fillText(words, x, y, max);
}
/** A shop's board: its Chinese words large, its English name under them. */
export function paintBoard(g, w, h, { zh, en }, colors) {
  frame(g, w, h, colors, 3);
  if (en) {
    text(g, zh, w / 2, h * 0.36, h * 0.46, colors[1], HAN, w * 0.9);
    text(g, en, w / 2, h * 0.77, h * 0.26, colors[1], LATIN, w * 0.9);
  } else text(g, zh, w / 2, h * 0.53, h * 0.66, colors[1], HAN, w * 0.86);
}
/** An upright sign: the characters one under another. */
export function paintBlade(g, w, h, zh, colors) {
  frame(g, w, h, colors, 2.5);
  const chars = [...zh], step = (h - 12) / Math.max(2, chars.length);
  chars.forEach((c, i) => text(g, c, w / 2, 6 + step * (i + 0.5), Math.min(w * 0.72, step * 0.86), colors[1], HAN, w * 0.84));
}

// ---- pieces ------------------------------------------------------------------------------------
const SIGN_Y = [3.62, 4.34]; // above the city's own shop signs and awnings (they stop at 3.45 m)
function board(kit, quads, f, l, r, slot, color, y0 = SIGN_Y[0], y1 = SIGN_Y[1], d = 0.17) {
  block(kit.matte, f, l - 0.05, r + 0.05, y0 - 0.05, y1 + 0.05, d - 0.15, d - 0.01, color);
  quads.rect(f, l, r, y0, y1, d, slot);
}
// The city letters a mapped shop's name on a 4.16 x 0.78 m sign 3.58 m over the ground at its door, 0.07 m out
// (src/render/storefront-lettering.ts). Our bilingual board for that shop goes over it, a little bigger, so the
// shop has one sign, not two.
const COVER = { half: 2.2, mid: 3.58, half_h: 0.46, ahead: 0.13 };
/** An upright sign across the wall's line at u, from y0 to y1, 0.3 to 1.05 m out, readable from both ways along the street. */
function blade(kit, quads, f, u, y0, y1, slot) {
  for (const y of [y0 + 0.25, y1 - 0.25]) block(kit.metal, f, u - 0.025, u + 0.025, y - 0.025, y + 0.025, 0, 0.32, C.metal);
  block(kit.matte, f, u - 0.04, u + 0.04, y0 - 0.04, y1 + 0.04, 0.28, 1.07, hex('#3a2a20'));
  for (const side of [1, -1]) {
    const o = f.point(u + side * 0.045, 0, 0);
    const across = makeFace([o[0], o[2]], [f.out[0], f.out[1]], [f.along[0] * side, f.along[1] * side], 1, f.base);
    quads.rect(across, 0.3, 1.05, y0, y1, 0, slot);
  }
}
function lanternRow(kit, f, l, r, y, d) {
  const n = Math.max(1, Math.floor((r - l) / 1.8));
  for (let i = 0; i < n; i++) {
    const p = f.point(l + (r - l) * (i + 0.5) / n, y, d);
    kit.b.lit.ball(p[0], p[1], p[2], 0.2, C.lantern, 0.82, 0); // 20 triangles
    kit.matte.cylinder(p[0], p[1] - 0.24, p[2], 0.06, 0.1, C.gold, 4, false);
  }
}
/** A balcony at height y between l and r: slab, posts and rails in `color`, red lanterns under it. */
function balcony(kit, f, l, r, y, color, lanterns) {
  block(kit.matte, f, l, r, y - 0.12, y, 0, 0.85, hex('#d8d0c0'));
  block(kit.matte, f, l, r, y + 0.95, y + 1.03, 0.76, 0.86, color);
    for (const u of [l, r]) block(kit.matte, f, u - 0.04, u + 0.04, y + 0.95, y + 1.03, 0, 0.86, color);
  const n = Math.max(2, Math.round((r - l) / 2.2));
  for (let i = 0; i <= n; i++) { const u = l + (r - l) * i / n; block(kit.matte, f, u - 0.025, u + 0.025, y, y + 0.95, 0.78, 0.83, color); }
  if (lanterns) lanternRow(kit, f, l + 0.3, r - 0.3, y - 0.55, 0.62);
}
/** A pagoda eave along the roof line: red frieze, brackets, green glazed tile with a yellow ridge, tips curled up. */
function eave(kit, f, w, top) {
  const tile = hex(EAVE.tile), ridge = hex(EAVE.ridge), frieze = hex(EAVE.frieze);
  block(kit.matte, f, 0, w, top - 1.15, top - 0.8, 0, 0.12, frieze);
  for (let u = 0.6; u < w - 0.3; u += 2.4) block(kit.matte, f, u - 0.07, u + 0.07, top - 0.95, top - 0.55, 0, 0.5, hex(EAVE.bracket));
  slope(kit.matte, f, -0.25, w + 0.25, top - 0.3, 0.05, top - 0.75, 1.0, tile);
  block(kit.matte, f, -0.25, w + 0.25, top - 0.82, top - 0.72, 0.95, 1.05, ridge);
  block(kit.matte, f, -0.1, w + 0.1, top - 0.36, top - 0.22, -0.05, 0.16, ridge);
  for (const [u, s] of [[-0.25, -1], [w + 0.25, 1]]) kit.matte.rod(f.point(u, top - 0.78, 1.0), f.point(u + s * 0.25, top - 0.45, 1.22), 0.05, ridge, 4);
}
/** Crates of oranges, greens, chillies and dried goods by a shop door, on the sidewalk (render only). */
function stall(kit, shop, out, along, ground, seed) {
  const side = seed < 0.5 ? 1 : -1;
  const cx = shop.x + out[0] * 0.95 + along[0] * side * 1.55, cz = shop.z + out[1] * 0.95 + along[1] * side * 1.55;
  const y = ground(cx, cz);
  if (!Number.isFinite(y)) return 0;
  const f = makeFace([cx - along[0] * 0.9, cz - along[1] * 0.9], along, out, 1.8, y);
  block(kit.matte, f, 0, 1.8, 0, 0.55, -0.35, 0.35, C.wood);
  const goods = [C.orange, C.leafy, C.red, C.yellow, C.green, C.brown];
  for (let i = 0; i < 3; i++) {
    const g = goods[Math.floor(seed * 37 + i * 2) % goods.length];
    block(kit.matte, f, 0.05 + i * 0.58, 0.58 + i * 0.58, 0.55, 0.75, -0.3, 0.3, C.crate);
    block(kit.matte, f, 0.09 + i * 0.58, 0.54 + i * 0.58, 0.75, 0.84, -0.26, 0.26, g);
  }
  return 1;
}

// ---- the build ---------------------------------------------------------------------------------
/**
 * Build Chinatown's dressing in steps (air-perf/steps.mjs). `ground(x, z)` is the game's own ground.
 * The shops come from shops.json (make-shops.mjs), not the city's two big storefront files.
 */
export function* chinatownStreetSteps(scene, world, { quality = 'high', ground = null, roads = null } = {}) {
  const low = quality === 'low';
  const atlas = new Atlas(2048, 1024, low ? 0.5 : 1);
  const fronts = dressedFronts(housesNear(world.tiles), roads?.edges ?? [], SHOPS.shops);
  yield;
  const texture = new T.CanvasTexture(atlas.canvas);
  texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = 4;
  const std = (params) => new T.MeshStandardMaterial({ vertexColors: true, ...params });
  const mats = {
    kit: { matte: std({ roughness: 0.78 }), metal: std({ roughness: 0.42, metalness: 0.35 }), lit: std({ roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.2 }) },
    signs: new T.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.08, roughness: 0.6, name: 'chinatown:signs' }),
  };
  // The lanterns glow in their own colour.
  mats.kit.lit.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;');
  };
  mats.kit.lit.customProgramCacheKey = () => 'chinatown-lanterns-v1';
  // Three parts along Grant, each its own meshes, so what is behind the camera or far up the street is not drawn.
  const parts = PARTS.map((p) => ({ ...p, kit: new Kit(mats.kit), quads: new Quads(), box: [Infinity, Infinity, -Infinity, -Infinity], group: null }));
  const partAt = (z) => parts.find((p) => z >= p.z0);
  const root = new T.Group(); root.name = 'Chinatown'; root.visible = false; scene.add(root);
  const scheme = (key) => SIGN_COLORS[Math.floor(hashString(key) * SIGN_COLORS.length)];
  const boardSlot = (words) => {
    const colors = scheme(words.en ?? words.zh);
    return [atlas.add(`board:${words.zh}|${words.en ?? ''}`, BOARD[0], BOARD[1], (g, w, h) => paintBoard(g, w, h, words, colors)), hex(colors[2])];
  };
  const bladeSlot = (i) => {
    const zh = BLADE_WORDS[i % BLADE_WORDS.length], colors = SIGN_COLORS[i % SIGN_COLORS.length];
    return atlas.add('blade:' + zh, BLADE[0], BLADE[1], (g, w, h) => paintBlade(g, w, h, zh, colors));
  };
  const floor = (front, baseY) => {
    const [x, z] = front.point(front.width / 2, 1.2), y = ground ? ground(x, z) : baseY;
    return Number.isFinite(y) ? y : baseY;
  };
  const counts = { fronts: 0, boards: 0, named: 0, blades: 0, balconies: 0, eaves: 0, stalls: 0, temple: false };
  let n = 0;
  for (const b of fronts) {
    const seed = hashString(b.id + b.street), base = floor(b.front, b.baseY);
    const f = makeFace(b.front.origin, b.front.along, b.front.out, b.front.width, base);
    const [mx, mz] = b.front.point(b.front.width / 2), part = partAt(mz), { kit, quads } = part;
    part.box = [Math.min(part.box[0], mx), Math.min(part.box[1], mz), Math.max(part.box[2], mx), Math.max(part.box[3], mz)];
    const w = f.width, h = b.topY - base, waverly = b.street === 'Waverly Pl';
    counts.fronts++;
    // Boards: one over every shop of the front, its own name over the city's sign for a mapped shop, the words for
    // its trade for the others; a front with no shop mapped gets one board of a trade.
    const [ox, oz] = b.front.origin, [ax, az] = b.front.along, [nx, nz] = b.front.out;
    const shops = b.id === TIN_HOW.building && waverly ? [] : b.shops.map((s) => ({ ...s, u: (s.x - ox) * ax + (s.z - oz) * az, d: (s.x - ox) * nx + (s.z - oz) * nz }))
      .sort((p, q) => p.u - q.u).reduce((kept, s) => {
        // two doors closer than 2.4 m share one board: the named shop's (Eastern Bakery, not the unnamed door beside it)
        const last = kept[kept.length - 1];
        if (!last || s.u - last.u > 2.4) kept.push(s); else if (s.name && !last.name) kept[kept.length - 1] = s;
        return kept;
      }, []).slice(0, 4);
    for (let i = 0; i < shops.length; i++) {
      const s = shops[i], [slot, color] = boardSlot(s.name ? boardWords(s) : { zh: tradeWord(null, s.category), en: null });
      if (s.name && !s.moved) {
        // In the city sign's own frame (it faces the shop's heading, which can be turned from the wall), so it hides it.
        const hx = Math.sin(s.heading), hz = -Math.cos(s.heading), right = [-hz, hx];
        const gy = ground ? ground(s.x, s.z) : base;
        const own = makeFace([s.x - right[0] * COVER.half, s.z - right[1] * COVER.half], right, [hx, hz], COVER.half * 2, Number.isFinite(gy) ? gy : base);
        board(kit, quads, own, 0, COVER.half * 2, slot, color, COVER.mid - COVER.half_h, COVER.mid + COVER.half_h, COVER.ahead);
      } else {
        const room = Math.min(3.6, w - 0.6, i ? s.u - shops[i - 1].u - 0.3 : 99, i < shops.length - 1 ? shops[i + 1].u - s.u - 0.3 : 99);
        if (room < 1.6) continue;
        const c = Math.max(0.3 + room / 2, Math.min(w - 0.3 - room / 2, s.u));
        board(kit, quads, f, c - room / 2, c + room / 2, slot, color);
      }
      counts.boards++; if (s.name) counts.named++;
    }
    if (!shops.length && h > 5 && w > 3 && !(b.id === TIN_HOW.building && waverly)) {
      const room = Math.min(4.2, w - 0.6), [slot, color] = boardSlot({ zh: tradeWord(null, seed < 0.5 ? 'restaurant' : 'retail'), en: null });
      board(kit, quads, f, w / 2 - room / 2, w / 2 + room / 2, slot, color);
      counts.boards++;
    }
    // An upright sign on the upper floors, at one end of the front.
    const bladeAtStart = (seed * 7) % 1 < 0.5;
    if (h > 7.5 && (seed * 11) % 1 < (waverly ? 0.45 : 0.62) && b.id !== TIN_HOW.building) {
      const top = Math.min(h - 0.7, 8.6);
      blade(kit, quads, f, bladeAtStart ? 0.45 : w - 0.45, 4.7, top, bladeSlot(Math.floor(seed * 997)));
      counts.blades++;
    }
    // Balconies on the upper floors, clear of the upright sign.
    const rails = waverly ? RAILINGS.waverly : RAILINGS.grant;
    if (b.stories >= 3 && w >= 4.5 && b.id !== TIN_HOW.building && (seed * 13) % 1 < (waverly ? 0.85 : 0.5)) {
      const color = hex(rails[Math.floor(seed * 89) % rails.length]), floors = waverly ? 2 : 1 + ((seed * 17) % 1 < 0.25 ? 1 : 0);
      for (let k = 0; k < floors; k++) {
        const y = 4.75 + 3.2 * k;
        if (y + 1.3 > h - 0.9) break;
        balcony(kit, f, 1.3, w - 1.3, y, color, k === 0);
        counts.balconies++;
      }
    }
    // Tin How Temple: the lantern balcony on its top floor, its name over it, the eave on its roof.
    if (b.id === TIN_HOW.building && waverly) {
      const y = h - 3.4;
      balcony(kit, f, 0.6, w - 0.6, y, hex('#b8231f'), true);
      block(kit.matte, f, 0.6, w - 0.6, y + 1.03, y + 1.1, 0.74, 0.88, C.gold);
      const colors = SIGN_COLORS[0], words = { zh: TIN_HOW.zh, en: TIN_HOW.en };
      const slot = atlas.add('board:tin-how', BOARD[0], BOARD[1], (g, gw, gh) => paintBoard(g, gw, gh, words, colors));
      const room = Math.min(4.4, w - 1);
      block(kit.matte, f, w / 2 - room / 2 - 0.05, w / 2 + room / 2 + 0.05, y - 1.25, y - 0.15, 0.02, 0.16, C.gold);
      quads.rect(f, w / 2 - room / 2, w / 2 + room / 2, y - 1.2, y - 0.2, 0.17, slot);
      blade(kit, quads, f, w - 0.45, 4.7, Math.min(h - 4, 8.4), atlas.add('blade:tin-how', BLADE[0], BLADE[1], (g, gw, gh) => paintBlade(g, gw, gh, TIN_HOW.zh, colors)));
      counts.temple = true;
    }
    // A pagoda eave on the roof line.
    if ((h > 6 && h < 30 && (seed * 19) % 1 < (waverly ? 0.35 : 0.5)) || b.id === TIN_HOW.building) { eave(kit, f, w, h); counts.eaves++; }
    // Produce and dried goods outside the grocers.
    for (const s of b.shops) if (STALL_CATEGORIES.has(s.category) && ground) counts.stalls += stall(kit, s, b.front.out, b.front.along, ground, hashString(s.id));
    if (++n % 12 === 0) yield;
  }
  yield;
  texture.needsUpdate = true;
  // No shadows cast: the city's walls already shade the street, and the shadow pass would draw all of this again.
  let tris = 0;
  for (const p of parts) {
    if (!Number.isFinite(p.box[0])) continue;
    p.group = new T.Group(); p.group.name = 'Chinatown ' + p.name; root.add(p.group);
    tris += (yield* p.kit.buildSteps(p.group, 'Chinatown ' + p.name, { shadows: false })) + p.quads.triangles;
    if (p.quads.triangles) {
      const mesh = new T.Mesh(p.quads.geometry(), mats.signs);
      mesh.name = 'Chinatown signs ' + p.name; mesh.receiveShadow = true;
      p.group.add(mesh);
    }
  }
  // (hidden until the game shows it: warm() first, then update(), so the first frame with it draws no new shader)
  const meshes = () => { let k = 0; root.traverse((o) => { if (o.isMesh) k++; }); return k; };
  return {
    replacedIds: [],
    /** Upload the atlas and compile the shaders before the first frame that draws Chinatown (the race starts here:
     *  compiling the lanterns' glow in that frame cost about 50 ms on the iMac). Resolves after at most `ms`, and
     *  never rejects: a slow or failed compile only means the first frame pays for it, as before. */
    warm(renderer, camera, scene, ms = 1500) {
      const was = [root.visible, ...parts.map((q) => q.group?.visible)];
      let done;
      try {
        renderer.initTexture?.(texture);
        root.visible = true; for (const q of parts) if (q.group) q.group.visible = true; // (compile() skips what is hidden)
        done = renderer.compileAsync ? renderer.compileAsync(root, camera, scene) : Promise.resolve();
      } catch (e) {
        done = Promise.reject(e);
      } finally {
        root.visible = was[0]; parts.forEach((q, i) => { if (q.group) q.group.visible = was[i + 1]; });
      }
      return Promise.race([done.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
    },
    update(p) {
      root.visible = Math.hypot(p.x - CHINATOWN_SITE[0], p.z - CHINATOWN_SITE[1]) < VISIBLE_M;
      if (!root.visible) return;
      for (const q of parts) if (q.group) {
        const dx = Math.max(q.box[0] - p.x, 0, p.x - q.box[2]), dz = Math.max(q.box[1] - p.z, 0, p.z - q.box[3]);
        q.group.visible = Math.hypot(dx, dz) < PART_M;
      }
    },
    setWeather(id) {
      const night = id === 'night' || id === 'blue-hour';
      mats.signs.emissiveIntensity = night ? 0.7 : 0.08;
      mats.kit.lit.emissiveIntensity = night ? 1.2 : 0.2;
    },
    info() { return { ...counts, triangles: tris, meshes: meshes(), parts: parts.filter((q) => q.group).length, atlas: [atlas.canvas.width, atlas.canvas.height], atlasFull: atlas.full, slots: atlas.slots.size }; },
    dispose() {
      root.traverse((o) => o.geometry?.dispose()); root.removeFromParent();
      for (const m of Object.values(mats.kit)) m.dispose();
      mats.signs.dispose(); texture.dispose();
    },
  };
}
/** chinatownStreetSteps, all at once. */
export function createChinatownStreet(...args) { return runSteps(chinatownStreetSteps(...args)); }
