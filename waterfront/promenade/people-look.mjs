// How the instanced walkers (the humanoid VAT crowd past the skinned near tier: most of the people
// on screen at the Ferry plaza) take the light. Added to the VAT program's own onBeforeCompile
// (assets/blender/runtime/humanoid-vat-three.ts), so the walkers keep one program and one draw per
// LOD; nothing new on Low beyond a few ALU and one vertex attribute.
//
//   applyPeopleLook(vat.material, meta.slots);       // before the first frame
//   addPersonAo(geometry, aoTable, 'adult_lod0');     // the baked occlusion (vat-ao.json, made by vat-ao.mjs)
//
// 1. Baked ambient occlusion (vat-ao.json): the inner legs, the flanks under the arms and the shoe
//    tops see less sky than the shoulders. It darkens only the indirect light (sky, environment),
//    as three.js applies an aoMap, with the multi-bounce lift of GTAO (Jimenez et al. 2016) so light
//    clothes stay lighter in a crease than dark ones. The flat-palette walkers had no shade of
//    their own at all.
// 2. Albedo in the measured range of real clothes and skin. The palette's whitest shirts, shoes
//    and the palest skin are 0.71 to 0.88 linear (paper or fresh snow); white cotton is about
//    0.6 to 0.7, the fairest skin about 0.45 (the DONTNOD albedo chart; the Macbeth "light skin"
//    patch is 0.35). A soft shoulder brings only those down, to the range of the textured near
//    people (Rocketbox colour maps: 95th percentile 0.27 to 0.58), so the walkers no longer glow
//    in the sun beside them. Mid and dark colours are unchanged.
// 3. Roughness per slot instead of one 0.8: matte cotton and denim, rubber soles, smoother leather
//    shoes and skin, so dark clothes keep their colour instead of a grey sky sheen.
// Wet clothes keep the VAT's own darker, glossier finish on top.
import { BufferAttribute } from 'three';

/** Roughness by slot name (humanoid-vat.json "slots"); a slot not listed keeps the VAT's 0.8. */
export const SLOT_ROUGHNESS = Object.freeze({
  skin: 0.6, hair: 0.7, top: 0.9, bottom: 0.88, shoes: 0.55, outer: 0.82, accent: 0.7, sole: 0.9, eyes: 0.25, badge: 0.45,
});
/** Albedo shoulders (linear luminance): unchanged below `knee`, approaching `top`. */
export const ALBEDO_SHOULDER = Object.freeze({ skin: { knee: 0.3, top: 0.46 }, cloth: { knee: 0.45, top: 0.72 } });
/** The lowest occlusion applied (a rest-pose bake; arms swing clear of the flanks when walking). */
export const AO_FLOOR = 0.3;
export const PEOPLE_LOOK_KEY = 'fogcity-humanoid-vat-1+people-look-1';
const LUMA = [0.2126, 0.7152, 0.0722];

/** The shoulder on one linear colour (the shader's curve, for tests and tools). */
export function shoulderAlbedo(rgb, { knee, top }) {
  const l = rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2];
  if (!(l > knee)) return [...rgb];
  const t = l - knee, k = (knee + t / (1 + t / (top - knee))) / l;
  return rgb.map(c => c * k);
}

