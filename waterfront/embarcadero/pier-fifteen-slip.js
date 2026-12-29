import * as THREE from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { PLAZA_EDGE, SLIP_WATER } from './pier-fifteen-slip.mjs';

// What stands at the water between Piers 15 and 17 (pier-fifteen-slip.mjs): the plaza's quay rail
// along its edge, and the two steel footbridges that cross from Pier 15 to Pier 17. Where along the
// slip the bridges stand is a guess (thirds of its length); the sources say only that there are two.
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function createPierFifteenSlip(scene, { ground, shadows = true } = {}) {
  const b = new Builder();
  const steel = rgb('#5d6770'), deckColor = rgb('#9c968a'), cap = rgb('#3f474e'), pile = rgb('#6c675c');
  const up = [0, 1, 0];
  const at = (x, z) => { const y = ground?.(x, z); return Number.isFinite(y) ? y : 3; };

  // A rail of square posts every two metres with a top rail and a mid rail, from a to b.
  function rail(a, b0, base, height = 1.07) {
    const L = Math.hypot(b0[0] - a[0], b0[1] - a[1]), n = Math.max(1, Math.round(L / 2));
    for (let i = 0; i <= n; i++) {
      const [x, z] = lerp2(a, b0, i / n);
      b.extrude([[-.04, -.04], [.04, -.04], [.04, .04], [-.04, .04]], (p, q, k) => [x + p, base(x, z) + k * height, z + q], steel);
    }
    for (const [h, r] of [[height, .045], [height * .5, .025]]) {
      for (let i = 0; i < n; i++) {
        const p0 = lerp2(a, b0, i / n), p1 = lerp2(a, b0, (i + 1) / n);
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz), nx = -dz / l * r, nz = dx / l * r;
        b.extrude([[-1, -1], [1, -1], [1, 1], [-1, 1]], (p, q, k) => {
          const [x, z] = k < .5 ? p0 : p1;
          return [x + nx * p, base(x, z) + h + q * r, z + nz * p];
        }, i % 2 ? steel : cap, { caps: false });
      }
    }
  }

  // The quay rail along the plaza edge, stood just back from the water on the plaza.
  const [e0, e1] = PLAZA_EDGE;
  const back = [-.8165 * .6, .5772 * .6];
  const quay = [[e0[0] + back[0], e0[1] + back[1]], [e1[0] + back[0], e1[1] + back[1]]];
  const quayY = Math.max(at(...quay[0]), at(...quay[1]));
  rail(lerp2(quay[0], quay[1], .03), lerp2(quay[0], quay[1], .97), () => quayY);

  // Two footbridges, Pier 15's north wall to Pier 17's south wall, at a third and two thirds of the slip.
  const [w0, w1, w2, w3] = SLIP_WATER; // plaza on Pier 15, connector on Pier 15, connector on Pier 17, plaza on Pier 17
  const bridges = [];
  for (const t of [.36, .7]) {
    const a = lerp2(w0, w1, t), c = lerp2(w3, w2, t);
    const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, px = -uz, pz = ux;
    const half = 1.8, y = Math.max(at(a[0] - ux * 3, a[1] - uz * 3), at(c[0] + ux * 3, c[1] + uz * 3)) + .05;
    const from = [a[0] - ux * 1.5, a[1] - uz * 1.5], to = [c[0] + ux * 1.5, c[1] + uz * 1.5];
    const corner = (p, s) => [p[0] + px * half * s, p[1] + pz * half * s];
    // Deck (walking surface on top, a steel fascia round it, the underside dark).
    const P = (p, h) => [p[0], y + h, p[1]];
    b.quadFacing(P(corner(from, -1), 0), P(corner(to, -1), 0), P(corner(to, 1), 0), P(corner(from, 1), 0), deckColor, up);
    b.quadFacing(P(corner(from, -1), -.55), P(corner(to, -1), -.55), P(corner(to, 1), -.55), P(corner(from, 1), -.55), cap, [0, -1, 0]);
    for (const s of [-1, 1]) b.quadFacing(P(corner(from, s), 0), P(corner(to, s), 0), P(corner(to, s), -.55), P(corner(from, s), -.55), steel, [px * s, 0, pz * s]);
    // Rails both sides, and a pair of piles at mid-span down into the bay.
    for (const s of [-1, 1]) rail(corner(from, s * .95), corner(to, s * .95), () => y);
    const mid = lerp2(from, to, .5);
    for (const s of [-1, 1]) {
      const [x, z] = corner(mid, s * .7);
      b.extrude([[-.22, -.22], [.22, -.22], [.22, .22], [-.22, .22]], (p, q, k) => [x + p, -3 + k * (y - .55 + 3), z + q], pile);
    }
    bridges.push({ from, to, y });
  }

  const mesh = new THREE.Mesh(b.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .35 }));
  mesh.name = 'Piers 15-17 slip: quay rail and footbridges';
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, bridges, quayY };
}
