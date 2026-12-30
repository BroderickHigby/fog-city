// The planting of Sutro Tower's hill, Mount Sutro and Twin Peaks (sutro-forest.json, baked by
// make-sutro-forest.mjs): blue gum eucalyptus, Monterey cypress and pine, yard trees, coyote brush.
//
// Every tree is its own shape, grown from its seed: a leaning trunk, limbs, and a crown of
// irregular lumps (no two the same size), sunlit on top and dark underneath. The leaf shader
// breaks the lumps into clumps, cuts their rims and, close by, opens gaps between leaf sprays, so
// a crown has a ragged edge and a forest has a broken canopy line, not a row of balls.
//   blue gum   20 to 50 m: a tall bare pale trunk, drooping columns of foliage, a narrow top;
//   conifer    10 to 24 m: dark flat tiers leaning away from the sea wind;
//   garden     4 to 13 m: round broadleaf yard trees in several greens (a few plum);
//   scrub      1 to 3 m: low mounds of coyote brush, sage and dry stems.
//
// Cost. The region is cut in 250 m cells. A cell builds one merged mesh per tier, when the camera
// first needs it and a few milliseconds a frame at most: full trees inside 820 m, four-lump trees
// to 1,700 m, two-lump trees beyond; scrub mounds inside 520 m only (the ground shader paints the
// drifts at every distance). One draw per cell and tier, no textures, no per-frame work but the
// tier test. Full trees of cells left far behind are freed.
//
// Order (2026-12-29). The cells used to build in the order of the list, inside the drawing of a picture, 5 ms in each. At a
// start among the trees the near ones came last, after the loading photo had gone. Now the city grows them once a frame
// (growPlantings): what the camera sees first, and the nearest of that first, tree by tree, within the time that the frame has
// for it. Behind the loading photo that is much time, and the photo waits for them (plantingsStand).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR_LITE } from '../air-perf/lite.js';

export const CELL_M = 250;
/** Tier distances from the camera to a cell's middle, metres. */
export const TIERS = Object.freeze({ near: 820, mid: 1700, scrub: 520, free: 1800 });

const PHI = (1 + Math.sqrt(5)) / 2;
const ICO_V = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]]
  .map((v) => { const l = Math.hypot(...v); return v.map((c) => c / l); });
const ICO_F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

const lin = (hex) => new THREE.Color(hex).toArray();
const pal = (top, bot) => ({ top: lin(top), bot: lin(bot) });
const PALETTE = {
  gum: [pal('#6f8058', '#232e1d'), pal('#6a7f68', '#212d25'), pal('#84875a', '#2b301b'), pal('#586b4b', '#1c261a'), pal('#778a5f', '#28331f')],
  conifer: [pal('#4a5e37', '#1b2618'), pal('#3f5433', '#182216'), pal('#566a3c', '#1f2a19')],
  garden: [pal('#6f8a45', '#26371c'), pal('#5f7d3b', '#22331a'), pal('#84934f', '#303d1e'), pal('#54744d', '#1e2f1c'), pal('#684851', '#2a1c22')],
  understory: [pal('#4c6037', '#141d0f'), pal('#445a3a', '#121b10')],
  scrub: [pal('#66773f', '#252e1a'), pal('#57683a', '#212a18'), pal('#62733c', '#232c19'), pal('#868c6c', '#383d2b'), pal('#9a8850', '#483d23')],
};
const BARK = { gum: [lin('#a79e8b'), lin('#7f7868'), lin('#8f7f68')], conifer: [lin('#55463a'), lin('#382d26')], garden: [lin('#66554a'), lin('#44382f')] };

