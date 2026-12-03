// Progress S5: the chosen paint, horn and car on the player's vehicle (the street, a race, after a
// reset or a car swap), and the same paint on the garage's turntable car. Rivals keep their own paint:
// only the player's taxi view and the turntable car are painted here.
//  - The models' `paint` materials (vehicle.js names them so) get one shader patch, made once: the
//    taxi's paint is a yellow livery texture (with its lettering and checks), so a new colour replaces
//    the yellow of the texture and keeps its shading, the black letters and the white stripes; a
//    model without a texture takes the colour as it is.
//  - A two-tone paint takes the top colour above the belt line (half the painted meshes' height).
//  - A pearl paint adds a thin-film shimmer (MeshPhysicalMaterial iridescence).
// The materials stay the model's own (patched in place), so the game's reflection and night changes
// still reach them.
import * as T from 'three';
import { itemOf } from './catalog.mjs';
import { hornSamples } from './horns.mjs';

const BELT = .5;
const STOCK_YELLOW = new T.Color('#f2b51d');

function patch(material, meshes) {
  if (material.userData.pgPaint) return material.userData.pgPaint;
  let lo = Infinity, hi = -Infinity;
  for (const m of meshes) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    lo = Math.min(lo, m.geometry.boundingBox.min.y); hi = Math.max(hi, m.geometry.boundingBox.max.y);
  }
  const u = {
    uPgOn: { value: 0 }, uPgTwo: { value: 0 }, uPgMapped: { value: material.map ? 1 : 0 },
    uPgBelt: { value: lo + BELT * (hi - lo) }, uPgBody: { value: new T.Color() }, uPgTop: { value: new T.Color() }, uPgStock: { value: STOCK_YELLOW.clone() },
  };
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPgY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPgY = position.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying float vPgY;
uniform float uPgOn, uPgTwo, uPgMapped, uPgBelt;
uniform vec3 uPgBody, uPgTop, uPgStock;`).replace('#include <map_fragment>', `#include <map_fragment>
if (uPgOn > 0.5) {
  vec3 pgTarget = mix(uPgBody, uPgTop, uPgTwo * smoothstep(uPgBelt - 0.012, uPgBelt + 0.012, vPgY));
  if (uPgMapped > 0.5) {
    // (how close this texel is to the livery yellow in hue; its brightness carries the shading)
    vec3 c = diffuseColor.rgb;
    float near = 1.0 - smoothstep(0.08, 0.22, distance(normalize(c + 1e-4), normalize(uPgStock)));
    float sat = smoothstep(0.08, 0.22, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)) / max(1e-3, dot(uPgStock, vec3(0.2126, 0.7152, 0.0722)));
    diffuseColor.rgb = mix(c, pgTarget * lum, near * sat);
  } else diffuseColor.rgb = pgTarget;
}`);
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (key ? key() : '') + '|fog-paint';
  material.needsUpdate = true;
  material.userData.pgPaint = u;
  return u;
}

/** The painted meshes of a model (`root`: a vehicle.js body group, a family car, a loaded scene). */
export function paintMeshes(root) {
  const out = [];
  root?.traverse?.((o) => { if (o.isMesh && o.material?.name === 'paint') out.push(o); });
  return out;
}

/** Paint `root` (a model) with the paint `paintId`, or a plain `colour` for a rival's car. Returns the meshes painted. */
export function applyPaint(root, paintId, colour = null) {
  const paint = colour ? { colour, finish: 'solid' } : itemOf('paint', paintId) ?? itemOf('paint', 'taxi-yellow');
  const meshes = paintMeshes(root);
  const byMaterial = new Map();
  for (const m of meshes) byMaterial.set(m.material, [...(byMaterial.get(m.material) ?? []), m]);
  for (const [material, list] of byMaterial) {
    const u = patch(material, list);
    if (!material.userData.pgFinish) material.userData.pgFinish = { iridescence: material.iridescence ?? 0, clearcoat: material.clearcoat ?? 0 };
    // (a rival's car: its colour as the street's car views set it, on the material)
    if (colour) { material.color.set(colour); u.uPgOn.value = 0; continue; }
    u.uPgOn.value = paint.stock ? 0 : 1;
    u.uPgTwo.value = paint.finish === 'two-tone' ? 1 : 0;
    u.uPgBody.value.set(paint.colour);
    u.uPgTop.value.set(paint.top ?? paint.colour);
    const f = material.userData.pgFinish;
    if ('iridescence' in material) {
      material.iridescence = paint.finish === 'pearl' ? .8 : f.iridescence;
      material.iridescenceIOR = 1.45;
      material.iridescenceThicknessRange = [180, 520];
    }
    if ('clearcoat' in material) material.clearcoat = paint.finish === 'pearl' ? 1 : f.clearcoat;
  }
  return meshes.length;
}

/**
 * The loadout on the game: `ctx.cab` (the player's taxi view), `ctx.audio()` (street audio, or null
 * before the first gesture). apply(chosen) paints the taxi and sets the horn; call it after a change
 * and it is cheap to call again (it only works when something changed).
 */
export function createLoadout(ctx) {
  let painted = null, horned = null, audioRef = null;
  return {
    apply(chosen, force = false) {
      if (ctx.cab && (force || painted !== chosen.paint)) { applyPaint(ctx.cab.body, chosen.paint); painted = chosen.paint; }
      const audio = ctx.audio?.() ?? null;
      if (audio?.setHorn && (force || horned !== chosen.horn || audioRef !== audio)) {
        audio.setHorn(chosen.horn === 'stock' ? null : hornSamples(chosen.horn));
        horned = chosen.horn; audioRef = audio;
      }
    },
    info: () => ({ paint: painted, horn: horned, audio: Boolean(audioRef) }),
  };
}
