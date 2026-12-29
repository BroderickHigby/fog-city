import { LOT_NORTH_V, forEachParkingQuad, westDrive } from '../presidio/old-mason-parking.mjs';
// Draws the Presidio frontages from site.mjs: the seven 1917 warehouses on their DataSF
// footprints (painted board-and-batten siding, multi-pane windows, sliding freight doors, gable roofs with red
// tile coping), the Fast Pet storefront at 1188 with its deck and painted wall signs, the East
// Beach lot (asphalt, stall lines, beach curb, bollards), the curb cuts at the two drives, the Bay
// Trail and East Crissy Trail, and the welcome sign. Every texture is painted here on a canvas:
// no image, logo or text is copied from a source. Original, stylised architecture.
//
// createPresidioFrontagesView(scene, presidio, { ground, renderer, quality })
//   presidio: createPresidioSite(...) from site.mjs; ground(x, z): the drawn ground height
//   (meshGroundHeight on the waterfront world). Returns { group, update(car), setWeather(id),
//   info(), dispose() }. Road furniture hides past 1.1 km. Building shells stay visible along the approach.
import * as T from 'three';
import { runSteps } from '../air-perf/steps.mjs';
import { curbGeometry, CURB_HEIGHT } from '../curbs.mjs';
import { spendLists } from '../spent-lists.mjs';
import { toUV, fromUV, rectRing, CRISSY_CAMPUS, STORE, LOT, AXIS } from './site.mjs';

const RIBBON_LIFT = 0.15; // pipeline road ribbons sit this far above the drawn ground
const LOT_LIFT = 0.162, STRIPE_LIFT = 0.176, CRISSY_LIFT = 0.07;
const BAY = 4.4; // warehouse bay, m: the facade texture holds three bays
const FACADE_W = 3 * BAY, FACADE_H = 6.4, GABLE_H = 9.0;
const DETAIL_RADIUS_M = 1100, BUILDING_RADIUS_M = 3000;