/** A small deterministic generator (xorshift32), 0..1. */
function rng(seed) {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Points and faces that grow. In the types that the graphics chip takes, so nothing is copied number by number at the end (that was most of a cell's time). */
class Soup {
  constructor(origin) {
    this.o = origin; this.count = 0; this.at = 0; // (points, and numbers in idx)
    this.pos = new Float32Array(12288); this.nrm = new Int8Array(12288); this.col = new Uint8Array(12288); this.leaf = new Uint8Array(4096); this.idx = new Uint32Array(24576);
  }
  /** Room for so many more points and numbers in idx. */
  room(points, corners) {
    const more = (list, n) => { if (n <= list.length) return list; const out = new list.constructor(Math.max(n, 2 * list.length)); out.set(list); return out; };
    if (this.count + points > this.leaf.length) { this.leaf = more(this.leaf, this.count + points); for (const k of ['pos', 'nrm', 'col']) this[k] = more(this[k], 3 * this.leaf.length); }
    this.idx = more(this.idx, this.at + corners);
  }
}

/** An irregular foliage lump: a 12-point hull, every point pushed in or out, soft normals. */
function lump(m, cx, cy, cz, rx, ry, rz, R, p, tint, crown) {
  m.room(12, 60);
  const { pos, nrm, col, leaf, idx } = m, base = m.count, a = R() * 6.2832, ca = Math.cos(a), sa = Math.sin(a), tone = 0.84 + 0.32 * R();
  for (const v of ICO_V) {
    const k = 0.72 + 0.56 * R();
    const ux = v[0] * ca - v[2] * sa, uz = v[0] * sa + v[2] * ca, uy = v[1];
    const px = cx + ux * rx * k, py = cy + uy * ry * k, pz = cz + uz * rz * k;
    const i = m.count++, at = 3 * i;
    pos[at] = px - m.o[0]; pos[at + 1] = py - m.o[1]; pos[at + 2] = pz - m.o[2];
    // out of the lump, leaning out of the whole crown and a little up: the crown shades as one mass
    const nx = ux * 0.55 + (px - crown[0]) * crown[3], ny = uy * 0.55 + (py - crown[1]) * crown[3] + 0.14, nz = uz * 0.55 + (pz - crown[2]) * crown[3];
    const l = 127 / (Math.hypot(nx, ny, nz) || 1);
    nrm[at] = Math.round(nx * l); nrm[at + 1] = Math.round(ny * l); nrm[at + 2] = Math.round(nz * l);
    const t = Math.min(1, Math.max(0, 0.5 + 0.28 * uy + (py - crown[1]) * crown[4]));
    for (let c = 0; c < 3; c++) col[at + c] = Math.round(Math.min(255, Math.sqrt((p.bot[c] + (p.top[c] - p.bot[c]) * t) * tone * tint[c]) * 255)); // (the square root of the linear colour)
    leaf[i] = 255;
  }
  for (const i of ICO_F) idx[m.at++] = base + i;
}

/** A tapering prism from a to b (trunk or limb), open at both ends. */
function limb(m, a, b, r0, r1, sides, c0, c1, R) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
  if (L < 1e-3) return;
  const ax = [dx / L, dy / L, dz / L], u = Math.abs(ax[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let s = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
  const sl = Math.hypot(...s); s = s.map((c) => c / sl);
  const t = [ax[1] * s[2] - ax[2] * s[1], ax[2] * s[0] - ax[0] * s[2], ax[0] * s[1] - ax[1] * s[0]];
  m.room(2 * sides, 6 * sides);
  const { pos, nrm, col, leaf, idx } = m, base = m.count;
  for (let end = 0; end < 2; end++) for (let k = 0; k < sides; k++) {
    const ang = (k / sides) * 6.2832, c = Math.cos(ang), sn = Math.sin(ang), r = end ? r1 : r0, p = end ? b : a, bark = end ? c1 : c0;
    const nx = s[0] * c + t[0] * sn, ny = s[1] * c + t[1] * sn, nz = s[2] * c + t[2] * sn;
    const i = m.count++, at = 3 * i;
    pos[at] = p[0] + nx * r - m.o[0]; pos[at + 1] = p[1] + ny * r - m.o[1]; pos[at + 2] = p[2] + nz * r - m.o[2];
    nrm[at] = Math.round(nx * 127); nrm[at + 1] = Math.round(ny * 127); nrm[at + 2] = Math.round(nz * 127);
    const shade = 0.8 + 0.34 * R();
    for (let c = 0; c < 3; c++) col[at + c] = Math.round(Math.min(255, Math.sqrt(bark[c] * shade) * 255));
    leaf[i] = 0;
  }
  for (let k = 0; k < sides; k++) {
    const k1 = (k + 1) % sides;
    for (const c of [k, k1, sides + k1, k, sides + k1, sides + k]) idx[m.at++] = base + c;
  }
}

const mixv = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const treeTint = (R, spread) => [1 - spread + 2 * spread * R(), 1 - spread * 0.8 + 1.6 * spread * R(), 1 - spread + 2 * spread * R()];

/** Blue gum. detail 2 full, 1 four lumps, 0 two lumps. */
export function growGum(m, [x, y0, z, h, seed], detail) {
  const R = rng(seed * 7919 + Math.round(x * 13 + z * 7)), y = y0 - 0.6;
  const p = PALETTE.gum[Math.floor(R() * PALETTE.gum.length)], tint = treeTint(R, 0.14);
  const lx = (R() - 0.5) * 0.13 * h, lz = (R() - 0.5) * 0.13 * h, bare = h * (0.27 + 0.2 * R());
  const mid = [x + lx * 0.3 + (R() - 0.5) * 0.03 * h, y + bare, z + lz * 0.3 + (R() - 0.5) * 0.03 * h], top = [x + lx, y + h * 0.92, z + lz];
  const r0 = 0.011 * h + 0.2, bark = BARK.gum, peel = R() < 0.35 ? bark[2] : bark[1];
  const crown = [x + lx * 0.7, y + (bare + h) * 0.52, z + lz * 0.7, 0.45 / (0.2 * h), 0.85 / (h - bare)];
  if (detail === 0) {
    lump(m, x + lx * 0.8, y + h * (0.72 + 0.06 * R()), z + lz * 0.8, h * (0.12 + 0.05 * R()), h * (0.19 + 0.05 * R()), h * (0.11 + 0.05 * R()), R, p, tint, crown);
    const a = R() * 6.2832;
    lump(m, x + Math.cos(a) * h * 0.07, y + h * (0.52 + 0.08 * R()), z + Math.sin(a) * h * 0.07, h * (0.11 + 0.04 * R()), h * (0.13 + 0.05 * R()), h * 0.11, R, p, tint, crown);
    return;
  }
  limb(m, [x, y, z], mid, r0, r0 * 0.72, detail > 1 ? 5 : 3, peel, bark[0], R);
  limb(m, mid, top, r0 * 0.72, r0 * 0.18, detail > 1 ? 4 : 3, bark[0], bark[0], R);
  const n = detail > 1 ? 7 + Math.floor(R() * 4) : 4, turn = R() * 6.2832;
  for (let i = 0; i < n; i++) {
    const t = (i + R() * 0.8) / n; // 0 at the foot of the crown, 1 at the top
    const cy = y + bare * 0.94 + (h * 0.97 - bare * 0.94) * (0.1 + 0.9 * t);
    const on = mixv(mid, top, Math.min(1, Math.max(0, (cy - mid[1]) / (top[1] - mid[1]))));
    const spread = h * (0.025 + 0.1 * (1 - t) * (0.35 + 0.65 * R())), a = turn + i * 2.4 + R();
    const rx = h * (0.072 + 0.055 * R()) * (1.15 - 0.4 * t) * (detail > 1 ? 1 : 1.35), ry = rx * (1.2 + 0.7 * R());
    const cx = on[0] + Math.cos(a) * spread, cz = on[2] + Math.sin(a) * spread;
    lump(m, cx, cy - ry * 0.15, cz, rx, ry, rx * (0.8 + 0.4 * R()), R, p, tint, crown);
    if (detail > 1 && i % 3 === 1 && spread > h * 0.055) limb(m, [on[0], on[1] - h * 0.07, on[2]], [cx, cy - ry * 0.3, cz], r0 * 0.24, r0 * 0.1, 3, bark[0], bark[1], R);
  }
  // understory: the reserve's thicket of young gum, blackberry and ivy hides the feet of the trunks
  const u = PALETTE.understory[R() < 0.5 ? 0 : 1], ua = R() * 6.2832, ud = h * 0.07 * R();
  const under = [x, y + h * 0.1, z, 0.45 / (0.14 * h), 0.9 / (0.2 * h)];
  lump(m, x + Math.cos(ua) * ud, y + h * (0.07 + 0.05 * R()), z + Math.sin(ua) * ud, h * (0.1 + 0.06 * R()), h * (0.07 + 0.05 * R()), h * (0.1 + 0.05 * R()), R, u, tint, under);
}

/** Monterey cypress or pine: dark flat tiers, leaning down the wind (the sea wind is from the west). */
export function growConifer(m, [x, y0, z, h, seed], detail) {
  const R = rng(seed * 6007 + Math.round(x * 11 + z * 17)), y = y0 - 0.4;
  const p = PALETTE.conifer[Math.floor(R() * PALETTE.conifer.length)], tint = treeTint(R, 0.12);
  const wa = -0.25 + 0.8 * (R() - 0.5), wx = Math.cos(wa), wz = Math.sin(wa), lean = h * 0.13 * R();
  const bare = h * (0.2 + 0.2 * R()), r0 = 0.02 * h + 0.14, bark = BARK.conifer;
  const top = [x + wx * lean, y + h * 0.84, z + wz * lean];
  const crown = [x + wx * lean * 0.8, y + (bare + h) * 0.5, z + wz * lean * 0.8, 0.45 / (0.4 * h), 0.9 / (h - bare)];
  if (detail > 0) limb(m, [x, y, z], top, r0, r0 * 0.3, detail > 1 ? 5 : 3, bark[1], bark[0], R);
  if (detail === 0) {
    lump(m, top[0] * 0.6 + x * 0.4, y + h * 0.6, top[2] * 0.6 + z * 0.4, h * (0.32 + 0.08 * R()), h * 0.17, h * (0.28 + 0.08 * R()), R, p, tint, crown);
    lump(m, top[0], y + h * 0.83, top[2], h * (0.2 + 0.06 * R()), h * 0.13, h * 0.19, R, p, tint, crown);
    return;
  }
  const n = detail > 1 ? 5 + Math.floor(R() * 3) : 3, turn = R() * 6.2832;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.6) / n, cy = y + bare + (h * 0.94 - bare) * t, on = mixv([x, y, z], top, (cy - y) / (top[1] - y));
    const spread = h * (0.04 + 0.2 * R()) * (1 - 0.6 * t), a = turn + i * 2.2 + R() * 1.4;
    const rx = h * (0.19 + 0.12 * R()) * (1.12 - 0.45 * t) * (detail > 1 ? 1 : 1.3), ry = rx * (0.5 + 0.28 * R());
    const cx = on[0] + Math.cos(a) * spread + wx * h * 0.05 * t, cz = on[2] + Math.sin(a) * spread + wz * h * 0.05 * t;
    lump(m, cx, cy, cz, rx, ry, rx * (0.72 + 0.32 * R()), R, p, tint, crown);
    if (detail > 1 && i % 2 === 0 && spread > h * 0.1) limb(m, [on[0], on[1] - h * 0.05, on[2]], [cx, cy - ry * 0.4, cz], r0 * 0.3, r0 * 0.12, 3, bark[0], bark[1], R);
  }
}

/** A broadleaf yard tree. */
export function growGarden(m, [x, y0, z, h, seed], detail) {
  const R = rng(seed * 4409 + Math.round(x * 19 + z * 5)), y = y0 - 0.3;
  const pick = R(), p = PALETTE.garden[pick < 0.07 ? 4 : Math.floor(R() * 4)], tint = treeTint(R, 0.16);
  const bare = h * (0.24 + 0.16 * R()), r0 = 0.018 * h + 0.07, bark = BARK.garden;
  const lx = (R() - 0.5) * 0.16 * h, lz = (R() - 0.5) * 0.16 * h, top = [x + lx, y + h * 0.8, z + lz];
  const crown = [x + lx * 0.7, y + (bare + h) * 0.5, z + lz * 0.7, 0.45 / (0.34 * h), 0.9 / (h - bare)];
  if (detail === 0) {
    lump(m, x + lx * 0.7, y + h * 0.62, z + lz * 0.7, h * (0.28 + 0.06 * R()), h * (0.32 + 0.06 * R()), h * 0.28, R, p, tint, crown);
    return;
  }
  limb(m, [x, y, z], top, r0, r0 * 0.3, detail > 1 ? 4 : 3, bark[1], bark[0], R);
  const n = detail > 1 ? 3 + Math.floor(R() * 3) : 2, turn = R() * 6.2832;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, cy = y + bare + (h * 0.96 - bare) * (0.3 + 0.55 * t), a = turn + i * 2.5 + R();
    const spread = h * 0.17 * R() * (1 - 0.5 * t), rx = h * (0.2 + 0.1 * R()) * (detail > 1 ? 1 : 1.25), ry = rx * (0.78 + 0.36 * R());
    lump(m, x + lx * t + Math.cos(a) * spread, cy, z + lz * t + Math.sin(a) * spread, rx, ry, rx * (0.8 + 0.3 * R()), R, p, tint, crown);
  }
}

