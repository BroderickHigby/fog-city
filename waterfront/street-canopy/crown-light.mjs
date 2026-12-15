// Street-tree leaves that shade as a crown, not as a heap of green cards (street-trees, 2026-12-15).
// FoliageLayer.setCrowns() (src/render/foliage.ts) asks crownLeafMaterial() for each level's leaf
// material; tree-crowns.js passes it for the generated crowns and the tree models alike.
//
// Two physically grounded corrections, in the draws and the one shader program the leaves already had:
//  1. Leaf colour. The leaf atlas times the trees' vertex colours is a near-pure green (linear sRGB about
//     0.024, 0.068, 0.007: relative chroma 1.06), so a crown can take no blue from the sky and reads as a
//     flat lawn-green blob. Real leaves reflect some red and blue: the ColorChecker "foliage" patch has
//     relative chroma 0.65. leafChroma() caps the chroma at LEAF_CHROMA (luminance kept), so broadleaf
//     crowns fall on the foliage patch's colour, the darker conifer atlas barely moves, and shaded leaves
//     pick up the blue of the sky. The per-tree tint (src/render/street-trees.ts) goes on after the cap,
//     so neighbours keep their yellow-green to blue-green spread.
//  2. Sun through the crown. A leaf deep in a crown, under it or on its far side gets sun only through the
//     leaves between it and the sun. The crown is the leaf level's own bounding ellipsoid (crownFrame());
//     each fragment finds its path to the crown's edge toward each directional light (the sun, the moon)
//     and dims that light by Beer-Lambert extinction, exp(-density * (path - skin)): the outer, sunward
//     leaves keep full sun, the inside, the underside and the shade side darken, and a backlit crown glows
//     at its rim more than through its middle (the leaf transmission rides on the same light). This is the
//     self-shading the near and far levels never had (only the 16 nearest "hero" crowns cast into the shadow
//     map; they get half the density, as the shadow map already shades them).
// Cost: per leaf vertex one 3x3 product and three varyings; per leaf fragment about 30 ALU operations, once
// (directional lights only). No texture, no draw, no render target, no new program: every level's material
// has the same program cache key, only two vertex uniforms differ per level. Low runs the same program.
import * as THREE from 'three';

/** Relative chroma cap |rgb - luma| / luma of the leaf albedo (ColorChecker foliage: 0.65). */
export const LEAF_CHROMA = 0.68;
/** Extinction per metre of crown (leaf area density about 1.1 m2/m3 times G = 0.5) for the near and far levels. */
export const CROWN_DENSITY = 0.55;
/** The hero level casts into the shadow map and shades itself there: half the density. */
export const HERO_DENSITY = 0.28;
/** Metres of outer leaves that get the full light (the sunlit shell). */
export const CROWN_SKIN_M = 0.3;
const LUMA = [0.2126, 0.7152, 0.0722];
export const CROWN_LIGHT_KEY = 'street-crown-light-v1';

const f = (v) => v.toFixed(4);

/** Linear RGB with its chroma capped at `limit` (luminance kept): the shader's leaf colour step, on the CPU. */
export function leafChroma(rgb, limit = LEAF_CHROMA) {
  const luma = rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2];
  const k = rgb.map((v) => v - luma), length = Math.hypot(...k);
  const scale = Math.min(1, limit * luma / Math.max(length, 1e-5));
  return rgb.map((_, i) => luma + k[i] * scale);
}

/** Relative chroma of a linear RGB colour (0 grey). */
export function relativeChroma(rgb) {
  const luma = rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2];
  return Math.hypot(...rgb.map((v) => v - luma)) / Math.max(luma, 1e-9);
}

/** A leaf level's crown: the centre and half sizes (object metres) of its leaves' bounding box, as bendLeafNormals() uses it. */
export function crownFrame(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const centre = box.getCenter(new THREE.Vector3()), radii = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  centre.y += radii.y * 0.08;
  radii.set(Math.max(radii.x, 0.3), Math.max(radii.y, 0.3), Math.max(radii.z, 0.3));
  return { centre, radii };
}

/**
 * Share of a directional light that reaches a leaf (the shader's fcCrownSun on the CPU). q: the leaf's offset
 * from the crown centre divided by the radii [rh, rv, rh]; light: unit vector toward the light (world);
 * rh, rv: horizontal and vertical crown radii in metres.
 */
export function crownSunVisibility(q, light, rh, rv, density = CROWN_DENSITY, skin = CROWN_SKIN_M) {
  const R = [Math.max(density * rh, 0.05), Math.max(density * rv, 0.05)];
  const d = [light[0] / R[0], light[1] / R[1], light[2] / R[0]];
  const a = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, b = q[0] * d[0] + q[1] * d[1] + q[2] * d[2], c = q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - 1;
  const h = Math.sqrt(Math.max(b * b - a * c, 0));
  const depth = Math.max(0, (h - b) - Math.max(-h - b, 0)) / a;
  return Math.exp(-Math.max(depth - density * skin, 0));
}

export const VERTEX_PARS = `uniform vec3 fcCrownCentre;
uniform vec4 fcCrownSize;
varying vec3 vFcCrownQ;
varying vec3 vFcCrownR;
varying vec3 vFcTint;
`;

