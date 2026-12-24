// One shape that throws a car's shadow. A car is 10 to 25 meshes, and three draws each of them once more into the shadow:
// for six cars at the start line that was 110 of the frame's 580 draws. The shadow needs no paint, so one shape is enough.
import * as T from 'three';
import { partsOf } from '../race/pack-view.js';

const FINE = /glass|^(rim|alloy|plate)$/; // (nobody sees these in a shadow, and the player's rims alone are 28,000 triangles)
const DISC = 10;

/** Spokes let the light through, and a plain disc in each tire does not: `at` the tire, its axle along x. Drawn from both sides. */
function disc(geometry, at) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox, c = box.getCenter(new T.Vector3()), r = (box.max.y - box.min.y) * .42, shape = new T.CircleGeometry(r, DISC).rotateY(Math.PI / 2).translate(c.x, c.y, c.z);
  const { index } = shape, both = [...index.array]; for (let i = 0; i < index.count; i += 3) both.push(index.array[i], index.array[i + 2], index.array[i + 1]);
  return { geometry: shape.setIndex(both), at };
}

/** All solid parts of a model as one shape, in the model's own space. */
export function casterShape(source) {
  const all = partsOf(source).filter(({ material }) => !material.transparent), v = new T.Vector3();
  const parts = all.filter(({ material }) => !FINE.test(material.name));
  for (const { geometry, material, at } of all) if (/^(tyre|rubber)$/.test(material.name)) { geometry.computeBoundingBox(); const { min, max } = geometry.boundingBox; if (max.z - min.z < 1 && Math.abs(min.x + max.x) < 1) parts.push(disc(geometry, at)); }
  let corners = 0, count = 0;
  for (const { geometry, at } of parts) { corners += geometry.attributes.position.count * at.length; count += (geometry.index ?? geometry.attributes.position).count * at.length; }
  const place = new Float32Array(corners * 3), index = new Uint32Array(count);
  let base = 0, next = 0;
  for (const { geometry, at } of parts) for (const matrix of at) {
    const { position } = geometry.attributes, own = geometry.index, flip = matrix.determinant() < 0; // (a mirrored wheel: its corners go round the other way)
    for (let i = 0; i < position.count; i++) v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(place, (base + i) * 3);
    const n = (own ?? position).count, corner = (i) => base + (own ? own.getX(i) : i);
    for (let i = 0; i < n; i += 3) { index[next++] = corner(i); index[next++] = corner(flip ? i + 2 : i + 1); index[next++] = corner(flip ? i + 1 : i + 2); }
    base += position.count;
  }
  const shape = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(place, 3)).setIndex(new T.BufferAttribute(index, 1));
  shape.computeBoundingSphere();
  return shape;
}

const shades = new WeakMap();
/**
 * The material of a shape that only throws a shadow. three asks a material twice if it is there, for the picture and for the
 * shadow: this one says yes only to the shadow, so the picture has no draw for it and nobody makes a program of it. One for
 * each side, for everything that a renderer draws.
 */
export function shadeOnly({ shadowMap }, side = T.FrontSide) {
  let sides = shades.get(shadowMap);
  if (!sides) {
    const { render } = shadowMap, see = (yes) => { for (const material of sides.values()) material.visible = yes; };
    shades.set(shadowMap, sides = new Map());
    shadowMap.render = (...all) => { see(true); render.apply(shadowMap, all); see(false); };
  }
  if (!sides.has(side)) { const material = new T.MeshBasicMaterial({ name: 'phone:shade', side }); material.visible = false; sides.set(side, material); }
  return sides.get(side);
}

/** Up to `most` shadows of that shape. `count` says how many are thrown; nothing of it shows in the picture itself. */
export function createCaster(renderer, source, most = 1) {
  const mesh = new T.InstancedMesh(casterShape(source), shadeOnly(renderer), most);
  Object.assign(mesh, { name: 'phone-caster:' + source.name, castShadow: true, receiveShadow: false, frustumCulled: false, visible: false, count: 0 });
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return { mesh, set(i, matrix) { mesh.setMatrixAt(i, matrix); }, get count() { return mesh.count; }, set count(n) { mesh.count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = true; } };
}
