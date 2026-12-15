// "MARITIME MUSEUM" in dark letters round both rounded ends of the bathhouse, in the white band
// between the ground-floor glazing and the deck rail (Commons photographs of the building, 2008-2023).
// One mesh, one small canvas atlas of the eight letters; each letter is a flat quad set on the curve.
//
//   import { museumLettering } from '../aquatic-park/lettering.js';
//   const mesh = museumLettering(); if (mesh) siteGroup.add(mesh);
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { museumPoint, SHOREFRONT_Y } from './site.mjs';
import { SIGN } from './backdrop.js';
import { followNight } from './surface.js';

const TEXT = 'MARITIME MUSEUM';
/** The two rounded ends of the main block (bathhouse.js deck(1.2, 78.8, -6.2, 10.2, 8.12)), in (s, t). */
export const LETTER_ENDS = Object.freeze([
  // Each name is turned about a quarter of the way round toward the bay, so it reads from the beach,
  // the promenade and the lagoon as well as from the end walks.
  { name: 'west', s: 9.32, t: 2.0, angle: Math.PI + .42 },
  { name: 'east', s: 70.68, t: 2.0, angle: -.42 },
]);
// Second pass: the name a third larger (cap .98 m), as in the photographs it nearly fills the band.
export const LETTERING = Object.freeze({ radius: 8.12 + .045, cap: .98, centre: 10.08, tracking: .13, space: .6 });
/** The "Ghirardelli" sign (backdrop.js SIGN): cream serif letters on the open frame, lit at night. */
export const SIGN_TEXT = 'Ghirardelli';
// A 256 px cell keeps thin strokes (the U's right stem) through the mipmaps at 100 m.
const CELL = 256, FONT = 'bold 240px Arial, Helvetica, sans-serif', CAP_PX = 172;

/** The arc layout in metres: for each letter its glyph and its centre along the arc. */
export function letterLayout(advance) {
  const glyphs = [];
  let at = 0;
  for (const ch of TEXT) {
    if (ch === ' ') { at += LETTERING.space; continue; }
    const w = advance(ch);
    glyphs.push({ ch, mid: at + w / 2 });
    at += w + LETTERING.tracking;
  }
  const length = at - LETTERING.tracking;
  for (const g of glyphs) g.mid -= length / 2;
  return { glyphs, length };
}

/** World position and outward normal of a point `arc` metres along an end's curve, read left to right. */
export function endPoint(end, arc, outset = 0) {
  const theta = end.angle - arc / LETTERING.radius, r = LETTERING.radius + outset;
  const s = end.s + r * Math.cos(theta), t = end.t + r * Math.sin(theta);
  const [x, z] = museumPoint(s, t), [x0, z0] = museumPoint(end.s, end.t);
  const len = Math.hypot(x - x0, z - z0);
  return { x, z, nx: (x - x0) / len, nz: (z - z0) / len };
}

export function museumLettering({ fill = '#3d494d', signFill = '#f6efdc' } = {}) {
  if (typeof document === 'undefined') return null;
  // Two rows of 256 px cells: the museum's capitals, then the sign's serif letters.
  const letters = [...new Set(TEXT.replace(/ /g, ''))], signLetters = [...new Set(SIGN_TEXT)];
  const per = Math.max(letters.length, signLetters.length);
  const canvas = document.createElement('canvas');
  canvas.width = CELL * per;
  canvas.height = CELL * 2;
  const ink = canvas.getContext('2d');
  ink.textAlign = 'center';
  ink.textBaseline = 'alphabetic';
  ink.font = FONT;
  ink.fillStyle = fill;
  letters.forEach((ch, i) => ink.fillText(ch, CELL * i + CELL / 2, CELL / 2 + CAP_PX / 2));
  const metre = LETTERING.cap / CAP_PX, size = CELL * metre;
  const { glyphs } = letterLayout((ch) => ink.measureText(ch).width * metre);
  const SERIF = 'bold 200px Georgia, "Times New Roman", serif', SERIF_CAP = 140, SIGN_BASE = 196;
  ink.font = SERIF;
  ink.fillStyle = signFill;
  // A thin dark edge keeps the pale letters legible against a pale sky by day.
  ink.strokeStyle = '#4a4640';
  ink.lineWidth = 9;
  ink.lineJoin = 'round';
  signLetters.forEach((ch, i) => { ink.strokeText(ch, CELL * i + CELL / 2, CELL + SIGN_BASE); ink.fillText(ch, CELL * i + CELL / 2, CELL + SIGN_BASE); });
  const signMetre = SIGN.cap / SERIF_CAP, signSize = CELL * signMetre;
  const advances = [...SIGN_TEXT].map((ch) => ink.measureText(ch).width * signMetre * 1.08);
  const signLength = advances.reduce((a, b) => a + b, 0);

  const position = [], uv = [], index = [];
  const quad = (corners, cell, row) => {
    const k = position.length / 3;
    for (const p of corners) position.push(...p);
    const u0 = cell / per, u1 = (cell + 1) / per, v0 = row ? 0 : .5, v1 = row ? .5 : 1;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const y0 = SHOREFRONT_Y + LETTERING.centre - size / 2, y1 = y0 + size;
  for (const end of LETTER_ENDS) {
    for (const g of glyphs) {
      const c = endPoint(end, g.mid), half = size / 2;
      // Tangent (reading direction) seen from outside: the normal turned a quarter to the right.
      const tx = c.nz, tz = -c.nx;
      quad([[-1, y0], [1, y0], [1, y1], [-1, y1]].map(([u, y]) => [c.x + tx * half * u, y, c.z + tz * half * u]), letters.indexOf(g.ch), 0);
    }
  }
  // The sign faces n (the bay); seen from there it reads to the viewer's right: (nz, -nx).
  const [nx, nz] = SIGN.n, rx = nz, rz = -nx, out = .35;
  // The glyph cell's baseline sits SIGN_BASE px down the 256 px cell: place it on SIGN.base.
  const sy0 = SIGN.base - (CELL - SIGN_BASE) * signMetre, sy1 = sy0 + signSize;
  let at = -signLength / 2;
  for (const [i, ch] of [...SIGN_TEXT].entries()) {
    const mid = at + advances[i] / 2, half = signSize / 2;
    const cx = SIGN.centre[0] + rx * mid + nx * out, cz = SIGN.centre[1] + rz * mid + nz * out;
    quad([[-1, sy0], [1, sy0], [1, sy1], [-1, sy1]].map(([u, y]) => [cx + rx * half * u, y, cz + rz * half * u]), signLetters.indexOf(ch), 1);
    at += advances[i];
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = roleAnisotropy('sign',8);
  // The sign's letters glow at night (bulbs); the museum's dark letters stay dark against its lit walls.
  const material = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, alphaTest: 0.3, roughness: 0.72, metalness: 0.15, side: T.DoubleSide });
  followNight(material, 1.25);
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Maritime Museum lettering';
  return mesh;
}
