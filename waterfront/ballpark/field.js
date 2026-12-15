// The playing field: one flat mesh inside the seat front and the outfield wall, and its canvas
// texture painted in field coordinates (u from home toward centre field, v toward first base).
// Turf stripes, warning track, infield skin, mound, plate, bases and chalk lines follow the
// official layout; no logos or lettering are painted.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder, hash01 } from './geometry.mjs';
import { FIELD, OUTFIELD_WALL, SEAT_FRONT, toField } from './plan.mjs';

/** Field texture window in field coordinates (metres): square, home plate near one corner. */
export const FIELD_WINDOW = Object.freeze({ u0: -18, u1: 134, v0: -76, v1: 76 });

/** The field outline (world x,z): seat front from the left-field pole, then the outfield wall back. */
export function fieldOutline() {
  return [...SEAT_FRONT, ...OUTFIELD_WALL.slice(1, -1).reverse()];
}

/** The flat field mesh at height y, UVs in the field texture window. */
export function buildField(y) {
  const b = new Builder('field');
  const W = FIELD_WINDOW, su = W.u1 - W.u0, sv = W.v1 - W.v0;
  b.floor(fieldOutline(), y, [1, 1, 1]);
  // Replace the world-x,z UVs with field-window UVs.
  for (let k = 0; k < b.vertices; k++) {
    const [u, v] = toField(b.p[3 * k], b.p[3 * k + 2]);
    b.uv[2 * k] = (u - W.u0) / su;
    b.uv[2 * k + 1] = (v - W.v0) / sv;
  }
  return b;
}

/**
 * Paint the field into a canvas of `size` pixels. Texture u runs with field u, texture v with
 * field v; with flipY the canvas top row is v1.
 */
