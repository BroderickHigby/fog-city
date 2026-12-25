// The top of the Ferry Building's clock tower, from the belfry floor up, and the tower's paint.
//
// The model file has another top (two rows of arches under a wide stone dome). Three photos show the real one: an open
// belfry with four columns a side, three stepped blocks, a square stage, two round colonnades, a small bronze dome and a
// flag. Heights and widths are measured on the photo of 2011-05-24, which looks at the tower almost level, with the
// shaft's 11.4 m as the scale; the photos of 2015-04-04 and 2019-05-13 show the same stages. The flag's size is an estimate.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The model file's tower ends here (m above its paving): the top of the cornice under the belfry. */
export const CUT = 46.96;
/** [name, from, to, width] of each stage in m; a round stage's width is its diameter over the columns. */
export const STAGES = Object.freeze([
  ['belfry', 46.95, 52.9, 11.2], ['block 1', 52.9, 54.7, 10.5], ['block 2', 54.7, 56.4, 8.3], ['block 3', 56.4, 57.7, 7.5],
  ['square stage', 57.7, 62.6, 6.1], ['lower colonnade', 63.4, 66.7, 4.0], ['upper colonnade', 68.0, 70.5, 2.5], ['dome', 71.1, 73.3, 2.7],
]);
const POLE_TOP = 81.4;

const TINT = Object.freeze({ bronze: 0x6b5a41, dark: 0x23221f, pole: 0xe4e2dc, red: 0x9d2630, white: 0xe6e3dc, blue: 0x25305a });

function builder() {
  const parts = [], m = new THREE.Matrix4();
  const add = (g, x = 0, y = 0, z = 0, tint) => {
    g = g.index ? g.toNonIndexed() : g;
    g.applyMatrix4(m.makeTranslation(x, y, z));
    if (tint !== undefined) {
      const c = new THREE.Color(tint), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    parts.push(g);
  };
  return {
    box: (w, y0, y1, x = 0, z = 0, d = w, tint) => add(new THREE.BoxGeometry(w, y1 - y0, d), x, (y0 + y1) / 2, z, tint),
    post: (r, y0, y1, x, z, sides = 8) => add(new THREE.CylinderGeometry(r * .88, r, y1 - y0, sides, 1, true), x, (y0 + y1) / 2, z),
    turn: (profile, sides, tint) => add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), 0, 0, 0, tint),
    ball: (r, x, y, z, tint) => add(new THREE.SphereGeometry(r, 8, 6), x, y, z, tint),
    add,
    done: () => mergeGeometries(parts),
  };
}

const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** fn(put) for each of the four faces; put(along, out) gives the place of a point `along` the face and `out` from the middle. */
const faces = (fn) => { for (const [nx, nz] of SIDES) fn((along, out) => [nz * along + nx * out, -nx * along + nz * out], nx !== 0); };
const corners = (half, fn) => { for (const x of [-half, half]) for (const z of [-half, half]) fn(x, z); };
/** A moulding of two steps around a square block: it stands `out` proud at the top. */
function cornice(b, half, y0, y1, out) {
  const mid = y0 + (y1 - y0) * .45;
  b.box(2 * (half + out * .5), y0, mid); b.box(2 * (half + out), mid, y1);
}

/** An open square stage: corner piers, columns between them, a sill and a beam. */
function colonnade(b, { half, pier, sill, head, y0, y1, columns, r }) {
  b.box(2 * half, y0, sill); b.box(2 * half, head, y1);
  corners(half - pier / 2, (x, z) => b.box(pier, sill, head, x, z));
  const open = 2 * (half - pier);
  faces((put, side) => {
    for (let i = 1; i <= columns; i++) {
      const [x, z] = put(-open / 2 + open * i / (columns + 1), half - r * 1.7);
      b.post(r, sill + .16, head - .3, x, z);
      b.box(r * 2.5, sill, sill + .16, x, z);
      b.box(side ? r * 2.5 : r * 3.2, head - .3, head, x, z, side ? r * 3.2 : r * 2.5); // the scrolls of an Ionic capital
    }
  });
}

/** A round stage: columns on a step, a beam around them, and a wall behind. */
function rotunda(b, { r, y0, y1, columns, post, core, coreTint }) {
  b.turn([[r + .16, y0 - .22], [r + .16, y0], [0, y0]], 20);
  for (let i = 0; i < columns; i++) {
    const a = (i + .5) / columns * Math.PI * 2;
    b.post(post, y0, y1, (r - post) * Math.cos(a), (r - post) * Math.sin(a), 6);
  }
  b.turn([[core, y0], [core, y1]], 12, coreTint);
}

