// How the instanced walkers (the humanoid VAT crowd past the skinned near tier: most of the people
// on screen at the Ferry plaza) take the light. Added to the VAT program's own onBeforeCompile
// (assets/blender/runtime/humanoid-vat-three.ts), so the walkers keep one program and one draw per
// LOD; nothing new on Low beyond a few ALU and one vertex attribute.
//
//   applyPeopleLook(vat.material, meta.slots, { sheen: !low });  // before the first frame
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
// 4. Skin is lit as skin, not painted plastic: light that enters the skin comes out a few millimetres
//    away, red furthest (d'Eon and Luebke 2007), so the terminator on faces and arms is soft with a
//    slight red edge. Each channel's N.L is blurred across the terminator (a box of half-width
//    SKIN_WRAP, the pre-integrated skin idea of Penner 2011 without its texture): the lit side keeps
//    its Lambert light, the shade side gets the red that scattered round. Skin's own specular
//    reflectance (IOR 1.4: 0.028) replaces the generic dielectric 0.04, so arms and faces lose the
//    plastic glint.
// 5. Cloth (Medium and up): knit, cotton, fleece and denim have no smooth surface to mirror the sky;
//    their fibres scatter light forward, so they brighten at grazing angles instead. As UE's Cloth
//    shading model and Filament's cloth, the dry cloth slots swap the dielectric GGX lobe (F0 0.04,
//    which laid a grey sky film over dark clothes face-on) for the Charlie sheen lobe with Neubelt
//    visibility (Estevez and Kulla 2017; three's MeshPhysicalMaterial.sheen), tinted sqrt(albedo)
//    (Filament's default), under the sun and the sky, over the base with KHR_materials_sheen's
//    albedo scaling. Dark trousers and hoodies keep a deep colour face-on and a soft rim at their
//    edges, strongest when the morning or evening sun is behind the walker. Wet cloth keeps the
//    VAT's wet gloss and loses the sheen (matted fibres).
// Wet clothes keep the VAT's own darker, glossier finish on top. Skin and sheen run inside the light
// loop (a RE_Direct wrapper, as leaf-look.ts and cab-interior.js), so a stall's shadow dims them.
import { BufferAttribute } from 'three';

/** Roughness by slot name (humanoid-vat.json "slots"); a slot not listed keeps the VAT's 0.8. */
export const SLOT_ROUGHNESS = Object.freeze({
  skin: 0.6, hair: 0.7, top: 0.9, bottom: 0.88, shoes: 0.55, outer: 0.82, accent: 0.7, sole: 0.9, eyes: 0.25, badge: 0.45,
});
/** Albedo shoulders (linear luminance): unchanged below `knee`, approaching `top`. */
export const ALBEDO_SHOULDER = Object.freeze({ skin: { knee: 0.3, top: 0.46 }, cloth: { knee: 0.45, top: 0.72 } });
/** The lowest occlusion applied (a rest-pose bake; arms swing clear of the flanks when walking). */
export const AO_FLOOR = 0.3;
/**
 * How far each channel's light reaches past the skin's terminator, as a half-width in N.L (red, green,
 * blue). Under the skin light spreads about 1.2 mm in red, 0.26 mm in green and 0.16 mm in blue (RMS
 * radius of d'Eon and Luebke's six-Gaussian profile); over the 5 to 15 mm curvature of the nose, ears,
 * jaw and fingers, which the walker mesh rounds into one smooth head, that is about 0.3 in red. Green
 * and blue keep a little more than the profile gives, for the same unmodelled shape.
 */
export const SKIN_WRAP = Object.freeze([0.3, 0.12, 0.08]);
/** Skin's specular reflectance at normal incidence (IOR 1.4; UE's skin uses 0.35 x 0.08), not the generic 0.04. */
export const SKIN_F0 = 0.028;
/**
 * The cloth slots and their sheen weight (times sqrt(albedo), Filament's default): knit and cotton tops and
 * fleece vests in full, twill and denim (a tighter, flatter weave with less fuzz) a little less.
 */
export const SLOT_SHEEN = Object.freeze({ top: 1, outer: 1, bottom: 0.75 });
/** Charlie roughness of the fibre fuzz: a broad grazing lobe, as cotton and knits. */
export const SHEEN_ROUGHNESS = 0.6;
export const PEOPLE_LOOK_KEY = 'fogcity-humanoid-vat-1+people-look-2';
/** The program key: one per page (Low has no sheen), the same for both LODs. */
export const peopleLookKey = ({ sheen = true } = {}) => PEOPLE_LOOK_KEY + (sheen ? '' : ':no-sheen');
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

/**
 * Skin's direct light for one channel: N.L with the terminator blurred by a box of half-width `w`
 * (the clamped cosine convolved with it). Lambert where N.L >= w, nothing where N.L <= -w,
 * (N.L + w)^2 / 4w between: smooth, never below Lambert, the lit side unchanged.
 */