/** A mound of coyote brush (sage and dry stems among it). */
export function growScrub(m, [x, y, z, h, seed]) {
  const R = rng(seed * 3301 + Math.round(x * 7 + z * 23));
  const pick = R(), p = PALETTE.scrub[pick < 0.1 ? 4 : pick < 0.24 ? 3 : Math.floor(R() * 3)], tint = treeTint(R, 0.16);
  const crown = [x, y - h * 0.6, z, 0.3 / h, 0.5 / h];
  const n = 2 + (R() < 0.45 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const a = R() * 6.2832, d = i ? h * (0.5 + 0.7 * R()) : 0, rx = h * (0.8 + 0.6 * R()) * (i ? 0.75 : 1), ry = h * (0.48 + 0.26 * R()) * (i ? 0.8 : 1);
    lump(m, x + Math.cos(a) * d, y + ry * 0.5 - 0.2, z + Math.sin(a) * d, rx, ry, rx * (0.7 + 0.5 * R()), R, p, tint, crown);
  }
}

function toGeometry(m) {
  const g = new THREE.BufferGeometry(), n = m.count;
  g.setAttribute('position', new THREE.BufferAttribute(m.pos.slice(0, 3 * n), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nrm.slice(0, 3 * n), 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.col.slice(0, 3 * n), 3, true)); // square root of the linear colour
  g.setAttribute('leaf', new THREE.BufferAttribute(m.leaf.slice(0, n), 1, true));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? m.idx.slice(0, m.at) : new Uint16Array(m.idx.subarray(0, m.at)), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Leaves break into clumps and ragged rims; bark is streaked. Vertex colours hold sqrt(linear). */
export function plantingMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.FrontSide, name: 'sutro-planting' });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float leaf;\nvarying vec3 vSpWorld;\nvarying float vSpLeaf;\n' + shader.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb = color.rgb * color.rgb;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSpWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n vSpLeaf = leaf;');
    shader.fragmentShader = `varying vec3 vSpWorld;
varying float vSpLeaf;
float spHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float spNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( spHash( i ), spHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( spHash( i + vec3( 0, 1, 0 ) ), spHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( spHash( i + vec3( 0, 0, 1 ) ), spHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( spHash( i + vec3( 0, 1, 1 ) ), spHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float spPx = max( length( dFdx( vSpWorld ) ), length( dFdy( vSpWorld ) ) ); // metres a pixel
    if ( vSpLeaf > 0.5 ) {
      // leaf masses 2 m across and sprays half a metre across; each fades out before it is smaller than a pixel
      float clump = mix( spNoise( vSpWorld * 0.52 ), 0.5, smoothstep( 1.1, 3.4, spPx ) );
      float spray = mix( spNoise( vSpWorld * 2.1 + 17.0 ), 0.5, smoothstep( 0.22, 0.8, spPx ) );
      // close by, single leaf sprays 15 cm across
      float leafK = 1.0 - smoothstep( 0.03, 0.15, spPx ), leafN = spNoise( vSpWorld * 6.7 + 31.0 );
      // dark hollows between the leaf masses, bright sprays on them
      diffuseColor.rgb *= mix( 0.46, 1.24, smoothstep( 0.2, 0.74, clump + 0.5 * ( spray - 0.5 ) ) ) * mix( 1.0, 0.7 + 0.6 * leafN, leafK );
      // a ragged rim: cut each face where it turns away from the eye, by the clump pattern. The
      // true face (not the soft normal) is tested, so every lump has its own broken edge.
      vec3 spEye = normalize( vViewPosition );
      float facing = abs( dot( normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ), spEye ) );
      facing = mix( facing, abs( dot( normalize( vNormal ), spEye ) ), 0.3 );
      float rim = ( 0.14 + 0.6 * clump + 0.3 * ( spray - 0.5 ) ) * ( 1.0 - smoothstep( 1.6, 4.5, spPx ) );
      if ( facing < rim ) discard;
      // close by the lump is a shell of leaves: gaps all over it, more toward its edge
      if ( leafN + 0.4 * ( spray - 0.5 ) < leafK * ( 0.3 + 0.42 * ( 1.0 - facing ) ) ) discard;
      if ( ! gl_FrontFacing ) diffuseColor.rgb *= 0.55; // through a gap you see the shaded inside of the crown
      #if NUM_DIR_LIGHTS > 0
        // sunlight through the leaves: a crown against the sun is dim green, not black
        totalEmissiveRadiance += diffuseColor.rgb * directionalLights[ 0 ].color * max( dot( - normalize( vNormal ), directionalLights[ 0 ].direction ), 0.0 ) * 0.2;
      #endif
    } else {
      // bark: long streaks down the trunk
      diffuseColor.rgb *= 0.62 + 0.76 * mix( spNoise( vec3( vSpWorld.x * 2.6, vSpWorld.y * 0.22, vSpWorld.z * 2.6 ) ) * 0.65 + spNoise( vec3( vSpWorld.x * 9.0, vSpWorld.y * 0.8, vSpWorld.z * 9.0 ) ) * 0.35, 0.5, smoothstep( 0.2, 0.9, spPx ) );
    }
  }`);
  };
  material.customProgramCacheKey = () => 'sutro-planting-v4';
  return material;
}

