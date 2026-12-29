// Haight-Ashbury's street character on the Upper Haight (Masonic Ave to Stanyan St): the shops people
// know (Love on Haight's tie-dye front, Piedmont Boutique's legs, Ben & Jerry's on the corner with its
// 4:20 clock, the Red Victorian, Amoeba Music), original psychedelic murals, prayer flags, rainbow and
// peace flags, colourful awnings and vintage racks on the sidewalk. Render only: it adds no collision,
// and it hides no city building (every piece sits on or just in front of the city's own walls).
//
// Draw calls: one textured mesh for the signs (glowing at night), one for paint (murals, tie-dye, the
// legs' stockings), and the vertex-coloured kit batches (matte, metal, glass, lit). All share one atlas
// canvas. The whole set is hidden beyond VISIBLE_M of the camera.
import * as T from 'three';
import { buildingRecordMap } from '../city/building-records.mjs';
import { Kit, rgb, ringArea } from '../marina-landmarks/geometry.js';
import { runSteps } from '../air-perf/steps.mjs';
import {
  HERO_SHOPS, MURALS, RACK_SHOPS, HIPPIE_COLORS, haightSegments, streetFront, frontEdges, dressedBuildings, hashString,
} from './sites.mjs';

export const VISIBLE_M = 900;

const hex = (s) => rgb(parseInt(s.slice(1), 16));
const C = {
  white: rgb(0xf2eee4), cream: rgb(0xe9dcc0), ink: rgb(0x1d1b22), glass: rgb(0x2f3b44), frame: rgb(0x2a2524),
  red: rgb(0xa3202b), deepRed: rgb(0x7c1820), pink: rgb(0xe0559a), purple: rgb(0x5a2d82), sky: rgb(0x8cc8ec),
  skin: rgb(0xe8b896), shoe: rgb(0xc4161f), wood: rgb(0x7a5232), metal: rgb(0x2c2c2e), brass: rgb(0xb89249),
  interior: rgb(0xf0c27a), green: rgb(0x3d8a46), blue: rgb(0x23396e), amoeba: rgb(0x1a2f6b), yellow: rgb(0xf4c430),
};

// ---- faces -------------------------------------------------------------------------------------
/** A vertical face: u along it, y up from `base`, d out of it (toward the street). */
function makeFace(origin, along, out, width, base) {
  const point = (u, y, d = 0) => [origin[0] + along[0] * u + out[0] * d, base + y, origin[1] + along[1] * u + out[1] * d];
  // Text reads left to right for a viewer facing the wall (looking along -out): their right is (out.z, -out.x).
  const flip = along[0] * out[1] + along[1] * -out[0] < 0;
  return { point, width, base, normal: [out[0], 0, out[1]], flip, along, out };
}
function edgeFace(a, b, ccw, base) {
  const dx = b[0] - a[0], dz = b[1] - a[1], w = Math.hypot(dx, dz);
  const along = [dx / w, dz / w];
  // For a ring wound with positive ringArea, the outside of edge a->b is to the right of a->b in x-z.
  const out = ccw ? [along[1], -along[0]] : [-along[1], along[0]];
  return makeFace(a, along, out, w, base);
}
function panel(builder, f, l, r, b, t, d, color) {
  if (r <= l || t <= b) return;
  builder.quadFacing(f.point(l, b, d), f.point(r, b, d), f.point(r, t, d), f.point(l, t, d), color, f.normal);
}
function block(builder, f, l, r, b, t, d0, d1, color) {
  if (r <= l || t <= b) return;
  const ring = [f.point(l, 0, d0), f.point(r, 0, d0), f.point(r, 0, d1), f.point(l, 0, d1)].map(([x, , z]) => [x, z]);
  builder.prism(ring, f.base + b, f.base + t, color, { bottom: color });
}
function slope(builder, f, l, r, y0, d0, y1, d1, color) {
  const up = [0, 1, 0];
  builder.quadFacing(f.point(l, y0, d0), f.point(r, y0, d0), f.point(r, y1, d1), f.point(l, y1, d1), color, up);
  builder.quadFacing(f.point(l, y0, d0), f.point(r, y0, d0), f.point(r, y1, d1), f.point(l, y1, d1), color, [0, -1, 0]);
}

// ---- the atlas ---------------------------------------------------------------------------------
class Atlas {
  constructor(w, h) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.g = this.canvas.getContext('2d');
    this.x = 0; this.y = 0; this.row = 0; this.slots = new Map();
  }
  add(key, w, h, paint) {
    if (this.slots.has(key)) return this.slots.get(key);
    if (this.x + w > this.canvas.width) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > this.canvas.height) throw Error('haight atlas full at ' + key);
    const g = this.g;
    g.save(); g.translate(this.x, this.y); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    paint(g, w, h); g.restore();
    const W = this.canvas.width, H = this.canvas.height, pad = 1.5;
    const slot = { u0: (this.x + pad) / W, u1: (this.x + w - pad) / W, v0: 1 - (this.y + h - pad) / H, v1: 1 - (this.y + pad) / H };
    this.slots.set(key, slot);
    this.x += w; this.row = Math.max(this.row, h);
    return slot;
  }
}
/** Textured quads into one geometry (positions, normals, uvs). */
class Quads {
  constructor() { this.p = []; this.n = []; this.uv = []; }
  get triangles() { return this.p.length / 9; }
  vert(p, n, u, v) { this.p.push(...p); this.n.push(...n); this.uv.push(u, v); }
  tri(a, b, c, n) { this.vert(...a, n); this.vert(...b, n); this.vert(...c, n); }
  /** A rectangle on face f from (l, b) to (r, t) at d out, showing `slot` the right way round. */
  rect(f, l, r, b, t, d, slot) {
    const [a, z] = f.flip ? [r, l] : [l, r];
    const p0 = f.point(a, b, d), p1 = f.point(z, b, d), p2 = f.point(z, t, d), p3 = f.point(a, t, d);
    const n = f.normal;
    // wind so the face points along n
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ok = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0;
    const V = [[p0, slot.u0, slot.v0], [p1, slot.u1, slot.v0], [p2, slot.u1, slot.v1], [p3, slot.u0, slot.v1]];
    const order = ok ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) this.vert(V[i][0], n, V[i][1], V[i][2]);
  }
  /** A tube along `path` (3D points) with radius r[i], the slot wrapped round it (u) and along it (v). */
  tube(path, radii, slot, sides = 10) {
    const rings = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i], q = path[Math.min(i + 1, path.length - 1)], o = path[Math.max(i - 1, 0)];
      const d = new T.Vector3(q[0] - o[0], q[1] - o[1], q[2] - o[2]).normalize();
      const helper = Math.abs(d.y) < 0.9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0);
      const a = new T.Vector3().crossVectors(d, helper).normalize(), b = new T.Vector3().crossVectors(d, a);
      const ring = [];
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        const nx = a.x * c + b.x * s, ny = a.y * c + b.y * s, nz = a.z * c + b.z * s;
        ring.push({ p: [p[0] + nx * radii[i], p[1] + ny * radii[i], p[2] + nz * radii[i]], n: [nx, ny, nz], u: slot.u0 + (slot.u1 - slot.u0) * k / sides, v: slot.v0 + (slot.v1 - slot.v0) * i / (path.length - 1) });
      }
      rings.push(ring);
    }
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const a = rings[i - 1][k], b = rings[i - 1][k + 1], c = rings[i][k + 1], d = rings[i][k];
        for (const v of [a, c, b, a, d, c]) { this.p.push(...v.p); this.n.push(...v.n); this.uv.push(v.u, v.v); }
      }
    }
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

