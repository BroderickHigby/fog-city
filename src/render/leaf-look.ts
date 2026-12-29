// One look for leaf cards, shared by every tree owner (street trees, the Panhandle, Golden Gate Park,
// the Music Concourse, Civic Center, the Palace grove, the ficus at Hyde Street).
//
// What it fixes (postcard judge, 2026-11-30): leaf cards read as grey-white paper scraps with hard
// pixel edges and flat crowns. The causes and the cures:
//  - Grey-white faces: sky reflection (environment map and Fresnel) at grazing angles on thin cards.
//    Leaves keep a small part of their specular light (`specular`, default 0.22).
//  - No light through the leaf: the back of a lit leaf is yellow-green. A wrapped diffuse term and a
//    transmitted term run inside the light loop (so a shadow map and the vertex occlusion dim them).
//  - Hard edges: alpha to coverage (MSAA on the look's picture) with three's fwidth ramp.
//  - Flat crowns: bendLeafNormals() turns each card's normal toward the crown's ellipsoid and darkens
//    the inner and lower leaves; `volume` keeps that crown normal on both faces of a double-sided card,
//    so a crown shades as one volume (lit side, shade side) and not as a heap of flipped cards.
//  - Near-black shade: leaves in shade are lit by the sky and by light that has passed through other
//    leaves. `sky` raises the ambient part, blue most.
//  - Copies: `vary` gives each tree its own hue and brightness (from its position) and each crown lighter
//    and darker boughs. Worked out per vertex, so it costs phones almost nothing.
// Pure shader strings and typed arrays; no textures, no extra draws. The strengths are uniforms, not numbers in the text: the
// trees of a street then share one graphics program (each one more costs a first visit 0.1 s).
import * as THREE from "three";

export interface LeafLookOptions {
  /** Light through the leaf when the sun is behind it, 0..1.5. */
  through?: number;
  /** Wrapped diffuse light on the side away from the sun, 0..1. */
  wrap?: number;
  /** Colour of transmitted light relative to the leaf albedo (yellow-green). */
  throughTint?: readonly [number, number, number];
  /** Part of the specular light (direct and environment) a leaf keeps. */
  specular?: number;
  /** Keep the (bent) attribute normal on both faces of a double-sided card. */
  volume?: boolean;
  /** Extra sky light on the shaded leaves: 1 for broad leaves, up to 3 for dark conifers. */
  sky?: number;
  /** Difference in hue and brightness from tree to tree and from bough to bough, 0..1. */
  vary?: number;
  /** Color of the leaf picture: saturation (1 keeps it), then a factor for red, green and blue. See LEAF_GRADE. */
  grade?: readonly [number, number, number, number];
  /** Cut the leaf picture into single needles or leaves up close. */
  comb?: "" | "needles" | "leaves";
  /** Add the wrapped and transmitted light (false when the material already has its own, foliage.ts FC_LEAF_LIGHT). */
  light?: boolean;
  /** Take the leaf's hue toward the olive of real leaves (LEAF_OLIVE). False for a picture baked from leaves that had it. */
  olive?: boolean;
}

/**
 * The leaf atlases as leaves look outdoors. The broad leaves were one bright, pure green; street trees are darker and
 * more olive. The needles were so dark that a crown read as black clumps: Monterey pine and cypress are olive green.
 */
export const LEAF_GRADE = {
  broadleaf: [0.7, 0.92, 0.78, 0.9], conifer: [0.85, 2.1, 1.85, 1.5],
} as const satisfies Record<string, readonly [number, number, number, number]>;
/** The grade for a leaf picture file, or none. */
export const leafGrade = (file: string | undefined): readonly [number, number, number, number] =>
  file?.includes("leaf-atlas-broadleaf") ? LEAF_GRADE.broadleaf : file?.includes("leaf-atlas-conifer") ? LEAF_GRADE.conifer : [1, 1, 1, 1];

/**
 * Leaves in photographs of San Francisco's parks and streets are olive: nearly as much red as green (sunlit 97 106 55 in
 * Golden Gate Park, 105 112 59 on the concourse's planes). The leaf pictures are pure green. Every leaf goes most of the
 * way to the olive of the same lightness; leaves that are not green (a red plum, dry fronds) keep their color.
 */