const GROW = { gum: growGum, conifer: growConifer, garden: growGarden };
let sliceAt = 0, sliceMs = 0;
const _eye = new THREE.Vector3(), _mid = new THREE.Vector3();
const KINDS = ['gum', 'conifer', 'garden'];
/** Meters of hysteresis each way, so a camera on a tier line does not flip a cell every frame. */
const KEEP_M = 45;
const clock = () => (typeof performance !== 'undefined' ? performance.now() : 0);

/** One 250 m cell: builds a merged mesh per tier when the camera needs it. */
class PlantCell extends THREE.LOD {
  constructor(items, centre, material, stats) {
    super();
    this.items = items; this.material = material; this.stats = stats;
    this.trees = KINDS.reduce((n, kind) => n + items[kind].length, 0);
    this.position.set(...centre);
    this.tiers = [null, null, null];
    this.scrub = null;
    this.tier = -1;
    this.growing = null; // (the tier that is being grown: { tier, soup, kind, at }, the next item to grow)
    this.name = 'planting cell';
  }

  /** Build (or return) the mesh of a tier: 0 far, 1 mid, 2 near, 'scrub'. */
  build(tier) {
    this.grow(tier, Infinity);
    return tier === 'scrub' ? this.scrub : this.tiers[tier];
  }