// ---- painted art (all original game art; real names as plain lettering) -----------------------
const FONT = '"Spicy Rice", "Cooper Black", Georgia, serif';
function lettering(g, text, x, y, size, fill, { stroke = null, width = 0, max = 0, font = FONT } = {}) {
  g.font = `${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  // (a canvas draws nothing for a maxWidth that is not finite: give one only when asked)
  const room = max > 0 ? [max] : [];
  if (stroke) { g.lineJoin = 'round'; g.lineWidth = width; g.strokeStyle = stroke; g.strokeText(text, x, y, ...room); }
  g.fillStyle = fill; g.fillText(text, x, y, ...room);
}
function rainbowText(g, text, x, y, size, max) {
  g.font = `${size}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
  const total = Math.min(max, g.measureText(text).width), scale = total / g.measureText(text).width;
  let cx = x - total / 2;
  [...text].forEach((ch, i) => {
    const w = g.measureText(ch).width * scale;
    g.lineWidth = 7; g.strokeStyle = '#2a1640'; g.strokeText(ch, cx, y, w + 0.01);
    g.fillStyle = HIPPIE_COLORS.rainbow[i % 6]; g.fillText(ch, cx, y, w + 0.01);
    cx += w;
  });
}
function tieDye(g, w, h, seed = 1) {
  const cx = w * (0.35 + 0.3 * ((seed * 0.37) % 1)), cy = h * 0.5, R = Math.hypot(w, h);
  const cols = HIPPIE_COLORS.rainbow;
  for (let r = R; r > 0; r -= 6) {
    const k = Math.floor(r / 22 + seed) % cols.length;
    g.fillStyle = cols[k];
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.08) {
      const wob = r + Math.sin(a * 6 + r * 0.05) * 9 + Math.sin(a * 11 - r * 0.02) * 4;
      const x = cx + Math.cos(a + r * 0.004) * wob, y = cy + Math.sin(a + r * 0.004) * wob * 0.8;
      a ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.fill();
  }
  // crinkle lines
  g.globalAlpha = 0.18; g.strokeStyle = '#ffffff'; g.lineWidth = 2;
  for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(cx + Math.cos(a + .5) * R * .3, cy + Math.sin(a + .5) * R * .3, cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke(); }
  g.globalAlpha = 1;
}
function peace(g, x, y, r, color, width) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round';
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x, y + r); g.moveTo(x, y); g.lineTo(x - r * 0.707, y + r * 0.707); g.moveTo(x, y); g.lineTo(x + r * 0.707, y + r * 0.707); g.stroke();
}
function flower(g, x, y, r, petal, centre) {
  g.fillStyle = petal;
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, r * .45, r * .28, a, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = centre; g.beginPath(); g.arc(x, y, r * .3, 0, Math.PI * 2); g.fill();
}
/** The painted pieces, by atlas key: (g, w, h) => paint the canvas area. */
export const ART = {
  'love-sign': (g, w, h) => { g.fillStyle = '#fff7e6'; g.fillRect(0, 0, w, h); rainbowText(g, 'LOVE ON HAIGHT', w / 2, h * .55, h * .62, w * .94); },
  'tie-dye-a': (g, w, h) => tieDye(g, w, h, 1),
  'tie-dye-b': (g, w, h) => tieDye(g, w, h, 4),
  'shop-interior': (g, w, h) => {
    // Back wall, two hanging lamps, shelves of goods and a counter: reads as a lit shop through glass.
    const wall = g.createLinearGradient(0, 0, 0, h); wall.addColorStop(0, '#6b4a33'); wall.addColorStop(1, '#3a281c');
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    const goods = ['#c84a3c', '#e2b23c', '#4a8a5a', '#3d6fb0', '#8a4fa8', '#e07a3a', '#e8dcc0'];
    for (let row = 0; row < 4; row++) {
      const y = h * (.2 + row * .15);
      g.fillStyle = '#2a1c12'; g.fillRect(w * .04, y + h * .1, w * .92, h * .018);
      for (let x = w * .06, k = row * 3; x < w * .92; x += w * .055, k++) {
        g.fillStyle = goods[k % goods.length]; const bh = h * (.06 + (k * 7 % 5) * .008);
        g.fillRect(x, y + h * .1 - bh, w * .04, bh);
      }
    }
    g.fillStyle = '#24170f'; g.fillRect(0, h * .8, w, h * .2);
    for (const x of [.3, .7]) {
      const glow = g.createRadialGradient(w * x, h * .08, 1, w * x, h * .08, w * .22);
      glow.addColorStop(0, 'rgba(255,226,160,.95)'); glow.addColorStop(1, 'rgba(255,226,160,0)');
      g.fillStyle = glow; g.fillRect(0, 0, w, h * .4);
    }
  },
  'peace-badge': (g, w, h) => { tieDye(g, w, h, 2); g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(w / 2, h / 2, w * .44, 0, 7); g.fill(); peace(g, w / 2, h / 2, w * .34, '#2a1640', w * .07); },
  'piedmont-sign': (g, w, h) => { g.fillStyle = '#16101c'; g.fillRect(0, 0, w, h); lettering(g, 'PIEDMONT', w / 2, h * .38, h * .44, '#ff5fb3', { stroke: '#5b0f3a', width: 6 }); lettering(g, 'BOUTIQUE', w / 2, h * .78, h * .26, '#ffe9f5', { font: 'Georgia, serif' }); },
  fishnet: (g, w, h) => {
    g.fillStyle = '#e9b898'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#141014'; g.lineWidth = 2.2;
    const s = 16;
    for (let i = -h; i < w + h; i += s) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h * .5, h); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i - h * .5, h); g.stroke(); }
  },
  'bj-sign': (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#5fb4ea'); sky.addColorStop(1, '#b9e3fa'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; for (const [x, y, r] of [[60, 30, 22], [90, 26, 28], [122, 32, 20], [380, 24, 20], [410, 20, 26], [440, 28, 18]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.fillStyle = '#3f9b3a'; g.beginPath(); g.moveTo(0, h); g.quadraticCurveTo(w * .25, h * .62, w * .5, h * .9); g.quadraticCurveTo(w * .75, h * .58, w, h * .86); g.lineTo(w, h); g.fill();
    lettering(g, 'Ben & Jerry’s', w / 2, h * .52, h * .5, '#1c2f6e', { stroke: '#ffffff', width: 8, max: w * .9 });
  },
  clock: (g, w, h) => {
    g.fillStyle = '#f7f1df'; g.beginPath(); g.arc(w / 2, h / 2, w * .47, 0, 7); g.fill();
    g.lineWidth = w * .05; g.strokeStyle = '#1b1b1b'; g.stroke();
    g.fillStyle = '#1b1b1b'; g.font = `${w * .12}px Georgia`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2 - Math.PI / 2; g.fillText(String(i), w / 2 + Math.cos(a) * w * .36, h / 2 + Math.sin(a) * w * .36); }
    // 4:20, as it has stood for years
    const hand = (a, len, wd) => { g.lineWidth = wd; g.lineCap = 'round'; g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a) * len, h / 2 + Math.sin(a) * len); g.stroke(); };
    hand((4 + 20 / 60) / 12 * Math.PI * 2 - Math.PI / 2, w * .22, w * .05);
    hand(20 / 60 * Math.PI * 2 - Math.PI / 2, w * .33, w * .03);
  },
  'redvic-sign': (g, w, h) => { g.fillStyle = '#f3ead4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7c1820'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12); lettering(g, 'The Red Victorian', w / 2, h * .54, h * .46, '#8c1a24', { font: 'Georgia, serif', max: w * .9 }); },
  'redvic-blade': (g, w, h) => { g.fillStyle = '#8c1a24'; g.fillRect(0, 0, w, h); g.fillStyle = '#f6e7c8'; g.font = `${w * .5}px Georgia`; g.textAlign = 'center'; g.textBaseline = 'middle'; [...'RED VIC'].forEach((c, i) => g.fillText(c, w / 2, (i + .6) * h / 7.2)); },
  'amoeba-sign': (g, w, h) => {
    g.fillStyle = '#16255c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5ed16f';
    g.beginPath(); for (let a = 0; a <= 6.3; a += .1) { const r = h * .36 + Math.sin(a * 5) * h * .06 + Math.sin(a * 3 + 1) * h * .04; const x = h * .55 + Math.cos(a) * r, y = h * .5 + Math.sin(a) * r; a ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill();
    g.fillStyle = '#16255c'; g.beginPath(); g.arc(h * .55, h * .48, h * .12, 0, 7); g.fill();
    lettering(g, 'amoeba', w * .47, h * .42, h * .62, '#ffffff', { font: '"Arial Rounded MT Bold", "Trebuchet MS", sans-serif', max: w * .44 });
    lettering(g, 'MUSIC', w * .84, h * .44, h * .3, '#ffd23f', { font: '"Arial Black", Arial, sans-serif', max: w * .26 });
    lettering(g, 'records · cds · movies', w * .55, h * .84, h * .13, '#cfe0ff', { font: 'Arial, sans-serif' });
  },
  'amoeba-wall': (g, w, h) => {
    g.fillStyle = '#f2ead6'; g.fillRect(0, 0, w, h);
    const cols = HIPPIE_COLORS.rainbow;
    for (let i = 0; i < 8; i++) {
      const x = (i + .5) * w / 8, y = h * .5, c = cols[i % 6];
      if (i % 2 === 0) { // a record
        g.fillStyle = '#18181c'; g.beginPath(); g.arc(x, y, h * .4, 0, 7); g.fill();
        g.strokeStyle = '#3a3a42'; g.lineWidth = 2; for (let r = .16; r < .4; r += .06) { g.beginPath(); g.arc(x, y, h * r, 0, 7); g.stroke(); }
        g.fillStyle = c; g.beginPath(); g.arc(x, y, h * .13, 0, 7); g.fill();
        g.fillStyle = '#f2ead6'; g.beginPath(); g.arc(x, y, h * .025, 0, 7); g.fill();
      } else { // music notes
        g.fillStyle = c; g.strokeStyle = c; g.lineWidth = 7;
        for (const [dx, dy] of [[-18, 14], [18, 4]]) { g.beginPath(); g.ellipse(x + dx, y + dy + 18, 13, 9, -.4, 0, 7); g.fill(); g.beginPath(); g.moveTo(x + dx + 11, y + dy + 16); g.lineTo(x + dx + 11, y + dy - 34); g.stroke(); }
        g.beginPath(); g.moveTo(x - 7, y - 20); g.lineTo(x + 29, y - 30); g.stroke();
      }
    }
  },
  'mural-flower-sun': (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#2a1a6e'); sky.addColorStop(.6, '#d0407a'); sky.addColorStop(1, '#f6a02c'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    for (let i = 14; i > 0; i--) { g.fillStyle = HIPPIE_COLORS.rainbow[i % 6]; g.beginPath(); g.arc(w * .5, h * 1.05, i * h * .07, Math.PI, 0); g.fill(); }
    g.fillStyle = '#ffe14d'; g.beginPath(); g.arc(w * .5, h * .42, h * .2, 0, 7); g.fill();
    for (let i = 0; i < 9; i++) flower(g, 30 + i * (w - 60) / 8, h * (.82 + .06 * Math.sin(i * 2)), 22 + (i % 3) * 6, HIPPIE_COLORS.rainbow[(i + 2) % 6], '#ffe14d');
  },
  'mural-rainbow-bus': (g, w, h) => {
    g.fillStyle = '#7fd0e8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { g.strokeStyle = HIPPIE_COLORS.rainbow[i]; g.lineWidth = 14; g.beginPath(); g.arc(w * .5, h * .95, h * (.75 - i * .07), Math.PI, 0); g.stroke(); }
    g.fillStyle = '#3f9b3a'; g.fillRect(0, h * .82, w, h * .18);
    // an original rounded camper van with flowers
    g.fillStyle = '#f2ece0'; g.beginPath(); g.roundRect(w * .26, h * .42, w * .48, h * .36, 30); g.fill();
    g.fillStyle = '#e8412f'; g.beginPath(); g.roundRect(w * .26, h * .6, w * .48, h * .18, [0, 0, 30, 30]); g.fill();
    g.fillStyle = '#2b4a63'; for (let i = 0; i < 4; i++) g.fillRect(w * (.3 + i * .105), h * .47, w * .085, h * .1);
    g.fillStyle = '#1b1b1b'; for (const x of [.34, .66]) { g.beginPath(); g.arc(w * x, h * .79, h * .07, 0, 7); g.fill(); }
    peace(g, w * .5, h * .69, h * .05, '#ffffff', 4);
    for (let i = 0; i < 6; i++) flower(g, w * (.08 + i * .17), h * .9, 16, HIPPIE_COLORS.rainbow[(i + 3) % 6], '#fff3a0');
  },
  'mural-peace-wave': (g, w, h) => {
    for (let i = 0; i < 18; i++) { g.fillStyle = HIPPIE_COLORS.rainbow[i % 6]; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, h - (18 - i) * h / 18 + Math.sin(x * .02 + i * .6) * 12); g.lineTo(w, h); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.arc(w * .5, h * .46, h * .3, 0, 7); g.fill();
    peace(g, w * .5, h * .46, h * .24, '#3a1a5e', 12);
    lettering(g, 'PEACE · LOVE · HAIGHT', w * .5, h * .9, h * .1, '#ffffff', { stroke: '#3a1a5e', width: 5 });
  },
  'mural-mushroom-garden': (g, w, h) => {
    g.fillStyle = '#2b1446'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { g.fillStyle = HIPPIE_COLORS.rainbow[i % 6]; g.globalAlpha = .5; g.beginPath(); g.arc((i * 97) % w, (i * 53) % (h * .6), 3 + i % 4, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    for (const [x, s, c] of [[.18, 1, '#e8412f'], [.42, 1.4, '#f39a26'], [.68, 1.1, '#7a49b8'], [.88, .8, '#2f7fd0']]) {
      g.fillStyle = '#f3e7cf'; g.fillRect(w * x - 12 * s, h * .62, 24 * s, h * .3);
      g.fillStyle = c; g.beginPath(); g.ellipse(w * x, h * .62, 60 * s, 42 * s, 0, Math.PI, 0); g.fill();
      g.fillStyle = '#ffffff'; for (let k = -1; k <= 1; k++) { g.beginPath(); g.arc(w * x + k * 28 * s, h * .62 - 22 * s + Math.abs(k) * 8 * s, 7 * s, 0, 7); g.fill(); }
    }
    g.fillStyle = '#3f9b3a'; g.fillRect(0, h * .9, w, h * .1);
  },
};

// ---- materials ---------------------------------------------------------------------------------
function materials(map) {
  const std = (params) => new T.MeshStandardMaterial({ vertexColors: true, ...params });
  return {
    kit: {
      matte: std({ roughness: .82 }), metal: std({ roughness: .42, metalness: .35 }),
      glass: std({ roughness: .08, metalness: .25, transparent: true, opacity: .32, depthWrite: false }),
      lit: std({ roughness: .7, emissive: 0xffffff, emissiveIntensity: .25 }),
    },
    signs: new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .08, roughness: .62, side: T.DoubleSide, name: 'haight:signs' }),
    paint: new T.MeshStandardMaterial({ map, roughness: .9, side: T.DoubleSide, name: 'haight:paint' }),
  };
}
function litEmissive(mat) {
  // The lit batch glows in its own vertex colour (warm shop interiors, string lights).
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;');
  };
}