export const LEAF_OLIVE = { color: [1.0, 1.05, 0.44], amount: 0.72, light: 1.16 } as const;
const OLIVE = `
  {
    float fcLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    float fcGreen = smoothstep( 0.95, 1.12, diffuseColor.g / max( diffuseColor.r, 1e-4 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, ${LEAF_OLIVE.light.toFixed(3)} * fcLum * vec3( ${LEAF_OLIVE.color.map((v) => v.toFixed(3)).join(", ")} ), ${LEAF_OLIVE.amount.toFixed(3)} * fcGreen );
  }`;

/** 0 in a gap, 1 on a needle or a leaf: strands that run up the spray and fan out, or dapples, at frequency f. */
export const LEAF_COMB_PARS = `
#ifndef FC_NEEDLES
float fcLeafHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fcLeafNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcLeafHash( i ), fcLeafHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fcLeafHash( i + vec2( 0.0, 1.0 ) ), fcLeafHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
#endif
float fcNeedles( vec2 uv, float f ) {
  vec2 p = uv * f;
  #ifndef FC_NEEDLES
    // Broad leaves: uneven dapples instead of strands (value noise at two sizes; sines drew rows of slats).
    return clamp( 0.65 * fcLeafNoise( p * 0.36 ) + 0.55 * fcLeafNoise( p * 0.83 + 5.2 ) - 0.02, 0.0, 1.0 );
  #endif
  float bend = 1.6 * sin( p.y * 0.31 + 2.0 * sin( p.x * 0.17 ) );
  return clamp( 0.5 + 0.38 * sin( p.x * 1.0 + p.y * 0.55 + bend ) + 0.3 * sin( p.x * 0.83 - p.y * 0.62 - bend * 0.7 + 1.7 ), 0.0, 1.0 );
}
`;

/** Fragment code before the alpha test: single needles (define FC_NEEDLES) or leaves (FC_LEAVES) in a leaf picture. */
export const LEAF_COMB = `#if defined( USE_MAP ) && ( defined( FC_NEEDLES ) || defined( FC_LEAVES ) )
  // Needles and leaves: a sharper small copy than three picks, and gaps combed between them along the spray. The small
  // copies of a spray's picture are one rounded green shape, and a crown of those looks like scales.
  {
    vec4 fcSharp = texture2D( map, vMapUv, - 1.2 );
    // The comb is as fine as the screen can show (a strand is 3 to 6 pixels wide) and never finer than a needle.
    float fcRoom = log2( 1.5 / max( length( vec2( dFdx( vMapUv.x ), dFdy( vMapUv.x ) ) ), 1e-6 ) / 40.0 ), fcFine = clamp( fcRoom, 0.0, 4.0 );
    float fcOctave = floor( fcFine );
    // A spray seen edge-on squeezes the pattern to slats, and a far one is smaller than the pattern: keep both whole.
    float fcWide = length( dFdx( vMapUv ) ), fcTall = length( dFdy( vMapUv ) );
    float fcOpen = smoothstep( 0.2, 0.5, min( fcWide, fcTall ) / max( max( fcWide, fcTall ), 1e-6 ) ) * smoothstep( - 1.2, - 0.2, fcRoom );
    float fcStrand = mix( fcNeedles( vMapUv, 40.0 * exp2( fcOctave ) ), fcNeedles( vMapUv, 80.0 * exp2( fcOctave ) ), smoothstep( 0.3, 0.9, fcFine - fcOctave ) );
    #ifdef FC_NEEDLES
      diffuseColor.a = fcSharp.a * ( 1.0 - 0.8 * fcOpen * smoothstep( 0.5, 0.15, fcStrand ) );
      diffuseColor.rgb *= 0.62 + 0.75 * fcStrand;
    #else
      diffuseColor.a = fcSharp.a * ( 1.0 - 0.75 * fcOpen * smoothstep( 0.42, 0.12, fcStrand ) );
      diffuseColor.rgb *= 0.74 + 0.5 * fcStrand;
    #endif
  }
#endif`;

const DEFAULTS = { through: 1.25, wrap: 0.6, throughTint: [1.12, 1.22, 0.5] as const, specular: 0.22, sky: 1, vary: 1, volume: true, light: true, olive: true, comb: "" as const, grade: [1, 1, 1, 1] as const };
const f = (v: number): string => v.toFixed(3);

/** The strengths of a leaf look: fcLookLight (wrap, through, specular, the sky's light through the crown), fcLookTint (light through the leaf; the sky's
 *  light on it), fcLookGrade (saturation, factor for red, green and blue), fcLookVary. */