  /** Grow a tier for `ms` at most, one tree at least. True once its mesh stands there. */
  grow(tier, ms) {
    if (tier === 'scrub' ? this.scrub : this.tiers[tier]) return true;
    const until = clock() + ms, kinds = tier === 'scrub' ? ['scrub'] : KINDS;
    if (this.growing?.tier !== tier) this.growing = { tier, soup: new Soup(this.position.toArray()), kind: 0, at: 0 };
    const g = this.growing;
    for (; g.kind < kinds.length; g.kind++, g.at = 0) {
      const list = this.items[kinds[g.kind]], one = tier === 'scrub' ? growScrub : GROW[kinds[g.kind]];
      while (g.at < list.length) {
        one(g.soup, list[g.at++], tier);
        if (clock() >= until && (g.at < list.length || g.kind + 1 < kinds.length)) return false;
      }
    }
    this.growing = null;
    const mesh = new THREE.Mesh(toGeometry(g.soup), this.material);
    mesh.name = tier === 'scrub' ? 'twin peaks scrub' : ['sutro forest far', 'sutro forest mid', 'sutro forest'][tier];
    mesh.castShadow = tier === 2;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.add(mesh);
    mesh.updateMatrixWorld(true);
    if (tier === 'scrub') this.scrub = mesh; else this.tiers[tier] = mesh;
    this.stats.built++;
    this.stats.triangles += g.soup.at / 3;
    return true;
  }