/** The painted parts of the crown, in the tower's own frame (y up from the paving, the middle of the tower at 0). */
export function crownStone() {
  const b = builder();
  const [, y0, y1] = STAGES[0];
  // belfry
  colonnade(b, { half: 5.6, pier: 1.92, sill: 48.1, head: 51.4, y0, y1: 52.35, columns: 4, r: .24 });
  faces((put, side) => { const [x, z] = put(0, 5.62); b.box(side ? .12 : 7.7, 47.9, 48.1, x, z, side ? 7.7 : .12); });
  cornice(b, 5.6, 52.35, y1, .42);
  // three blocks, each with a lip, and balls on the corners
  for (const [i, half, lip] of [[1, 5.25, .2], [2, 4.15, .16], [3, 3.75, .12]]) {
    const [, from, to] = STAGES[i];
    b.box(2 * half, from, to - .3); b.box(2 * (half + lip), to - .3, to);
  }
  corners(4.95, (x, z) => { b.box(.62, 54.7, 55.1, x, z); b.ball(.4, x, 55.45, z); });
  corners(3.9, (x, z) => { b.box(.44, 56.4, 57.75, x, z); b.ball(.3, x, 58.0, z); });
  // square stage
  colonnade(b, { half: 3.05, pier: 1.5, sill: 58.1, head: 61.5, y0: 57.7, y1: 62.05, columns: 2, r: .17 });
  cornice(b, 3.05, 62.05, 62.6, .3);
  corners(2.75, (x, z) => { b.box(.42, 62.6, 62.95, x, z); b.ball(.24, x, 63.15, z); });
  // two round colonnades
  b.turn([[2.35, 62.6], [2.3, 63.18]], 20);
  rotunda(b, { r: 2.0, y0: 63.4, y1: 66.7, columns: 12, post: .15, core: 1.32 });
  b.turn([[1.3, 66.7], [2.0, 66.7], [2.05, 67.1], [2.28, 67.3], [2.3, 67.55], [0, 67.6]], 20);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; b.box(.17, 67.5, 67.95, 2.18 * Math.cos(a), 2.18 * Math.sin(a)); }
  b.turn([[1.4, 67.55], [1.4, 67.8]], 16);
  rotunda(b, { r: 1.25, y0: 68.0, y1: 70.5, columns: 8, post: .13, core: .5 });
  b.turn([[.5, 70.5], [1.24, 70.5], [1.27, 70.8], [1.46, 70.95], [1.46, 71.1], [0, 71.12]], 16);
  return b.done();
}

/** The parts with a color of their own: the dark inside of the open stages, the bronze dome, the pole and the flag. */
export function crownColors() {
  const b = builder();
  b.box(5.6, 48.05, 51.45, 0, 0, 5.6, TINT.dark);
  b.box(3.0, 58.05, 61.55, 0, 0, 3.0, TINT.dark);
  b.turn([[1.36, 71.1], [1.32, 71.55], [1.2, 72.0], [.95, 72.5], [.6, 72.9], [.28, 73.12], [.2, 73.3], [.24, 73.45], [0, 73.7]], 16, TINT.bronze);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; b.ball(.3, 1.08 * Math.cos(a), 71.95, 1.08 * Math.sin(a), TINT.bronze); }
  b.add(new THREE.CylinderGeometry(.05, .09, POLE_TOP - 73.6, 6, 1, true), 0, (POLE_TOP + 73.6) / 2, 0, TINT.pole);
  b.ball(.13, 0, POLE_TOP, 0, TINT.bronze);
  // The flag of the photos, in a light wind: 13 stripes and the blue field.
  const long = 3.3, high = 1.75, across = 10, flag = new THREE.PlaneGeometry(long, high, across, 13).toNonIndexed(), p = flag.attributes.position;
  const tint = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 + long / 2, y = high / 2 - (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const row = Math.floor(y / high * 13);
    c.set(x < long * .4 && row < 7 ? TINT.blue : row % 2 ? TINT.white : TINT.red);
    for (let k = 0; k < 3; k++) c.toArray(tint, (i + k) * 3);
  }
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) + long / 2; p.setXYZ(i, u, p.getY(i) - .05 * u * u, Math.sin(u * 2.6) * .16 * Math.min(1, u)); }
  flag.setAttribute('color', new THREE.BufferAttribute(tint, 3)); flag.computeVertexNormals();
  b.add(flag, 0, POLE_TOP - 1.05, 0);
  return b.done();
}

