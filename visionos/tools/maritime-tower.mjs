// One Maritime Plaza (300 Clay St) as the game builds it over its survey footprint
// (waterfront/city-facades/maritime-plaza.js `maritimeTower`): the steel frame of braced tiers,
// columns and louvered crown, and the curtain wall behind it, which the game paints in a shader of
// its own (maritime-glazing.js `curtainWall`: 40 lights on the long walls, 20 on the short ones,
// 24 floors, the spandrel glass above .58 of each floor, mullions and rails).
//
// The frame is the game's own instanced boxes, taken to the tower's place one box at a time. The
// curtain's paint is the shader's, drawn into a picture of its 40 by 24 panes (each pane's seed, the
// spandrel's shade, the mullions and rails each pixel covers); its reflections of the neighbouring
// towers and the sky turn with the eye, which a picture cannot, so the picture holds the glass as it
// reflects the sky a little above the horizon (`SKY_RAY_Y`), and RealityKit's own reflections of its
// environment come on top at the game's roughness.
//
// Used by export-scene.mjs, which writes it as a landmark (`maritime-tower.fcm`) drawn where it stands.
import { BoxGeometry, Color, Matrix3, Matrix4, Vector3 } from 'three';
import { maritimeTower, maritimeTile } from '../../waterfront/city-facades/maritime-plaza.js';
import { encodePNG } from './fcmesh.mjs';

export const MARITIME_SOURCE = 'waterfront/city-facades/maritime-plaza.js';
export const MARITIME_ID = 'one-maritime-plaza';

/** The curtain wall's grid as maritime-glazing.js paints it. */
export const CURTAIN = Object.freeze({
  sill: 12.2, floor: 4.38333, floors: 24,
  // (lights across: `mpGlass.x > 50.0 ? mpGlass.x/40.0 : mpGlass.x/20.0`)
  longLights: 40, shortLights: 20, longOver: 50,
  spandrel: 0.58, mullion: 0.016, rail: 0.010, spandrelRail: 0.008,
  skyLow: [0.049, 0.079, 0.120], skyHigh: [0.028, 0.052, 0.092],
  seedLow: 0.92, seedHigh: 1.09, spandrelShade: 0.69, spandrelAdd: [0.010, 0.013, 0.016],
  frame: [0.092, 0.101, 0.105], roughness: 0.52,
});
/** The reflected ray's height the picture holds the glass at (the shader's sky gradient runs 0 to 1). */
export const SKY_RAY_Y = 0.4;
/** The picture's pixels a pane, across and up (a long wall's pane is 1.8 m by 4.4 m). */
export const PANE_PX = [24, 48];
const SUPER = 3;

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** maritime-glazing.js curtainWall at a panel coordinate (lights across, floors up), its sky at SKY_RAY_Y; linear rgb. */
export function curtainColour(px, py, pixel = [0, 0]) {
  const C = CURTAIN;
  const cell = [Math.floor(px), Math.floor(py)], fy = fract(py);
  const paneSeed = fract(Math.sin(cell[0] * 18.371 + cell[1] * 24.675) * 1920.13);
  const k = smoothstep(0, 1, SKY_RAY_Y);
  const reflected = C.skyLow.map((v, i) => v + (C.skyHigh[i] - v) * k);
  const opaque = smoothstep(C.spandrel - pixel[1] * 0.5, C.spandrel + Math.max(0.001, pixel[1]) * 0.5, fy);
  let glass = reflected.map((v) => v * (C.seedLow + (C.seedHigh - C.seedLow) * paneSeed));
  glass = glass.map((v, i) => v + (v * C.spandrelShade + C.spandrelAdd[i] - v) * opaque);
  const gridLine = (coord, halfWidth, p) => {
    const d = Math.abs(fract(coord + 0.5) - 0.5), w = Math.max(0.001, p);
    return 1 - smoothstep(halfWidth - w * 0.5, halfWidth + w * 0.5, d);
  };
  const vertical = gridLine(px, C.mullion, pixel[0]);
  const rail = Math.max(gridLine(py, C.rail, pixel[1]), gridLine(py - C.spandrel, C.spandrelRail, pixel[1]));
  const f = Math.max(vertical, rail);
  return glass.map((v, i) => v + (C.frame[i] - v) * f);
}

/**
 * The curtain's picture: the long wall's 40 lights across (the short walls take the first 20) and
 * the 24 floors up, its first row the top floor's; each pixel the mean of SUPER x SUPER samples of
 * the shader with its lines at their own width (no pixel blur of their own), sRGB.
 */
