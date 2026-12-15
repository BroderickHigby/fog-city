// Original low-poly boats and dock parts for the Marina harbors, built in code (no files, no
// textures). Two hull types, each in a near and a far level of detail:
//  - 'sail': a 10 m masthead sloop. Hull with sheer and raked stem, boot stripe, cabin trunk with
//    window band, cockpit, spray dodger, mast with spreaders, boom under a sail cover, furled jib
//    on the forestay, backstay.
//  - 'motor': an 11 m cabin cruiser. Fuller bow, high topsides, saloon with a raked windshield and
//    window band, bow rails, swim platform, radar mast, and an optional flybridge with a bimini.
// Model space: metres, waterline at y = 0, bow toward -z, starboard +x; an instance scales the
// model to its hull's length and beam and turns it to its heading (rotation.y = -heading).
//
// Vertex attributes: position, normal, color, aPart, and on the boats aSurface. aPart: 0 fixed
// colour, 1 hull paint (takes the boat's hull colour), 2 canvas (takes its canvas colour), 3 the
// optional flybridge (dropped below the water unless the boat has one). aSurface: the surface's
// roughness and metalness (SURFACES), read by the harbor's boat material (hull-light.mjs).
import * as T from 'three';

export const REF = Object.freeze({ sail: { length: 10, beam: 3.3 }, motor: { length: 11, beam: 3.9 } });

const C = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
const WHITE = C(0xffffff);
const DECK = C(0xd9d7cf), NONSKID = C(0xc9c6bb), TEAK = C(0x7a6249);
const BOOT = C(0x1a2433), ANTIFOUL = C(0x4a1f1c), WINDOW = C(0x294454), ALUMINIUM = C(0xb9bec2);
const RIGGING = C(0x6f7478), STAINLESS = C(0xc7cbce), BLACK = C(0x202224), CABIN = C(0xeceae3);

/**
 * Roughness and metalness of each boat surface (aSurface). Polished gelcoat and gloss paint are
 * smooth dielectrics, glass smoother still; masts are anodised aluminium, rails stainless steel;
 * canvas, bottom paint and weathered teak are matte. The material adds a little per-boat spread to
 * the hull paint and rougher gloss with distance.
 */
export const SURFACES = Object.freeze({
  gelcoat: Object.freeze([0.2, 0]), cabin: Object.freeze([0.28, 0]), paint: Object.freeze([0.24, 0]),
  deck: Object.freeze([0.55, 0]), nonskid: Object.freeze([0.7, 0]), teak: Object.freeze([0.72, 0]),
  antifoul: Object.freeze([0.88, 0]), glass: Object.freeze([0.05, 0]), plastic: Object.freeze([0.45, 0]),
  canvas: Object.freeze([0.86, 0]), aluminium: Object.freeze([0.36, 0.7]), rigging: Object.freeze([0.45, 0.65]),
  stainless: Object.freeze([0.24, 0.9]), fallback: Object.freeze([0.42, 0]),
});
const SURFACE_OF = new Map([
  [WHITE, 'gelcoat'], [CABIN, 'cabin'], [DECK, 'deck'], [NONSKID, 'nonskid'], [TEAK, 'teak'],
  [BOOT, 'paint'], [ANTIFOUL, 'antifoul'], [WINDOW, 'glass'], [ALUMINIUM, 'aluminium'],
  [RIGGING, 'rigging'], [STAINLESS, 'stainless'], [BLACK, 'plastic'],
]);
/** The surface of a vertex from its colour constant and part: canvas parts (and the bimini) are canvas. */
export function surfaceFor(color, part) {
  if (part === 2 || part === 4 || (part === 3 && color === WHITE)) return SURFACES.canvas;
  return SURFACES[SURFACE_OF.get(color)] ?? SURFACES.fallback;
}

