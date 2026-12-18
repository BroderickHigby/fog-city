import * as T from 'three';

// Rotate all visible pieces about the foot of the pole. Keep original instance
// matrices for a new shift, and drop settled poles from the per-tick animation.
export function createFallingLamps(lamps, solidParts, lightPools = []) {
  const parts = [...solidParts, ...lightPools];
  const fallen = new Map();
  const moving = new Set();
  const pivot = new T.Matrix4(), rotation = new T.Matrix4(), matrix = new T.Matrix4();
  const restAngle = Math.PI * .49;
  function setMatrix(mesh, index, pose) {
    mesh.setMatrixAt(index, pose);
    mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    topple({ index }, dx, dz) {
      const foot = lamps[index];
      if (!foot || !Math.hypot(dx, dz)) return false;
      if (fallen.has(index)) return true;
      const originals = parts.map(mesh => {
        const pose = new T.Matrix4();
        mesh.getMatrixAt(index, pose);
        return pose;
      });
      const fall = { index, foot, originals, axis: new T.Vector3(dz, 0, -dx).normalize(), age: 0 };
      fallen.set(index, fall);
      moving.add(fall);
      for (const pool of lightPools) setMatrix(pool, index, matrix.makeScale(0, 0, 0));
      return true;
    },
    update(dt) {
      for (const fall of moving) {
        const { index, foot, axis, originals } = fall;
        fall.age += dt;
        const angle = Math.min(restAngle, .60 * fall.age + 2.25 * fall.age ** 2);
        pivot.makeTranslation(foot.x, foot.y, foot.z)
          .multiply(rotation.makeRotationAxis(axis, angle))
          .multiply(matrix.makeTranslation(-foot.x, -foot.y, -foot.z));
        solidParts.forEach((mesh, i) => setMatrix(mesh, index, matrix.multiplyMatrices(pivot, originals[i])));
        if (angle === restAngle) moving.delete(fall);
      }
    },
    reset() {
      for (const { index, originals } of fallen.values())
        parts.forEach((mesh, i) => setMatrix(mesh, index, originals[i]));
      moving.clear();
      fallen.clear();
    },
  };
}
