// The two grass scans of the city's ground, loaded once and shared by every lawn that wants the same grass.
import * as THREE from 'three';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';

export const SCRUB_MEAN = [0.1725, 0.1243, 0.0266];

const loader = new THREE.TextureLoader();
let scans = null;
export function coverTextures() {
  if (scans) return scans;
  // Uniform-only textures have no standard material slot for the upload gate
  // to discover. Queue them with the other surface scans as soon as decoded.
  const queue = texture => waitForSurfaceMaps([texture]);
  const scrub = loader.load(new URL('../art/land-scrub.webp', import.meta.url).href, queue);
  const blades = loader.load(new URL('../landscape/turf-detail.webp', import.meta.url).href, queue);
  scrub.colorSpace = THREE.SRGBColorSpace;
  for (const t of [scrub, blades]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  scans = { scrub, blades };
  return scans;
}
