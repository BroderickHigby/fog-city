// The bodies cars wear down the street: parked cars past the real models, and moving cars far off.
// models/waterfront-fleet/distance-bodies.glb (assets/fleet/distance-bodies.mjs) holds three sizes a family, about
// 2,200, 780 and 160 triangles, made from the family's own detailed body: its outline, glass, lamps and wheels stay in
// place, so a car does not jump when it changes. No picture: a vertex holds its color and its finish, and one
// material draws paint, glass, metal and rubber. All cars of a layer are one draw.
// Which body a car wears goes by its size on the screen (fleet-tiers.mjs carPixels), not by metres: a car 45 m off is twice as large
// on a Retina screen as on a plain one.
import * as THREE from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { pageQuality } from '../load-time/quality.js';
import { streetShine } from './street-shine.js';

/** `?distanceCars=0` keeps the plain cars of before, to compare. */
export const distanceCarsOn = typeof location === 'undefined' || new URLSearchParams(location.search).get('distanceCars') !== '0';

/** The file's positions are 16-bit parts of this many metres (assets/fleet/distance-bodies.mjs UNIT). */
export const UNIT = 4;
/** A car at least this high on the screen (pixels of the picture, not of the page) wears the larger body. */
export const LARGE_PX = 22;
/** Below this height it is a few pixels, and wears the smallest one. */
export const SMALL_PX = 7;
/** A car changes its body only when it is this share past the edge, so a car at the edge does not flicker. */
export const STICK = 0.12;
/**
 * No car comes or goes from one frame to the next (owner, 2026-12-24: "the cars just disappear and pop in"). A clear day
 * has no haze to hide them, so over the last FADE_M before its range a body dissolves, by its distance from the eye:
 * a kerb car is whole at 320 m and gone at 380 m, and nothing is left of it when its layer drops it.
 */
export const FADE_M = 60;
/** What is left of a car `distance` m from the eye in a layer that ends at `end` m: 1 whole, 0 gone (the shader's own rule). */
export const fadeAt = (distance, end) => Math.min(1, Math.max(0, (end - distance) / FADE_M));

/** 1 the largest body to 3 the smallest; `previous`: what the car wears now. */
export function bodySize(pixels, previous) {
  const over = (edge, size) => pixels >= edge * (previous === undefined ? 1 : previous <= size ? 1 - STICK : 1 + STICK);
  return over(LARGE_PX, 1) ? 1 : over(SMALL_PX, 2) ? 2 : 3;
}

/** Length of a body, m. */
export function bodyLength(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return (geometry.boundingBox.max.z - geometry.boundingBox.min.z) * UNIT;
}

let pending = null;
/** Every body, once: Map('<family>:<size>' -> geometry). A failed download gives null, and the caller keeps its own cars. */
export function distanceBodies(load = (url) => createTileLoader().loadAsync(url)) {
  pending ??= load(CITY_ASSET_ROOT + 'models/waterfront-fleet/distance-bodies.glb').then((gltf) => {
    const bodies = new Map();
    // (the loader takes the ":" out of a node's name, but keeps the name as written in userData)
    gltf.scene.traverse((o) => { if (o.isMesh) bodies.set(o.userData.name ?? o.name, o.geometry); });
    return bodies.has('sedan:2') ? bodies : null; // (not the file we know: keep the cars of before)
  }).catch((error) => { pending = null; console.warn('[cars] distance bodies', error); return null; });
  return pending;
}

/** Forget the file once its layers are made (phones, where only the parked cars use it). */
export function releaseDistanceBodies() { pending = null; }

