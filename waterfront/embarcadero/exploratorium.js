import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

// The Exploratorium at Pier 15 (since 2013). The surveyed shed (201006.0000005, the Pier 15 and 17
// pair) and the bulkhead (pier-fifteen*.js) are drawn elsewhere; this adds what the museum changed:
// - the roof's photovoltaic array (5,874 panels over 78,712 sq ft, Exploratorium press facts);
// - the Bay Observatory, the one new building, a glass pavilion at the bay end of the pier;
// - the museum's name on the plaza side of the shed, so the place reads as the Exploratorium.
// Plan frame: s along the pier from its south-west shed corner, t across it to the north.
const A = [-379, -607], U = [0.8165, -0.5772], V = [-0.5772, -0.8165];
export const exploratoriumPoint = (s, t) => [A[0] + U[0] * s + V[0] * t, A[1] + U[1] * s + V[1] * t];
export const PIER_FIFTEEN = { roof: 11.44, south: [0, 192], north: [-30, 165], width: 54.8, observatoryFrom: 141 };

function nameTexture(label = 'exploratorium') {
  const w = 2048, h = 256;
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return new T.DataTexture(new Uint8Array([246, 244, 238, 255]), 1, 1); // (node tests)
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.font = '600 200px "Helvetica Neue", Helvetica, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#f6f4ee'; g.fillText(label, w / 2, h / 2 + 8);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.name = 'exploratorium-name';
  return t;
}

/** The roof array, the Bay Observatory and the name sign. `ground(x, z)` is the deck height. */
export function createExploratorium(scene, { ground, shadows = false }) {
  const { roof, width, observatoryFrom } = PIER_FIFTEEN;
  const up = [0, 1, 0], p = (s, t, y) => { const [x, z] = exploratoriumPoint(s, t); return [x, y, z]; };
  const panels = new Builder(), glass = new Builder(), frame = new Builder();
  // Solar rows: panels tilted ten degrees to the south, 1.7 m deep with 0.7 m service aisles, set on low rails.
  const cell = rgb('#1c2940'), edge = rgb('#8d939a'), rail = rgb('#6f7378');
  const rise = Math.sin(10 * Math.PI / 180) * 1.7, low = roof + .32;
  for (let s = 8; s < observatoryFrom - 6; s += 2.4) {
    const t0 = 2.2, t1 = width - 2.2, segment = 8.2;
    for (let a = t0; a < t1 - .5; a += segment) {
      const b = Math.min(a + segment - .25, t1);
      const q = [p(s, a, low), p(s, b, low), p(s + 1.7, b, low + rise), p(s + 1.7, a, low + rise)];
      panels.quadFacing(...q, cell, [V[0] * -.17, 1, V[1] * -.17]);
      panels.quadFacing(p(s, a, low), p(s, b, low), p(s, b, low - .06), p(s, a, low - .06), edge, [-U[0], 0, -U[1]]);
    }
    frame.quadFacing(p(s + .3, t0, roof + .02), p(s + .3, t1, roof + .02), p(s + .38, t1, low - .02), p(s + .38, t0, low - .02), rail, up);
  }
  // Bay Observatory: a two-storey glass box over the bay end, its slab edges and mullions in grey steel.
  const deck = ground(...exploratoriumPoint(170, width / 2)) || 3.2;
  const top = roof + .55, end = [[observatoryFrom, -.35], [192.4, -.35], [165.4, width + .35], [observatoryFrom, width + .35]];
  const ring = end.map(([s, t]) => p(s, t, 0));
  const glazing = rgb('#7d97a3'), steel = rgb('#5d6366'), slab = rgb('#d7d5cf');
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const nx = (b[2] - a[2]) / len, nz = -(b[0] - a[0]) / len, out = [nx, 0, nz];
    const at = (u, y) => [a[0] + (b[0] - a[0]) * u, y, a[2] + (b[2] - a[2]) * u];
    glass.quadFacing(at(0, deck), at(1, deck), at(1, top), at(0, top), glazing, out);
    glass.quadFacing(at(0, deck), at(0, top), at(1, top), at(1, deck), glazing, [-nx, 0, -nz]);
    const o = (u, y, d) => { const q = at(u, y); return [q[0] + nx * d, q[1], q[2] + nz * d]; };
    for (const y of [deck + .05, deck + 4.4, top - .55]) frame.quadFacing(o(0, y, .06), o(1, y, .06), o(1, y + .5, .06), o(0, y + .5, .06), slab, out);
    for (let u = 0; u <= len; u += 2.6) frame.rod(o(u / len, deck, .08), o(u / len, top, .08), .07, steel, 4);
  }
  frame.prism(ring.map(([x, , z]) => [x, z]), top, top + .35, slab, { top: rgb('#bdbab2') });

  const group = new T.Group();
  group.name = 'Exploratorium · Pier 15';
  const solar = new T.Mesh(panels.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .18, metalness: .55 }));
  solar.name = 'Exploratorium · roof solar array';
  solar.receiveShadow = true;
  const pane = new T.Mesh(glass.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .06, metalness: .55, transparent: true, opacity: .62, envMapIntensity: 1.3, depthWrite: false }));
  pane.name = 'Exploratorium · Bay Observatory glazing';
  const steelwork = new T.Mesh(frame.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .25 }));
  steelwork.name = 'Exploratorium · observatory frame and array rails';
  steelwork.castShadow = shadows; steelwork.receiveShadow = true;
  // The name on the plaza (south) wall near the Embarcadero, 1.6 m letters over the doors.
  const sign = new T.Mesh(new T.PlaneGeometry(30, 3.75), new T.MeshStandardMaterial({ map: nameTexture(), transparent: true, roughness: .5, alphaTest: .05 }));
  const [sx, sz] = exploratoriumPoint(32, -.32);
  sign.position.set(sx, (ground(sx, sz) || 3.2) + 7.6, sz);
  sign.rotation.y = Math.atan2(-V[0], -V[1]);
  sign.name = 'Exploratorium · name on the plaza wall';
  group.add(solar, pane, steelwork, sign);
  scene.add(group);
  return { group, solar, observatory: pane, sign };
}