export function softTerminator(nl, w) {
  const t = Math.min(Math.max(nl + w, 0), 2 * w);
  return (t * t) / (4 * w) + Math.max(nl - w, 0);
}

/** The Charlie sheen distribution (Estevez and Kulla 2017), as three's D_Charlie. */
export function charlieD(roughness, nh) {
  const inv = 1 / (roughness * roughness);
  return ((2 + inv) * Math.max(1 - nh * nh, 0.0078125) ** (inv / 2)) / (2 * Math.PI);
}

/** exp(a * N.V + b): the sheen lobe's directional albedo (three 0.186's IBLSheenBRDF fit), as [a, b]. */
export function sheenAlbedoFit(roughness) {
  const r = roughness, r2 = r * r, inv = 1 / (r + 0.1);
  return [-1.9362 + 1.0678 * r + 0.4573 * r2 - 0.8469 * inv, -0.6014 + 0.5538 * r - 0.467 * r2 - 0.1255 * inv];
}

/** The share of light the sheen layer reflects for a view at `nv` (0..1). */
export function sheenAlbedo(nv, roughness = SHEEN_ROUGHNESS) {
  const [a, b] = sheenAlbedoFit(roughness);
  return Math.min(Math.exp(a * nv + b), 1);
}

/** The sheen colour of slot `slot` over the linear albedo `rgb` (dry; wet cloth has none). */
export function sheenColor(slot, rgb, wet = 0) {
  const w = (SLOT_SHEEN[slot] ?? 0) * (1 - wet);
  return rgb.map(c => w * Math.sqrt(Math.max(c, 0)));
}

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** A computed constant as a GLSL float. */
const g = (x) => { const s = String(Number(x.toPrecision(7))); return /[.e]/.test(s) ? s : s + '.0'; };
const vec3 = (v) => `vec3( ${v.map(g).join(', ')} )`;

/**
 * The GLSL pieces for a VAT whose slots are `slots` (in texel order). `sheen` false (Low) leaves the
 * cloth sheen out of the program; the skin's light is in every level's.
 */