let shared = null;
/** Paint, glass, metal and rubber in one: the vertex color's fourth part is the finish. */
export function distanceMaterial() {
  if (shared) return shared;
  // (on Low the clear coat is left out: phones)
  const coat = pageQuality.level !== 'low';
  const m = coat
    ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.08, ior: 1.56 })
    : new THREE.MeshStandardMaterial();
  Object.assign(m, { name: 'car:distance', vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vFinish;\nvarying float vLeft;')
      .replace('#include <color_vertex>', /* glsl */`
        vFinish = color.a * 3.0; // 0 matt, 1 metal, 2 glass, 3 paint
        vColor = vec4( color.rgb * color.rgb, 1.0 );
        vLeft = 1.0;
        #ifdef USE_BATCHING_COLOR
          // (the fourth part of a car's color is the distance where its layer ends: FADE_M)
          vec4 carColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );
          if ( vFinish > 2.5 ) vColor.rgb *= carColor.rgb;
          vec4 carAt = modelViewMatrix * getBatchingMatrix( getIndirectIndex( gl_DrawID ) ) * vec4( 0.0, 0.0, 0.0, 1.0 );
          vLeft = clamp( ( carColor.a - length( carAt.xyz ) ) / ${FADE_M.toFixed(1)}, 0.0, 1.0 );
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFinish;\nvarying float vLeft;')
      .replace('#include <clipping_planes_fragment>', /* glsl */`#include <clipping_planes_fragment>
        // (a fixed grain over the picture: the share of its pixels that stays is what is left of the car)
        if ( vLeft < 1.0 && fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ) >= vLeft ) discard;`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float isPaint = step( 2.5, vFinish ), isGlass = step( 1.5, vFinish ) - isPaint, isMetal = step( 0.5, vFinish ) - isGlass - isPaint;
        float roughnessFactor = 0.72 - 0.44 * isPaint - 0.62 * isGlass - 0.42 * isMetal;`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.3 * isPaint + 0.7 * isMetal;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= max( isPaint, isGlass );
        #endif`);
  };
  m.customProgramCacheKey = () => 'car-distance-2' + (coat ? 'c' : '');
  return (shared = streetShine(m));
}

/**
 * A layer of cars in their distance bodies. Fill it with begin(), put(...) for each car, finish(); move(slot, matrix)
 * shifts one car in between. `families`: the ones it can draw. `end`: the layer's range, m from the eye; its cars dissolve
 * before it (fadeAt).
 */
export function createDistanceCars(parent, bodies, { families, capacity, sizes = [1, 2, 3], end = Infinity, shadows = true, name = 'cars:distance' }) {
  const shapes = families.flatMap((id) => sizes.map((size) => [`${id}:${size}`, bodies.get(`${id}:${size}`)])).filter(([, g]) => g);
  const mesh = new THREE.BatchedMesh(capacity, shapes.reduce((n, [, g]) => n + g.attributes.position.count, 0),
    shapes.reduce((n, [, g]) => n + g.index.count, 0), distanceMaterial());
  mesh.name = name;
  if (end < Infinity) mesh.userData.fade = [end - FADE_M, end]; // (scripts/qa/waterfront/pop-meter.js)
  mesh.sortObjects = false;
  mesh.perObjectFrustumCulled = true;
  mesh.frustumCulled = false;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  const ids = new Map(shapes.map(([key, g]) => [key, mesh.addGeometry(g)]));
  const triangles = new Map(shapes.map(([key, g]) => [key, g.index.count / 3]));
  const m4 = new THREE.Matrix4(), unit = new THREE.Matrix4().makeScale(UNIT, UNIT, UNIT), tint = new THREE.Vector4();
  let used = 0, before = 0, drawn = 0;
  parent.add(mesh);
  return {
    mesh,
    has: (id) => ids.has(id + ':2'),
    begin() { before = used; used = 0; drawn = 0; },
    /** One car (`until`: a range of its own): its matrix has the family file's frame (nose at -z, metres). Its slot, or -1 when it can not be drawn. */
    put(id, size, matrix, color, until = end) {
      const key = `${id}:${ids.has(`${id}:${size}`) ? size : 2}`, shape = ids.get(key);
      if (shape === undefined || used >= capacity) return -1;
      const slot = used++;
      if (slot >= mesh.instanceCount) mesh.addInstance(shape); else mesh.setGeometryIdAt(slot, shape);
      mesh.setMatrixAt(slot, m4.multiplyMatrices(matrix, unit));
      mesh.setColorAt(slot, tint.set(color.r, color.g, color.b, Math.min(until, 1e6)));
      mesh.setVisibleAt(slot, true);
      drawn += triangles.get(key);
      return slot;
    },
    move(slot, matrix) { mesh.setMatrixAt(slot, m4.multiplyMatrices(matrix, unit)); },
    finish() {
      for (let i = used; i < before; i++) mesh.setVisibleAt(i, false);
      mesh.visible = used > 0;
    },
    info: () => ({ cars: used, triangles: drawn }),
    dispose() { mesh.removeFromParent(); mesh.dispose(); },
  };
}
