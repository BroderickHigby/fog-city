// The Mission's colour (issue #725): striped awnings over its taco shops, lit taco signs in their windows and strings
// of papel picado across 24th Street and Mission Street. main.js makes one call per frame:
//   missionLife(scene, camera);
// Nothing is built while the camera is more than WAKE_M from the Mission (the Ferry Building start is 5 km away):
// the start costs one distance check a frame. Near it: three draws (the cloth of awnings and flags in one mesh,
// the taco signs, the strings), all with materials the game already compiles (park-life's vertex colour props, its
// glow and its kite strings), so no new shader program. The taco carts and the salsa dancers are park-life groups
// (park-life/places.mjs). window.__mission.info() reports the state for tests.
import * as T from 'three';
import data from './mission.json' with { type: 'json' };
import { MISSION_BOX, WAKE_M, HIDE_M } from './site.mjs';
import { awningQuads, tacoSign, strandFlags, strandPoint } from './build.mjs';

let instance = null;

/** The one per-frame hook. */
export function missionLife(scene, camera) {
  if (!instance || instance.scene !== scene) instance = createMission(scene);
  instance.update(camera);
  return instance;
}

/** Distance from (x, z) to the Mission's box (0 inside). */
export function boxDistance(x, z) {
  const [x0, z0, x1, z1] = MISSION_BOX;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
}

function cloth(shops, strands) {
  const pos = [], col = [], idx = [];
  const quad = (p, c) => {
    const b = pos.length / 3;
    for (const q of p) { pos.push(...q); col.push(...c); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (const s of shops) for (const q of awningQuads(s)) quad(q.p, q.c);
  strands.forEach((st, i) => {
    for (const f of strandFlags(st, i)) {
      const b = pos.length / 3;
      for (const q of f.p) { pos.push(...q); col.push(...f.c); }
      // the notched foot: TL TR BR | TL BR notch | TL notch BL
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 3, b + 4);
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** A taco seen from the side: a yellow shell (half a disc) with green and red filling along its top. */
function tacoGeometry() {
  const pos = [], col = [], shell = [1, 0.78, 0.18], green = [0.3, 0.9, 0.25], red = [1, 0.18, 0.2];
  const seg = 14;
  for (let i = 0; i < seg; i++) {
    const a0 = Math.PI + (i / seg) * Math.PI, a1 = Math.PI + ((i + 1) / seg) * Math.PI;
    pos.push(0, 0, 0, Math.cos(a1) * 0.5, Math.sin(a1) * 0.5 * 1.15, 0, Math.cos(a0) * 0.5, Math.sin(a0) * 0.5 * 1.15, 0);
    col.push(...shell, ...shell, ...shell);
  }
  // the filling: a zigzag of leaves and tomato above the shell's rim
  for (let i = 0; i < 7; i++) {
    const x0 = -0.46 + i * 0.13, c = i % 2 ? red : green;
    pos.push(x0, 0, 0.001, x0 + 0.13, 0, 0.001, x0 + 0.065, 0.11, 0.001);
    col.push(...c, ...c, ...c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}

export function createMission(scene) {
  const root = new T.Group(); root.name = 'Mission colour'; root.visible = false;
  scene.add(root);
  const state = { built: false, near: Infinity, triangles: 0, shops: data.shops.length, strands: data.strands.length, signs: 0 };

  function build() {
    // the cloth: the same material as park-life's props (vertex colours, both sides)
    const clothMesh = new T.Mesh(cloth(data.shops, data.strands), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05, side: T.DoubleSide }));
    clothMesh.name = 'Mission awnings and papel picado'; clothMesh.castShadow = true; clothMesh.receiveShadow = true; clothMesh.matrixAutoUpdate = false;
    root.add(clothMesh);
    // the taco signs: lit like park-life's glowing headphones (one instanced draw)
    const signs = data.shops.map(tacoSign).filter(Boolean);
    const neon = new T.InstancedMesh(tacoGeometry(), new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }), signs.length);
    neon.name = 'Mission taco signs';
    const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v = new T.Vector3(), sc = new T.Vector3();
    signs.forEach((s, i) => neon.setMatrixAt(i, m.compose(v.set(s.x, s.y, s.z), q.setFromAxisAngle(up, -s.heading + Math.PI), sc.set(s.w, s.h / 0.575, 1))));
    neon.computeBoundingSphere();
    root.add(neon);
    // the strings the flags hang from
    const line = [];
    for (const st of data.strands) for (let k = 0; k < 16; k++) line.push(...strandPoint(st, k / 16), ...strandPoint(st, (k + 1) / 16));
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(line, 3)); lg.computeBoundingSphere();
    const strings = new T.LineSegments(lg, new T.LineBasicMaterial({ color: 0x3a3632, transparent: true, opacity: 0.8 }));
    strings.name = 'Mission papel picado strings';
    root.add(strings);
    state.triangles = clothMesh.geometry.index.count / 3 + signs.length * tacoGeometry().getAttribute('position').count / 3;
    state.signs = signs.length;
    state.built = true;
  }

  function update(camera) {
    const p = camera.position, d = boxDistance(p.x, p.z);
    state.near = d;
    if (!state.built && d < WAKE_M) build();
    if (state.built) root.visible = d < HIDE_M;
  }

  if (typeof window !== 'undefined') window.__mission = { info: () => ({ ...state, visible: root.visible }) };
  return { scene, root, update, info: () => ({ ...state, visible: root.visible }) };
}