const LEAF_PARS = "uniform vec4 fcLookLight, fcLookTint, fcLookGrade; uniform float fcLookVary;";
const strengths = (o: Required<LeafLookOptions>): Record<string, THREE.IUniform> => {
  const n = (v: number): number => Number(f(v)), [r, g, b] = o.throughTint;
  return {
    fcLookLight: { value: new THREE.Vector4(n(o.wrap), n(o.through), n(o.specular), n(0.3 * o.sky)) },
    fcLookTint: { value: new THREE.Vector4(n(r), n(g), n(b), n(Math.min(o.sky, 1))) },
    fcLookGrade: { value: new THREE.Vector4(...o.grade.map(n)) },
    fcLookVary: { value: n(o.vary) },
  };
};

function directTerm(kind: "Physical" | "Lambert"): string {
  const struct = kind === "Physical" ? "PhysicalMaterial" : "LambertMaterial";
  return `
void fcLeafLookDirect( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ${struct} material, inout ReflectedLight reflectedLight ) {
  RE_Direct_${kind}( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float fcNL = dot( geometryNormal, directLight.direction );
  float fcWrap = max( pow2( 0.5 * fcNL + 0.5 ) - saturate( fcNL ), 0.0 );
  float fcBack = saturate( dot( -geometryViewDir, directLight.direction ) );
  float fcThrough = 0.5 * saturate( -fcNL ) + 0.6 * pow4( fcBack );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseColor * ( fcLookLight.x * fcWrap + fcLookLight.y * fcThrough * fcLookTint.xyz );
}
#undef RE_Direct
#define RE_Direct fcLeafLookDirect`;
}

const VARY_VERTEX = /* glsl */ `
{
  vec3 fcRoot = modelMatrix[3].xyz;
  #ifdef USE_INSTANCING
    fcRoot = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
  #endif
  vec2 fcHash = fract( sin( vec2( dot( fcRoot.xz, vec2( 0.1271, 0.3117 ) ), dot( fcRoot.xz, vec2( 0.2695, 0.1833 ) ) ) ) * 437.585 );
  float fcBough = sin( position.x * 1.7 + fcHash.x * 6.3 ) * sin( position.z * 1.9 + fcHash.y * 6.3 ) + 0.6 * sin( position.y * 2.3 + position.x * 0.8 );
  vFcLeafTone = mix( vec3( 1.2, 1.04, 0.78 ), vec3( 0.86, 0.97, 1.08 ), fcHash.x ) * ( 0.86 + 0.28 * fcHash.y ) * ( 1.0 + 0.14 * fcBough );
}
`;

