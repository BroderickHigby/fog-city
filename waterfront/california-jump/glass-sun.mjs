// The kerb cars' glass in the California takes (trailer only): a cap on the sky light it mirrors.
// (cablecar polish, S08 tight note 6: "an orange flame-like spot on the grey sedan's windshield, f640-670". Found by
// ray probe and material tests: the street-life real-car glass (roughness 0.03, clearcoat 0.02) mirrors the sunrise sun
// of scene.environment as a hard orange blot; off with the environment on the glass, unchanged with the sun light off.)
// The cap turns the mirrored sky light grey as it nears `most` and scales it down past it, so the dim sky and street
// reflections stay as they were and the sun's blot becomes a little more of the same grey sky sheen. Pure: works on the material and the shader strings, no three import.

export const GLASS_SUN = Object.freeze({ most: 0.8, names: Object.freeze(['street-life:real-glass']) });

const FN = /* glsl */ `
vec3 fcSkyCap( vec3 c ) {
	float m = max( c.r, max( c.g, c.b ) );
	c = mix( c, vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), smoothstep( 0.5 * FC_SKY_MOST, FC_SKY_MOST, m ) );
	m = max( c.r, max( c.g, c.b ) );
	return m > FC_SKY_MOST ? c * ( FC_SKY_MOST / m ) : c;
}
`;
const CAP = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	radiance = fcSkyCap( radiance );
	#ifdef USE_CLEARCOAT
		clearcoatRadiance = fcSkyCap( clearcoatRadiance );
	#endif
#endif
`;

/** The fragment shader with the cap (after the environment light is gathered). Unchanged if the chunks are missing. */
export function capFragment(src, most = GLASS_SUN.most) {
  if (!src.includes('#include <lights_fragment_maps>') || !src.includes('#include <common>') || src.includes('fcSkyCap')) return src;
  return src
    .replace('#include <common>', `#include <common>\n#define FC_SKY_MOST ${(+most).toFixed(4)}\n${FN}`)
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${CAP}`);
}

/** Cap the mirrored sky on one material (once). Returns true when it was patched now. */
export function capGlassSun(material, most = GLASS_SUN.most) {
  if (!material || material.userData?.fcSkyCap !== undefined) return false;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  material.userData = { ...(material.userData ?? {}), fcSkyCap: most };
  material.onBeforeCompile = (shader, renderer) => { prev?.call(material, shader, renderer); shader.fragmentShader = capFragment(shader.fragmentShader, most); };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + `|fcSkyCap${most}`;
  material.needsUpdate = true;
  return true;
}

/** Cap every glass material (by name) under root; returns how many were patched now. */
export function capGlassUnder(root, { most = GLASS_SUN.most, names = GLASS_SUN.names } = {}) {
  let n = 0;
  root?.traverse?.((o) => { for (const m of [].concat(o.material ?? [])) if (m && names.includes(m.name) && capGlassSun(m, most)) n++; });
  return n;
}
