// The late layer of the cinema look (smoke-2, 2026-12-01; trailer verdict 1, fault 1 "blur fault"):
// see-through things that have no depth of their own (tyre smoke) are drawn after the depth passes, so the
// occlusion, the depth of field and the motion blur do not read the depth behind them.
//
// Without the late layer a puff took the occlusion and the blur of the wall or the trees behind it: their
// outlines showed through the smoke as sharp grey patterns, and as the puff faded it broke into vertical
// streaks (the blur changed from one column of the background to the next).
//
// How it runs (only at the look level `cinema`; every other level draws these meshes as before):
//  - a module marks a mesh with markLate(mesh) and reads lateUniforms in its own shader;
//  - look/index.js keeps the marked meshes out of the main picture (camera layer LATE_LAYER), draws them
//    alone into their own picture (premultiplied, the same tone mapping and colour space as the main one),
//    after the main picture, with the main picture's depth for a soft depth test (soft particles);
//  - look/cinema.js lays that picture over the frame after its depth of field and motion blur, before the
//    bloom, the sun shafts and the grade.
import * as T from 'three';

/** The camera layer of the late meshes while the late layer is on (no other module uses it). */
export const LATE_LAYER = 27;

const marked = new Set();

/** Uniforms a late mesh's shader reads (the same objects for every mesh). */
export const lateUniforms = Object.freeze({
  fcLateOn: { value: 0 },          // 1 while drawn into the late picture
  fcLateDepth: { value: null },    // the main picture's depth
  fcLateClip: { value: new T.Vector2(0.1, 1000) }, // camera near, far
  fcLateRes: { value: new T.Vector2(1, 1) },       // the late picture in pixels
  fcLateSoft: { value: 1.4 },      // m: a puff fades over this gap in front of the road, a car or a wall
});

/** GLSL for a fragment shader: declare the uniforms; lateSoft(viewDepth) is the share kept (0 behind the scene). */
export const LATE_GLSL = /* glsl */`
uniform float fcLateOn;
uniform sampler2D fcLateDepth;
uniform vec2 fcLateClip;
uniform vec2 fcLateRes;
uniform float fcLateSoft;
float lateSoft(float fragDepth) {
  if (fcLateOn < 0.5) return 1.0;
  float d = texture2D(fcLateDepth, gl_FragCoord.xy / fcLateRes).x;
  if (d >= 0.99999) return 1.0;
  float sceneDepth = (fcLateClip.x * fcLateClip.y) / (fcLateClip.y - (fcLateClip.y - fcLateClip.x) * d);
  return smoothstep(0.0, fcLateSoft, sceneDepth - fragDepth);
}`;

/** Draw this mesh in the late layer at the cinema level. */
export function markLate(mesh) { if (mesh) marked.add(mesh); return mesh; }
export function unmarkLate(mesh) { if (!mesh) return; marked.delete(mesh); mesh.layers.set(0); }
export const lateMeshes = () => marked;

/** The cinema level on or off: the marked meshes leave the main layer (on) or come back to it (off). */
export function routeLate(on) {
  let n = 0;
  for (const m of marked) {
    if (on) m.layers.set(LATE_LAYER); else m.layers.set(0);
    if (m.visible && m.parent && (m.geometry?.drawRange?.count ?? 1) > 0) n++;
  }
  return n;
}