/** Bulbs along the edges, as the tower has below: the corners of the belfry and of the square stage, and three rings. */
export function crownLights() {
  const b = builder();
  corners(5.68, (x, z) => b.box(.14, 47, 52.35, x, z));
  corners(3.12, (x, z) => b.box(.12, 57.7, 62.05, x, z));
  for (const [half, y] of [[6.06, 52.9], [5.48, 54.7], [3.4, 62.6]]) faces((put, side) => { const [x, z] = put(0, half); b.box(side ? .12 : 2 * half, y - .02, y + .1, x, z, side ? 2 * half : .12); });
  for (const [r, y] of [[2.34, 67.3], [1.5, 71.0]]) b.turn([[r, y], [r + .04, y + .1], [r - .06, y + .1]], 20);
  return b.done();
}

/** A shape with these corners of `g` only, and without the points that nothing uses. */
function only(g, corners) {
  const place = new Map(), index = corners.map((i) => { if (!place.has(i)) place.set(i, place.size); return place.get(i); }), out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const from = a.array ?? a.data.array, step = a.data?.stride ?? a.itemSize, start = a.offset ?? 0, to = new from.constructor(place.size * a.itemSize);
    for (const [i, n] of place) for (let k = 0; k < a.itemSize; k++) to[n * a.itemSize + k] = from[i * step + start + k];
    out.setAttribute(name, new THREE.BufferAttribute(to, a.itemSize, a.normalized));
  }
  return out.setIndex(index);
}

/** Drop the triangles of `mesh` above `top` in the frame of `toTower`. Returns how many stay. */
export function cutAbove(mesh, toTower, top) {
  const g = mesh.geometry, p = g.attributes.position, index = g.index, count = index?.count ?? p.count, keep = [], v = new THREE.Vector3();
  const high = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) high[i] = v.fromBufferAttribute(p, i).applyMatrix4(toTower).y > top ? 1 : 0;
  for (let i = 0; i < count; i += 3) {
    const t = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
    if (!t.some((k) => high[k])) keep.push(...t);
  }
  if (keep.length < count) mesh.geometry = only(g, keep);
  return keep.length / 3;
}

/** Give the model file's tower its real top. It keeps the file's own materials, so nothing new is loaded. */
export function crownTower(model) {
  const tower = model.getObjectByName('tower'), outline = model.getObjectByName('tower_outline_lights');
  if (!tower || tower.userData.crown) return null;
  model.updateMatrixWorld(true);
  // The tower's node stands on the paving. Quantized shapes carry a scale of their own, so go by the node of the dials.
  const base = model.getObjectByName('clock_hour_N'), frame = new THREE.Matrix4(), inverse = new THREE.Matrix4();
  frame.makeTranslation(0, base.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse.copy(model.matrixWorld).invert()).y - 37, 0);
  const toTower = new THREE.Matrix4().multiplyMatrices(model.matrixWorld, frame).invert();
  let stone = null, light = null;
  const drop = [];
  for (const part of [tower, outline]) part?.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (mesh.material.name === 'tower_sandstone_trim') stone = mesh.material;
    if (mesh.material.name === 'light_tower_outline') light = mesh.material;
    if (!cutAbove(mesh, new THREE.Matrix4().multiplyMatrices(toTower, mesh.matrixWorld), CUT)) drop.push(mesh);
  });
  for (const mesh of drop) { mesh.removeFromParent(); mesh.geometry.dispose(); }
  const crown = new THREE.Group();
  crown.name = 'Ferry tower crown';
  crown.applyMatrix4(frame);
  const put = (name, geometry, material) => { const mesh = new THREE.Mesh(geometry, material); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; crown.add(mesh); return mesh; };
  const paint = crownStone(), n = paint.attributes.position.count, tangent = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { // along the wall and level; a tangent that points out of its wall draws it black
    const x = paint.attributes.normal.getX(i), z = paint.attributes.normal.getZ(i), l = Math.hypot(x, z);
    tangent.set(l > .01 ? [z / l, 0, -x / l, 1] : [1, 0, 0, 1], i * 4);
  }
  paint.setAttribute('tangent', new THREE.BufferAttribute(tangent, 4)); // (the file's stone has them: the same program draws both)
  // Under the tower and by its name: the night's floodlight (night-lights) finds the tower's shapes so, and draws them as one.
  const walls = put('tower_90', paint, stone);
  walls.applyMatrix4(new THREE.Matrix4().multiplyMatrices(tower.matrixWorld.clone().invert(), model.matrixWorld).multiply(frame));
  tower.add(walls);
  put('Ferry crown colors', crownColors(), new THREE.MeshStandardMaterial({ name: 'ferry_crown_colors', vertexColors: true, roughness: .62, side: THREE.DoubleSide }));
  if (light) put('Ferry crown lights', crownLights(), light).castShadow = false;
  model.add(crown);
  tower.userData.crown = true;
  return crown;
}
