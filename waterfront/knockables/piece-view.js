// Draws the parts of a group that came apart (a cafe row, a market stall), each as its own small mesh.
// Nothing is made until something is struck: then a part shares its group's vertices and materials and adds
// only a short index list, or brings its own small shape.
import * as T from 'three';
import { knockedMatrix } from './pose.js';

export function createPieceView(parent, name) {
  const group = new T.Group();
  group.name = name;
  parent.add(group);
  const shown = new Map(); // key -> { meshes, home, settled }
  const turn = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1), matrix = new T.Matrix4();
  return {
    group,
    has: (key) => shown.has(key),
    /** meshes: three meshes modeled around the part's own base; home: { x, y, z, yaw } where it stood. */
    add(key, meshes, home) {
      const holder = new T.Group();
      holder.matrixAutoUpdate = false;
      holder.add(...meshes);
      group.add(holder);
      shown.set(key, { holder, meshes, home, settled: false });
    },
    /** Put every part where its body is; a part that still stands is drawn at home. */
    update(knocks) {
      for (const [key, it] of shown) {
        const pose = knocks.pose(key);
        if (it.settled && (!pose || pose.rest) && it.pose === pose) continue;
        if (pose) knockedMatrix(pose, matrix);
        else matrix.compose(new T.Vector3(it.home.x, it.home.y, it.home.z), turn.setFromAxisAngle(up, it.home.yaw), one);
        it.holder.matrix.copy(matrix);
        it.holder.updateMatrixWorld(true);
        it.settled = !pose || pose.rest; it.pose = pose;
      }
    },
    /** All put away. The shapes are not disposed: they share their vertices with a group still drawn. */
    clear() {
      for (const { holder } of shown.values()) group.remove(holder);
      shown.clear();
    },
    count: () => shown.size,
  };
}

/** A mesh of some triangles of a shape, moved so the box [x0, y0, z0, x1, y1, z1] stands on its base's middle. */
export function pieceMesh(source, material, triangles, box) {
  const geometry = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(source.attributes.position.count > 65535 ? new T.Uint32BufferAttribute(triangles, 1) : new T.Uint16BufferAttribute(triangles, 1));
  const [x0, y0, z0, x1, y1, z1] = box;
  geometry.boundingBox = new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new T.Sphere());
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(-(x0 + x1) / 2, -y0, -(z0 + z1) / 2);
  return mesh;
}