// ---- pieces ------------------------------------------------------------------------------------
function shopWindow(kit, quads, f, l, r, b, t, frame = C.frame, { door = false } = {}) {
  block(kit.matte, f, l, l + .1, b, t, -.05, .08, frame);
  block(kit.matte, f, r - .1, r, b, t, -.05, .08, frame);
  block(kit.matte, f, l, r, t - .1, t, -.05, .08, frame);
  block(kit.matte, f, l, r, b, b + .08, -.05, .1, frame);
  // A painted shop behind the glass, in front of any wall panel (d ≤ .03). It is on the sign
  // material, so it glows at dusk and night like the signs.
  quads.signs.rect(f, l + .1, r - .1, b + .08, t - .1, .045, quads.slot('shop-interior'));
  panel(kit.glass, f, l + .1, r - .1, b + .08, t - .1, .07, C.glass);
  if (door) block(kit.metal, f, (l + r) / 2 - .02, (l + r) / 2 + .02, b + .1, t - .12, .05, .09, frame);
}
function awning(kit, f, l, r, y, depth, color, stripes = null) {
  const n = stripes ? Math.max(2, Math.round((r - l) / .6)) : 1;
  for (let i = 0; i < n; i++) {
    const a = l + (r - l) * i / n, b = l + (r - l) * (i + 1) / n;
    const col = stripes && i % 2 ? stripes : color;
    slope(kit.matte, f, a, b, y + .5, .05, y, depth, col);
    panel(kit.matte, f, a, b, y - .28, y, depth, col);
  }
}
function prayerFlags(kit, f, l, r, y, seed) {
  const sag = Math.min(.6, (r - l) * .03);
  const at = (u) => { const t = (u - l) / (r - l); return y - sag * 4 * t * (1 - t); };
  kit.metal.rod(f.point(l, at(l), .14), f.point(r, at(r), .14), .008, C.ink, 3);
  let k = Math.floor(seed * 5);
  for (let u = l + .25; u < r - .25; u += .36, k++) {
    const top = at(u), col = hex(HIPPIE_COLORS.prayer[k % 5]);
    panel(kit.matte, f, u - .13, u + .13, top - .34, top, .14, col);
  }
}
function stringLights(kit, f, l, r, y) {
  for (let u = l + .2; u < r - .1; u += .45) {
    const p = f.point(u, y - .12 * Math.sin((u - l) * 1.3) ** 2, .2);
    kit.b.lit.ball(p[0], p[1], p[2], .028, hex(HIPPIE_COLORS.rainbow[Math.floor(u * 2.2) % 6]), 1, 0); // 20 triangles: a 3 cm bulb
  }
}
function flagOnPole(kit, quads, f, u, y, kind) {
  const base = f.point(u, y, .05), tip = f.point(u, y + .75, 1.25);
  kit.metal.rod(base, tip, .025, C.metal, 5);
  // a cloth hanging from the pole: a face turned across the street
  const along = [f.out[0], f.out[1]];
  const cloth = makeFace([0, 0], along, [f.along[0], f.along[1]], 1, 0);
  const pts = (s, h) => [base[0] + (tip[0] - base[0]) * s, base[1] + (tip[1] - base[1]) * s - h, base[2] + (tip[2] - base[2]) * s];
  if (kind === 'rainbow') {
    for (let i = 0; i < 6; i++) {
      const col = hex(HIPPIE_COLORS.rainbow[i]);
      const q = [pts(.25, .12 * i), pts(1, .12 * i), pts(1, .12 * (i + 1)), pts(.25, .12 * (i + 1))];
      kit.matte.quadFacing(...q, col, cloth.normal); kit.matte.quadFacing(...q, col, cloth.normal.map((v) => -v));
    }
  } else {
    const q = [pts(.25, 0), pts(1, 0), pts(1, .72), pts(.25, .72)];
    kit.matte.quadFacing(...q, hex('#ffffff'), cloth.normal); kit.matte.quadFacing(...q, hex('#ffffff'), cloth.normal.map((v) => -v));
    // the peace badge on both sides
    const c = pts(.625, .36);
    const side = makeFace([c[0], c[2]], [f.out[0], f.out[1]], [f.along[0], f.along[1]], 1, c[1]);
    quads.paint.rect(side, -.3, .3, -.3, .3, .012, quads.slot('peace-badge'));
    const other = makeFace([c[0], c[2]], [f.out[0], f.out[1]], [-f.along[0], -f.along[1]], 1, c[1]);
    quads.paint.rect(other, -.3, .3, -.3, .3, .012, quads.slot('peace-badge'));
  }
}
function clothesRack(kit, x, z, heading, base, seed) {
  // heading: the way the shop faces (clockwise from north); the rack stands 1.4 m out, 1.2 m aside
  const fx = Math.sin(heading), fz = -Math.cos(heading), ax = Math.cos(heading), az = Math.sin(heading);
  const cx = x + fx * 1.1 + ax * 1.3, cz = z + fz * 1.1 + az * 1.3;
  const f = makeFace([cx - ax * .8, cz - az * .8], [ax, az], [fx, fz], 1.6, base);
  for (const u of [0, 1.6]) kit.metal.rod(f.point(u, 0, 0), f.point(u, 1.55, 0), .018, C.metal, 5);
  kit.metal.rod(f.point(0, 1.55, 0), f.point(1.6, 1.55, 0), .015, C.metal, 5);
  for (const u of [0, 1.6]) kit.metal.rod(f.point(u, .02, -.25), f.point(u, .02, .25), .015, C.metal, 4);
  let k = Math.floor(seed * 13);
  for (let u = .12; u < 1.5; u += .11, k++) {
    const col = hex([...HIPPIE_COLORS.rainbow, '#c9a46a', '#4f6d8f', '#9b3a4a', '#efe6d2'][k % 10]);
    block(kit.matte, f, u - .045, u + .045, .62 + (k % 3) * .12, 1.5, -.24, .24, col);
  }
}

