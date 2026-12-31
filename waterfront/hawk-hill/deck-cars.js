// The bridge's traffic seen from its sidewalk (issue 877). gg-air/deck.js draws every car on the deck as a 24-triangle
// outline, enough from the air; a rider beside the lanes for 2.7 km sees them close. Here the cars nearest the rider
// are drawn with the game's own traffic bodies (src/render/vehicle-models.json: sedan, compact hatch, utility SUV, CC0,
// about 2,000 triangles each) in the same places, and gg-air leaves those out.
// Each body is merged into one geometry with its materials' colours per vertex, the paint taking the car's own colour
// and the lamps lit after dark: one draw call per body, three in all, NEAR cars at most.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const BODIES = ['sedan', 'compact-hatch', 'utility-suv'];
/** The nearest this many cars within RANGE m are drawn in full. */
const NEAR = 18, RANGE = 140;

async function bodyGeometry(name) {
  const gltf = await createGltfLoader().loadAsync(`${CITY_ASSET_ROOT}models/vehicles/${name}.glb`);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), paint = new Float32Array(n), lamp = new Float32Array(n);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
    for (const { start, count, materialIndex } of groups) {
      const m = mats[materialIndex] ?? mats[0], nm = m?.name ?? '', c = m?.color ?? new THREE.Color(1, 1, 1);
      const isPaint = nm === 'paint', l = nm.startsWith('light_headlight') ? 1 : nm.startsWith('light_taillight') ? -1 : 0;
      for (let v = start; v < start + count; v++) {
        col[v * 3] = isPaint ? 1 : c.r; col[v * 3 + 1] = isPaint ? 1 : c.g; col[v * 3 + 2] = isPaint ? 1 : c.b;
        paint[v] = isPaint ? 1 : 0; lamp[v] = l;
      }
    }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
    g.setAttribute('lamp', new THREE.BufferAttribute(lamp, 1));
    g.clearGroups();
    parts.push(g);
  });
  const merged = mergeGeometries(parts, false);
  // (the bodies face −Z in their files; the deck's outline cars face +Z: turned half round to match)
  merged.rotateY(Math.PI);
  merged.computeBoundingBox();
  merged.translate(0, -merged.boundingBox.min.y, 0);
  return merged;
}

function bodyMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.25, name: 'hawk-hill deck cars' });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.vertexShader = 'attribute float paint;\nattribute float lamp;\nattribute vec3 tint;\nvarying float vPaint;\nvarying float vLamp;\nvarying vec3 vTint;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPaint = paint; vLamp = lamp; vTint = tint;');
    shader.fragmentShader = 'uniform float fcNight;\nvarying float vPaint;\nvarying float vLamp;\nvarying vec3 vTint;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), vTint, vPaint);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += smoothstep(0.5, 0.95, fcNight) * (vLamp > 0.5 ? vec3(3.2, 2.9, 2.4) : vLamp < -0.5 ? vec3(2.6, 0.12, 0.08) : vec3(0.0));`);
  };
  m.customProgramCacheKey = () => 'hawk-hill-deck-cars-v1';
  return m;
}

/** Near cars for the deck's traffic mesh (gg-air-deck-traffic). update(rider world position) each frame; null hides. */
export function createDeckCars(scene) {
  let low = null, group = null, meshes = null, loading = null, shown = new Set();
  const material = bodyMaterial(), mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0), local = new THREE.Vector3(), col = new THREE.Color();
  function setUp() {
    low = scene.getObjectByName('gg-air-deck-traffic');
    if (!low?.userData.traffic || loading) return;
    loading = Promise.all(BODIES.map(bodyGeometry)).then((geos) => {
      group = new THREE.Group();
      group.name = 'hawk-hill deck cars';
      group.matrixAutoUpdate = false;
      meshes = geos.map((g, k) => {
        const per = Math.ceil(NEAR / BODIES.length) + 2;
        g.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(per * 3), 3));
        const mesh = new THREE.InstancedMesh(g, material, per);
        mesh.name = `hawk-hill deck cars ${BODIES[k]}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        group.add(mesh);
        return mesh;
      });
      low.parent.add(group);
    }).catch((error) => { console.warn('[hawk hill] deck cars', error); });
  }
  return {
    update(rider) {
      if (!rider) {
        if (group) group.visible = false;
        if (shown.size) { shown = new Set(); low?.userData.traffic?.setHidden(null); }
        return;
      }
      if (!meshes) { setUp(); return; }
      const { cars, at, setHidden, now } = low.userData.traffic, t = now();
      group.matrix.copy(low.matrix);
      group.matrixWorldNeedsUpdate = true;
      group.visible = true;
      low.updateWorldMatrix(true, false);
      local.copy(rider);
      low.worldToLocal(local);
      const near = [];
      cars.forEach((car, i) => { const a = at(car, t), d = Math.hypot(a.x - local.x, a.z - local.z); if (d < RANGE) near.push({ i, d, a, car }); });
      near.sort((u, v) => u.d - v.d);
      const counts = meshes.map(() => 0), next = new Set();
      for (const { i, a, car } of near.slice(0, NEAR)) {
        const k = i % meshes.length, mesh = meshes[k];
        if (counts[k] >= mesh.instanceMatrix.count) continue;
        mat.compose(p.set(a.x, a.y, a.z), q.setFromAxisAngle(up, a.yaw), one);
        mesh.setMatrixAt(counts[k], mat);
        col.setHex(car.colour);
        mesh.geometry.attributes.tint.setXYZ(counts[k], col.r, col.g, col.b);
        counts[k]++;
        next.add(i);
      }
      meshes.forEach((mesh, k) => { mesh.count = counts[k]; mesh.instanceMatrix.needsUpdate = true; mesh.geometry.attributes.tint.needsUpdate = true; });
      if (next.size !== shown.size || [...next].some((i) => !shown.has(i))) { shown = next; setHidden(next); }
    },
    info: () => ({ drawn: meshes ? meshes.reduce((n, m) => n + m.count, 0) : 0, triangles: meshes ? meshes.reduce((n, m) => n + m.count * m.geometry.attributes.position.count / 3, 0) : 0 }),
  };
}