export function peopleLookGlsl(slots, { sheen = true } = {}) {
  const n = slots.length, skin = slots.indexOf('skin'), eyes = slots.indexOf('eyes');
  const rough = slots.map(s => f(SLOT_ROUGHNESS[s] ?? 0.8)).join(', ');
  const fuzz = slots.map(s => f(SLOT_SHEEN[s] ?? 0)).join(', ');
  const { skin: sk, cloth: cl } = ALBEDO_SHOULDER;
  const inv = 1 / (SHEEN_ROUGHNESS * SHEEN_ROUGHNESS), [sa, sb] = sheenAlbedoFit(SHEEN_ROUGHNESS);
  const sh = (text) => (sheen ? text : '');
  return {
    vertexHeader: 'attribute float fcPersonAo;\nvarying float vPersonAo;\n',
    vertexMain: 'vPersonAo = fcPersonAo;\n',
    // After three's lights_physical_pars_fragment (RE_Direct_Physical) and the VAT's declarations.
    fragmentHeader: `varying float vPersonAo;
const float fcSlotRoughness[${n}] = float[${n}](${rough});
int fcPersonSlot() { return clamp(int(vVatSlot + 0.5), 0, ${n - 1}); }
vec3 fcPersonAlbedo(vec3 c, float knee, float top) {
  float l = dot(c, vec3(${LUMA.join(', ')}));
  if (l <= knee) return c;
  float t = l - knee;
  return c * ((knee + t / (1.0 + t / (top - knee))) / l);
}
float fcSkinW = 0.0; // 1 on skin (set with the albedo)
${sh(`const float fcSlotSheen[${n}] = float[${n}](${fuzz});
float fcCloth = 0.0;             // 1 on dry cloth: the sheen lobe instead of the GGX one
vec3 fcSheenColor = vec3( 0.0 ); // sheen weight x sqrt(albedo), 0 off cloth and when wet
float fcSheenAlbedo = 0.0;       // the sheen layer's directional albedo toward the eye
float fcSheenKeep = 1.0;         // what the sheen leaves of the base below it
`)}void RE_Direct_People( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  IncidentLight fcLight = directLight;
${sh(`  fcLight.color *= fcSheenKeep;
`)}  RE_Direct_Physical( fcLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float fcNL = dot( geometryNormal, directLight.direction );
  // skin: each channel's light carried round the terminator under the skin (the blurred N.L minus the clamped one, >= 0)
  const vec3 fcWrap = ${vec3(SKIN_WRAP)};
  vec3 fcT = clamp( vec3( fcNL ) + fcWrap, vec3( 0.0 ), 2.0 * fcWrap );
  vec3 fcSoft = fcT * fcT * ${vec3(SKIN_WRAP.map(w => 1 / (4 * w)))} + max( vec3( fcNL ) - fcWrap, 0.0 ) - saturate( fcNL );
  reflectedLight.directDiffuse += fcSkinW * fcSoft * fcLight.color * BRDF_Lambert( material.diffuseColor );
${sh(`  // cloth: the Charlie sheen lobe (roughness ${SHEEN_ROUGHNESS}) with Neubelt visibility
  float fcNLc = saturate( fcNL );
  float fcNV = saturate( dot( geometryNormal, geometryViewDir ) );
  vec3 fcH = directLight.direction + geometryViewDir;
  float fcNH = dot( geometryNormal, fcH ) * inversesqrt( max( dot( fcH, fcH ), 1e-6 ) );
  float fcD = ${g((2 + inv) / (2 * Math.PI))} * pow( max( 1.0 - fcNH * fcNH, 0.0078125 ), ${g(inv / 2)} );
  reflectedLight.directSpecular += directLight.color * fcSheenColor * ( fcNLc * fcD / max( 4.0 * ( fcNLc + fcNV - fcNLc * fcNV ), 1.0 ) );
`)}}
#undef RE_Direct
#define RE_Direct RE_Direct_People
`,
    // After the VAT's palette colour (and its wet darkening).
    albedo: `{
  int fcSlot = fcPersonSlot();
  if (fcSlot == ${skin}) diffuseColor.rgb = fcPersonAlbedo(diffuseColor.rgb, ${f(sk.knee)}, ${f(sk.top)});
  else if (fcSlot != ${eyes}) diffuseColor.rgb = fcPersonAlbedo(diffuseColor.rgb, ${f(cl.knee)}, ${f(cl.top)});
  fcSkinW = fcSlot == ${skin} ? 1.0 : 0.0;
${sh(`  fcCloth = ( fcSlotSheen[fcSlot] > 0.0 ? 1.0 : 0.0 ) * ( 1.0 - vVatWet );
  fcSheenColor = fcSlotSheen[fcSlot] * ( 1.0 - vVatWet ) * sqrt( max( diffuseColor.rgb, 0.0 ) );
`)}}
`,
    // Before the VAT's wet gloss, which still mixes toward 0.32.
    roughness: 'roughnessFactor = fcSlotRoughness[fcPersonSlot()];\n',
    // After three's material set-up, before the light loop: skin's own F0; dry cloth without the GGX lobe
    // (F0 and F90 at 0: its light goes to the diffuse), the sheen's albedo toward the eye.
    material: `material.specularColor = mix( material.specularColor, vec3( ${g(SKIN_F0)} ), fcSkinW );
material.specularColorBlended = mix( material.specularColorBlended, vec3( ${g(SKIN_F0)} ), fcSkinW );
${sh(`material.specularColor *= 1.0 - fcCloth;
material.specularColorBlended *= 1.0 - fcCloth;
material.specularF90 *= 1.0 - fcCloth;
fcSheenAlbedo = min( exp( ${g(sa)} * saturate( dot( normal, isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition ) ) ) ${sb < 0 ? '- ' + g(-sb) : '+ ' + g(sb)} ), 1.0 );
fcSheenKeep = 1.0 - max3( fcSheenColor ) * fcSheenAlbedo;
`)}`,
    // After the sky and environment light (before the occlusion, which then shades the sheen with the rest).
    skyLight: sh(`reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * fcSheenKeep + ( irradiance + iblIrradiance ) * fcSheenColor * ( fcSheenAlbedo * RECIPROCAL_PI );
reflectedLight.indirectSpecular *= fcSheenKeep;
`),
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
export function patchPeopleShader(shader, slots, options) {
  const g = peopleLookGlsl(slots, options);
  shader.vertexShader = insert(insert(shader.vertexShader, '#include <common>', g.vertexHeader, true), '#include <project_vertex>', g.vertexMain, false);
  // (after the VAT's own declarations, which follow #include <common>)
  let fs = insert(shader.fragmentShader, '#include <clipping_planes_pars_fragment>', g.fragmentHeader, true);
  fs = insert(fs, '#include <alphamap_fragment>', g.albedo, false);
  fs = insert(fs, '#include <roughnessmap_fragment>', g.roughness, true);
  fs = insert(fs, '#include <lights_physical_fragment>', g.material, true);
  if (g.skyLight) fs = insert(fs, '#include <lights_fragment_end>', g.skyLight, true);
  shader.fragmentShader = insert(fs, '#include <aomap_fragment>', g.occlusion, true);
}

/**
 * Chain the people look after the VAT material's own onBeforeCompile; one program key for both LODs.
 * `sheen`: the cloth sheen (false on Low, where it is left out of the program).
 */
export function applyPeopleLook(material, slots, { sheen = true } = {}) {
  const vat = material.onBeforeCompile, key = peopleLookKey({ sheen });
  material.onBeforeCompile = (shader, renderer) => { vat.call(material, shader, renderer); patchPeopleShader(shader, slots, { sheen }); };
  material.customProgramCacheKey = () => key;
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