  free(tier) {
    const mesh = this.tiers[tier];
    if (!mesh) return;
    this.stats.triangles -= mesh.geometry.index.count / 3;
    this.remove(mesh);
    mesh.geometry.dispose();
    this.tiers[tier] = null;
  }

  /** The tier that an eye `d` meters away needs. */
  wants(d) {
    const was = this.tier;
    return d < TIERS.near + (was === 2 ? KEEP_M : was < 0 ? 0 : -KEEP_M) ? 2 : d < TIERS.mid + (was === 1 ? KEEP_M : was === 0 ? -KEEP_M : 0) ? 1 : 0;
  }

  /** Does an eye `d` meters away see its scrub mounds? */
  wantsScrub(d) { return this.items.scrub.length > 0 && d < TIERS.scrub + (this.scrub?.visible ? KEEP_M : 0); }

  /** What an eye `d` meters away needs of it and does not have yet, or null. */
  lacks(d) {
    const want = this.wants(d);
    return this.trees && !this.tiers[want] ? want : this.wantsScrub(d) && !this.scrub ? 'scrub' : null;
  }

  /** The renderer calls this once a frame (THREE.LOD): choose the tier. Where nobody grows the planting (a page without the city), build it, too, within the frame's slice. */
  update(camera) {
    const d = _eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(_mid.setFromMatrixPosition(this.matrixWorld));
    if (!this.parent?.userData.tended) {
      const now = clock();
      if (now - sliceAt > 14) { sliceAt = now; sliceMs = 0; }
      for (let tier; sliceMs < 5 && (tier = this.lacks(d)) !== null;) { const t = clock(); this.build(tier); sliceMs += clock() - t; }
    }
    const want = this.wants(d);
    if (this.tiers[want]) this.tier = want;
    for (let i = 0; i < 3; i++) if (this.tiers[i]) this.tiers[i].visible = i === this.tier;
    if (this.scrub) this.scrub.visible = this.wantsScrub(d);
    if (this.tiers[2] && this.tier !== 2 && d > TIERS.free) this.free(2);
  }
}

