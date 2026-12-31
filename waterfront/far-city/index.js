// The far city (past the streamed tiles): windows, tower finishes, roofs, streets, trees and shade
// on the far skyline's hulls and ground. One object for city.js:
//   const farCity = createFarCity();
//   new FarLayer({ tint: (geo, m, onLattice) => { ...; farCity.tint(geo, m); } });
//   farCity.install(far.material); farCity.load(); // (the mask, once the first cells are asked for)
//   farCity.info(); farCity.dispose();
// Cost: no triangle and no draw call. Three Int16 attributes on each far cell (24 bytes a
// vertex, about 20 MB for the whole city), one 2048 x 2048 mask texture, one 64 x 64 pattern.
// Switch it off with ?farCity=0 (the far layer then looks as it did). A software renderer never gets it:
// its far budget is small (city/far-budget.js) and this shader reads the mask ten times a pixel.
import * as THREE from 'three';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { farHullAttributes } from './hulls.mjs';
import { MASK } from './mask-layout.mjs';
import { farCastUniform, setCityMask } from '../look/far-shadow.js';
import { setRoofs } from '../look/open-air.js';
import { installFarCityShader, litRoomsTexture } from './shader.js';

function enabled() {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get('farCity') !== '0'; } catch { return true; }
}
/** ?farCity=force: also on a software renderer (review pictures). */
function forced() {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get('farCity') === 'force'; } catch { return false; }
}

export function createFarCity({ assetRoot = CITY_ASSET_ROOT, software = false } = {}) {
  const on = enabled() && (!software || forced());
  // A 1 x 1 stand-in until the mask arrives: the shader reads fcFarMaskRect.w and paints nothing from it.
  const blank = new THREE.DataTexture(new Uint8Array([128, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
  blank.needsUpdate = true;
  const uniforms = {
    fcFarMask: { value: blank },
    fcFarMaskRect: { value: new THREE.Vector4(MASK.x0, MASK.z0, 1 / MASK.spanM, 0) },
    fcFarLit: { value: null },
    fcFarCast: farCastUniform,
  };
  const stats = { cells: 0, hulls: 0, towers: 0, piers: 0, walls: 0, vertices: 0, mask: on ? 'idle' : 'off', software, shader: false };
  let mask = null, lit = null, disposed = false;

  function loadMask() {
    if (stats.mask !== 'idle' || typeof createImageBitmap !== 'function') return;
    stats.mask = 'loading';
    // The alpha channel is data: decode without premultiplying and without a colour profile.
    const loader = new THREE.ImageBitmapLoader();
    loader.setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    loader.load(assetRoot + MASK.file, (bitmap) => {
      if (disposed) { bitmap.close?.(); return; }
      mask = new THREE.Texture(bitmap);
      mask.name = 'far-city-mask';
      mask.colorSpace = THREE.NoColorSpace;
      mask.flipY = false;
      mask.premultiplyAlpha = false;
      mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;
      mask.magFilter = THREE.LinearFilter;
      mask.minFilter = THREE.LinearMipmapLinearFilter;
      mask.generateMipmaps = true;
      mask.anisotropy = 4;
      mask.needsUpdate = true;
      uniforms.fcFarMask.value = mask;
      uniforms.fcFarMaskRect.value.w = 1;
      setCityMask(mask);
      setRoofs(mask);
      stats.mask = 'ready';
    }, undefined, (err) => { stats.mask = 'failed'; console.warn('[far-city] city mask', err?.message ?? err); });
  }

  const api = {
    /** Called for each far cell geometry when it loads: the hull attributes of hulls.mjs. */
    tint(geometry, matrixWorld) {
      if (!on) return;
      const position = geometry?.getAttribute?.('position');
      if (!position || geometry.getAttribute('fcFarB')) return;
      const r = farHullAttributes(position, matrixWorld.elements);
      geometry.setAttribute('fcFarA', new THREE.BufferAttribute(r.a, 4));
      geometry.setAttribute('fcFarB', new THREE.BufferAttribute(r.b, 4));
      geometry.setAttribute('fcFarC', new THREE.BufferAttribute(r.c, 4));
      stats.cells++; stats.hulls += r.hulls; stats.towers += r.towers; stats.piers += r.piers; stats.walls += r.walls; stats.vertices += r.vertices;
    },
    /** Install on the far material (after the other far edits). */
    install(material) {
      if (!on) return false;
      lit ??= litRoomsTexture();
      uniforms.fcFarLit.value = lit;
      return stats.shader = installFarCityShader(material, uniforms);
    },
    /** Fetch the mask (3 MB). */
    load() { if (stats.shader) loadMask(); },
    info() { return { ...stats }; },
    dispose() {
      disposed = true;
      if (mask) { setCityMask(null); setRoofs(null); }
      mask?.source?.data?.close?.();
      mask?.dispose();
      lit?.dispose();
      blank.dispose();
    },
  };
  // Review pages (?perf) can read the counters: window.__fcFarCity.info().
  try { if (new URLSearchParams(globalThis.location?.search ?? '').has('perf')) globalThis.__fcFarCity = api; } catch { /* no page */ }
  return api;
}
