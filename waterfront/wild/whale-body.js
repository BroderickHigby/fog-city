// The whale's body from what it does (whale-brain.mjs): the back over the water, the arms out in the jump, the tail that
// beats, and the wave it throws over the seawall. Render only.
import * as T from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createWhaleBody(animal) {
  const { root, bones } = animal;
  root.rotation.order = 'YXZ';
  let t = 0, beat = 0, roll = 0;
  const mouth = new T.Vector3();
  function frame(dt, s) {
    t += dt;
    const leap = s.mode === 'leap', k = s.k, air = leap ? clamp(Math.min(k * 5, (1 - k) * 5), 0, 1) : 0, bye = s.mode === 'bye';
    // (it turns over on its back as it comes down)
    roll += ((leap ? clamp((k - 0.22) * 2.6, 0, 1.75) : 0) - roll) * (1 - Math.exp(-dt * (leap ? 6 : 2)));
    // at the surface it goes up and down like a slow wheel
    const wheel = leap || bye ? 0 : Math.sin(t * 0.9) * 0.1;
    root.position.set(s.x, s.y + (leap || bye ? 0 : Math.sin(t * 0.9 + 1.2) * 1.1), s.z);
    root.rotation.set(s.pitch + wheel, -s.heading, roll);
    beat += dt * (leap ? 7 : bye ? 3.2 : 1 + s.v * 0.12);
    const big = leap ? 0.16 : bye ? 0.1 : 0.09 + Math.min(0.08, s.v * 0.004), arch = leap ? -0.12 * Math.sin(k * Math.PI) : bye ? 0.05 : 0;
    for (let i = 1; i <= 4; i++) animal.turn('tail' + i, arch + Math.sin(beat - i * 0.6) * big * (0.4 + i * 0.25), bye ? Math.sin(t * 2.4 - i * 0.4) * 0.1 : 0, 0);
    animal.turn('fluke', Math.sin(beat - 3.4) * big * 2.2, 0, bye ? Math.sin(t * 2.4 - 2) * 0.25 : 0);
    animal.turn('head', leap ? -0.12 * air : 0, 0, 0); animal.turn('jaw', leap ? -0.16 * air : 0, 0, 0);
    for (const [n, side] of [['L', -1], ['R', 1]]) {
      const flap = Math.sin(t * (leap ? 5 : 1.1) + (side > 0 ? 0.5 : 0));
      animal.turn('arm' + n, 0, side * (0.45 - 0.75 * air), side * (-0.35 + 0.85 * air + 0.16 * flap)); animal.turn('hand' + n, 0, side * -0.1 * air, side * (0.12 + 0.28 * air * flap));
    }
  }
  return { frame, /** The blowhole, in the world. */ hole: () => { const h = bones.get('head'); root.updateMatrixWorld(true); return h.getWorldPosition(mouth); } };
}

/** The wave: a ring of green water with a white lip that runs over the Bay, the wall and the road, lower as it grows. */
export function createWave(scene, floor) {
  const N = 96, geometry = new T.BufferGeometry(), rows = [[-9, 0], [-4, 0.42], [-1.2, 0.92], [0, 1], [0.8, 0.72], [1.5, 0.2], [2.1, 0]], pos = new Float32Array(N * rows.length * 3), col = new Float32Array(N * rows.length * 4), index = [];
  for (let i = 0; i < N; i++) for (let j = 0; j + 1 < rows.length; j++) { const a = i * rows.length + j, b = ((i + 1) % N) * rows.length + j; index.push(a, a + 1, b, b, a + 1, b + 1); }
  geometry.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)); geometry.setAttribute('color', new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage)); geometry.setIndex(index);
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.18, metalness: 0, side: T.DoubleSide, depthWrite: false, name: 'wild wave' }));
  mesh.name = 'wild wave'; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4; scene.add(mesh);
  const deep = new T.Color('#2d6b70'), foam = new T.Color('#f2f8f7');
  return {
    mesh,
    frame(w, reach) {
      mesh.visible = Boolean(w);
      if (!w) return;
      const left = clamp(1 - w.r / reach, 0, 1), high = 3.4 * Math.pow(left, 0.6);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2, wob = 0.8 + 0.2 * Math.sin(i * 1.7 + w.r * 0.5) + 0.1 * Math.sin(i * 0.6);
        for (let j = 0; j < rows.length; j++) {
          const o = (i * rows.length + j), r = Math.max(0.5, w.r + rows[j][0]), x = w.x + Math.sin(a) * r, z = w.z + Math.cos(a) * r, g = Math.max(0, floor(x, z)), h = rows[j][1] * high * wob * (g > 0.5 ? 0.62 : 1);
          pos[o * 3] = x; pos[o * 3 + 1] = g + 0.06 + h; pos[o * 3 + 2] = z;
          const f = j === 3 || j === 4 ? 1 : j === 2 ? 0.45 : 0.15 + 0.2 * Math.abs(Math.sin(i * 2.3 + w.r));
          col[o * 4] = deep.r + (foam.r - deep.r) * f; col[o * 4 + 1] = deep.g + (foam.g - deep.g) * f; col[o * 4 + 2] = deep.b + (foam.b - deep.b) * f; col[o * 4 + 3] = (j === 0 || j === rows.length - 1 ? 0 : 0.88) * Math.min(1, left * 3);
        }
      }
      geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true; geometry.computeVertexNormals();
    },
    dispose() { mesh.removeFromParent(); geometry.dispose(); mesh.material.dispose(); },
  };
}