/** Every planting of the page: the forest of Sutro's hill, the canopy of the Presidio's bluff. */
const plantings = new Set();
/** A cell's trees stand within this many meters of its middle: half the diagonal of its square, and the height of the tallest. */
const CELL_REACH_M = CELL_M * Math.SQRT1_2 + 50;
const _view = new THREE.Frustum(), _pv = new THREE.Matrix4(), _ball = new THREE.Sphere(new THREE.Vector3(), CELL_REACH_M);

/** The cells that lack trees for this camera: [{ cell, d, seen }], those that it sees first, and the nearest of them first. */
function lacking(camera) {
  const out = [];
  if (!camera || !plantings.size) return out;
  _view.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const group of plantings) {
    let top = group;
    while (top.parent) top = top.parent;
    if (!top.isScene) continue; // (its landmark is not placed yet, or it is gone)
    if (!group.userData.tended) { group.updateWorldMatrix(true, true); group.userData.tended = true; }
    for (const cell of group.children) {
      if (!(cell instanceof PlantCell)) continue;
      const d = _eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(_ball.center.setFromMatrixPosition(cell.matrixWorld));
      if (cell.lacks(d) !== null) out.push({ cell, d, seen: _view.intersectsSphere(_ball) });
    }
  }
  return out.sort((a, b) => b.seen - a.seen || a.d - b.d);
}

/** Once a frame: grow what the camera lacks. `time()`: how many ms it may take, asked only when something is to be grown. Returns the ms it took. */
export function growPlantings(camera, time) {
  const list = lacking(camera), ms = list.length ? time() : 0;
  if (!(ms > 0)) return 0;
  const start = clock();
  for (const { cell, d } of list) {
    for (let tier; (tier = cell.lacks(d)) !== null;) {
      const left = ms - (clock() - start);
      if (left <= 0 || !cell.grow(tier, left)) return clock() - start;
    }
  }
  return clock() - start;
}

/** Does every tree that this camera sees stand there, in the form for its distance? (Those beyond TIERS.mid are a line on a far hill: they may come later.) */
export const plantingsStand = (camera) => !lacking(camera).some(({ d, seen }) => seen && d < TIERS.mid);