// After color_vertex: the per-tree tint waits until the fragment has capped the leaf colour.
export const VERTEX_TINT = `
	vFcTint = vec3( 1.0 );
	#if defined( USE_INSTANCING_COLOR ) && defined( USE_COLOR ) && ! defined( USE_COLOR_ALPHA )
		vFcTint = instanceColor.rgb;
		vColor.rgb = color;
	#endif`;

// After project_vertex: the leaf's place in its crown (world axes, the crown's radii), the radii in optical depth.
export const VERTEX_CROWN = `
	#ifdef USE_INSTANCING
		mat3 fcCrownM = mat3( modelMatrix ) * mat3( instanceMatrix );
	#else
		mat3 fcCrownM = mat3( modelMatrix );
	#endif
	vec3 fcCrownAxes = vec3( length( fcCrownM[ 0 ] ), length( fcCrownM[ 1 ] ), length( fcCrownM[ 2 ] ) ) * fcCrownSize.xyz;
	vec2 fcCrownRadii = max( vec2( 0.5 * ( fcCrownAxes.x + fcCrownAxes.z ), fcCrownAxes.y ), vec2( 0.05 ) );
	vFcCrownQ = ( fcCrownM * ( transformed - fcCrownCentre ) ) / fcCrownRadii.xyx;
	vFcCrownR = vec3( max( fcCrownSize.w * fcCrownRadii, vec2( 0.05 ) ), fcCrownSize.w * ${f(CROWN_SKIN_M)} );`;

export const FRAGMENT_PARS = `varying vec3 vFcCrownQ;
varying vec3 vFcCrownR;
varying vec3 vFcTint;
`;

// After color_fragment: cap the leaf colour's chroma (luminance kept), then the per-tree tint.
export const FRAGMENT_COLOUR = `
	{
		float fcLuma = dot( diffuseColor.rgb, vec3( ${LUMA.map(f).join(', ')} ) );
		vec3 fcChroma = diffuseColor.rgb - fcLuma;
		diffuseColor.rgb = ( fcLuma + fcChroma * min( 1.0, ${f(LEAF_CHROMA)} * fcLuma / max( length( fcChroma ), 1e-5 ) ) ) * vFcTint;
	}`;

// After lights_pars_begin: each directional light is dimmed by the crown between the leaf and the light.
export const FRAGMENT_SUN = `
#if NUM_DIR_LIGHTS > 0
	float fcCrownSun( const in vec3 viewDirection ) {
		vec3 fcL = normalize( ( vec4( viewDirection, 0.0 ) * viewMatrix ).xyz );
		vec3 fcD = fcL / vFcCrownR.xyx;
		float fcA = dot( fcD, fcD ), fcB = dot( vFcCrownQ, fcD ), fcC = dot( vFcCrownQ, vFcCrownQ ) - 1.0;
		float fcH = sqrt( max( fcB * fcB - fcA * fcC, 0.0 ) );
		float fcDepth = max( 0.0, ( fcH - fcB ) - max( - fcH - fcB, 0.0 ) ) / fcA;
		return exp( - max( fcDepth - vFcCrownR.z, 0.0 ) );
	}
	void fcCrownDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		getDirectionalLightInfo( directionalLight, light );
		light.color *= fcCrownSun( light.direction );
	}
	#define getDirectionalLightInfo fcCrownDirectionalLightInfo
#endif`;

const ANCHORS = {
  colorVertex: '#include <color_vertex>', projectVertex: '#include <project_vertex>',
  colorFragment: '#include <color_fragment>', lightsPars: '#include <lights_pars_begin>',
};

/** The crown light's shader edits on an onBeforeCompile shader object (returns false if an anchor is missing: no edit then). */
export function patchCrownShader(shader) {
  const vs = shader.vertexShader, fs = shader.fragmentShader;
  const found = [vs.includes(ANCHORS.colorVertex), vs.includes(ANCHORS.projectVertex), fs.includes(ANCHORS.colorFragment), fs.includes(ANCHORS.lightsPars)];
  if (found.includes(false)) return false;
  shader.vertexShader = VERTEX_PARS + vs
    .replace(ANCHORS.colorVertex, ANCHORS.colorVertex + VERTEX_TINT)
    .replace(ANCHORS.projectVertex, ANCHORS.projectVertex + VERTEX_CROWN);
  shader.fragmentShader = FRAGMENT_PARS + fs
    .replace(ANCHORS.colorFragment, ANCHORS.colorFragment + FRAGMENT_COLOUR)
    .replace(ANCHORS.lightsPars, ANCHORS.lightsPars + FRAGMENT_SUN);
  return true;
}

/**
 * CrownSet.leafMaterial for FoliageLayer.setCrowns(): the species' leaf material for one level (0 near, 1 far,
 * 2 hero) with the crown light, its crown taken from that level's leaf geometry.
 */
export function crownLeafMaterial(base, leaves, level) {
  const material = base();
  const { centre, radii } = crownFrame(leaves);
  const size = new THREE.Vector4(radii.x, radii.y, radii.z, level === 2 ? HERO_DENSITY : CROWN_DENSITY);
  const before = material.onBeforeCompile, previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (!patchCrownShader(shader)) return;
    shader.uniforms.fcCrownCentre = { value: centre };
    shader.uniforms.fcCrownSize = { value: size };
  };
  material.customProgramCacheKey = () => previousKey() + '|' + CROWN_LIGHT_KEY;
  material.userData.fcCrownLight = { centre, size, level };
  material.needsUpdate = true;
  return material;
}
