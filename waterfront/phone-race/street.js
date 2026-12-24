// The finished street beside the race: one shape file and one picture file, made by scripts/assets/phone-street from the
// full game. Everything is loaded before the race; while driving, only what can be seen from this part of the street is
// drawn (the bake wrote down from which 85 m of the route each piece can be seen).
import * as T from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { shadeOnly } from './caster.js';
import { createFarMaterial, createKitMaterials, createStack, fillStack } from './kit-material.js';
import { drawStretches } from './stretches.mjs';

const NAMES = { p: 'position', nr: 'normal', c: 'color', m: 'fcMat', uv: 'uv', fa: '_facade', bu: '_building', fr: '_frontage', gr: '_ground' };
const ARRAYS = { f: Float32Array, b: Int8Array, B: Uint8Array };
/** Which parts a test may leave out (?parts=road,ground,...). */
export const PARTS = Object.freeze({ road: ['roadUv', 'road', 'ground', 'over', 'decal'], city: ['building', 'far'], street: ['solid', 'solid2', 'leaf', 'glass'], trees: ['treeBark', 'treeLeaf'] });
const TREE_M = Object.freeze({ near: 20, mid: 80, hide: 900 }); // metres from the camera where each tree shape ends
const DRAWS = 12, SHADES = 16; // at most, for one class of shapes: in the picture, and in the shadow

// Two kinds have leaf pictures that are nearly black, so their crowns get more light (as they look, not as light): the tall
// trees the blue-green of a pine (with less blue, their far shape is a yellow cloud without a trunk), and the round street
// tree the olive green of the trees beside it.
const CROWNS = Object.freeze({ '1.1': [1.5, 1.75, 1.9], '0.4': [1.4, 1.42, 1.3] });

const drop = function () { this.array = null; };

/** Take the triangles out that lie wholly where `without(x, y, z)` says so; every piece keeps its place in the list. */
function leaveOut(entry, position, index, without) {
  const gone = new Uint8Array(entry.corners);
  for (let i = 0; i < entry.corners; i++) gone[i] = without(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]) ? 1 : 0;
  entry.chunks = entry.chunks.map(([start, n, ...rest]) => {
    let to = start;
    for (let i = start; i < start + n; i += 3) if (!(gone[index[i]] && gone[index[i + 1]] && gone[index[i + 2]])) { index[to++] = index[i]; index[to++] = index[i + 1]; index[to++] = index[i + 2]; }
    index.fill(index[start], to, start + n); // (a draw may go over it: three times the same corner is nothing)
    return [start, to - start, ...rest];
  }).filter(([, n]) => n > 0);
}

/** One class of shapes: the corners once on the GPU, the pieces of the street in the list of corners, and shapes with a part of that list. */
function shapesOf(entry, bytes, kit, without = null) {
  const attributes = {};
  let size = 0;
  for (const [key, [type, items, at, length]] of Object.entries(entry.streams)) {
    const width = ARRAYS[type].BYTES_PER_ELEMENT * items, target = new Uint8Array(entry.corners * width);
    MeshoptDecoder.decodeVertexBuffer(target, entry.corners, width, bytes.subarray(at, at + length));
    const attribute = new T.BufferAttribute(new ARRAYS[type](target.buffer), items, type !== 'f');
    attribute.onUpload(drop);
    attributes[kit && key === 'uv' ? 'fcUv' : NAMES[key]] = attribute;
    size += target.length;
  }
  const [count, at, length] = entry.index, wide = entry.corners > 65535, target = new Uint8Array(count * (wide ? 4 : 2));
  MeshoptDecoder.decodeIndexBuffer(target, count, wide ? 4 : 2, bytes.subarray(at, at + length));
  if (without) leaveOut(entry, attributes.position.array, wide ? new Uint32Array(target.buffer) : new Uint16Array(target.buffer), without);
  const index = new T.BufferAttribute(wide ? new Uint32Array(target.buffer) : new Uint16Array(target.buffer), 1);
  index.onUpload(drop);
  const pieces = entry.chunks.map(([start, count, x0, y0, z0, x1, y1, z1, lo, hi, near]) => ({ start, count, lo, hi, near, on: false, box: new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1)) }));
  const shape = ({ start, count }) => {
    const geometry = new T.BufferGeometry();
    for (const name in attributes) geometry.setAttribute(name, attributes[name]);
    geometry.setIndex(index); geometry.setDrawRange(start, count);
    geometry.boundingSphere = new T.Sphere(); // (nobody asks where it is: the street itself knows what can be seen)
    return geometry;
  };
  return { pieces, shape, bytes: size + target.length };
}

/**
 * Load the street. shared: the city's surface materials (city/surface.js). parts: a Set of PARTS names, or null for all.
 * without(x, y, z, class): true where a new piece stands in for the packed shapes.
 * Returns { group, setPlace(s), update(camera), info() }.
 */
