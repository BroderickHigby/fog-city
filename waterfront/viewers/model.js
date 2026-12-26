// The coin viewer (waterfront/viewers): an original design, a teal post on a dark foot with a binocular head (a
// round body, a hood forward, two eyepieces back, a sun visor on top) and a brass coin box under it. About 260
// triangles, vertex colours, no texture: one mesh, one draw call (and its shadow). The viewers stand kilometres
// apart, so the one mesh moves to the viewer in reach (DRAW_M) and is hidden otherwise. Built facing -z; the whole
// viewer turns with the look (the foot and the post are round, so only the head seems to turn).
import * as T from 'three';

const TEAL = '#2f6f6a', BODY = '#3b8f86', DARK = '#22282a', BRASS = '#b8973f', SLOT = '#3a3220', GLASS = '#1c3442';

/** One part: a three.js geometry moved into place and painted one colour, as plain arrays (non-indexed). */
function part(geometry, colour, { x = 0, y = 0, z = 0, rx = 0 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  const c = new T.Color(colour);
  const n = g.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colours[i * 3] = c.r; colours[i * 3 + 1] = c.g; colours[i * 3 + 2] = c.b; }
  return { p: g.attributes.position.array, n: g.attributes.normal.array, c: colours };
}

/** The viewer's geometry (metres, the ground at y 0, looking along -z). */
export function viewerGeometry() {
  const HALF_PI = Math.PI / 2;
  const parts = [
    part(new T.CylinderGeometry(0.22, 0.27, 0.1, 10), DARK, { y: 0.05 }),
    part(new T.CylinderGeometry(0.06, 0.075, 1.06, 8), TEAL, { y: 0.63 }),
    part(new T.BoxGeometry(0.17, 0.17, 0.16), BRASS, { y: 1.1, z: -0.02 }),
    part(new T.BoxGeometry(0.07, 0.012, 0.012), SLOT, { y: 1.15, z: -0.105 }),
    part(new T.CylinderGeometry(0.09, 0.09, 0.07, 8), DARK, { y: 1.215 }),
    part(new T.CylinderGeometry(0.145, 0.145, 0.46, 10), BODY, { y: 1.36, rx: HALF_PI }),
    part(new T.CylinderGeometry(0.165, 0.185, 0.1, 10, 1, true), DARK, { y: 1.36, z: -0.27, rx: HALF_PI }),
    part(new T.CircleGeometry(0.15, 10), GLASS, { y: 1.36, z: -0.236, rx: Math.PI }),
    part(new T.CylinderGeometry(0.034, 0.034, 0.1, 6), DARK, { x: -0.055, y: 1.38, z: 0.27, rx: HALF_PI }),
    part(new T.CylinderGeometry(0.034, 0.034, 0.1, 6), DARK, { x: 0.055, y: 1.38, z: 0.27, rx: HALF_PI }),
    part(new T.BoxGeometry(0.26, 0.018, 0.4), TEAL, { y: 1.515, z: -0.07 }),
  ];
  const count = parts.reduce((s, q) => s + q.p.length, 0);
  const position = new Float32Array(count), normal = new Float32Array(count), color = new Float32Array(count);
  let o = 0;
  for (const q of parts) { position.set(q.p, o); normal.set(q.n, o); color.set(q.c, o); o += q.p.length; }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  g.setAttribute('normal', new T.BufferAttribute(normal, 3));
  g.setAttribute('color', new T.BufferAttribute(color, 3));
  g.computeBoundingSphere();
  return g;
}

/**
 * The one viewer mesh in `scene`. place(x, y, z, bearing) shows it there facing `bearing` (compass radians);
 * hide(); info() { shown, at, triangles }.
 */
export function createViewerModel(scene) {
  const geometry = viewerGeometry();
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Coin viewer';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  scene?.add?.(mesh);
  let at = null, x = NaN, y = NaN, z = NaN, b = NaN;
  return {
    mesh,
    place(px, py, pz, bearing, id = null) {
      at = id;
      if (px !== x || py !== y || pz !== z || bearing !== b) {
        x = px; y = py; z = pz; b = bearing;
        mesh.position.set(px, py, pz);
        mesh.rotation.set(0, -bearing, 0);
        mesh.updateMatrix();
      }
      if (!mesh.visible) mesh.visible = true;
    },
    hide() { at = null; if (mesh.visible) mesh.visible = false; },
    info: () => ({ shown: mesh.visible, at, triangles: geometry.attributes.position.count / 3, x: +x.toFixed?.(2), z: +z.toFixed?.(2) }),
    dispose() { scene?.remove?.(mesh); geometry.dispose(); material.dispose(); },
  };
}