export function curtainPicture() {
  const C = CURTAIN, W = C.longLights * PANE_PX[0], H = C.floors * PANE_PX[1];
  const px = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = [0, 0, 0];
    for (let j = 0; j < SUPER; j++) for (let i = 0; i < SUPER; i++) {
      const u = (x + (i + 0.5) / SUPER) / PANE_PX[0], v = C.floors - (y + (j + 0.5) / SUPER) / PANE_PX[1];
      const c = curtainColour(u, v);
      for (let k = 0; k < 3; k++) sum[k] += c[k];
    }
    for (let k = 0; k < 3; k++) px[(y * W + x) * 3 + k] = Math.round(linearToSrgb(Math.min(1, sum[k] / (SUPER * SUPER))) * 255);
  }
  return { width: W, height: H, png: encodePNG(W, H, 3, px) };
}

/**
 * The tower as an FCMesh model ({ nodes, materials, images }) about its footprint's middle on the
 * ground plane (y as the game's: the grade, the sill and the roof are world heights), and that
 * middle (`centre`, the landmark's place). Frame boxes in the frame's steel, the curtain's four
 * boxes in the picture: u across in long-wall lights / 40, v up in floors / 24, as the shader's
 * `mpGlass` measures them.
 */
export function maritimeModel() {
  const tower = maritimeTower();
  const box = new BoxGeometry();
  const pos = box.attributes.position, nrm = box.attributes.normal, index = box.index.array;
  const widths = tower.geometry.attributes.curtainWidth.array;
  const steel = new Color(), m = new Matrix4(), n = new Matrix3(), p = new Vector3(), q = new Vector3();
  // the footprint's middle: the curtain boxes' centres
  const mid = new Vector3(), count = { curtain: 0 };
  for (let i = 0; i < tower.count; i++) if (widths[i] > 0) { tower.getMatrixAt(i, m); mid.add(p.setFromMatrixPosition(m)); count.curtain++; }
  mid.divideScalar(count.curtain); mid.y = 0;
  const C = CURTAIN;
  const parts = [{ material: 0, positions: [], normals: [], uvs: null, indices: [] }, { material: 1, positions: [], normals: [], uvs: [], indices: [] }];
  let tint = null;
  for (let i = 0; i < tower.count; i++) {
    tower.getMatrixAt(i, m); n.getNormalMatrix(m);
    const width = widths[i], part = parts[width > 0 ? 1 : 0], base = part.positions.length / 3;
    if (!(width > 0)) {
      tower.getColorAt(i, steel);
      // (every member but the curtain is the frame's one steel)
      if (tint && tint.some((v, k) => Math.abs(v - steel.toArray()[k]) > 1e-6)) throw new Error('maritime-plaza.js: the frame has more than one steel');
      tint = steel.toArray();
    }
    const lights = width > C.longOver ? C.longLights : C.shortLights;
    for (let v = 0; v < pos.count; v++) {
      p.fromBufferAttribute(pos, v); const lx = p.x;
      p.applyMatrix4(m);
      q.fromBufferAttribute(nrm, v).applyMatrix3(n).normalize();
      part.positions.push(p.x - mid.x, p.y, p.z - mid.z);
      part.normals.push(q.x, q.y, q.z);
      if (part.uvs) part.uvs.push((lx + 0.5) * lights / C.longLights, (p.y - C.sill) / C.floor / C.floors);
    }
    for (const k of index) part.indices.push(base + k);
  }
  const material = (name, base, extra) => ({
    name, base: [...base, 1], baseTex: null, metallic: 0.12, roughness: 0.74, mrTex: null, normalTex: null, normalScale: 1, occlusionTex: null,
    emissive: [0, 0, 0], emissiveTex: null, alpha: 'opaque', cutoff: 0.5, doubleSided: false, clearcoat: 0, clearcoatRoughness: 0, wrap: 'clamp', uvSet: 0, ...extra,
  });
  const picture = curtainPicture();
  return {
    centre: [mid.x, 0, mid.z], tile: maritimeTile, boxes: tower.count, curtains: count.curtain, picture,
    model: {
      images: [{ name: 'maritime-curtain', bytes: picture.png, mime: 'image/png' }],
      materials: [material('maritime-steel', tint), material('maritime-curtain', [1, 1, 1], { baseTex: 0, roughness: C.roughness })],
      nodes: [{ name: MARITIME_ID, parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], extras: null, parts }],
    },
  };
}
