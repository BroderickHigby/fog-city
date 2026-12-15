// Pop-in fade on a layer's materials (the why and the shader: fade.mjs).
//
//   import { popFade, popFadeMaterial } from '../pop-in-fade/index.js';
//   if (popFade.on) popFadeMaterial(material, { bands, metric: 'xyz', classOf: 'batch' });
//
// popFadeMaterial chains the material's own onBeforeCompile (it runs first, unchanged) and adds one constant to
// its program key, so materials that shared a program still share one. Call it on materials that belong to one
// layer only (the fade would follow them to every other user). Off on Low and with ?popFade=off: nothing is
// patched, and a layer that draws extra far forms for a cross-dissolve should not draw them (popFade.on).
//
// The street fleet's far form is the exception: its paint is copied by several layers (traffic, parked, the race
// field, the Marina lot) whose copies share one program. fleetFarFade gives every copy the same patch with no band
// (it draws as before), and a layer that cuts its cars at a distance points its own copies at its band, eye and
// keep boxes with popFadeShare. So the program stays one, with or without the fade showing.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { FLEET_KEEP_BOXES, patchPopFade, popFadeKey, popFadeOn, popFadeParam } from './fade.mjs';

const search = typeof location === 'undefined' ? '' : location.search;
const param = popFadeParam(search);

/** This page's fade: `on`, and the share every fade is frozen at (?popFade=0.5) or null. */
export const popFade = Object.freeze({ on: popFadeOn(search, pageQuality.level), freeze: typeof param === 'number' ? param : null });

/** Shared by every faded material: -1 live, else the frozen share. */
const freeze = { value: popFade.freeze ?? -1 };
/** Material -> its fade uniforms { bands, eye, keep } (not in userData: a clone or toJSON would copy them). */
const patched = new WeakMap();

/**
 * Give a layer's material the pop-in fade. `bands`: one [upFrom, upTo, downFull, downGone] per class (fade.mjs);
 * `classOf`: 'batch' (per instance, from the batching colour's alpha) or a fixed class; `from`: 'camera' or 'eye'
 * (distances from the fcPopEye uniform); `keep`: how many keep boxes. Returns the bands' uniform (its value an array
 * of Vector4, to change in place), or null when the fade is off.
 */
export function popFadeMaterial(material, { bands, metric = 'xz', classOf = 1, from = 'camera', keep = 0 } = {}) {
  if (!popFade.on || !material) return null;
  if (patched.has(material)) return patched.get(material).bands;
  const opts = { classes: bands.length, metric, classOf, from, keep };
  const rec = {
    bands: { value: bands.map((b) => new T.Vector4(...b)) },
    eye: from === 'eye' ? { value: new T.Vector3() } : null,
    keep: keep > 0 ? { value: Array.from({ length: keep }, () => new T.Vector4()) } : null,
  };
  const own = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    own.call(this, shader, renderer);
    if (!patchPopFade(shader, opts)) return;
    // (read at compile time: popFadeShare may have pointed the record at a layer's uniforms)
    shader.uniforms.fcPopBands = rec.bands;
    shader.uniforms.fcPopFreeze = freeze;
    if (rec.eye) shader.uniforms.fcPopEye = rec.eye;
    if (rec.keep) shader.uniforms.fcPopKeep = rec.keep;
  };
  material.customProgramCacheKey = function () { return popFadeKey(key.call(this), opts); };
  patched.set(material, rec);
  return rec.bands;
}

/** The fade uniforms of a material popFadeMaterial patched ({ bands, eye, keep }), or null. */
export const popFadeUniforms = (material) => patched.get(material) ?? null;

/**
 * Point a patched material at a layer's own uniforms ({ bands, eye, keep }, each { value } as the material's), so
 * one eye update moves every copy. Call it before the material's first draw (its program reads them then).
 * Returns false when the material carries no fade.
 */
export function popFadeShare(material, shared) {
  const rec = patched.get(material);
  if (!rec || !shared) return false;
  for (const k of ['bands', 'eye', 'keep']) if (rec[k] && shared[k]) rec[k] = shared[k];
  return true;
}

/** The street fleet's far form (fade.mjs header): one fixed class, ground distance from the layer's eye, keep boxes. */
export const FLEET_FAR_FADE = Object.freeze({ metric: 'xz', classOf: 0, from: 'eye', keep: FLEET_KEEP_BOXES });

/**
 * Give a copy of the fleet's far paint (a material whose source family-models.js marked userData.fcFleetFar) the
 * fade with no band: it draws as before until a layer shares its band (popFadeShare). Every copy of that paint
 * must come through here, or its program splits in two. Returns the material's fade uniforms, or null (not a far
 * paint, or the fade off).
 */
export function fleetFarFade(material) {
  if (!material?.userData?.fcFleetFar) return null;
  popFadeMaterial(material, { bands: [[0, 0, 0, 0]], ...FLEET_FAR_FADE });
  return popFadeUniforms(material);
}

/** Uniforms a layer shares with its far-fleet copies: its band (fade.mjs trafficFade / parkedFade) and keep boxes. */
export function fleetFadeUniforms(band, boxes = []) {
  const keep = Array.from({ length: FLEET_FAR_FADE.keep }, (_, i) => new T.Vector4(...(boxes[i] ?? [0, 0, 0, 0])));
  return { bands: { value: [new T.Vector4(...band)] }, eye: { value: new T.Vector3() }, keep: { value: keep } };
}