// ---- heroes ------------------------------------------------------------------------------------
/** A sign board standing out from the wall (in front of the city's own fascia), its art on the front. */
function signBoard(kit, quads, f, l, r, b, t, key, color = C.ink) {
  block(kit.matte, f, l - .04, r + .04, b - .04, t + .04, .02, .38, color);
  quads.signs.rect(f, l, r, b, t, .4, quads.slot(key));
}
function loveOnHaight(kit, quads, front, base, h) {
  const f = makeFace(front.origin, front.along, front.out, front.width, base);
  const w = f.width, top = Math.min(h, 7.4);
  // the painted front: tie-dye over the whole street wall, windows set into it
  for (let u = 0, i = 0; u < w - .1; u += 4.2, i++) quads.paint.rect(f, u, Math.min(w, u + 4.2), .25, top, .03, quads.slot(i % 2 ? 'tie-dye-b' : 'tie-dye-a'));
  for (let u = 1.2, i = 0; u + 2.4 < w; u += 4.1, i++) shopWindow(kit, quads, f, u, u + 2.4, .35, 2.9, hex('#4a2a6e'), { door: i === 1 });
  signBoard(kit, quads, f, w * .18, w * .82, 3.15, 4.05, 'love-sign');
  quads.paint.rect(f, w * .5 - 1.1, w * .5 + 1.1, top - 2.6, top - .4, .06, quads.slot('peace-badge'));
  flagOnPole(kit, quads, f, 1.0, 3.9, 'rainbow');
  flagOnPole(kit, quads, f, w - 1.0, 3.9, 'peace');
  stringLights(kit, f, .4, w - .4, 3.0);
}
function piedmont(kit, quads, front, base, h) {
  const f = makeFace(front.origin, front.along, front.out, front.width, base);
  const mid = f.width * .5, l = mid - 3.2, r = mid + 3.2;
  panel(kit.matte, f, l, r, .2, 3.6, .02, C.purple);
  shopWindow(kit, quads, f, l + .3, mid - .7, .35, 2.35, C.ink);
  shopWindow(kit, quads, f, mid - .6, mid + .6, .05, 2.35, C.ink, { door: true });
  shopWindow(kit, quads, f, mid + .7, r - .3, .35, 2.35, C.ink);
  // Low and inside the purple front: the bay window above comes down to about 3.3 m and
  // the next shop's fascia starts just past the purple panel.
  signBoard(kit, quads, f, l + .3, r - .3, 2.45, 3.2, 'piedmont-sign');
  // the upstairs window the legs hang out of
  const wy = Math.min(h - 2.4, 5.4);
  block(kit.matte, f, mid - 1.5, mid + 1.5, wy - .2, wy, -.05, .35, C.white); // the sill
  block(kit.matte, f, mid - 1.5, mid - 1.35, wy, wy + 2.1, -.05, .1, C.white);
  block(kit.matte, f, mid + 1.35, mid + 1.5, wy, wy + 2.1, -.05, .1, C.white);
  block(kit.matte, f, mid - 1.5, mid + 1.5, wy + 2.1, wy + 2.25, -.05, .1, C.white);
  panel(kit.matte, f, mid - 1.35, mid + 1.35, wy, wy + 2.1, .02, C.ink);
  // two giant legs in fishnet stockings: thighs out over the sill, knees bent, calves hanging, red heels
  const slot = quads.slot('fishnet');
  for (const s of [-1, 1]) {
    const u = mid + s * .42;
    const hip = f.point(u, wy + .35, -.4), knee = f.point(u + s * .05, wy + .3, 1.15);
    const calfMid = f.point(u + s * .08, wy - .55, 1.3), ankle = f.point(u + s * .1, wy - 1.55, 1.25);
    const path = [hip, f.point(u, wy + .34, .3), knee, f.point(u + s * .06, wy + .05, 1.28), calfMid, f.point(u + s * .09, wy - 1.1, 1.3), ankle];
    quads.paint.tube(path, [.3, .28, .2, .19, .17, .12, .085], slot, 12);
    // a red patent heel: the shoe and its stiletto
    const shoe = makeFace([ankle[0] - f.along[0] * .1, ankle[2] - f.along[1] * .1], f.along, f.out, .2, ankle[1]);
    block(kit.matte, shoe, 0, .2, -.32, .04, -.06, .12, C.shoe);
    block(kit.matte, shoe, 0, .2, -.12, .02, .12, .42, C.shoe);
    block(kit.metal, shoe, .07, .13, -.44, -.18, -.06, 0, C.shoe);
  }
  prayerFlags(kit, f, .4, f.width - .4, wy + 2.7, .3);
}
/** The Ben & Jerry's storefront's point in storefronts.json (sf-b78e117a757b). */
const BJ_SHOP = [-4674.03, 2816.13];
function benAndJerrys(kit, quads, front, base, h) {
  const f = makeFace(front.origin, front.along, front.out, front.width, base);
  // the corner end is the one nearer Ashbury St (x ≈ -4688.6)
  const atEnd = Math.abs(f.point(f.width, 0)[0] + 4688.6) < Math.abs(f.point(0, 0)[0] + 4688.6);
  // The city already draws the scoop shop's own front and lit counter (storefront BJ_SHOP), so
  // this adds what it lacks: a sky-blue projecting sign at its far side and the corner clock.
  const shopU = (BJ_SHOP[0] - front.origin[0]) * front.along[0] + (BJ_SHOP[1] - front.origin[1]) * front.along[1];
  // on the corner side of the shop, over the gap before the next door, below the bay windows
  const su = atEnd ? shopU + 2.75 : shopU - 2.75;
  const s0 = f.point(su, 4.0, .05), s1 = f.point(su, 4.0, 1.95);
  kit.metal.rod(s0, s1, .025, C.metal, 5);
  for (const side of [1, -1]) {
    const blade = makeFace([s0[0], s0[2]], [f.out[0], f.out[1]], [f.along[0] * side, f.along[1] * side], 1, s0[1]);
    quads.signs.rect(blade, .15, 1.85, -.5, -.05, .02, quads.slot('bj-sign'));
  }
  // the corner clock, stuck at 4:20
  const cu = atEnd ? f.width - .35 : .35;
  const arm0 = f.point(cu, 4.55, .05), arm1 = f.point(cu, 4.55, .75);
  kit.metal.rod(arm0, arm1, .03, C.metal, 5);
  const c = f.point(cu, 4.55, 1.0);
  const face1 = makeFace([c[0], c[2]], [f.out[0], f.out[1]], [f.along[0], f.along[1]], 1, c[1]);
  const face2 = makeFace([c[0], c[2]], [f.out[0], f.out[1]], [-f.along[0], -f.along[1]], 1, c[1]);
  block(kit.metal, face1, -.38, .38, -.38, .38, -.04, .04, C.metal);
  quads.signs.rect(face1, -.33, .33, -.33, .33, .05, quads.slot('clock'));
  quads.signs.rect(face2, -.33, .33, -.33, .33, .05, quads.slot('clock'));
}
function redVictorian(kit, quads, rec, front, base) {
  const ring = rec.footprint, ccw = ringArea(ring) > 0, h = rec.topY - rec.baseY;
  // paint every street-front edge red with white trim and its windows (bays included)
  for (const [i, j] of frontEdges(ring, front)) {
    const f = edgeFace(ring[i], ring[j], ccw, base);
    if (f.width < .3) continue;
    panel(kit.matte, f, 0, f.width, 3.6, h - .45, .035, C.red);
    for (const y of [3.6, 6.9, 10.2]) if (y < h - 1) block(kit.matte, f, 0, f.width, y - .1, y + .08, 0, .1, C.white);
    block(kit.matte, f, -.05, f.width + .05, h - .6, h - .1, 0, .28, C.white);
    if (f.width > 1.4) {
      const n = Math.max(1, Math.floor(f.width / 1.9));
      for (let k = 0; k < n; k++) {
        const u = f.width * (k + .5) / n;
        for (const y of [4.3, 7.6]) {
          if (y + 2 > h - .8) continue;
          block(kit.matte, f, u - .55, u + .55, y - .1, y + 1.9, .02, .1, C.white);
          panel(kit.glass, f, u - .45, u + .45, y, y + 1.8, .11, C.glass);
          block(kit.matte, f, u - .6, u + .6, y - .16, y - .06, .02, .2, C.white);
        }
      }
    }
  }
  const f = makeFace(front.origin, front.along, front.out, front.width, base);
  panel(kit.matte, f, 0, f.width, .2, 3.6, .03, C.deepRed);
  for (let u = .4, i = 0; u + 2.2 < f.width; u += 2.6, i++) shopWindow(kit, quads, f, u, u + 2.2, .35, 2.7, C.white, { door: i === 1 });
  signBoard(kit, quads, f, f.width * .15, f.width * .85, 2.85, 3.5, 'redvic-sign');
  // the blade sign
  const bu = f.width * .92, b0 = f.point(bu, 4.4, .05), b1 = f.point(bu, 4.4, 1.0);
  const blade = makeFace([b0[0], b0[2]], [f.out[0], f.out[1]], [f.along[0], f.along[1]], 1, b0[1]);
  const bladeBack = makeFace([b0[0], b0[2]], [f.out[0], f.out[1]], [-f.along[0], -f.along[1]], 1, b0[1]);
  kit.metal.rod(b0, b1, .03, C.metal, 5);
  quads.signs.rect(blade, .15, .95, -2.7, 0, .03, quads.slot('redvic-blade'));
  quads.signs.rect(bladeBack, .15, .95, -2.7, 0, .03, quads.slot('redvic-blade'));
  prayerFlags(kit, f, .3, f.width - .3, 3.55, .7);
}
function amoeba(kit, quads, front, base, h) {
  const f = makeFace(front.origin, front.along, front.out, front.width, base);
  const w = f.width;
  panel(kit.matte, f, 0, w, .2, h - .2, .03, hex('#e9e2cf'));
  block(kit.matte, f, 0, w, h - .45, h + .05, 0, .3, C.amoeba);
  for (let u = 1, i = 0; u + 2.4 < w; u += 3.2, i++) shopWindow(kit, quads, f, u, u + 2.4, .3, 3.1, C.amoeba, { door: i % 4 === 2 });
  // records and notes painted along the wall over the windows
  for (let u = 0; u < w - .5; u += 7.5) quads.paint.rect(f, u + .1, Math.min(w, u + 7.5) - .1, 3.55, Math.min(h - .6, 3.55 + .94 * (Math.min(w, u + 7.5) - u - .2) / 8 * 1.2), .045, quads.slot('amoeba-wall'));
  // the big sign over the doors, on the parapet
  quads.signs.rect(f, w * .16, w * .84, h - .2, h + 2.9, .32, quads.slot('amoeba-sign'));
  block(kit.metal, f, w * .16, w * .84, h - .25, h + 2.95, .05, .3, C.ink);
  // posters along the wall between windows
  for (let u = 3.8, i = 0; u + .5 < w; u += 3.2, i++) quads.paint.rect(f, u - .3, u + .3, .9, 2.5, .05, quads.slot(['tie-dye-a', 'tie-dye-b', 'peace-badge'][i % 3]));
}