/** Collects indexed triangles with per-vertex normal, colour and part (and surface, for boats). */
class Builder {
  constructor(surfaces = false) { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.s = surfaces ? [] : null; }
  get count() { return this.p.length / 3; }
  vertex(p, n, c, part) { this.p.push(...p); this.n.push(...n); this.c.push(...c); this.k.push(part); this.s?.push(...surfaceFor(c, part)); return this.count - 1; }
  /** A flat quad a b c d (counter-clockwise seen from outside). */
  quad(a, b, c, d, color, part = 0) {
    const n = faceNormal(a, b, c);
    const o = this.count;
    for (const p of [a, b, c, d]) this.vertex(p, n, color, part);
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, color, part = 0) {
    const n = faceNormal(a, b, c), o = this.count;
    for (const p of [a, b, c]) this.vertex(p, n, color, part);
    this.i.push(o, o + 1, o + 2);
  }
  /** Box between two corners, optionally tapered at the top (top shrinks by `taper` metres each side). */
  box([x0, y0, z0], [x1, y1, z1], color, part = 0, { taper = 0, topColor = color, bottom = false, topShiftZ = 0 } = {}) {
    const b = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
    const t = [[x0 + taper, y1, z0 + taper + topShiftZ], [x1 - taper, y1, z0 + taper + topShiftZ], [x1 - taper, y1, z1 - taper], [x0 + taper, y1, z1 - taper]];
    this.quad(t[3], t[2], t[1], t[0], topColor, part);
    this.quad(t[0], t[1], b[1], b[0], color, part); // -z face
    this.quad(t[2], t[3], b[3], b[2], color, part); // +z face
    this.quad(t[1], t[2], b[2], b[1], color, part); // +x face
    this.quad(t[3], t[0], b[0], b[3], color, part); // -x face
    if (bottom) this.quad(b[0], b[1], b[2], b[3], color, part);
  }
  /** Prism with `sides` faces from point a to point b, radii ra and rb. */
  rod(a, b, ra, rb, sides, color, part = 0, cap = false) {
    const ax = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...ax);
    const u = ax.map((v) => v / len);
    const ref = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const e1 = norm(cross(u, ref)), e2 = cross(u, e1);
    const ring = (c, r, k) => { const t = (k / sides) * Math.PI * 2, s = Math.sin(t), q = Math.cos(t); return [c[0] + r * (e1[0] * q + e2[0] * s), c[1] + r * (e1[1] * q + e2[1] * s), c[2] + r * (e1[2] * q + e2[2] * s)]; };
    for (let k = 0; k < sides; k++) {
      const t0 = (k / sides) * Math.PI * 2, t1 = ((k + 1) / sides) * Math.PI * 2;
      const n0 = [e1[0] * Math.cos(t0) + e2[0] * Math.sin(t0), e1[1] * Math.cos(t0) + e2[1] * Math.sin(t0), e1[2] * Math.cos(t0) + e2[2] * Math.sin(t0)];
      const n1 = [e1[0] * Math.cos(t1) + e2[0] * Math.sin(t1), e1[1] * Math.cos(t1) + e2[1] * Math.sin(t1), e1[2] * Math.cos(t1) + e2[2] * Math.sin(t1)];
      const o = this.count;
      this.vertex(ring(a, ra, k), n0, color, part); this.vertex(ring(a, ra, k + 1), n1, color, part);
      this.vertex(ring(b, rb, k + 1), n1, color, part); this.vertex(ring(b, rb, k), n0, color, part);
      this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    if (cap) for (let k = 1; k < sides - 1; k++) this.tri(ring(b, rb, 0), ring(b, rb, k), ring(b, rb, k + 1), color, part);
  }
  /** Append an indexed smooth-shaded geometry part (from lofted rows). */
  smooth(rows, colors, parts, closeEnds = false) {
    // rows[s][r] = [x, y, z]; colors[r], parts[r] per row index along the section.
    const S = rows.length, R = rows[0].length, o = this.count;
    for (let s = 0; s < S; s++) for (let r = 0; r < R; r++) {
      const p = rows[s][r];
      const pr = rows[s][Math.max(0, r - 1)], nx = rows[s][Math.min(R - 1, r + 1)];
      const ps = rows[Math.max(0, s - 1)][r], ns = rows[Math.min(S - 1, s + 1)][r];
      const a = [nx[0] - pr[0], nx[1] - pr[1], nx[2] - pr[2]], b = [ns[0] - ps[0], ns[1] - ps[1], ns[2] - ps[2]];
      let n = norm(cross(b, a));
      if (!Number.isFinite(n[0])) n = [Math.sign(p[0]) || 1, 0, 0];
      this.vertex(p, n, colors[r], parts[r]);
    }
    for (let s = 0; s < S - 1; s++) for (let r = 0; r < R - 1; r++) {
      const a = o + s * R + r, b = a + 1, c = a + R + 1, d = a + R;
      this.i.push(a, c, b, a, d, c);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aPart', new T.Float32BufferAttribute(this.k, 1));
    if (this.s) g.setAttribute('aSurface', new T.Float32BufferAttribute(this.s, 2));
    g.setIndex(this.count > 65535 ? new T.Uint32BufferAttribute(this.i, 1) : new T.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(v) { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; }
function faceNormal(a, b, c) { return norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])); }

/**
 * A hull lofted from stations bow (u = 0) to transom (u = 1). half(u): half beam at the sheer;
 * sheer(u): deck edge height; section: [fraction of half beam, height] from the sheer down to the
 * keel, with each row's colour and part. Builds both sides, the transom and the deck.
 */
function hull(b, { length, stations, half, sheer, section, rake = 0.7, transomColor = WHITE, deckColor = DECK }) {
  const rows = [], rowsL = [];
  for (let s = 0; s <= stations; s++) {
    const u = s / stations, z = -length / 2 + u * length, hb = half(u), sh = sheer(u);
    const row = [], rowL = [];
    for (const [fx, y] of section(u, sh)) {
      // Raked stem: the lower part of the bow sits further aft.
      const zz = z + rake * Math.pow(1 - u, 6) * (1 - (y + 0.5) / (sh + 0.5));
      row.push([fx * hb, y, zz]);
      rowL.push([-fx * hb, y, zz]);
    }
    rows.push(row); rowsL.push(rowL.slice());
  }
  const sec = section(0.5, sheer(0.5));
  const colors = sec.map((q) => q[2]), parts = sec.map((q) => q[3]);
  b.smooth(rows, colors, parts);
  // Mirror side: reverse the row order so faces point outward.
  b.smooth(rowsL.map((r) => r.slice().reverse()), colors.slice().reverse(), parts.slice().reverse());
  // Transom: a flat face across the last station, facing aft.
  const last = rows.at(-1), lastL = rowsL.at(-1);
  for (let r = 0; r < last.length - 1; r++) {
    const tint = parts[r] === 1 && parts[r + 1] === 1;
    b.quad(lastL[r + 1], last[r + 1], last[r], lastL[r], tint ? transomColor : colors[r + 1], tint ? 1 : 0);
  }
  // Deck between the sheer lines.
  for (let s = 0; s < stations; s++) {
    const a = rows[s][0], c = rows[s + 1][0], aL = rowsL[s][0], cL = rowsL[s + 1][0];
    b.quad(cL, c, a, aL, deckColor);
  }
  return rows;
}

// Sewn canvas is taut at its bows and tapers off toward the ends.
function sailCover(b,z0,z1,y){
  const rows=[[0,.06,.09],[.10,.20,.28],[.40,.19,.24],[.81,.14,.19],[1,.075,.08]].map(([t,w,h])=>{
    const z=z0+t*(z1-z0);
    return [[-w,y,z],[-w*.78,y+h*.80,z],[0,y+h,z],[w*.78,y+h*.80,z],[w,y,z]];
  });
  b.smooth(rows,Array(5).fill(WHITE),Array(5).fill(2));
  for(const t of [.23,.84]){
    const z=z0+t*(z1-z0),w=.197-.082*t,h=.262-.075*t;
    b.rod([-w,y+.015,z],[-w*.78,y+h*.82,z],.013,.013,3,DECK);
  }
}

function sailboat(detail) {
  const b = new Builder(true);
  const L = REF.sail.length, B = REF.sail.beam, near = detail === 'near';
  const half = (u) => (u < 0.58 ? Math.pow(Math.sin((Math.PI / 2) * (u / 0.58)), 0.7) : 1 - 0.24 * ((u - 0.58) / 0.42) ** 1.6) * (B / 2);
  const sheer = (u) => 0.88 + 0.26 * Math.pow(1 - u, 2.4) + 0.05 * u * u;
  const section = near
    ? (u, sh) => [[1, sh, WHITE, 1], [0.91, 0.2, WHITE, 1], [0.91, 0.2, BOOT, 0], [0.87, 0.04, BOOT, 0], [0.55, -0.22, ANTIFOUL, 0], [0.0, -0.42, ANTIFOUL, 0]]
    : (u, sh) => [[1, sh, WHITE, 1], [0.88, 0.06, BOOT, 0], [0.0, -0.38, ANTIFOUL, 0]];
  const rows = hull(b, { length: L, stations: near ? 9 : 4, half, sheer, section });
  const deckAt = (z) => sheer((z + L / 2) / L);
  // Cabin trunk: off-white walls with a dark window band, sloped front.
  const cz0 = -1.9, cz1 = 1.0, cw = B * 0.33, dy = deckAt(-0.5);
  if (near) {
    b.box([-cw, dy - 0.05, cz0], [cw, dy + 0.18, cz1], CABIN, 0, { taper: 0.04 });
    b.box([-cw + 0.04, dy + 0.18, cz0 + 0.04], [cw - 0.04, dy + 0.38, cz1 - 0.04], WINDOW, 0, { taper: 0.05 });
    b.box([-cw + 0.09, dy + 0.38, cz0 + 0.12], [cw - 0.09, dy + 0.48, cz1 - 0.09], CABIN, 0, { taper: 0.03, topColor: NONSKID });
    // Spray dodger: canvas hood over the companionway.
    const hoodWidth=cw-.08, sill=dy+.31;
    const hoop=(z,h,w)=>[[-w,sill,z],[-w*.82,sill+h*.83,z+.10],[0,sill+h,z+.13],[w*.82,sill+h*.83,z+.10],[w,sill,z]];
    b.smooth([hoop(.84,.06,hoodWidth*.78),hoop(1.30,.59,hoodWidth),hoop(1.84,.56,hoodWidth)],Array(5).fill(WHITE),Array(5).fill(2));
    for(const side of [-1,1]){
      const x=side*(cw-.061);
      for(const z of [-1.35,-.47,.40])
        b.quad([x,dy+.23,z],[x,dy+.23,z+.065],[x-side*.025,dy+.34,z+.10],[x-side*.025,dy+.34,z+.035],CABIN);
      // A pair of hanging vinyl fenders catches highlights against the hull.
      for(const z of [.57,2.65]){
        const px=side*Math.min(B/2+.004,half((z+L/2)/L)+.04);
        b.rod([px,dy-.37,z],[px,dy-.06,z+.055],.072,.082,4,DECK);
        b.rod([px,dy-.06,z+.055],[px-side*.18,dy+.04,z+.14],.012,.009,3,TEAK);
      }
    }
    // Cockpit sole and coamings.
    b.box([-B * 0.3, deckAt(2.6) - 0.02, 1.05], [B * 0.3, deckAt(2.6) + 0.02, 4.1], TEAK, 0);
    b.box([-B * 0.33, deckAt(2.6), 1.0], [-B * 0.3, deckAt(2.6) + 0.22, 4.1], CABIN, 0);
    b.box([B * 0.3, deckAt(2.6), 1.0], [B * 0.33, deckAt(2.6) + 0.22, 4.1], CABIN, 0);
  } else {
    b.box([-cw,dy-.05,cz0],[cw,dy+.43,cz1+.48],WINDOW,0,{taper:.06,topColor:CABIN});
  }
  // Rig: mast stepped on the cabin top, spreaders, boom under its sail cover, forestay with the
  // furled jib, backstay.
  const mz = -1.25, mastBase = dy + 0.45, mastTop = 13.2;
  b.rod([0, mastBase, mz], [0, mastTop, mz], near ? 0.085 : 0.11, near ? 0.055 : 0.08, near ? 6 : 3, ALUMINIUM, 0, near);
  const boomY = mastBase + 0.95;
  if (near) {
    b.rod([-0.9, 8.1, mz], [0.9, 8.1, mz], 0.03, 0.03, 4, ALUMINIUM);
    b.rod([0, boomY, mz], [0, boomY - 0.05, 3.4], 0.06, 0.05, 4, ALUMINIUM);
    sailCover(b,mz+.12,3.35,boomY);
    const bowTop = [0, sheer(0.02) + 0.05, -L / 2 + 0.25];
    b.rod(bowTop, [0, mastTop - 0.2, mz], 0.022, 0.018, 3, RIGGING);
    // Furled jib: a slim canvas roll along the lower forestay.
    const jt = 0.78, jibTop = [bowTop[0], bowTop[1] + (mastTop - 0.2 - bowTop[1]) * jt, bowTop[2] + (mz - bowTop[2]) * jt];
    b.rod([bowTop[0], bowTop[1] + 0.4, bowTop[2] + (mz - bowTop[2]) * 0.04], jibTop, 0.1, 0.045, 5, WHITE, 2);
    b.rod([0, sheer(1) + 0.05, L / 2 - 0.15], [0, mastTop - 0.15, mz], 0.018, 0.016, 3, RIGGING);
    // Pulpit and stern rail tops.
    b.rod([-0.45, sheer(0.05) + 0.6, -L / 2 + 0.7], [0.45, sheer(0.05) + 0.6, -L / 2 + 0.7], 0.02, 0.02, 3, STAINLESS);
    b.rod([-B * 0.38, sheer(1) + 0.62, L / 2 - 0.25], [B * 0.38, sheer(1) + 0.62, L / 2 - 0.25], 0.02, 0.02, 3, STAINLESS);
  } else {
    b.box([-0.18, boomY, mz + 0.2], [0.18, boomY + 0.36, 3.1], WHITE, 2);
  }
  void rows;
  return b.geometry();
}

function motorboat(detail) {
  const b = new Builder(true);
  const L = REF.motor.length, B = REF.motor.beam, near = detail === 'near';
  const half = (u) => (u < 0.42 ? Math.pow(Math.sin((Math.PI / 2) * (u / 0.42)), 0.5) : 1 - 0.06 * ((u - 0.42) / 0.58)) * (B / 2);
  const sheer = (u) => 1.18 + 0.3 * Math.pow(1 - u, 2.2);
  const section = near
    ? (u, sh) => [[1, sh, WHITE, 1], [0.94, 0.34, WHITE, 1], [0.94, 0.34, BOOT, 0], [0.91, 0.08, BOOT, 0], [0.8, -0.12, ANTIFOUL, 0], [0.46, -0.36, ANTIFOUL, 0], [0, -0.5, ANTIFOUL, 0]]
    : (u, sh) => [[1, sh, WHITE, 1], [0.91, 0.08, BOOT, 0], [0, -0.45, ANTIFOUL, 0]];
  hull(b, { length: L, stations: near ? 9 : 4, half, sheer, section, rake: 0.9 });
  const deckAt = (z) => sheer((z + L / 2) / L);
  const sw = B * 0.4, z0 = -2.6, z1 = 2.4, dy = deckAt(0);
  if (near) {
    // Saloon: walls, window band, roof; the windshield leans back.
    b.box([-sw, dy - 0.05, z0], [sw, dy + 0.42, z1], CABIN, 0);
    b.box([-sw + 0.02, dy + 0.42, z0 + 0.25], [sw - 0.02, dy + 1.02, z1], WINDOW, 0, { topShiftZ: 0.45, taper: 0.03 });
    b.box([-sw - 0.06, dy + 1.02, z0 + 0.55], [sw + 0.06, dy + 1.14, z1 + 0.5], CABIN, 0, { topColor: NONSKID });
    for(const side of [-1,1]){
      for(const z of [-1.36,-.12,1.11]){
        const px=side*(sw-.025);
        b.rod([px,dy+.42,z],[px-side*.025,dy+1.03,z+.12],.046,.042,4,CABIN);
      }
      for(const z of [-3.65,-2.9,2.91]){
        const x=side*(half((z+L/2)/L)*.979);
        const corner=(height,along)=>[x+side*.021,dy-.41+height,z+side*along];
        b.quad(corner(-.065,-.11),corner(.065,-.085),corner(.065,.11),corner(-.065,.085),WINDOW);
      }
    }
    // Swim platform and transom door.
    b.box([-B * 0.44, 0.12, L / 2 - 0.05], [B * 0.44, 0.27, L / 2 + 0.75], TEAK, 0, { bottom: true });
    // Bow rails on posts.
    for (const s of [-1, 1]) {
      const ry = sheer(0.08) + 0.62;
      b.rod([s * B * 0.08, ry, -L / 2 + 0.6], [s * B * 0.4, ry - 0.08, -1.2], 0.022, 0.022, 3, STAINLESS);
      for (const z of [-L / 2 + 1.6, -2.4]) b.rod([s * half((z + L / 2) / L) * 0.86, deckAt(z), z], [s * half((z + L / 2) / L) * 0.86, deckAt(z) + 0.6, z], 0.015, 0.015, 3, STAINLESS);
    }
    // Flybridge (optional): helm console, seats and a canvas bimini on four posts.
    const fy = dy + 1.14;
    b.box([-sw + 0.15, fy, z0 + 0.9], [sw - 0.15, fy + 0.55, z1 - 0.3], CABIN, 3, { taper: 0.06 });
    b.box([-0.55, fy + 0.55, z0 + 1.1], [0.55, fy + 0.85, z0 + 1.6], WINDOW, 3);
    for (const [x, z] of [[-sw + 0.25, z0 + 1.2], [sw - 0.25, z0 + 1.2], [-sw + 0.25, z1 - 0.5], [sw - 0.25, z1 - 0.5]]) b.rod([x, fy + 0.5, z], [x, fy + 1.75, z], 0.022, 0.022, 3, STAINLESS, 3);
    b.box([-sw + 0.1, fy + 1.72, z0 + 1.0], [sw - 0.1, fy + 1.82, z1 - 0.3], WHITE, 3, { taper: 0.05 });
    // Radar mast with a dome, on the saloon roof aft.
    b.rod([0, dy + 1.14, z1 - 0.1], [0, dy + 2.0, z1 - 0.1], 0.05, 0.04, 4, WHITE);
    b.box([-0.32, dy + 2.0, z1 - 0.42], [0.32, dy + 2.18, z1 + 0.22], WHITE, 0, { taper: 0.08 });
    b.box([-0.08, dy + 2.18, z1 - 0.15], [0.08, dy + 2.32, z1 - 0.05], BLACK, 0);
  } else {
    b.box([-sw,dy-.05,z0],[sw,dy+1.08,z1+.35],WINDOW,0,{taper:.06,topShiftZ:.70,topColor:CABIN});
    b.box([-sw + 0.2, dy + 1.08, z0 + 1.0], [sw - 0.2, dy + 1.68, z1 - 0.3], CABIN, 3, { taper: 0.1 });
  }
  return b.geometry();
}

/** The boat geometries: { sail: {near, far}, motor: {near, far} }. */
export function createBoatGeometries() {
  return {
    sail: { near: sailboat('near'), far: sailboat('far') },
    motor: { near: motorboat('near'), far: motorboat('far') },
  };
}

/** Triangles in an indexed geometry. */
export const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

// ---- Docks ----------------------------------------------------------------------------------
const CONCRETE = C(0x9a9890), CONCRETE_LIGHT = C(0xaaa79d), FLOAT_SIDE = C(0x6f6d66), RUBRAIL = C(0x4b3f33);
const PEDESTAL = C(0xe4e2da), PEDESTAL_TOP = C(0x2f4a5c), GANGWAY = C(0x8d9297), PILE = C(0x5b5650), PILE_CAP = C(0xe8e6df);

/**
 * One static geometry for a harbor's floating decks, power pedestals and gangways.
 * decks: plan.decks pieces ({corners, top, kind}); gangways: plan.gangways; pedestals: [{x, z, top, heading}].
 */
export function createDockGeometry(decks, gangways, pedestals, waterY = 0) {
  const b = new Builder();
  const bottom = waterY - 0.25;
  const tops = [];
  for (const [i, d] of decks.entries()) {
    const top = d.top, rail = top - 0.11;
    const shade = i % 3 === 0 ? CONCRETE_LIGHT : CONCRETE;
    const c = d.corners.map(([x, z]) => [x, z]);
    // corners run around the rectangle; make the top counter-clockwise seen from above.
    const area = c.reduce((s, [x, z], k) => { const [x2, z2] = c[(k + 1) % 4]; return s + (x * z2 - x2 * z); }, 0);
    const ring = area > 0 ? c.slice().reverse() : c;
    const at = (k, y) => [ring[k][0], y, ring[k][1]];
    tops.push({ start: b.count, end: b.count + 4, ring });
    b.quad(at(0, top), at(1, top), at(2, top), at(3, top), shade);
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      b.quad(at(k, rail), at(k2, rail), at(k2, top), at(k, top), RUBRAIL);
      b.quad(at(k, bottom), at(k2, bottom), at(k2, rail), at(k, rail), FLOAT_SIDE);
    }
  }
  for (const p of pedestals) {
    const s = Math.sin(p.heading), q = Math.cos(p.heading);
    const local = (x, z) => [p.x + x * q - z * s, p.z + x * s + z * q];
    const pts = [local(-0.16, -0.12), local(0.16, -0.12), local(0.16, 0.12), local(-0.16, 0.12)];
    const at = (k, y) => [pts[k][0], y, pts[k][1]];
    const y0 = p.top, y1 = p.top + 0.82, y2 = p.top + 0.98;
    // The quad's own corners run counter-clockwise in (x, z) maths order, so faces wind outward
    // when the vertical faces go k2 -> k and the cap is reversed.
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      b.quad(at(k2, y0), at(k, y0), at(k, y1), at(k2, y1), PEDESTAL);
      b.quad(at(k2, y1), at(k, y1), at(k, y2), at(k2, y2), PEDESTAL_TOP);
    }
    b.quad(at(3, y2), at(2, y2), at(1, y2), at(0, y2), PEDESTAL_TOP);
  }
  for (const g of gangways) {
    const [ax, ay, az] = g.a, [bx, by, bz] = g.b, len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len, uz = (bz - az) / len, rx = -uz * (g.width / 2), rz = ux * (g.width / 2);
    // Ramp deck and its underside.
    const deck = [[ax - rx, ay, az - rz], [ax + rx, ay, az + rz], [bx + rx, by, bz + rz], [bx - rx, by, bz - rz]];
    const up = faceNormal(deck[0], deck[1], deck[2])[1] > 0;
    if (up) b.quad(...deck, GANGWAY); else b.quad(deck[3], deck[2], deck[1], deck[0], GANGWAY);
    const under = deck.map(([x, y, z]) => [x, y - 0.14, z]);
    if (up) b.quad(under[3], under[2], under[1], under[0], GANGWAY); else b.quad(...under, GANGWAY);
    for (const s of [-1, 1]) {
      const ox = rx * s, oz = rz * s;
      b.rod([ax + ox, ay + 0.95, az + oz], [bx + ox, by + 0.95, bz + oz], 0.03, 0.03, 4, STAINLESS);
      for (let t = 0; t <= 1.0001; t += 0.25) {
        const x = ax + (bx - ax) * t + ox, y = ay + (by - ay) * t, z = az + (bz - az) * t + oz;
        b.rod([x, y, z], [x, y + 0.95, z], 0.025, 0.025, 3, STAINLESS);
      }
    }
  }
  const geometry = b.geometry();
  // Vertex ranges of the walkway tops (rings in x/z), for surface UVs that follow each walkway.
  geometry.userData.deckTops = tops;
  return geometry;
}

/** One guide pile, 1 m tall unit (scaled per instance), base at y = 0. */
export function createPileGeometry() {
  const b = new Builder();
  b.rod([0, 0, 0], [0, 0.93, 0], 0.18, 0.17, 8, PILE);
  b.rod([0, 0.93, 0], [0, 1, 0], 0.175, 0.1, 8, PILE_CAP, 0, true);
  return b.geometry();
}
