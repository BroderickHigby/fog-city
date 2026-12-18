import * as T from 'three';

// The masts of the Marina yacht harbors from far away. A sloop's mast is 0.2 m thick: past 200 m it is
// thinner than a pixel and the far boat mesh loses it, so the harbors read as bare docks from the boulevard.
// This draws one screen-pixel line per far sloop (one draw call), read from the harbor's own far mesh
// (../harbor/index.js, 'harbor-sail-far'), so it follows the harbor's plan and its near and far sorting.
export function createMastLines(scene, { from = 170, max = 700 } = {}) {
  const positions = new Float32Array(max * 6), geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  const material = new T.LineBasicMaterial({ name: 'marina-boulevard:far-masts', color: '#dfe0dc', transparent: true, opacity: .66 });
  const lines = new T.LineSegments(geometry, material);
  lines.name = 'Marina harbor far masts'; lines.frustumCulled = false;
  scene.add(lines);
  const m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(), step = new T.Vector3();
  let harbor = null, lastX = Infinity, lastZ = Infinity, lastCount = -1, shown = 0;
  return {
    update(viewer) {
      harbor ??= scene.getObjectByName('waterfront-harbor') ?? scene.parent?.getObjectByName('waterfront-harbor') ?? null;
      const far = harbor?.children.find((mesh) => mesh.name === 'harbor-sail-far');
      if (!far) return;
      if (Math.hypot(viewer.x - lastX, viewer.z - lastZ) < 12 && far.count === lastCount) return;
      lastX = viewer.x; lastZ = viewer.z; lastCount = far.count; shown = 0;
      for (let i = 0; i < far.count && shown < max; i++) {
        far.getMatrixAt(i, m); m.decompose(p, q, s);
        if (Math.hypot(p.x - viewer.x, p.z - viewer.z) < from) continue;
        // The mast stands 1.25 m ahead of midships and 13.2 m above the water on the 10 m reference sloop.
        step.set(0, 0, -1.25 * s.z).applyQuaternion(q);
        positions.set([p.x + step.x, p.y + 1.4 * s.y, p.z + step.z, p.x + step.x, p.y + 13.2 * s.y * (.86 + .28 * ((i * 7919) % 13) / 13), p.z + step.z], shown * 6);
        shown++;
      }
      geometry.setDrawRange(0, shown * 2); geometry.attributes.position.needsUpdate = true;
    },
    setWeather(id) { material.opacity = id === 'night' ? .22 : id === 'dusk' || id === 'blue-hour' ? .55 : .66; },
    info: () => ({ shown }),
    dispose() { geometry.dispose(); material.dispose(); lines.removeFromParent(); },
  };
}