// ---------------------------------------------------------------------------
// Canvas textures (all original)

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296);
}
function finish(c, renderer, repeat = true) {
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
  t.needsUpdate = true;
  return t;
}
/** Light stucco and vertical board-and-batten are distinct wall finishes in the HABS survey. */
function warehouseFinish(g, w, h, ppm, rand, stucco) {
  g.fillStyle = stucco ? '#e4ddd0' : '#e6e2d6';
  g.fillRect(0, 0, w, h);
  if (stucco) {
    for (let i = 0; i < 3400; i++) {
      g.fillStyle = 'rgba(95,83,61,0.09)';
      g.fillRect(rand() * w, rand() * h, 2, 1);
    }
    return;
  }
  for (let x = 0; x < w; x += ppm * 0.3) {
    g.fillStyle = 'rgba(78,68,56,0.22)';
    g.fillRect(x, 0, ppm * 0.035, h);
    g.fillStyle = 'rgba(255,252,240,0.57)';
    g.fillRect(x + ppm * 0.035, 0, ppm * 0.045, h);
  }
}
function window6(g, x, y, w, h) {
  g.fillStyle = '#f3efe4';
  g.fillRect(x - 8, y - 8, w + 16, h + 16); // casing
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#2c3a40'); grad.addColorStop(0.55, '#46565b'); grad.addColorStop(1, '#22292c');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.fillStyle = '#f3efe4';
  const cols = 3, rows = 4;
  for (let i = 1; i < cols; i++) g.fillRect(x + (w * i) / cols - 2, y, 4, h);
  for (let j = 1; j < rows; j++) g.fillRect(x, y + (h * j) / rows - (j === rows / 2 ? 4 : 2), w, j === rows / 2 ? 8 : 4);
  g.fillStyle = '#d9d2c2';
  g.fillRect(x - 12, y + h + 8, w + 24, 10); // sill
}
/** The rehabilitated loading bays have glazed infill beside the retained, painted sliding leaves. */
function freightDoor(g, x, y, w, h) {
  g.fillStyle = '#4d4b44';
  g.fillRect(x - 4, y - 7, w + 9, 4);
  g.fillStyle = '#354348';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#cad0cd';
  for (const fraction of [0.02, 0.27, 0.51]) g.fillRect(x + w * fraction, y, 4, h);
  g.fillRect(x, y + h * 0.65, w * 0.54, 4);
  const leaf = x + w * 0.54, width = w * 0.46;
  g.fillStyle = '#d6d2c6';
  g.fillRect(leaf, y, width, h);
  g.strokeStyle = '#eeeade'; g.lineWidth = 5;
  g.strokeRect(leaf + 2, y + 3, width - 4, h - 6);
  g.beginPath();
  g.moveTo(leaf + 4, y + h * 0.56); g.lineTo(leaf + width - 4, y + 5);
  g.moveTo(leaf, y + h * 0.58); g.lineTo(leaf + width, y + h * 0.58); g.stroke();
}
function glazedDoor(g, x, y, w, h) {
  g.fillStyle = '#eeeade'; g.fillRect(x - 5, y - 5, w + 10, h + 5);
  g.fillStyle = '#475253'; g.fillRect(x, y, w, h);
  g.fillStyle = '#c9c7ba'; g.fillRect(x, y + h * 0.66, w, h * 0.34);
  g.fillRect(x + w * 0.49, y, 3, h);
}
function facadeTexture(renderer, type = 'loading') {
  const ppm = 64, [c, g] = canvas(Math.round(FACADE_W * ppm), Math.round(FACADE_H * ppm));
  const yAt = (m) => c.height - m * ppm;
  warehouseFinish(g, c.width, c.height, ppm, rng(1917), type === 'stucco');
  g.fillStyle = '#a69e90'; g.fillRect(0, yAt(0.48), c.width, ppm * 0.48);
  for (const x of [0.95,2.28,5.35,6.68]) window6(g, x * ppm, yAt(3.9), ppm * 1.04, ppm * 1.72);
  if (type === 'loading') freightDoor(g, 9.1 * ppm, yAt(3.95), ppm * 3.65, ppm * 3.22);
  else glazedDoor(g, 10.2 * ppm, yAt(3.25), 1.45 * ppm, 2.78 * ppm);
  const texture = finish(c, renderer);
  texture.wrapT = T.ClampToEdgeWrapping;
  return texture;
}
function gableTexture(renderer, stucco = false) {
  const ppm = 48, W = 21, [c, g] = canvas(W * ppm, GABLE_H * ppm);
  const yAt = (m) => c.height - m * ppm;
  warehouseFinish(g, c.width, c.height, ppm, rng(1188), stucco);
  g.fillStyle = '#aaa297'; g.fillRect(0, yAt(0.48), c.width, 0.48 * ppm);
  for (const x of stucco ? [1.9, 5.3, 8.7, 12.1, 15.5, 18.5] : [2.0, 3.45, 15.6, 17.05]) {
    window6(g, x * ppm, yAt(3.95), 1.12 * ppm, 1.80 * ppm);
  }
  if (!stucco) freightDoor(g, 8.6 * ppm, yAt(3.9), 3.8 * ppm, 3.16 * ppm);
  return finish(c, renderer, false);
}
function roofTexture(renderer, color, seed, skylights = true) {
  const ppm = 40, size = 13.2, [c, g] = canvas(Math.round(size * ppm), Math.round(size * ppm)), rand = rng(seed);
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  // Standing seams down the slope (texture v runs up the slope, u along the ridge).
  for (let x = 0; x < c.width; x += 0.55 * ppm) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x, 0, 2, c.height); g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + 2, 0, 2, c.height); }
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(0,0,0,${rand() * 0.06})`; g.fillRect(rand() * c.width, rand() * c.height, 30 + rand() * 160, 10 + rand() * 60); }
  // Skylights from the rehabilitation, one per 6.6 m.
  for (const x of skylights ? [2.1, 8.7] : []) {
    g.fillStyle = '#d7dde0'; g.fillRect(x * ppm, 4.2 * ppm, 1.3 * ppm, 2.6 * ppm);
    g.fillStyle = '#8da0a8'; g.fillRect(x * ppm + 6, 4.2 * ppm + 6, 1.3 * ppm - 12, 2.6 * ppm - 12);
  }
  return finish(c, renderer);
}
function noiseTexture(renderer, base, spread, seed, size = 256) {
  const [c, g] = canvas(size, size), rand = rng(seed), img = g.createImageData(size, size);
  const [r, gg, b] = base;
  for (let i = 0; i < size * size; i++) {
    const n = (rand() - 0.5) * spread;
    img.data[i * 4] = r + n; img.data[i * 4 + 1] = gg + n; img.data[i * 4 + 2] = b + n; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c, renderer);
}
function plankTexture(renderer) {
  const [c, g] = canvas(256, 256), rand = rng(42);
  for (let y = 0; y < 256; y += 32) {
    g.fillStyle = `rgb(${118 + rand() * 18},${66 + rand() * 10},${48 + rand() * 8})`;
    g.fillRect(0, y, 256, 30);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 30, 256, 2);
  }
  return finish(c, renderer);
}
/** The painted wall sign: cream letters on a red-oxide field, hand-painted feel. */
function paintedSign(renderer, w, h, title, tagline) {
  const [c, g] = canvas(w, h), rand = rng(7);
  g.fillStyle = '#7d2f22'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '255,235,210' : '40,10,5'},${rand() * 0.06})`; g.fillRect(rand() * w, rand() * h, 4 + rand() * 40, 2 + rand() * 10); }
  g.strokeStyle = '#efe3c8'; g.lineWidth = Math.max(4, h * 0.03);
  g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
  g.fillStyle = '#f3e8cf'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const titleSize = tagline ? h * 0.56 : h * 0.66;
  g.font = `900 ${Math.round(titleSize)}px "Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif`;
  const stretch = Math.min(1, (w * 0.86) / g.measureText(title).width);
  g.save(); g.translate(w / 2, tagline ? h * 0.42 : h * 0.53); g.scale(stretch, 1);
  g.fillStyle = 'rgba(30,8,4,0.55)'; g.fillText(title, h * 0.02, h * 0.02);
  g.fillStyle = '#f3e8cf'; g.fillText(title, 0, 0);
  g.restore();
  if (tagline) {
    g.font = `700 ${Math.round(h * 0.15)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    g.fillText(tagline, w / 2, h * 0.8);
  }
  return finish(c, renderer, false);
}
function plaqueTexture(renderer, text) {
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#2d2a26'; g.lineWidth = 6; g.strokeRect(6, 6, 244, 116);
  g.fillStyle = '#2d2a26'; g.font = '700 84px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 68);
  return finish(c, renderer, false);
}
function welcomeTexture(renderer) {
  const [c, g] = canvas(1024, 384), rand = rng(1776);
  g.fillStyle = '#4b3526'; g.fillRect(0, 0, 1024, 384);
  for (let y = 0; y < 384; y += 6) { g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,220,180'},${rand() * 0.07})`; g.fillRect(0, y, 1024, 3); }
  g.strokeStyle = '#e8dcc0'; g.lineWidth = 8; g.strokeRect(18, 18, 988, 348);
  g.fillStyle = '#efe5cc'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 46px Georgia, "Times New Roman", serif';
  g.fillText('WELCOME TO THE', 512, 86);
  g.font = '700 150px Georgia, "Times New Roman", serif';
  g.fillText('PRESIDIO', 512, 200);
  g.font = '500 40px "Helvetica Neue", Helvetica, Arial, sans-serif';
  g.fillText('Crissy Field  ·  East Beach  →', 512, 312);
  return finish(c, renderer, false);
}
function storefrontTexture(renderer) {
  const [c, g] = canvas(512, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3a4a50'); grad.addColorStop(1, '#1d2427');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
  g.fillStyle = 'rgba(255,214,150,0.28)'; g.fillRect(20, 120, 472, 120); // warm interior light
  g.fillStyle = '#b8bcbd';
  for (const x of [0, 128, 192, 320, 384, 506]) g.fillRect(x, 0, 6, 256);
  g.fillRect(0, 0, 512, 8); g.fillRect(0, 250, 512, 6); g.fillRect(0, 70, 512, 6);
  g.fillStyle = '#9fa4a6'; g.fillRect(192, 100, 128, 6); // door rail
  return finish(c, renderer, false);
}

// ---------------------------------------------------------------------------
// Geometry builder: one BufferGeometry per material key.

class Builder {
  constructor() { this.parts = new Map(); }
  part(key) {
    if (!this.parts.has(key)) this.parts.set(key, { p: [], n: [], uv: [], i: [] });
    return this.parts.get(key);
  }
  /** A quad a, b, c, d (counter-clockwise seen from its front) with uvs. */
  quad(key, a, b, c, d, uva, uvb, uvc, uvd) {
    const P = this.part(key), base = P.p.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const [q, t] of [[a, uva], [b, uvb], [c, uvc], [d, uvd]]) { P.p.push(...q); P.n.push(nx, ny, nz); P.uv.push(...t); }
    P.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(key, a, b, c, uva, uvb, uvc) {
    const P = this.part(key), base = P.p.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const [q, t] of [[a, uva], [b, uvb], [c, uvc]]) { P.p.push(...q); P.n.push(nx, ny, nz); P.uv.push(...t); }
    P.i.push(base, base + 1, base + 2);
  }
  /** A quad whose normal is turned toward `hint` (a direction vector). */
  facing(key, a, b, c, d, hint, uva = [0, 0], uvb = [1, 0], uvc = [1, 1], uvd = [0, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] >= 0) this.quad(key, a, b, c, d, uva, uvb, uvc, uvd);
    else this.quad(key, a, d, c, b, uva, uvd, uvc, uvb);
  }
  /** A bar of rectangular section along A -> B: half width `hw` along the horizontal unit (wx, wz), thickness t up. */
  bar(key, A, B, wx, wz, hw, t) {
    const o = (p, s, up) => [p[0] + wx * hw * s, p[1] + up, p[2] + wz * hw * s];
    this.facing(key, o(A, -1, t), o(A, 1, t), o(B, 1, t), o(B, -1, t), [0, 1, 0]);
    this.facing(key, o(A, 1, 0), o(B, 1, 0), o(B, 1, t), o(A, 1, t), [wx, 0, wz]);
    this.facing(key, o(A, -1, 0), o(B, -1, 0), o(B, -1, t), o(A, -1, t), [-wx, 0, -wz]);
    this.facing(key, o(A, -1, 0), o(A, 1, 0), o(B, 1, 0), o(B, -1, 0), [0, -1, 0]);
  }
  /** An oriented box: centre (x, z), bottom/top y, half extents along unit `along` (ax, az) and its normal. */
  box(key, x, z, y0, y1, hl, hw, ax, az, uvScale = 1) {
    const nx = -az, nz = ax;
    const c = (sl, sw, y) => [x + ax * sl * hl + nx * sw * hw, y, z + az * sl * hl + nz * sw * hw];
    const L = 2 * hl * uvScale, W = 2 * hw * uvScale, H = (y1 - y0) * uvScale;
    this.quad(key, c(-1, -1, y1), c(-1, 1, y1), c(1, 1, y1), c(1, -1, y1), [0, 0], [0, W], [L, W], [L, 0]);
    // Sides wound so each normal points out of the box.
    this.quad(key, c(1, -1, y0), c(-1, -1, y0), c(-1, -1, y1), c(1, -1, y1), [0, 0], [L, 0], [L, H], [0, H]);
    this.quad(key, c(-1, 1, y0), c(1, 1, y0), c(1, 1, y1), c(-1, 1, y1), [0, 0], [L, 0], [L, H], [0, H]);
    this.quad(key, c(-1, -1, y0), c(-1, 1, y0), c(-1, 1, y1), c(-1, -1, y1), [0, 0], [W, 0], [W, H], [0, H]);
    this.quad(key, c(1, 1, y0), c(1, -1, y0), c(1, -1, y1), c(1, 1, y1), [0, 0], [W, 0], [W, H], [0, H]);
  }
  meshes(materials, group) {
    const out = [];
    for (const [key, P] of this.parts) {
      if (!P.i.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P.p, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(P.n, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(P.uv, 2));
      g.setIndex(P.i);
      g.computeBoundingSphere();
      const m = new T.Mesh(g, materials[key]);
      m.name = 'presidio-frontages:' + key;
      group.add(m);
      out.push(m);
      spendLists(P, 'p', 'n', 'uv', 'i');
    }
    return out;
  }
}