// ---- the build ---------------------------------------------------------------------------------
/**
 * Build the Haight's dressing in steps (air-perf/steps.mjs). `ground(x, z)` is the drawn ground; the
 * pieces stand on the sidewalk in front of each building.
 */
export function* haightStreetSteps(scene, world, { quality = 'high', ground = null, roads = null } = {}) {
  const segs = haightSegments(roads?.edges ?? []);
  const tilesNear = [];
  for (const tile of world.tiles) for (const b of tile.buildings ?? []) {
    const c = b.footprint[0];
    if (c[0] < -5330 || c[0] > -4480 || c[1] < 2700 || c[1] > 3000) continue;
    tilesNear.push(b);
  }
  const records = buildingRecordMap(world.tiles, [...HERO_SHOPS.map((s) => s.building), ...MURALS.map((m) => m.building)]);
  const low = quality === 'low';
  const atlas = new Atlas(2048, low ? 1024 : 2048);
  const scale = low ? .5 : 1;
  const sizes = {
    'love-sign': [1024, 160], 'shop-interior': [256, 256], 'tie-dye-a': [512, 512], 'tie-dye-b': [512, 512], 'peace-badge': [256, 256],
    'piedmont-sign': [512, 128], fishnet: [256, 512], 'bj-sign': [512, 128], clock: [128, 128],
    'redvic-sign': [512, 96], 'redvic-blade': [96, 448], 'amoeba-sign': [1024, 256], 'amoeba-wall': [1024, 128],
    'mural-flower-sun': [512, 256], 'mural-rainbow-bus': [512, 256], 'mural-peace-wave': [512, 256], 'mural-mushroom-garden': [512, 256],
  };
  const quads = { signs: new Quads(), paint: new Quads(), slot: (key) => atlas.add(key, Math.round(sizes[key][0] * scale), Math.round(sizes[key][1] * scale), (g, w, h) => { g.save(); g.scale(w / sizes[key][0], h / sizes[key][1]); ART[key](g, sizes[key][0], sizes[key][1]); g.restore(); }) };
  yield;
  const texture = new T.CanvasTexture(atlas.canvas);
  texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = 4;
  const mats = materials(texture);
  litEmissive(mats.kit.lit);
  const kit = new Kit(mats.kit);
  const root = new T.Group(); root.name = 'Haight Street'; root.visible = false; scene.add(root);
  const floor = (front, rec) => {
    const [x, z] = front.point(front.width / 2, 1.2);
    const y = ground ? ground(x, z) : rec.baseY;
    return Number.isFinite(y) ? y : rec.baseY;
  };
  const built = [];
  for (const spec of HERO_SHOPS) {
    const rec = records.get(spec.building);
    if (!rec) continue;
    const front = streetFront(rec.footprint, segs);
    if (!front) continue;
    const base = floor(front, rec), h = rec.topY - base;
    if (spec.kind === 'tie-dye') loveOnHaight(kit, quads, front, base, h);
    else if (spec.kind === 'legs') piedmont(kit, quads, front, base, h);
    else if (spec.kind === 'scoop') benAndJerrys(kit, quads, front, base, h);
    else if (spec.kind === 'red-vic') redVictorian(kit, quads, rec, front, base);
    else if (spec.kind === 'amoeba') amoeba(kit, quads, front, base, h);
    built.push(spec.id);
    yield;
  }
  for (const m of MURALS) {
    const rec = records.get(m.building);
    if (!rec) continue;
    const front = streetFront(rec.footprint, segs);
    if (!front) continue;
    const base = floor(front, rec), f = makeFace(front.origin, front.along, front.out, front.width, base);
    const top = Math.min(rec.topY - base - .3, 5.2);
    quads.paint.rect(f, .3, f.width - .3, .4, top, .04, quads.slot('mural-' + m.art));
    built.push(m.id);
  }
  yield;
  // the dressing along the whole stretch
  let dressed = 0;
  for (const b of dressedBuildings(tilesNear, segs)) {
    if (b.hero) continue;
    const seed = hashString(b.id), f = makeFace(b.front.origin, b.front.along, b.front.out, b.front.width, floor(b.front, { baseY: tilesNear.find((t) => t.id === b.id).baseY }));
    const w = f.width;
    if (seed < .55) awning(kit, f, .4, w - .4, 2.85, 1.1, hex(HIPPIE_COLORS.awnings[Math.floor(seed * 97) % 8]), seed < .25 ? hex('#f2eee4') : null);
    else panel(kit.matte, f, .2, w - .2, 2.9, 3.4, .06, hex(HIPPIE_COLORS.awnings[Math.floor(seed * 89) % 8]));
    if (b.stories >= 2 && (seed * 7) % 1 < .55) prayerFlags(kit, f, .3, w - .3, Math.min(b.height - 1, 6.6), seed);
    if ((seed * 13) % 1 < .3) flagOnPole(kit, quads, f, (seed * 31) % 1 < .5 ? .7 : w - .7, 3.7, (seed * 17) % 1 < .5 ? 'rainbow' : 'peace');
    if ((seed * 19) % 1 < .35) stringLights(kit, f, .4, w - .4, 2.75);
    dressed++;
  }
  for (const [id, x, z, heading] of RACK_SHOPS) clothesRack(kit, x, z, heading, ground ? ground(x, z) : 82.5, hashString(id));
  yield;
  texture.needsUpdate = true;
  const tris = (yield* kit.buildSteps(root, 'Haight Street', { shadows: !low })) + quads.signs.triangles + quads.paint.triangles;
  for (const [name, q, mat] of [['signs', quads.signs, mats.signs], ['paint', quads.paint, mats.paint]]) {
    if (!q.triangles) continue;
    const mesh = new T.Mesh(q.geometry(), mat);
    mesh.name = 'Haight Street:' + name; mesh.castShadow = !low && name === 'paint'; mesh.receiveShadow = true;
    root.add(mesh);
  }
  root.visible = true;
  const centre = [-4900, 2860];
  return {
    replacedIds: [],
    update(p) { root.visible = Math.hypot(p.x - centre[0], p.z - centre[1]) < VISIBLE_M; },
    setWeather(id) {
      const night = id === 'night' || id === 'blue-hour';
      mats.signs.emissiveIntensity = night ? .75 : .08;
      mats.kit.lit.emissiveIntensity = night ? 1.1 : .25;
    },
    info() { return { built, dressed, triangles: tris, meshes: root.children.length, atlas: [atlas.canvas.width, atlas.canvas.height] }; },
    dispose() {
      root.traverse((o) => o.geometry?.dispose()); root.removeFromParent();
      for (const m of Object.values(mats.kit)) m.dispose();
      mats.signs.dispose(); mats.paint.dispose(); texture.dispose();
    },
  };
}
/** createHaightStreet, all its steps at once. */
export function createHaightStreet(...args) { return runSteps(haightStreetSteps(...args)); }
