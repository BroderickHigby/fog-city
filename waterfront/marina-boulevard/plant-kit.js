import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { usedAt } from '../load-time/used-at.mjs';

// Instanced garden trees from the game's vegetation models (public/models/vegetation/<kind>{,_lod1,_lod2}.glb).
// One InstancedMesh per mesh of each level; node transforms are baked, so a model with many nodes (a palm)
// works too. add() plants one; update(x, z) sorts the plants into levels after 5 m of travel.
export function createPlantKit(kinds, { near = 26, mid = 80, far = 320, shadows = true } = {}) {
  const root = new T.Group(), sets = new Map(), pose = new T.Object3D(), tint = new T.Color();
  root.name = 'Marina Boulevard garden trees';
  for (const kind of kinds) sets.set(kind, { placements: [], levels: [null, null, null] });
  let lastX = Infinity, lastZ = Infinity, loading = false, disposed = false, shown = 0, triangles = 0;

  function load() {
    if (loading) return; loading = true;
    const loader = new GLTFLoader();
    for (const [kind, set] of sets) {
      if (!set.placements.length) continue;
      // (where each file is drawn: the loading poster waits for the ones that the view needs)
      const at = set.placements.map((p) => [p.x, p.z]);
      ['', '_lod1', '_lod2'].forEach((suffix, level) => usedAt([`models/vegetation/${kind}${suffix}.glb`], at, { reach: [near, mid, far][level] }));
      ['', '_lod1', '_lod2'].forEach((suffix, level) => loader.load(CITY_ASSET_ROOT + 'models/vegetation/' + kind + suffix + '.glb', (gltf) => {
        if (disposed) return;
        gltf.scene.updateMatrixWorld(true);
        const meshes = [];
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld), material = o.material;
          const leaf = material.alphaTest > 0 || material.transparent || /lea|crown|frond|fan/i.test(o.name + material.name);
          if (leaf) { material.side = T.DoubleSide; material.transparent = false; material.alphaTest = Math.max(material.alphaTest || 0, .4); material.forceSinglePass = true; }
          const mesh = new T.InstancedMesh(geometry, material, set.placements.length);
          mesh.name = 'Marina garden ' + kind + suffix + ':' + o.name; mesh.count = 0; mesh.frustumCulled = false;
          mesh.castShadow = shadows && level < 2; mesh.receiveShadow = true;
          if (leaf) mesh.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: material.map, alphaTest: material.alphaTest });
          mesh.userData.leaf = leaf; mesh.userData.triangles = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
          meshes.push(mesh); root.add(mesh);
        });
        set.levels[level] = meshes; lastX = Infinity;
      }, undefined, (error) => console.warn('[marina-boulevard] tree model', kind + suffix, error?.message ?? error)));
    }
  }

  return {
    root,
    /** Plant one tree: `scale` [sx, sy, sz] or a number, `shade` multiplies the leaf colour. */
    add(kind, x, y, z, turn = 0, scale = 1, shade = 1) {
      const s = Array.isArray(scale) ? scale : [scale, scale, scale];
      sets.get(kind).placements.push({ x, y, z, turn, s, shade });
    },
    update(x, z) {
      if (!loading) load();
      if (Math.hypot(x - lastX, z - lastZ) < 5) return;
      lastX = x; lastZ = z; shown = 0; triangles = 0;
      for (const set of sets.values()) {
        const n = [0, 0, 0];
        for (const p of set.placements) {
          const d = Math.hypot(p.x - x, p.z - z), want = d < near ? 0 : d < mid ? 1 : d < far ? 2 : -1;
          if (want < 0) continue;
          const level = set.levels[want] ? want : set.levels[2] ? 2 : set.levels[1] ? 1 : set.levels[0] ? 0 : -1;
          if (level < 0) continue;
          pose.position.set(p.x, p.y, p.z); pose.rotation.set(0, p.turn, 0); pose.scale.set(...p.s); pose.updateMatrix();
          for (const mesh of set.levels[level]) {
            mesh.setMatrixAt(n[level], pose.matrix);
            mesh.setColorAt(n[level], mesh.userData.leaf ? tint.setRGB(p.shade, p.shade, p.shade) : tint.setRGB(1, 1, 1));
            triangles += mesh.userData.triangles;
          }
          n[level]++; shown++;
        }
        set.levels.forEach((meshes, level) => { for (const mesh of meshes ?? []) { mesh.count = n[level]; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; } });
      }
    },
    info: () => ({ planted: [...sets.values()].reduce((sum, set) => sum + set.placements.length, 0), shown, triangles }),
    dispose() {
      disposed = true;
      const materials = new Set();
      root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.customDepthMaterial?.dispose(); materials.add(o.material); o.dispose?.(); } });
      for (const m of materials) { for (const value of Object.values(m)) if (value?.isTexture) value.dispose(); m.dispose(); }
      root.clear();
    },
  };
}
