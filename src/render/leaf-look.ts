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
// Pure shader strings and typed arrays; no textures, no extra draws.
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
  /** Add the wrapped and transmitted light (false when the material already has its own, foliage.ts FC_LEAF_LIGHT). */
  light?: boolean;
}

const DEFAULTS = { through: 1.25, wrap: 0.6, throughTint: [1.12, 1.22, 0.5] as const, specular: 0.22, sky: 1, vary: 1, volume: true, light: true };
const f = (v: number): string => v.toFixed(3);

function directTerm(kind: "Physical" | "Lambert", o: Required<LeafLookOptions>): string {
  const struct = kind === "Physical" ? "PhysicalMaterial" : "LambertMaterial";
  const [r, g, b] = o.throughTint;
  return `
void fcLeafLookDirect( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ${struct} material, inout ReflectedLight reflectedLight ) {
  RE_Direct_${kind}( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float fcNL = dot( geometryNormal, directLight.direction );
  float fcWrap = max( pow2( 0.5 * fcNL + 0.5 ) - saturate( fcNL ), 0.0 );
  float fcBack = saturate( dot( -geometryViewDir, directLight.direction ) );
  float fcThrough = 0.5 * saturate( -fcNL ) + 0.6 * pow4( fcBack );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * material.diffuseColor * ( ${f(o.wrap)} * fcWrap + ${f(o.through)} * fcThrough * vec3( ${f(r)}, ${f(g)}, ${f(b)} ) );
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
  const signature = `leaf-look-v3:${kind}:${f(o.through)}:${f(o.wrap)}:${o.throughTint.map(f).join(",")}:${f(o.specular)}:${f(o.sky)}:${f(o.vary)}:${o.volume ? 1 : 0}:${o.light ? 1 : 0}`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    const pars = kind === "Physical" ? "#include <lights_physical_pars_fragment>" : "#include <lights_lambert_pars_fragment>";
    let fs = o.light ? shader.fragmentShader.replace(pars, pars + directTerm(kind, o)) : shader.fragmentShader;
    if (o.volume) fs = fs.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif");
    fs = fs.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n  reflectedLight.directSpecular *= ${f(o.specular)};\n  reflectedLight.indirectSpecular *= ${f(o.specular)};
  reflectedLight.indirectDiffuse *= 1.0 + ${f(Math.min(o.sky, 1))} * vec3( 0.42, 0.5, 0.68 );
  #if NUM_HEMI_LIGHTS > 0
    // Sky light that reaches a leaf through the crown, whichever way the leaf faces.
    reflectedLight.indirectDiffuse += ${f(0.3 * o.sky)} * RECIPROCAL_PI * hemisphereLights[ 0 ].skyColor * diffuseColor.rgb;
  #endif`);
    if (o.vary > 0) {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vFcLeafTone;").replace("#include <begin_vertex>", "#include <begin_vertex>" + VARY_VERTEX);
      fs = fs.replace("#include <common>", "#include <common>\nvarying vec3 vFcLeafTone;").replace("#include <color_fragment>", `#include <color_fragment>\n  diffuseColor.rgb *= mix( vec3( 1.0 ), vFcLeafTone, ${f(o.vary)} );`);
    }
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => previousKey() + "|" + signature;
  material.userData.fcLeafLook = signature;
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