export function paintField(size = 2048, aerial = null) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  const W = FIELD_WINDOW, k = size / (W.u1 - W.u0);
  const P = (u, v) => [(u - W.u0) * k, (W.v1 - v) * k];
  const path = (pts) => { g.beginPath(); pts.forEach(([u, v], i) => (i ? g.lineTo(...P(u, v)) : g.moveTo(...P(u, v)))); g.closePath(); };
  const circle = (u, v, r) => { g.beginPath(); g.arc(...P(u, v), r * k, 0, Math.PI * 2); };
  const outline = fieldOutline().map(([x, z]) => toField(x, z));

  const TRACK = '#8e5446', GRASS = '#4c7a37', DIRT = '#b2866a', CHALK = '#f1efe6';
  g.fillStyle = TRACK; g.fillRect(0, 0, size, size);
  g.save();
  path(outline); g.clip();
  const m = FIELD.moundM, d = FIELD.basePathM / Math.SQRT2;
  if (aerial) {
    g.drawImage(aerial, 0, 0, size, size);
  } else {
    // Turf inside the warning track (15 ft): fill, then stroke the outline with track colour.
    g.fillStyle = GRASS; g.fill();
    // Mowing: a diamond check parallel to the foul lines, 5 m bands.
    for (const [sign, alpha] of [[1, 0.075], [-1, 0.06]]) {
      g.save();
      g.translate(...P(0, 0)); g.rotate((sign * Math.PI) / 4);
      for (let s = -40; s < 40; s += 2) {
        g.fillStyle = `rgba(${sign > 0 ? '255,255,235' : '10,30,0'},${alpha})`;
        g.fillRect(s * 5 * k, -200 * k, 5 * k, 400 * k);
      }
      g.restore();
    }
    // Fine turf grain (seeded, deterministic).
    for (let i = 0; i < size * 6; i++) {
      const u = W.u0 + hash01(i, 1) * (W.u1 - W.u0), v = W.v0 + hash01(i, 2) * (W.v1 - W.v0);
      g.fillStyle = hash01(i, 3) > 0.5 ? 'rgba(255,255,210,0.05)' : 'rgba(0,20,0,0.07)';
      g.fillRect(...P(u, v), 2, 2);
    }
    path(outline); g.lineWidth = 2 * 4.6 * k; g.strokeStyle = TRACK; g.stroke();

    // Infield skin: the 95 ft arc around the mound, in fair territory and a little past the bags.
    g.save();
    g.beginPath();
    g.moveTo(...P(-2, -4)); g.lineTo(...P(60, -66)); g.lineTo(...P(60, 66)); g.lineTo(...P(-2, 4)); g.closePath();
    g.clip();
    circle(m - 0.3, 0, FIELD.skinRadiusM); g.fillStyle = DIRT; g.fill();
    g.restore();
    // Infield grass: the diamond inside the base paths, its corners cut round at the bags.
    g.save();
    const inset = 1.0, c = Math.SQRT2 * inset;
    path([[c, 0], [d, d - c], [2 * d - c, 0], [d, -d + c]]);
    g.fillStyle = GRASS; g.fill();
    g.restore();
    g.fillStyle = DIRT;
    for (const [u, v, r] of [[d, d, 3.1], [d, -d, 3.1], [2 * d, 0, 3.6]]) { circle(u, v, r); g.fill(); }
    // Base paths from the plate circle to the skin, home circle and mound.
    g.strokeStyle = DIRT; g.lineWidth = 1.83 * k; g.lineCap = 'butt';
    for (const s of [1, -1]) { g.beginPath(); g.moveTo(...P(0, 0)); g.lineTo(...P(d, s * d)); g.stroke(); }
    circle(0, 0, FIELD.homeCircleM); g.fill();
    circle(m - 0.46, 0, FIELD.moundCircleM); g.fillStyle = '#b98d6f'; g.fill();
  }

  // Chalk: foul lines to the wall, batter's and catcher's boxes, coaches' boxes, running lane.
  g.strokeStyle = CHALK; g.lineWidth = Math.max(1.2, 0.1 * k);
  for (const s of [1, -1]) {
    g.beginPath(); g.moveTo(...P(0.3, s * 0.3)); g.lineTo(...P(110 / Math.SQRT2, (s * 110) / Math.SQRT2)); g.stroke();
    // Batter's box 4 x 6 ft, its inner line 6 in from the plate.
    const v0 = s * (0.216 + 0.152), v1 = s * (0.216 + 0.152 + 1.219);
    path([[-0.914 + 0.2, v0], [0.914 + 0.2, v0], [0.914 + 0.2, v1], [-0.914 + 0.2, v1]]); g.stroke();
    // Coaches' box past each base, 15 ft off the line.
    const bu = d - 3, off = s * (d + 4.57);
    path([[bu - 3, off], [bu + 3, off], [bu + 3, off + s * 3], [bu - 3, off + s * 3]]);
    g.stroke();
  }
  // Running lane: second half of the first-base line, 3 ft outside it.
  g.beginPath();
  const r1 = 13.7 / Math.SQRT2, lane = 0.91 / Math.SQRT2;
  g.moveTo(...P(r1 - lane, r1 + lane)); g.lineTo(...P(d - lane, d + lane)); g.stroke();
  // Catcher's box.
  g.beginPath(); g.moveTo(...P(-0.4, 0.62)); g.lineTo(...P(-2.4, 0.62)); g.lineTo(...P(-2.4, -0.62)); g.lineTo(...P(-0.4, -0.62)); g.stroke();
  // Plate, bags, rubber.
  g.fillStyle = CHALK;
  path([[0, 0], [0.216, 0.216], [0.43, 0.216], [0.43, -0.216], [0.216, -0.216]]); g.fill();
  for (const [u, v] of [[d, d], [2 * d, 0], [d, -d]]) { path([[u - 0.27, v], [u, v + 0.27], [u + 0.27, v], [u, v - 0.27]]); g.fill(); }
  path([[m - 0.08, -0.3], [m + 0.08, -0.3], [m + 0.08, 0.3], [m - 0.08, 0.3]]); g.fill();
  // On-deck circles, 5 ft across, in foul territory behind each dugout line.
  g.fillStyle = 'rgba(40,70,30,0.9)';
  for (const s of [1, -1]) { circle(-2.5, s * 11.5, 0.76); g.fill(); }
  g.restore();
  return canvas;
}

export function fieldTexture(size, anisotropy = roleAnisotropy('ground',8)) {
  const t = new T.CanvasTexture(paintField(size));
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.name = 'ballpark-field';
  // The public-domain NAIP surface is registered to this same texture window.
  // Chalk remains sharp at both quality settings; the painted field is ready while the photo loads.
  const aerial = new Image();
  aerial.onload = () => {
    t.image = paintField(size, aerial);
    t.needsUpdate = true;
  };
  aerial.src = new URL('./textures/playing-surface.webp', import.meta.url).href;
  t.addEventListener('dispose', () => { aerial.onload = null; });

  return t;
}