export async function loadStreet({ renderer, shared, base, parts = null, without = null, shadows = true, anisotropy = 4, get = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }), step = () => {} }) {
  const [list, shapeBytes, pictureBytes] = await Promise.all([
    get(base + 'street-list.json').then((b) => JSON.parse(new TextDecoder().decode(b))),
    get(base + 'street-shapes.bin').then((b) => new Uint8Array(b)), get(base + 'street-pictures.bin').then((b) => new Uint8Array(b)), MeshoptDecoder.ready]);
  step('street-files');
  const wanted = (cls) => !parts || Object.entries(PARTS).some(([name, classes]) => parts.has(name) && classes.includes(cls));
  const { a, b, n } = list.pictures, uniforms = {}, memory = { pictures: 0, shapes: 0 };
  for (const [name, stack, srgb] of [['fcA', a, true], ['fcB', b, true], ['fcN', n, false]]) {
    const texture = createStack(stack.px, stack.layers.length, srgb, anisotropy);
    memory.pictures += await fillStack(renderer, texture, pictureBytes, stack.layers);
    uniforms[name] = { value: texture };
  }
  step('street-pictures');
  // (the trees have copies of their own: one material on single shapes and on many at once is set up again at every change)
  const kit = createKitMaterials(uniforms), wood = createKitMaterials(uniforms);
  const materialOf = { roadUv: shared.roadUv, road: shared.road, ground: shared.ground, building: shared.buildingFlat, treeBark: wood.solid, treeLeaf: wood.leaf, far: createFarMaterial(), ...kit };
  // What covers much goes first, so the chip leaves out what lies behind it. The open ground and the leaves go last: their
  // programs throw pixels away (`discard`), so the chip works on every pixel of theirs that nothing nearer covers already.
  // The ground lies under every road: drawn first, it cost a third of the whole picture and nobody saw it.
  const order = { roadUv: 1, road: 2, over: 3, ground: 4, leaf: 5, decal: 4, glass: 6 };
  Object.assign(shared.ground, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 2 }); // (where it is as high as a walk, the walk stays on top)
  const group = new T.Group(), lists = [], trees = [];
  group.name = 'phone-street';
  const treeShapes = {}, shade = shadows ? { [T.FrontSide]: shadeOnly(renderer, T.FrontSide), [T.DoubleSide]: shadeOnly(renderer, T.DoubleSide) } : null;
  for (const [cls, entry] of Object.entries(list.classes)) {
    if (!wanted(cls)) continue;
    const material = materialOf[cls], { pieces, shape, bytes } = shapesOf(entry, shapeBytes, material.name.startsWith('phone:'), /^(building|solid|solid2|glass|over|leaf)$/.test(cls) && without ? (x, y, z) => without(x, y, z, cls) : null);
    memory.shapes += bytes;
    if (cls.startsWith('tree')) { treeShapes[cls] = pieces.map(shape); continue; }
    if (!pieces.length) continue;
    const meshes = (most, worn, more) => Array.from({ length: Math.min(most, pieces.length) }, () => {
      const mesh = Object.assign(new T.Mesh(shape(pieces[0]), worn), { name: 'street:' + cls, matrixAutoUpdate: false, frustumCulled: false, visible: false, ...more });
      group.add(mesh); return mesh;
    });
    const casts = shadows && /^(solid|building|leaf)/.test(cls) && pieces.some((p) => p.near === 1); // (2: part of a tower)
    lists.push({ pieces, open: [], draws: meshes(DRAWS, material, { renderOrder: order[cls] ?? 0, receiveShadow: shadows && cls !== 'glass' && cls !== 'far' }),
      shades: casts ? meshes(SHADES, shade[material.side === T.DoubleSide ? T.DoubleSide : T.FrontSide], { castShadow: true }) : null });
    await new Promise((done) => setTimeout(done)); // (the loading picture moves on)
  }
  // --- trees: every place once, the shape by its distance ---
  if (wanted('treeLeaf')) {
    const kinds = new Map();
    // The first tall kind has so few leaves that it falls apart into loose dark patches: the full one stands in for it.
    for (const [packed, lo, hi, tint, ...m] of list.trees.places) {
      const kind = packed === '1' && list.trees.kinds['1.1'] ? '1.1' : packed;
      if (!kinds.has(kind)) kinds.set(kind, { places: [], lods: [] });
      kinds.get(kind).places.push({ lo, hi, x: m[9], y: m[10], z: m[11], tint: tint ? new T.Color(...tint.map((v) => Math.pow(v, 1 / 2.2))) : null, crown: CROWNS[kind] ? new T.Color(...(tint ?? [1, 1, 1]).map((v, i) => Math.pow(v, 1 / 2.2) * CROWNS[kind][i])) : null,
        matrix: new T.Matrix4().set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1) });
    }
    for (const [kind, k] of kinds) {
      for (const lod of [0, 1, 2]) {
        const shape = list.trees.kinds[kind][lod];
        k.lods[lod] = shape ? Object.entries(shape).filter(([, i]) => i >= 0).map(([part, i]) => {
          const cls = part === 'bark' ? 'treeBark' : 'treeLeaf', mesh = new T.InstancedMesh(treeShapes[cls][i], materialOf[cls], k.places.length);
          mesh.name = `street:tree-${kind}:${lod}:${part}`; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.setColorAt(0, new T.Color(1, 1, 1));
          mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = shadows; mesh.renderOrder = part === 'bark' ? 0 : order.leaf;
          group.add(mesh); return mesh;
        }) : [];
      }
      // The shadow: a crown of few large cards (phone-thin.mjs) and the far trunk. The near tree would cost as much again as its picture.
      const { bark, leaves } = list.trees.kinds[kind].shade ?? list.trees.kinds[kind][0];
      k.shades = shadows ? [treeShapes.treeBark[bark], treeShapes.treeLeaf[leaves]].filter(Boolean).map((shape) => {
        const mesh = Object.assign(new T.InstancedMesh(shape, shade[T.DoubleSide], k.places.length), { name: `street:tree-${kind}:shade`, count: 0, visible: false, frustumCulled: false, castShadow: true });
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(mesh); return mesh;
      }) : [];
      trees.push(k);
    }
  }
  group.updateMatrixWorld(true); group.updateMatrixWorld = () => {}; // (nothing of it ever moves)
  step('street-shapes');

  let bin = -1, last = -Infinity;
  const bits = [0, 0], forward = new T.Vector3(), seen = (p) => ((p.lo & bits[0]) | (p.hi & bits[1])) !== 0;
  /** The player is at `s` metres of the route: show what can be seen from there. */
  function setPlace(s) {
    const at = Math.max(0, Math.floor(s / list.bin));
    if (at === bin) return;
    bin = at; bits[0] = bits[1] = 0; last = -Infinity;
    for (const b of [at - 1, at, at + 1]) if (b >= 0 && b < 64) bits[b >> 5] |= 1 << (b & 31);
    for (const it of lists) it.open = it.pieces.filter(seen);
  }
  const frustum = new T.Frustum(), seenBy = new T.Matrix4(), looked = new T.Vector3(), ball = new T.Sphere(), spot = new T.Vector3();
  /** Once a picture, when the camera stands. `sun`: what the shadow's own camera sees (scene.js aimShadow), or null. */
  function update(camera, now, sun = null) {
    frustum.setFromProjectionMatrix(seenBy.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const it of lists) {
      for (const p of it.open) p.on = frustum.intersectsBox(p.box);
      drawStretches(it.open, it.draws);
      if (!it.shades || !sun) continue;
      // (no gaps here: a hidden house in a gap would throw a shadow that comes and goes)
      for (const p of it.open) p.on = p.near === 1 && sun.intersectsBox(p.box);
      drawStretches(it.open, it.shades, 0);
    }
    camera.getWorldDirection(forward);
    if (now - last < .2 && now >= last && forward.dot(looked) > .98) return; // (.98: a turn of 11 degrees)
    last = now; looked.copy(forward);
    const { x, z } = camera.position;
    // (a little more than the picture is wide: the next look comes a fifth of a second or 11 degrees later)
    const wide = Math.cos(Math.min(Math.PI / 2, Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) + .35)), level = Math.hypot(forward.x, forward.z) || 1;
    for (const { places, lods, shades } of trees) {
      const count = [0, 0, 0];
      let cast = 0;
      for (const p of places) {
        if (!seen(p)) continue;
        const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
        if (sun && shades.length && d < 120 && sun.intersectsSphere(ball.set(spot.set(p.x, p.y + 4, p.z), 9))) { for (const mesh of shades) mesh.setMatrixAt(cast, p.matrix); cast++; }
        if (d > TREE_M.hide || (d > 9 && (dx * forward.x + dz * forward.z) / level < d * wide - 7)) continue;
        let lod = d < TREE_M.near ? 2 : d < TREE_M.mid ? 0 : 1;
        if (!lods[lod].length) lod = lods[0].length && lod === 2 ? 0 : lods[1].length ? 1 : 0;
        for (const mesh of lods[lod]) { mesh.setMatrixAt(count[lod], p.matrix); const color = (mesh.material === wood.leaf && p.crown) || p.tint; if (color) mesh.setColorAt(count[lod], color); }
        count[lod]++;
      }
      for (const mesh of shades) { mesh.count = cast; mesh.visible = cast > 0; mesh.instanceMatrix.needsUpdate = true; }
      lods.forEach((meshes, lod) => { for (const mesh of meshes) { mesh.count = count[lod]; mesh.visible = count[lod] > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; } });
    }
  }
  return { group, setPlace, update, info: () => ({ pieces: lists.reduce((sum, it) => sum + it.pieces.length, 0), shown: lists.reduce((sum, it) => sum + it.open.length, 0), draws: lists.reduce((sum, it) => sum + it.draws.filter((m) => m.visible).length, 0), trees: trees.reduce((sum, k) => sum + k.places.length, 0), picturesMB: Math.round(memory.pictures / 1e6), shapesMB: Math.round(memory.shapes / 1e6) }) };
}
