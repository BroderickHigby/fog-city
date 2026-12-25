// The surfaces of an inside drawn with the pen (pen.mjs): every corner carries its light of the day and of the evening,
// so no lamp is added to the city and one number goes from one to the other.
import * as THREE from 'three';

/** Run a generator to its end, at most 5 ms of it in one picture of the game. */
export async function between(steps) {
  for (;;) {
    const start = performance.now();
    do { const { value, done } = steps.next(); if (done) return value; } while (performance.now() - start < 5);
    await new Promise((next) => setTimeout(next, 8));
  }
}

function surface(name, night, map) {
  const material = new THREE.MeshBasicMaterial({ name, map, vertexColors: true, fog: false });
  if (map) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8; }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.evening = night;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 lamps; uniform float evening;').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix( color, lamps, evening );');
  };
  material.customProgramCacheKey = () => 'inside-drawn';
  return material;
}

/** One mesh a surface. `maps`: its picture by name; `night`: { value: 0 to 1 }; the surface 'glass' is a clear pane. */
export const drawParts = (parts, maps, { name, night, exposure }) => Object.entries(parts).map(([part, p]) => {
  const shape = new THREE.BufferGeometry(), id = `${name}-${part}`;
  shape.setAttribute('position', new THREE.BufferAttribute(p.position, 3)); shape.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  shape.setAttribute('color', new THREE.BufferAttribute(p.day, 3)); shape.setAttribute('lamps', new THREE.BufferAttribute(p.night, 3));
  const material = part === 'glass' ? new THREE.MeshBasicMaterial({ name: id, color: 0xdfeef0, transparent: true, opacity: .1, side: THREE.DoubleSide, depthWrite: false }) : surface(id, night, maps[part] ?? null);
  if (part !== 'glass') material.color.setScalar(exposure);
  const mesh = new THREE.Mesh(shape, material);
  mesh.name = id;
  return mesh;
});