/** Give a leaf material the shared leaf look. Chains any onBeforeCompile it already has (wind, coverage). */
export function leafLook<M extends THREE.Material>(material: M, options: LeafLookOptions = {}): M {
  const o: Required<LeafLookOptions> = { ...DEFAULTS, ...options } as Required<LeafLookOptions>;
  const m = material as unknown as THREE.MeshStandardMaterial;
  const kind: "Physical" | "Lambert" | null = m.type === "MeshStandardMaterial" || m.type === "MeshPhysicalMaterial" ? "Physical" : m.type === "MeshLambertMaterial" ? "Lambert" : null;
  if (!kind) return material;
  if (m.alphaTest > 0) m.alphaToCoverage = true;
  const before = material.onBeforeCompile, ownKey = material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const previousKey = ownKey ? material.customProgramCacheKey.bind(material) : (): string => before.toString();
  if (o.comb) m.defines = { ...m.defines, [o.comb === "needles" ? "FC_NEEDLES" : "FC_LEAVES"]: "" };
  const signature = `leaf-look-v6:${o.olive ? 1 : 0}:${o.comb}:${kind}:${o.vary > 0 ? 1 : 0}:${o.volume ? 1 : 0}:${o.light ? 1 : 0}`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    const pars = kind === "Physical" ? "#include <lights_physical_pars_fragment>" : "#include <lights_lambert_pars_fragment>";
    Object.assign(shader.uniforms, strengths(o));
    let fs = o.light ? shader.fragmentShader.replace(pars, pars + directTerm(kind)) : shader.fragmentShader;
    fs = fs.replace("#include <common>", "#include <common>\n" + LEAF_PARS);
    if (o.volume) fs = fs.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif");
    fs = fs.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n  reflectedLight.directSpecular *= fcLookLight.z;\n  reflectedLight.indirectSpecular *= fcLookLight.z;
  reflectedLight.indirectDiffuse *= 1.0 + fcLookTint.w * vec3( 0.42, 0.5, 0.68 );
  #if NUM_HEMI_LIGHTS > 0
    // Sky light that reaches a leaf through the crown, whichever way the leaf faces.
    reflectedLight.indirectDiffuse += fcLookLight.w * RECIPROCAL_PI * hemisphereLights[ 0 ].skyColor * diffuseColor.rgb;
  #endif`);
    // The core of a crown keeps some light: the models' own dark core, this look's and the shadow together made it black.
    fs = fs.replace("#include <color_fragment>", `#include <color_fragment>${o.olive ? OLIVE : ""}
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
    float fcCore = max( vColor.r, max( vColor.g, vColor.b ) );
    diffuseColor.rgb *= max( fcCore, 0.36 ) / max( fcCore, 0.06 );
  #endif`);
    if (o.vary > 0) {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vFcLeafTone;").replace("#include <begin_vertex>", "#include <begin_vertex>" + VARY_VERTEX);
      fs = fs.replace("#include <common>", "#include <common>\nvarying vec3 vFcLeafTone;").replace("#include <color_fragment>", `#include <color_fragment>\n  diffuseColor.rgb *= mix( vec3( 1.0 ), vFcLeafTone, fcLookVary );`);
    }
    if (o.comb) fs = LEAF_COMB_PARS + fs.replace("#include <alphatest_fragment>", LEAF_COMB + "\n#include <alphatest_fragment>");
    fs = fs.replace("#include <map_fragment>", `#include <map_fragment>
  diffuseColor.rgb = max( mix( vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), diffuseColor.rgb, fcLookGrade.x ), 0.0 ) * fcLookGrade.yzw;`);
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => previousKey() + "|" + signature;
  material.userData.fcLeafLook = signature;
  material.userData.fcLeafGrade = o.grade;
  material.needsUpdate = true;
  return material;
}

export interface BendOptions {
  /** 0 keeps the card normals, 1 uses the crown ellipsoid normal only. */
  amount?: number;
  /** How much darker the leaves at the crown's core are (0..1). */
  occlusion?: number;
  /** How much darker the underside of the crown is (0..1). */
  underside?: number;
  /** Crown centre and half sizes; default: the geometry's bounding box. */
  centre?: THREE.Vector3; radii?: THREE.Vector3;
}

/**
 * Turn each leaf card's normal toward the crown's ellipsoid and darken the inner and lower leaves
 * (written into the colour attribute, which is created at 1 if missing). Idempotent per geometry.
 */
export function bendLeafNormals(geometry: THREE.BufferGeometry, options: BendOptions = {}): THREE.BufferGeometry {
  if (geometry.userData.fcLeafBent) return geometry;
  const p = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!p) return geometry;
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  const n = geometry.getAttribute("normal") as THREE.BufferAttribute;
  let c = geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!c || c.itemSize < 3) { c = new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3); geometry.setAttribute("color", c); }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = options.centre ?? box.getCenter(new THREE.Vector3());
  const radii = options.radii ?? box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  // the crown, not the trunk: leaf geometry only, but a tall crown's centre sits a little above its middle
  if (!options.centre) centre.y += radii.y * 0.08;
  radii.set(Math.max(radii.x, 0.3), Math.max(radii.y, 0.3), Math.max(radii.z, 0.3));
  const amount = options.amount ?? 0.75, occlusion = options.occlusion ?? 0.42, underside = options.underside ?? 0.2;
  const g = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const dx = (p.getX(i) - centre.x) / radii.x, dy = (p.getY(i) - centre.y) / radii.y, dz = (p.getZ(i) - centre.z) / radii.z;
    g.set(dx / radii.x, dy / radii.y, dz / radii.z);
    if (g.lengthSq() < 1e-8) g.set(0, 1, 0);
    g.normalize();
    v.set(n.getX(i), n.getY(i), n.getZ(i));
    if (v.dot(g) < 0) v.negate();
    v.lerp(g, amount).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const r = Math.min(1, Math.hypot(dx, dy, dz));
    const core = 1 - occlusion * (1 - THREE.MathUtils.smoothstep(r, 0.25, 1.0));
    const low = 1 - underside * THREE.MathUtils.clamp(-dy, 0, 1);
    const k = core * low;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  n.needsUpdate = true; c.needsUpdate = true;
  geometry.userData.fcLeafBent = true;
  return geometry;
}