/** GTAO's multi-bounce occlusion for one albedo channel (Jimenez et al. 2016, eq. 10). */
export function multiBounce(ao, albedo) {
  const a = 2.0404 * albedo - 0.3324, b = -4.7951 * albedo + 0.6417, c = 2.7552 * albedo + 0.6903;
  return Math.max(ao, ((ao * a + b) * ao + c) * ao);
}

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** The GLSL pieces for a VAT whose slots are `slots` (in texel order). */
export function peopleLookGlsl(slots) {
  const n = slots.length, skin = slots.indexOf('skin'), eyes = slots.indexOf('eyes');
  const rough = slots.map(s => f(SLOT_ROUGHNESS[s] ?? 0.8)).join(', ');
  const { skin: sk, cloth: cl } = ALBEDO_SHOULDER;
  return {
    vertexHeader: 'attribute float fcPersonAo;\nvarying float vPersonAo;\n',
    vertexMain: 'vPersonAo = fcPersonAo;\n',
    fragmentHeader: `varying float vPersonAo;
const float fcSlotRoughness[${n}] = float[${n}](${rough});
int fcPersonSlot() { return clamp(int(vVatSlot + 0.5), 0, ${n - 1}); }
vec3 fcPersonAlbedo(vec3 c, float knee, float top) {
  float l = dot(c, vec3(${LUMA.join(', ')}));
  if (l <= knee) return c;
  float t = l - knee;
  return c * ((knee + t / (1.0 + t / (top - knee))) / l);
}
`,
    // After the VAT's palette colour (and its wet darkening).
    albedo: `{
  int fcSlot = fcPersonSlot();
  if (fcSlot == ${skin}) diffuseColor.rgb = fcPersonAlbedo(diffuseColor.rgb, ${f(sk.knee)}, ${f(sk.top)});
  else if (fcSlot != ${eyes}) diffuseColor.rgb = fcPersonAlbedo(diffuseColor.rgb, ${f(cl.knee)}, ${f(cl.top)});
}
`,
    // Before the VAT's wet gloss, which still mixes toward 0.32.
    roughness: 'roughnessFactor = fcSlotRoughness[fcPersonSlot()];\n',
    occlusion: `{
  float fcAo = clamp(vPersonAo, ${f(AO_FLOOR)}, 1.0);
  vec3 fcA = 2.0404 * diffuseColor.rgb - 0.3324, fcB = -4.7951 * diffuseColor.rgb + 0.6417, fcC = 2.7552 * diffuseColor.rgb + 0.6903;
  reflectedLight.indirectDiffuse *= max(vec3(fcAo), ((fcAo * fcA + fcB) * fcAo + fcC) * fcAo);
  #if defined( USE_ENVMAP ) && defined( STANDARD )
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), fcAo, material.roughness);
  #endif
}
`,
  };
}

function insert(source, anchor, text, after) {
  if (!source.includes(anchor)) throw Error('people-look: shader has no ' + anchor);
  return source.replace(anchor, after ? anchor + '\n' + text : text + anchor);
}

/** Patch a VAT shader that its own onBeforeCompile has already patched. */
export function patchPeopleShader(shader, slots) {
  const g = peopleLookGlsl(slots);
  shader.vertexShader = insert(insert(shader.vertexShader, '#include <common>', g.vertexHeader, true), '#include <project_vertex>', g.vertexMain, false);
  // (after the VAT's own declarations, which follow #include <common>)
  let fs = insert(shader.fragmentShader, '#include <clipping_planes_pars_fragment>', g.fragmentHeader, true);
  fs = insert(fs, '#include <alphamap_fragment>', g.albedo, false);
  fs = insert(fs, '#include <roughnessmap_fragment>', g.roughness, true);
  shader.fragmentShader = insert(fs, '#include <aomap_fragment>', g.occlusion, true);
}

/** Chain the people look after the VAT material's own onBeforeCompile; one program key for both LODs. */
export function applyPeopleLook(material, slots) {
  const vat = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { vat.call(material, shader, renderer); patchPeopleShader(shader, slots); };
  material.customProgramCacheKey = () => PEOPLE_LOOK_KEY;
  return material;
}

/** The baked values of mesh `name` (vat-ao.json) as 0..1, or null when the table is not for this vertex count. */
export function decodeAo(table, name, vertexCount) {
  const entry = table?.meshes?.[name];
  if (!entry || entry.vertices !== vertexCount || typeof entry.ao !== 'string') return null;
  let text;
  try { text = atob(entry.ao); } catch { return null; }
  if (text.length !== vertexCount) return null;
  return Float32Array.from(text, ch => ch.charCodeAt(0) / 255);
}

/**
 * The baked occlusion of mesh `name` as the geometry's `fcPersonAo` attribute. A table that does
 * not fit this mesh leaves every vertex open (1): never a black walker.
 */
export function addPersonAo(geometry, table, name) {
  const n = geometry.getAttribute('position').count;
  const values = decodeAo(table, name, n) ?? new Float32Array(n).fill(1);
  // (floats, not bytes: a one-byte attribute is padded by a CPU copy on Metal)
  geometry.setAttribute('fcPersonAo', new BufferAttribute(values, 1));
  return values;
}