// ---------------------------------------------------------------------------

export const createPresidioFrontagesView = (...given) => runSteps(presidioFrontagesSteps(...given));
/** The same in steps (air-perf/steps.mjs): a picture, or a block of the frontage, each step. Only the start at the Golden Gate Bridge stands near it. */
export function* presidioFrontagesSteps(scene, presidio, { ground, renderer, quality = 'high' } = {}) {
  if (typeof ground !== 'function') throw new TypeError('createPresidioFrontagesView: ground(x, z) is required');
  const { site } = presidio;
  const group = new T.Group();
  group.name = 'presidio-frontages';
  scene.add(group);
  const textures = {}, paint = {
    facade: () => facadeTexture(renderer), timber: () => facadeTexture(renderer, 'timber'), stucco: () => facadeTexture(renderer, 'stucco'),
    gable: () => gableTexture(renderer), stuccoGable: () => gableTexture(renderer, true),
    slate: () => roofTexture(renderer, '#d7d9d6', 11), red: () => roofTexture(renderer, '#a15446', 12),
    campusRoof: () => roofTexture(renderer, '#a55e4c', 27, false),
    campusWall: () => noiseTexture(renderer, [214,207,187], 25, 31),
    asphalt: () => noiseTexture(renderer, [62, 64, 66], 22, 5), trail: () => noiseTexture(renderer, [181, 175, 162], 26, 6),
    stone: () => noiseTexture(renderer, [158, 153, 144], 30, 8), planks: () => plankTexture(renderer),
    sign: () => paintedSign(renderer, 2048, 186, STORE.name, STORE.tagline), gableSign: () => paintedSign(renderer, 1024, 200, STORE.name, null),
    plaque: () => plaqueTexture(renderer, STORE.number), welcome: () => welcomeTexture(renderer), storefront: () => storefrontTexture(renderer),
  };
  for (const [name, painted] of Object.entries(paint)) { textures[name] = painted(); yield; }
  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const offset = (m, f) => { m.polygonOffset = true; m.polygonOffsetFactor = f; m.polygonOffsetUnits = f * 2; return m; };
  const materials = {
    facade: std({ map: textures.facade, roughness: 0.82 }),
    timber: std({ map: textures.timber, roughness: 0.85 }),
    stucco: std({ map: textures.stucco, roughness: 0.9 }),
    gable: std({ map: textures.gable, roughness: 0.82 }),
    stuccoGable: std({ map: textures.stuccoGable, roughness: 0.91 }),
    slate: std({ map: textures.slate, roughness: 0.7, metalness: 0.15 }),
    red: std({ map: textures.red, roughness: 0.66, metalness: 0.1 }),
    trim: std({ color: '#f2eee4', roughness: 0.7 }),
    campusRoof: std({ map: textures.campusRoof, roughness: .84 }),
    campusWall: std({ map: textures.campusWall, roughness: .88 }),
    campusGlass: std({ color: '#425761', roughness: 0.27, metalness: 0.22 }),
    campusFrame: std({ color: '#423d39', roughness: 0.72 }),
    coping: std({ color: '#a4503a', roughness: 0.75 }),
    wood: std({ color: '#5b3f2d', roughness: 0.9 }),
    deck: std({ map: textures.planks, roughness: 0.88 }),
    glass: std({ map: textures.storefront, roughness: 0.16, metalness: 0.35 }),
    sign: offset(std({ map: textures.sign, roughness: 0.9 }), -1),
    gableSign: offset(std({ map: textures.gableSign, roughness: 0.9 }), -1),
    plaque: offset(std({ map: textures.plaque, roughness: 0.6 }), -1),
    welcome: std({ map: textures.welcome, roughness: 0.8 }),
    plinth: std({ map: textures.stone, color: '#cfcac0', roughness: 0.95 }),
    plantingBed: offset(std({color:'#8d8967',roughness:.96}), -3),
    parkingRim: offset(std({color:'#b7ae9a',roughness:.9}), -3),
    asphalt: offset(std({ map: textures.asphalt, roughness: 0.93 }), -2),
    stripe: offset(std({ color: '#e9e6dc', roughness: 0.8 }), -4),
    concrete: std({ map: textures.stone, color: '#dcd8cf', roughness: 0.92 }),
    trail: offset(std({ map: textures.trail, roughness: 0.95 }), -2),
    bollard: std({ color: '#3d4245', roughness: 0.6, metalness: 0.4 }),
    stone: new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.83 }), // as roadside.js
  };
  const B = new Builder();
  const U = [AXIS.cos, AXIS.sin]; // unit +u in (x, z)
  const groundMin = (ring) => Math.min(...ring.map(([x, z]) => ground(x, z)));

  // --- Warehouses ---------------------------------------------------------
  const roofY = (b, v) => {
    const vm = (b.v[0] + b.v[1]) / 2, hd = (b.v[1] - b.v[0]) / 2;
    return b.eave + (b.ridge - b.eave) * Math.max(0, 1 - Math.abs(v - vm) / hd);
  };
  const buildingBase = new Map();
  for (const b of site.buildings) {
    const base = groundMin(b.ring);
    buildingBase.set(b.id, base);
    const bottom = base - 0.4, ring = b.ring;
    const streetDock = b.v[0] < -1790;
    const missionEnd = ['1182','1188'].includes(b.number);
    const southStucco = missionEnd || b.number === '1183';
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const [au, av] = toUV(...a), [cu, cv] = toUV(...c);
      const gableEnd = Math.abs(cu - au) < 0.5 && Math.abs(cv - av) > 3;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      // Split at the ridge line so the gable peak is a vertex.
      const vm = (b.v[0] + b.v[1]) / 2;
      const stops = [0, 1];
      if ((av - vm) * (cv - vm) < 0) stops.splice(1, 0, (vm - av) / (cv - av));
      for (let k = 1; k < stops.length; k++) {
        const t0 = stops[k - 1], t1 = stops[k];
        const p0 = [a[0] + (c[0] - a[0]) * t0, a[1] + (c[1] - a[1]) * t0], p1 = [a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1];
        const y0 = roofY(b, av + (cv - av) * t0), y1 = roofY(b, av + (cv - av) * t1);
        if (gableEnd) {
          const W = b.v[1] - b.v[0], s0 = Math.abs(av + (cv - av) * t0 - b.v[0]) / W, s1 = Math.abs(av + (cv - av) * t1 - b.v[0]) / W;
          const sa = cv > av ? s0 : 1 - s0, sb = cv > av ? s1 : 1 - s1;
          const east = au > (b.u[0] + b.u[1]) / 2;
          const stucco = east ? missionEnd : b.number === '1183';
          B.quad(stucco ? 'stuccoGable' : 'gable', [p1[0], bottom, p1[1]], [p0[0], bottom, p0[1]], [p0[0], y0, p0[1]], [p1[0], y1, p1[1]],
            [sb, (bottom - base) / GABLE_H], [sa, (bottom - base) / GABLE_H], [sa, (y0 - base) / GABLE_H], [sb, (y1 - base) / GABLE_H]);
        } else {
          const ua = (len * t0) / FACADE_W, ub = (len * t1) / FACADE_W;
          // Outward for a clockwise ring: run b -> a. The texture keeps its scale (one bay = 4.4 m).
          const north = av < vm;
          const surface = north && streetDock && b.number !== '1188' ? 'facade' : !north && southStucco ? 'stucco' : 'timber';
          B.quad(surface, [p1[0], bottom, p1[1]], [p0[0], bottom, p0[1]], [p0[0], y0, p0[1]], [p1[0], y1, p1[1]],
            [-ub, (bottom - base) / FACADE_H], [-ua, (bottom - base) / FACADE_H], [-ua, (y0 - base) / FACADE_H], [-ub, (y1 - base) / FACADE_H]);
        }
      }
    }
    // Roof: two planes along u with 0.45 m eave and 0.3 m gable overhangs, red tile coping on the rakes.
    const oe = 0.45, og = 0.3, slope = (b.ridge - b.eave) / ((b.v[1] - b.v[0]) / 2);
    const vm = (b.v[0] + b.v[1]) / 2, u0 = b.u[0] - og, u1 = b.u[1] + og;
    const P = (u, v, y) => { const [x, z] = fromUV(u, v); return [x, y, z]; };
    const key = b.roof === 'red' ? 'red' : 'slate';
    const yEave = b.eave - oe * slope, run = Math.hypot((b.v[1] - b.v[0]) / 2 + oe, b.ridge - yEave);
    const Lu = (u1 - u0) / 13.2, Lv = run / 13.2;
    B.quad(key, P(u0, b.v[0] - oe, yEave), P(u0, vm, b.ridge), P(u1, vm, b.ridge), P(u1, b.v[0] - oe, yEave), [0, 0], [0, Lv], [Lu, Lv], [Lu, 0]);
    B.quad(key, P(u1, b.v[1] + oe, yEave), P(u1, vm, b.ridge), P(u0, vm, b.ridge), P(u0, b.v[1] + oe, yEave), [0, 0], [0, Lv], [Lu, Lv], [Lu, 0]);
    // Undersides (eave soffits), so the roof is not see-through from below.
    B.quad('trim', P(u1, b.v[0] - oe, yEave - 0.02), P(u1, vm, b.ridge - 0.02), P(u0, vm, b.ridge - 0.02), P(u0, b.v[0] - oe, yEave - 0.02), [0, 0], [0, 1], [1, 1], [1, 0]);
    B.quad('trim', P(u0, b.v[1] + oe, yEave - 0.02), P(u0, vm, b.ridge - 0.02), P(u1, vm, b.ridge - 0.02), P(u1, b.v[1] + oe, yEave - 0.02), [0, 0], [0, 1], [1, 1], [1, 0]);
    // Fascia along both eaves.
    for (const v of [b.v[0] - oe, b.v[1] + oe]) {
      const [x, z] = fromUV((u0 + u1) / 2, v);
      B.box('trim', x, z, yEave - 0.22, yEave + 0.02, (u1 - u0) / 2, 0.04, U[0], U[1]);
    }
    // Only the Mission Revival elevations have clay coping. The timber gables have painted wood trim.
    for (const u of [u0, u1]) {
      if (missionEnd && u === u1) continue;
      for (const va of [b.v[0] - oe, b.v[1] + oe]) B.bar('trim', P(u, va, yEave - 0.06), P(u, vm, b.ridge - 0.06), U[0], U[1], 0.1, 0.13);
    }
    if (missionEnd) {
      // Five flat steps hide the east rake. The south side has a straight terracotta cap.
      const width = b.v[1] - b.v[0];
      for (const [start,end,raise] of [[0,0.16,0.98],[0.16,0.37,2.09],[0.37,0.63,3.22],[0.63,0.84,2.09],[0.84,1,0.98]]) {
        const [x,z] = fromUV(u1, b.v[0] + (start + end) * width / 2);
        const y = b.eave + raise;
        B.box('trim', x, z, b.eave - 0.2, y, 0.12, (end - start) * width / 2, ...U);
        B.box('coping', x, z, y, y + 0.12, 0.18, (end - start) * width / 2, ...U);
      }
      const [x,z] = fromUV((u0 + u1) / 2, b.v[1] + oe);
      B.box('coping', x, z, yEave, yEave + 0.13, (u1-u0)/2, 0.12, ...U);
    }
    if (streetDock) {
      // Full-length wooden loading platform and post-supported projecting eave on Old Mason Street.
      const v = b.v[0], width = 2.05, top = base + 0.72, hoodY = yEave - 0.32;
      const [dx,dz] = fromUV((u0 + u1) / 2, v - width / 2);
      B.box('deck', dx, dz, top - 0.24, top, (u1-u0)/2, width/2, ...U, 0.5);
      B.bar('trim', P(u0,v-width,hoodY-0.09), P(u1,v-width,hoodY-0.09), -U[1],U[0],0.09,0.18);
      B.facing('slate', P(u0,v,yEave), P(u0,v-width,hoodY), P(u1,v-width,hoodY), P(u1,v,yEave), [0,1,0]);
      B.facing('trim', P(u0,v,yEave-0.09), P(u0,v-width,hoodY-0.09), P(u1,v-width,hoodY-0.09), P(u1,v,yEave-0.09), [0,-1,0]);
      if (b.number === '1188') {
        // The east Mission Revival screen returns across the public dock. Its arched opening
        // admits the walkway under the eave, as seen in the 1981 NPS street photograph.
        const outer = v - width, pier = 0.23, spring = base + 2.78, cap = b.eave + 0.98;
        const [cx,cz] = fromUV(u1,(outer+v)/2);
        B.box('coping',cx,cz,cap,cap+0.12,0.19,width/2,...U);
        for (const sideV of [outer + pier/2, v - pier/2]) {
          const [jx,jz] = fromUV(u1,sideV);
          B.box('trim',jx,jz,top,cap,0.13,pier/2,...U);
        }
        const span = width - 2 * pier;
        for (let j = 0; j < 12; j++) {
          const angle0 = j * Math.PI / 12, angle1 = (j+1) * Math.PI / 12;
          const v0 = outer + pier + (1-Math.cos(angle0)) * span/2;
          const v1 = outer + pier + (1-Math.cos(angle1)) * span/2;
          const y0 = spring + Math.sin(angle0) * span/2, y1 = spring + Math.sin(angle1) * span/2;
          for (const side of [-1,1]) {
            const u = u1+side*0.13;
            B.facing('trim',P(u,v0,y0),P(u,v1,y1),P(u,v1,cap),P(u,v0,cap),[U[0]*side,0,U[1]*side]);
          }
          B.facing('trim',P(u1-0.13,v0,y0),P(u1+0.13,v0,y0),P(u1+0.13,v1,y1),P(u1-0.13,v1,y1),[0,-1,0]);
        }
      }
      for (let u = u0 + 0.45; u < u1; u += 4.35) {
        const [x,z] = fromUV(u, v - 0.24);
        B.box('trim', x, z, top, yEave, 0.09, 0.09, ...U);
        B.bar('trim', P(u,v-0.24,hoodY-1.32), P(u,v-width,hoodY-0.13), ...U,0.075,0.16);
        B.bar('trim', P(u,v,yEave-0.17), P(u,v-width,hoodY-0.17), ...U,0.075,0.17);
        const [rx,rz] = fromUV(u,v-width);
        B.box('bollard', rx,rz,top,top+1,0.032,0.032,...U);
        B.box('plinth', rx,rz,base-0.25,top-0.21,0.14,0.14,...U);
      }
      for (const h of [0.28,0.50,0.72,1.0]) {
        const [x,z]=fromUV((u0+u1)/2,v-width);
        const radius = h === 1 ? 0.032 : 0.012;
        B.box('bollard',x,z,top+h-radius,top+h+radius,(u1-u0)/2,radius,...U);
      }
    }
  }
  // The historic commissary faces Mason Street. The two lower education wings
  // run north–south, with classroom glazing and verandas overlooking the court.
  yield;
  for (const b of CRISSY_CAMPUS) {
    const base = groundMin(rectRing(b.u, b.v));
    const axis = b.across ? [-U[1], U[0]] : U;
    const normal = [-axis[1], axis[0]];
    const centre = fromUV((b.u[0] + b.u[1]) / 2, (b.v[0] + b.v[1]) / 2);
    const L = (b.across ? b.v[1] - b.v[0] : b.u[1] - b.u[0]) / 2;
    const W = (b.across ? b.u[1] - b.u[0] : b.v[1] - b.v[0]) / 2;
    const P = (along, across, h) => [centre[0] + axis[0] * along + normal[0] * across,
      base + h, centre[1] + axis[1] * along + normal[1] * across];
    const box = (key, along, across, bottom, top, halfLength, halfWidth) => {
      const pos = P(along, across, 0);
      B.box(key, pos[0], pos[2], base + bottom, base + top, halfLength, halfWidth, ...axis);
    };
    box('campusWall', 0, 0, -.85, b.eave, L, W);
    box('concrete', 0, 0, -.86, .32, L+.025, W+.025);
    const slopeRun = Math.hypot(W, b.ridge - b.eave);
    for (const side of [-1, 1]) {
      const E = side * (W + .38);
      B.facing('campusRoof', P(-L-.3,E,b.eave),P(L+.3,E,b.eave),P(L+.3,0,b.ridge),P(-L-.3,0,b.ridge),
        [0,1,0],[0,0],[L/5,0],[L/5,slopeRun/9],[0,slopeRun/9]);
      box('coping',0,E,b.eave-.12,b.eave+.04,L+.3,.08);
      const end = side * L;
      const vertices = [P(end,-W,b.eave), P(end,W,b.eave), P(end,0,b.ridge)];
      if (side > 0) vertices.reverse();
      B.tri('campusWall', ...vertices, [0,0], [1,0], [.5,1]);
    }
    if (!b.across) {
      for (const side of [-1,1]) {
        for (const h of [1.05,4.72]) for (let i=0;i<10;i++) {
          const a = -L + 2.05 + i * (2*L-4.10)/9, face = side * W;
          box('campusFrame',a,face+side*.045,h,h+1.65,.55,.06);
          box('campusGlass',a,face+side*.12,h+.09,h+1.54,.48,.022);
          box('trim',a,face+side*.15,h+.83,h+.88,.51,.022);
        }
      }
      for (const side of [-1, 1]) {
        for (const h of [1.0, 4.72]) for (const n of [-1, 0, 1]) {
          if (h === 1.0 && side > 0) continue;
          box('campusFrame',side*(L+.04),n*3.12,h,h+1.62,.052,.55);
          box('campusGlass',side*(L+.101),n*3.12,h+.09,h+1.52,.018,.48);
          box('trim',side*(L+.13),n*3.12,h+.76,h+.81,.02,.50);
        }
      }
      for (const a of [-2.65, 2.65]) box('campusGlass',a,-W-.09,0,2.71,.96,.06);
      // Mason-facing entry canopy and the low annex at the east gable.
      box('campusFrame',1,-W-.88,2.91,3.1,6.8,.98);
      box('trim',L+1.69,.05,-.45,3.35,1.69,3.94);
      box('red',L+1.74,.05,3.35,3.56,1.82,4.06);
      box('trim',-L+2.3,0,b.ridge-.85,b.ridge+1,.46,.48);
    } else {
      const face = b.id === 'field-station' ? -1 : 1;
      const outside = face*W;
      for (let i=0;i<6;i++) {
        const bay = (2*L-2.4)/6, a=-L+1.2+bay*(i+.5);
        box('campusGlass',a,outside+face*.055,.55,3.48,bay*.46,.042);
        box('campusFrame',a,outside+face*.105,.55,3.48,.045,.026);
      }
      box('campusFrame',0,outside+face*.97,3.58,3.79,L-.62,1.02);
      for (const a of [-L+1.15,0,L-1.15]) box('campusFrame',a,outside+face*1.82,.04,3.65,.07,.07);
      const rear = -face * W;
      for (const a of [-L*.52, 0, L*.52]) {
        box('campusFrame',a,rear-face*.045,1.15,3.08,1.84,.055);
        box('campusGlass',a,rear-face*.119,1.26,2.98,1.73,.021);
        box('campusFrame',a,rear-face*.147,1.18,3.05,.044,.022);
      }
      // The back gable faces the paths uphill. A timber service door and a vent
      // keep its scale readable from that lower path.
      box('wood',L+.05,-W*.38,.08,2.25,.064,.53);
      box('campusFrame',L+.065,0,b.eave+.30,b.eave+.67,.056,.45);
      // The NAIP roof shows two rectangular rooflights on 601 and one on 602.
      for (const along of b.id === 'field-station' ? [-L*.56,L*.56] : [0]) {
        const roofPoint = across => P(along,across,b.ridge-(b.ridge-b.eave)*Math.abs(across)/W+.075);
        const q0=roofPoint(W*.19),q1=roofPoint(W*.58);
        const shift = (pt,dx) => [pt[0]+axis[0]*dx,pt[1],pt[2]+axis[1]*dx];
        B.facing('campusGlass',shift(q0,-1.28),shift(q1,-1.28),shift(q1,1.28),shift(q0,1.28),[0,1,0]);
      }
      // Glazed entrance in the north gable, visible from the road.
      box('campusGlass',-L-.06,0,.12,3.45,.055,W*.72);
      for (const k of [-2,-1,0,1,2]) box('campusFrame',-L-.12,k*W*.29,.12,3.45,.034,.052);
    }
  }

  // --- Links: flat-roofed boxes; the store entry is glazed toward Mason St ---------------
  yield;
  for (const l of site.links) {
    const base = groundMin(l.ring), top = base + l.top;
    const [cx, cz] = fromUV((l.u[0] + l.u[1]) / 2, (l.v[0] + l.v[1]) / 2);
    const hl = (l.u[1] - l.u[0]) / 2, hw = (l.v[1] - l.v[0]) / 2;
    if (l.glazed) {
      // Cream side walls and a parapet; the north face is the storefront.
      const P = (u, v, y) => { const [x, z] = fromUV(u, v); return [x, y, z]; };
      const n = l.v[0];
      B.quad('glass', P(l.u[1], n, base + 0.45), P(l.u[0], n, base + 0.45), P(l.u[0], n, base + 3.7), P(l.u[1], n, base + 3.7), [0, 0], [1, 0], [1, 1], [0, 1]);
      B.quad('trim', P(l.u[1], n, base + 3.7), P(l.u[0], n, base + 3.7), P(l.u[0], n, top), P(l.u[1], n, top), [0, 0], [1, 0], [1, 1], [0, 1]);
      const [rx, rz] = fromUV((l.u[0] + l.u[1]) / 2, (l.v[0] + l.v[1]) / 2);
      B.box('slate', rx, rz, top - 0.05, top + 0.1, hl + 0.05, hw + 0.05, U[0], U[1], 1 / 13.2);
    } else {
      B.box('facade', cx, cz, base - 0.4, top, hl, hw, U[0], U[1], 1 / FACADE_W);
      B.box('slate', cx, cz, top, top + 0.15, hl + 0.1, hw + 0.1, U[0], U[1], 1 / 13.2);
    }
  }
  // --- Store: deck, timber posts, canopy, painted signs, number plaque --------------------
  yield;
  const w4 = site.buildings.find((b) => b.id === STORE.building), w4Base = buildingBase.get(w4.id);
  {
    const d = STORE.deck, base = groundMin(site.deck), top = base + d.top;
    const [cx, cz] = fromUV((d.u[0] + d.u[1]) / 2, (d.v[0] + d.v[1]) / 2);
    B.box('deck', cx, cz, base - 0.3, top, (d.u[1] - d.u[0]) / 2, (d.v[1] - d.v[0]) / 2, U[0], U[1], 1 / 2);
    for (const [i, dv] of [[1, 0.35], [2, 0.7]]) {
      const [sx, sz] = fromUV((d.u[0] + d.u[1]) / 2, d.v[0] - dv + 0.175);
      B.box('deck', sx, sz, base - 0.3, top - 0.15 * i, (d.u[1] - d.u[0]) / 2 - 1.2, 0.175, U[0], U[1], 1 / 2);
    }
    for (const u of [d.u[0] + 0.35, d.u[1] - 0.35]) {
      const [px, pz] = fromUV(u, d.v[0] + 0.35);
      B.box('wood', px, pz, top, base + 3.75, 0.16, 0.16, U[0], U[1]);
    }
    const [bx, bz] = fromUV((d.u[0] + d.u[1]) / 2, d.v[0] + 0.35);
    B.box('wood', bx, bz, base + 3.6, base + 3.95, (d.u[1] - d.u[0]) / 2 + 0.3, 0.14, U[0], U[1]);
    // Shed canopy from the storefront to the beam.
    const P = (u, v, y) => { const [x, z] = fromUV(u, v); return [x, y, z]; };
    const cu0 = d.u[0] - 0.3, cu1 = d.u[1] + 0.3;
    B.quad('wood', P(cu0, d.v[0], base + 3.96), P(cu1, d.v[0], base + 3.96), P(cu1, d.v[1], base + 4.31), P(cu0, d.v[1], base + 4.31), [0, 0], [1, 0], [1, 1], [0, 1]);
    B.quad('slate', P(cu1, d.v[0], base + 4.0), P(cu0, d.v[0], base + 4.0), P(cu0, d.v[1], base + 4.35), P(cu1, d.v[1], base + 4.35), [0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]);
    // Railings on the deck sides.
    for (const u of [d.u[0] + 0.05, d.u[1] - 0.05]) {
      const [rx, rz] = fromUV(u, (d.v[0] + 1.3 + d.v[1]) / 2);
      B.box('bollard', rx, rz, top + 0.98, top + 1.04, 0.03, (d.v[1] - d.v[0] - 1.3) / 2, U[0], U[1]);
      for (let v = d.v[0] + 1.3; v <= d.v[1]; v += 1.2) { const [qx, qz] = fromUV(u, v); B.box('bollard', qx, qz, top, top + 1.0, 0.03, 0.03, U[0], U[1]); }
    }
  }
  {
    // Main painted sign on the north (Mason St) wall of 1188.
    const P = (u, v, y) => { const [x, z] = fromUV(u, v); return [x, y, z]; };
    const v = w4.v[0] - 0.04, [s0, s1] = STORE.sign.u, [y0, y1] = STORE.sign.y;
    // Seen from Mason St (north), east is on the left: the text runs from s1 (east) to s0 (west).
    B.quad('sign', P(s1, v, w4Base + y0), P(s0, v, w4Base + y0), P(s0, v, w4Base + y1), P(s1, v, w4Base + y1), [0, 0], [1, 0], [1, 1], [0, 1]);
    // Gable sign over the deck, on the west wall of 1188, facing west.
    const u = w4.u[0] - 0.04, [g0, g1] = STORE.gableSign.v, [gy0, gy1] = STORE.gableSign.y;
    B.quad('gableSign', P(u, g0, w4Base + gy0), P(u, g1, w4Base + gy0), P(u, g1, w4Base + gy1), P(u, g0, w4Base + gy1), [0, 0], [1, 0], [1, 1], [0, 1]);
    // The building number beside the entry, as on the store photograph.
    B.quad('plaque', P(u, -1790.9, w4Base + 2.75), P(u, -1790.3, w4Base + 2.75), P(u, -1790.3, w4Base + 3.05), P(u, -1790.9, w4Base + 3.05), [0, 0], [1, 0], [1, 1], [0, 1]);
  }
  // --- Welcome sign -------------------------------------------------------
  {
    const w = site.welcome, base = ground(w.x, w.z);
    const fx = Math.sin(w.heading), fz = -Math.cos(w.heading); // face normal
    const ax = Math.cos(w.heading), az = Math.sin(w.heading); // along the board
    B.box('plinth', w.x, w.z, base - 0.3, base + 0.95, w.length / 2, w.depth / 2, ax, az, 1 / 1.5);
    for (const t of [-1.95, 1.95]) B.box('wood', w.x + ax * t, w.z + az * t, base + 0.95, base + 3.05, 0.14, 0.14, ax, az);
    const hl = 1.8, y0 = base + 1.2, y1 = base + 2.88, d = 0.07;
    const c = (sl, sf, y) => [w.x + ax * sl * hl + fx * sf * d, y, w.z + az * sl * hl + fz * sf * d];
    // Front (toward the heading) and back, each read left to right by a viewer facing it.
    B.quad('welcome', c(1, 1, y0), c(-1, 1, y0), c(-1, 1, y1), c(1, 1, y1), [0, 0], [1, 0], [1, 1], [0, 1]);
    B.quad('welcome', c(-1, -1, y0), c(1, -1, y0), c(1, -1, y1), c(-1, -1, y1), [0, 0], [1, 0], [1, 1], [0, 1]);
    B.box('wood', w.x, w.z, y1, y1 + 0.12, hl + 0.12, d + 0.06, ax, az);
  }
  // --- Lot ----------------------------------------------------------------
  const drape = (key, u0, u1, v0, v1, lift, skip = null, cell = 2, uvScale = 1 / 6) => {
    const nu = Math.max(1, Math.ceil((u1 - u0) / cell)), nv = Math.max(1, Math.ceil((v1 - v0) / cell));
    const at = (i, j) => { const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv, [x, z] = fromUV(u, v); return { u, v, p: [x, ground(x, z) + lift, z] }; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      if (skip && skip((a.u + c.u) / 2, (a.v + c.v) / 2)) continue;
      // Wind so the face points up (+y): with +u east and +v south, (a, d, c, b) is counter-clockwise from above.
      B.quad(key, a.p, d.p, c.p, b.p, [a.u * uvScale, a.v * uvScale], [d.u * uvScale, d.v * uvScale], [c.u * uvScale, c.v * uvScale], [b.u * uvScale, b.v * uvScale]);
    }
  };
  yield;
  drape('asphalt', LOT.strip.u[0], LOT.strip.u[1], LOT.strip.v[0], LOT.strip.v[1], LOT_LIFT);
  yield;
  drape('asphalt', LOT.central.u[0], LOT.central.u[1], LOT.central.v[0], LOT.central.v[1], LOT_LIFT);
  yield;
  const island = LOT.island;
  drape('asphalt', LOT.west.u[0], LOT.west.u[1], LOT.west.v[0], LOT.west.v[1], LOT_LIFT, (u, v) => u > island.u[0] && u < island.u[1] && v > island.v[0] && v < island.v[1], 1);
  // The route-end drive into the lot south of Old Mason St (Crissy Field).
  for (const cut of presidio.cuts) if (cut.surface) {
    const [[ax, az], , [cx, cz]] = cut.surface, [u0, v0] = toUV(ax, az), [u1, v1] = toUV(cx, cz);
    drape('asphalt', Math.min(u0, u1), Math.max(u0, u1), Math.min(v0, v1), Math.min(Math.max(v0,v1), LOT_NORTH_V), LOT_LIFT, null, 1.5);
  }
  drape('asphalt',westDrive.u-westDrive.half,westDrive.u+westDrive.half,westDrive.kerbV-.3,LOT_NORTH_V,LOT_LIFT,null,1.5);
  // Continue the photographed Mason Street drive into the south parking lot.
  yield;
  const parkingPoint=([x,z],lift)=>[x,ground(x,z)+lift,z];
  forEachParkingQuad(fromUV,quad=>{
    B.quad('asphalt',...quad.map(p=>parkingPoint(p,LOT_LIFT)),...quad.map(([x,z])=>[x/6,z/6]));
  });
  for(const ring of site.terminusLot.planters){
    const center=ring.reduce(([x,z],[a,b])=>[x+a/ring.length,z+b/ring.length],[0,0]);
    const top=p=>parkingPoint(p,LOT_LIFT+.14), base=p=>parkingPoint(p,LOT_LIFT);
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      const inset = ([x,z]) => {
        const len = Math.hypot(x-center[0],z-center[1]);
        return top([x+(center[0]-x)*.24/len,z+(center[1]-z)*.24/len]);
      };
      const ia=inset(a), ib=inset(b);
      B.tri('plantingBed',top(center),ib,ia,[0,0],[1,1],[1,0]);
      B.facing('parkingRim',top(a),top(b),ib,ia,[0,1,0]);
      B.facing('parkingRim',base(a),top(a),top(b),base(b),[(a[0]+b[0])/2-center[0],0,(a[1]+b[1])/2-center[1]]);
    }
  }
  // Island kerb.
  {
    const [cx, cz] = fromUV((island.u[0] + island.u[1]) / 2, (island.v[0] + island.v[1]) / 2), base = ground(cx, cz);
    const P = (u, v) => { const [x, z] = fromUV(u, v); return [x, z]; };
    for (const [[ua, va], [ub, vb]] of [[[island.u[0], island.v[0]], [island.u[1], island.v[0]]], [[island.u[1], island.v[0]], [island.u[1], island.v[1]]], [[island.u[1], island.v[1]], [island.u[0], island.v[1]]], [[island.u[0], island.v[1]], [island.u[0], island.v[0]]]]) {
      const [ax, az] = P(ua, va), [bx, bz] = P(ub, vb), l = Math.hypot(bx - ax, bz - az);
      B.box('concrete', (ax + bx) / 2, (az + bz) / 2, base + 0.05, base + LOT_LIFT + 0.15, l / 2, 0.15, (bx - ax) / l, (bz - az) / l, 1 / 2);
    }
  }
  // Stall lines.
  yield;
  for (const [[ax, az], [bx, bz]] of [...site.stripes,...site.terminusLot.stripes]) {
    const l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l, steps = Math.max(1, Math.ceil(l / 2));
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps, t1 = (k + 1) / steps;
      const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
      const nx = -dz * 0.06, nz = dx * 0.06;
      const y0 = ground(x0, z0) + STRIPE_LIFT, y1 = ground(x1, z1) + STRIPE_LIFT;
      B.quad('stripe', [x0 - nx, y0, z0 - nz], [x0 + nx, y0, z0 + nz], [x1 + nx, y1, z1 + nz], [x1 - nx, y1, z1 - nz], [0, 0], [1, 0], [1, 1], [0, 1]);
    }
  }
  // Beach curb along the strip's north edge.
  for (const c of site.curbLines) {
    const steps = Math.ceil((c.u[1] - c.u[0]) / 4);
    for (let k = 0; k < steps; k++) {
      const ua = c.u[0] + ((c.u[1] - c.u[0]) * k) / steps, ub = c.u[0] + ((c.u[1] - c.u[0]) * (k + 1)) / steps;
      const [x, z] = fromUV((ua + ub) / 2, c.v + c.width / 2), g = ground(x, z);
      B.box('concrete', x, z, g, g + LOT_LIFT + c.height, (ub - ua) / 2 + 0.01, c.width / 2, U[0], U[1], 1 / 2);
    }
  }
  yield;
  for (const o of presidio.obstacles) if (o.id === 'bollard') { const g = ground(o.x, o.z); B.box('bollard', o.x, o.z, g, g + 1.0, o.r * 0.75, o.r * 0.75, U[0], U[1]); }
  // --- Trails -------------------------------------------------------------
  const band = (key, sides, lift, uvW) => {
    const { inner, outer } = sides;
    for (let i = 1; i < inner.length; i++) {
      const a = inner[i - 1], b = inner[i], c = outer[i], d = outer[i - 1];
      const Y = (p) => [p[0], ground(p[0], p[1]) + lift, p[1]];
      const s0 = (i - 1) * 2 / 6, s1 = i * 2 / 6;
      const A = Y(a), Bp = Y(b), Cp = Y(c), D = Y(d);
      // Face up: test the winding by the y component of the normal.
      const nY = (Bp[2] - A[2]) * (D[0] - A[0]) - (Bp[0] - A[0]) * (D[2] - A[2]);
      if (nY > 0) B.quad(key, A, Bp, Cp, D, [0, s0], [0, s1], [uvW, s1], [uvW, s0]);
      else B.quad(key, A, D, Cp, Bp, [0, s0], [uvW, s0], [uvW, s1], [0, s1]);
    }
  };
  // The Bay Trail behind Mason Street is the shore path that marina-trail/ paves the whole way.
  band('trail', site.crissySides, CRISSY_LIFT, 0.4);
  yield;
  const built = B.meshes(materials, group);
  yield;
  // --- Curb cut slabs and flares, drawn as the route curbs are drawn --------------------
  if (presidio.curbFill.length) {
    const { positions, colors, indices } = curbGeometry(presidio.curbFill);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(positions, 3));
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    g.setIndex(new T.BufferAttribute(indices, 1));
    g.computeVertexNormals();
    const m = new T.Mesh(g, materials.stone);
    m.name = 'presidio-frontages:curb-fill';
    group.add(m);
    built.push(m);
  }
  {
    const F = new Builder();
    for (const cut of presidio.cuts) for (const f of cut.flares) {
      const [ax, az] = f.a, [nx, nz] = f.n, [dx, dz] = f.dir, w = f.width, L = f.length;
      const k0 = [ax, f.base + CURB_HEIGHT, az], o0 = [ax + nx * w, f.outerBase + CURB_HEIGHT, az + nz * w];
      const k1x = ax + dx * L, k1z = az + dz * L, o1x = k1x + nx * w, o1z = k1z + nz * w;
      const k1 = [k1x, ground(k1x, k1z) + RIBBON_LIFT + 0.01, k1z], o1 = [o1x, ground(o1x, o1z) + RIBBON_LIFT + 0.01, o1z];
      const kb = [ax, f.base - 0.1, az], ob = [o0[0], f.outerBase - 0.1, o0[2]];
      // Top slope, kerb face and back face; wound both ways (DoubleSide stone).
      F.quad('stone', k0, o0, o1, k1, [0, 0], [1, 0], [1, 1], [0, 1]);
      F.tri('stone', kb, k0, k1, [0, 0], [0, 1], [1, 0]);
      F.tri('stone', ob, o1, o0, [0, 0], [1, 0], [0, 1]);
    }
    const mat = new T.MeshStandardMaterial({ color: '#ada595', roughness: 0.83, side: T.DoubleSide });
    for (const m of F.meshes({ stone: mat }, group)) { m.name = 'presidio-frontages:flares'; built.push(m); }
  }
  for (const m of built) {
    m.receiveShadow = true;
    m.castShadow = /facade|timber|stucco|gable|slate|red|coping|trim|wood|plinth|welcome|deck/.test(m.name) && quality !== 'low';
  }
  // --- Life cycle ---------------------------------------------------------
  const [gx, gz] = fromUV(-4760, -1860);
  const shells = new Set(['trim','facade','timber','stucco','stuccoGable','gable','slate','red','coping','campusWall','campusRoof','campusGlass','campusFrame']);
  let visible = true, detail = true;
  return {
    group,
    update(car) {
      const distance = Math.hypot(car.x - gx, car.z - gz);
      visible = group.visible = distance < BUILDING_RADIUS_M;
      const near = distance < DETAIL_RADIUS_M;
      if (near !== detail) {
        detail = near;
        for (const mesh of built) mesh.visible = near || shells.has(mesh.name.split(':')[1]);
      }
    },
    setWeather(id) {
      const wet = id === 'dusk' ? 0.55 : id === 'fog' ? 0.75 : 0.93;
      materials.asphalt.roughness = wet;
      materials.trail.roughness = Math.min(0.95, wet + 0.03);
    },
    info() {
      let triangles = 0;
      for (const m of built) triangles += (m.geometry.index?.count ?? 0) / 3;
      return { meshes: built.length, triangles, visible, buildings: site.buildings.length, campusBuildings: CRISSY_CAMPUS.length, stalls: site.stalls.length, signs: [STORE.name, 'WELCOME TO THE PRESIDIO'] };
    },
    dispose() {
      scene.remove(group);
      for (const m of built) m.geometry.dispose();
      for (const t of Object.values(textures)) t.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
