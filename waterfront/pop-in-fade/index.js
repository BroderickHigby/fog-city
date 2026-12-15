// Pop-in fade on a layer's materials (the why and the shader: fade.mjs).
//
//   import { popFade, popFadeMaterial } from '../pop-in-fade/index.js';
//   if (popFade.on) popFadeMaterial(material, { bands, metric: 'xyz', classOf: 'batch' });
//
// popFadeMaterial chains the material's own onBeforeCompile (it runs first, unchanged) and adds one constant to
// its program key, so materials that shared a program still share one. Call it on materials that belong to one
// layer only (the fade would follow them to every other user). Off on Low and with ?popFade=off: nothing is
// patched, and a layer that draws extra far forms for a cross-dissolve should not draw them (popFade.on).
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { patchPopFade, popFadeKey, popFadeOn, popFadeParam } from './fade.mjs';

const search = typeof location === 'undefined' ? '' : location.search;
const param = popFadeParam(search);

/** This page's fade: `on`, and the share every fade is frozen at (?popFade=0.5) or null. */
export const popFade = Object.freeze({ on: popFadeOn(search, pageQuality.level), freeze: typeof param === 'number' ? param : null });

/** Shared by every faded material: -1 live, else the frozen share. */
const freeze = { value: popFade.freeze ?? -1 };
/** Material -> its bands uniform (not in userData: a clone or toJSON would copy it). */
const patched = new WeakMap();

/**
 * Give a layer's material the pop-in fade. `bands`: one [upFrom, upTo, downFull, downGone] per class (fade.mjs);
 * `classOf`: 'batch' (per instance, from the batching colour's alpha) or a fixed class. Returns the bands' uniform
 * (its value an array of Vector4, to change in place), or null when the fade is off.
 */
export function popFadeMaterial(material, { bands, metric = 'xz', classOf = 1 } = {}) {
  if (!popFade.on || !material) return null;
  if (patched.has(material)) return patched.get(material);
  const opts = { classes: bands.length, metric, classOf };
  const uniform = { value: bands.map((b) => new T.Vector4(...b)) };
  const own = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    own.call(this, shader, renderer);
    if (!patchPopFade(shader, opts)) return;
    shader.uniforms.fcPopBands = uniform;
    shader.uniforms.fcPopFreeze = freeze;
  };
  material.customProgramCacheKey = function () { return popFadeKey(key.call(this), opts); };
  patched.set(material, uniform);
  return uniform;
}