/**
 * air-perf 2: when the camera is past every cell's far line (the whole forest at its far tier: some 50 draws
 * of one material seen from the city), the cells' far meshes are drawn as one merged mesh. Built once every
 * cell has made its far tier; until then, and nearer, the cells draw themselves as before. Off with
 * ?quality=cinema, ?trailer=, ?airLite=0.
 */
class FarForest extends THREE.LOD {
  constructor(group, material, stats) {
    super();
    this.group = group; this.material = material; this.stats = stats;
    this.name = 'sutro forest far (merged)';
    this.mesh = null; this.on = false;
    this.centre = new THREE.Vector3(); this.radius = 0;
  }
  measure() {
    if (this.cells) return this.cells;
    const cells = (this.cells = this.group.children.filter((c) => c instanceof PlantCell));
    const box = new THREE.Box3();
    for (const c of cells) box.expandByPoint(c.position);
    box.getCenter(this.centre);
    this.radius = box.getSize(new THREE.Vector3()).length() / 2 + CELL_M * 0.71;
    return cells;
  }
  update(camera) {
    const cells = this.measure();
    _eye.setFromMatrixPosition(camera.matrixWorld);
    this.group.updateWorldMatrix(true, false);
    _mid.copy(this.centre).applyMatrix4(this.group.matrixWorld);
    const allFar = _eye.distanceTo(_mid) - this.radius > TIERS.mid + 50;
    if (allFar && !this.mesh && cells.every((c) => c.tiers[0] || !(c.items.gum.length + c.items.conifer.length + c.items.garden.length))) {
      const parts = cells.filter((c) => c.tiers[0]).map((c) => c.tiers[0].geometry.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(c.position.x, c.position.y, c.position.z)));
      const merged = parts.length ? mergeGeometries(parts, false) : null;
      for (const g of parts) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        this.mesh = new THREE.Mesh(merged, this.material);
        this.mesh.name = 'sutro forest far (one draw)';
        this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false;
        this.mesh.visible = false;
        this.add(this.mesh);
        this.mesh.updateMatrixWorld(true);
      }
    }
    const on = allFar && Boolean(this.mesh);
    if (on !== this.on) {
      this.on = on;
      if (this.mesh) this.mesh.visible = on;
      for (const c of cells) c.visible = !on;
    }
  }
}

/** The whole planting as one group of cells. `data`: { gum, conifer, garden, scrub } of [x, y, z, h, seed]. */
export function createPlanting(data) {
  const group = new THREE.Group();
  group.name = 'Mount Sutro forest';
  const material = plantingMaterial(), cells = new Map();
  const stats = { cells: 0, built: 0, triangles: 0, gum: 0, conifer: 0, garden: 0, scrub: 0 };
  for (const kind of ['gum', 'conifer', 'garden', 'scrub']) {
    for (const it of data[kind] ?? []) {
      const cx = Math.floor(it[0] / CELL_M), cz = Math.floor(it[2] / CELL_M), key = cx + ',' + cz;
      if (!cells.has(key)) cells.set(key, { cx, cz, y: 0, n: 0, gum: [], conifer: [], garden: [], scrub: [] });
      const cell = cells.get(key);
      cell[kind].push(it); cell.y += it[1]; cell.n++;
      stats[kind]++;
    }
  }
  for (const cell of cells.values()) group.add(new PlantCell(cell, [(cell.cx + 0.5) * CELL_M, cell.y / cell.n, (cell.cz + 0.5) * CELL_M], material, stats));
  stats.cells = cells.size;
  if (AIR_LITE && cells.size > 1) group.add(new FarForest(group, material, stats));
  group.userData.stats = stats;
  plantings.add(group);
  /** It is gone for good. */
  group.userData.dispose = () => {
    plantings.delete(group);
    group.removeFromParent();
    group.traverse((o) => o.geometry?.dispose());
    material.dispose();
  };
  /** Build one tier of every cell at once (tests, and a camera that cannot wait). */
  group.userData.buildAll = (tier) => { for (const cell of group.children) if (cell instanceof PlantCell && (tier !== 'scrub' || cell.items.scrub.length)) cell.build(tier); };
  return group;
}
