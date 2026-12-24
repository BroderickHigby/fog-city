// One shape that throws a car's shadow. A car is 10 to 25 meshes, and three draws each of them once more into the shadow:
// for six cars at the start line that was 110 of the frame's 580 draws. The shadow needs no paint, so one shape is enough.
import * as T from 'three';
import { partsOf } from '../race/pack-view.js';

/** All solid parts of a model as one shape, in the model's own space. */
export function casterShape(source) {
  const parts = partsOf(source).filter(({ material }) => !material.transparent && !/glass/.test(material.name)), v = new T.Vector3();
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

/** Up to `most` shadows of that shape. `count` says how many are thrown; nothing of it shows in the picture itself. */
export function createCaster(source, most = 1) {
  const mesh = new T.InstancedMesh(casterShape(source), new T.MeshBasicMaterial({ name: 'phone-caster', colorWrite: false, depthWrite: false }), most);
  let count = 0;
  Object.assign(mesh, { name: 'phone-caster:' + source.name, castShadow: true, receiveShadow: false, frustumCulled: false, visible: false, count: 0 });
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.onBeforeShadow = () => { mesh.count = count; };
  mesh.onAfterShadow = () => { mesh.count = 0; };
  return { mesh, set(i, matrix) { mesh.setMatrixAt(i, matrix); }, get count() { return count; }, set count(n) { count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = true; } };
}
