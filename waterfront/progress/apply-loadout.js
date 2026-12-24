// Progress S5: the chosen paint, horn and car on the player's vehicle (the street, a race, after a
// reset or a car swap), and the same paint on the garage's turntable car. Rivals keep their own paint:
// only the player's taxi view and the turntable car are painted here.
//  - The models' `paint` materials (vehicle.js names them so) get one shader patch, made once: the
//    taxi's paint is a yellow livery texture (with its lettering and checks), so a new colour replaces
//    the yellow of the texture and keeps its shading, the black letters and the white stripes; a
//    model without a texture takes the colour as it is.
//    The Foschia Spider's map is soft shade with no livery (material.userData.ownPaint): a colour goes under
//    all of it, and the stock paint is the car's own.
//  - A two-tone paint takes the top colour above the belt line (half the painted meshes' height).
//  - The yellow taxi and pearl paints add a thin-film shimmer. The taxi's
//    gold base shifts to copper and rose at grazing angles, under clearcoat.
// The materials stay the model's own (patched in place), so the game's reflection and night changes
// still reach them.
import * as T from 'three';
import { itemOf } from './catalog.mjs';
import { hornSamples } from './horns.mjs';

const BELT = .5;
const STOCK_YELLOW = new T.Color('#f2b51d');

/**
 * The height row of the mesh's place in the model: height = row . (position, 1). Doors are parts of their own,
 * set higher than the body, so a part's own y does not say how high on the car it is.
 */
function heightRow(mesh, root) {
  const m = new T.Matrix4();
  for (let o = mesh; o && o !== root; o = o.parent) { o.updateMatrix(); m.premultiply(o.matrix); }
  const e = m.elements;
  return [e[1], e[5], e[9], e[13]];
}

function patch(material, meshes) {
  if (material.userData.pgPaint) return material.userData.pgPaint;
  let lo = Infinity, hi = -Infinity;
  for (const m of meshes) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    // (each part in its own space, as the paints were drawn from the start: on the taxi the line then runs under the hood)
    lo = Math.min(lo, m.geometry.boundingBox.min.y); hi = Math.max(hi, m.geometry.boundingBox.max.y);
  }
  const u = {
    uPgOn: { value: 0 }, uPgTwo: { value: 0 }, uPgMapped: { value: material.userData.ownPaint ? 0 : material.map ? 1 : 0 }, uPgGold: { value: 0 },
    uPgBelt: { value: lo + BELT * (hi - lo) }, uPgBody: { value: new T.Color() }, uPgTop: { value: new T.Color() }, uPgStock: { value: STOCK_YELLOW.clone() },
  };
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 pgRow;\nvarying float vPgY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPgY = dot(pgRow, vec4(position, 1.0));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying float vPgY;
uniform float uPgOn, uPgTwo, uPgMapped, uPgBelt, uPgGold;
uniform vec3 uPgBody, uPgTop, uPgStock;`).replace('#include <map_fragment>', `#include <map_fragment>
float pgMask = 0.0;
if (uPgOn > 0.5 || uPgGold > 0.5) {
  vec3 pgTarget = mix(uPgBody, uPgTop, uPgTwo * smoothstep(uPgBelt - 0.012, uPgBelt + 0.012, vPgY));
  if (uPgMapped > 0.5) {
    // (how close this texel is to the livery yellow in hue; its brightness carries the shading)
    vec3 c = diffuseColor.rgb;
    float near = 1.0 - smoothstep(0.08, 0.22, distance(normalize(c + 1e-4), normalize(uPgStock)));
    float sat = smoothstep(0.08, 0.22, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)) / max(1e-3, dot(uPgStock, vec3(0.2126, 0.7152, 0.0722)));
    pgMask = near * sat;
    if (uPgOn > 0.5) diffuseColor.rgb = mix(c, pgTarget * lum, pgMask);
  } else {
    diffuseColor.rgb = pgTarget;
#ifdef USE_MAP
    diffuseColor.rgb *= sampledDiffuseColor.rgb;
#endif
  }
}`).replace('#include <lights_physical_fragment>', `
// Tint only the stock yellow, leaving taxi numbers and checks neutral.
if (uPgGold > 0.5) {
  float edge = 1.0 - saturate(abs(dot(normal, normalize(vViewPosition))));
  vec3 gold = diffuseColor.rgb;
  vec3 copper = gold * vec3(1.04, .58, 1.0) + gold.r * vec3(.0, .0, .036);
  vec3 rose = gold.r * vec3(.86, .18, .265);
  vec3 flip = mix(copper, rose, smoothstep(.52, .94, edge));
  diffuseColor.rgb = mix(gold, flip, pgMask * smoothstep(.10, .73, edge));
}
#include <lights_physical_fragment>
#ifdef USE_IRIDESCENCE
  if (uPgGold > 0.5) material.iridescence *= pgMask;
#endif`);
  };
  const key = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (key ? key() : '') + '|fog-paint-3';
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
  // (one value for the whole part: an instanced attribute in a plain draw reads its first entry for every vertex)
  for (const m of meshes) m.geometry.attributes.pgRow ??= new T.InstancedBufferAttribute(new Float32Array(heightRow(m, root)), 4);
  for (const m of meshes) byMaterial.set(m.material, [...(byMaterial.get(m.material) ?? []), m]);
  for (const [material, list] of byMaterial) {
    const u = patch(material, list);
    const f = material.userData.pgFinish ??= {
      iridescence: material.iridescence ?? 0, clearcoat: material.clearcoat ?? 0, color: material.color.getHex(),
    };
    // A rival is tinted on the material. Restore the base multiplier when
    // previewing a livery again, so its lettering has no leftover tint.
    const gold = Boolean(paint.stock && material.map && !material.userData.ownPaint);
    u.uPgGold.value = gold ? 1 : 0;
    material.color.set(colour ?? f.color);
    u.uPgOn.value = colour || paint.stock ? 0 : 1;
    u.uPgTwo.value = paint.finish === 'two-tone' ? 1 : 0;
    u.uPgBody.value.set(paint.colour);
    u.uPgTop.value.set(paint.top ?? paint.colour);
    if ('iridescence' in material) {
      material.iridescence = gold ? .46 : paint.finish === 'pearl' ? .8 : f.iridescence;
      material.iridescenceIOR = 1.45;
      material.iridescenceThicknessRange = gold ? [200, 390] : [180, 520];
    }
    if ('clearcoat' in material) material.clearcoat = gold || paint.finish === 'pearl' ? 1 : f.clearcoat;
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
