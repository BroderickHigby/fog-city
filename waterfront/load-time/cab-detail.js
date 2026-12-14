// Start on the same cab mesh, lettering and interior colours. The smaller
// surface and wheel maps are mip levels of the textures in the original GLB.
import { TextureLoader } from 'three';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';

export async function loadCabModel(loader, url, pack) {
  if (pack) {
    try {
      const { scene } = await loader.loadAsync('./assets/' + pack.model);
      return { scene, maps: pack.maps };
    } catch { /* The full cab remains in the release for the garage and direct starts. */ }
  }
  return loader.loadAsync(url);
}

// The image queue releases taxi-* after the grid is playable. Replace each
// map only after its GPU upload, including all shared ORM slots together.
export function upgradeCabMaps(body, maps, loader = new TextureLoader()) {
  const uses = new Map();
  body.traverse(o => {
    if (!o.isMesh) return;
    const material = o.material;
    for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
      const texture = material[slot];
      if (!texture || !Object.hasOwn(maps, texture.name)) continue;
      if (!uses.has(texture)) uses.set(texture, []);
      uses.get(texture).push([material, slot]);
    }
  });
  return Promise.all([...uses].map(async ([mip, slots]) => {
    const full = await loader.loadAsync('./assets/' + maps[mip.name]).catch(() => null);
    if (!full) return;
    for (const key of ['name', 'colorSpace', 'flipY', 'channel', 'wrapS', 'wrapT', 'minFilter', 'magFilter', 'anisotropy'])
      full[key] = mip[key];
    if (!await waitForSurfaceMaps([full])) { full.dispose(); return; }
    for (const [material, slot] of slots) if (material[slot] === mip) material[slot] = full;
    mip.dispose();
  }));
}
