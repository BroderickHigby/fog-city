// Cut-out edges (palm fronds, tree leaves, railings) with alpha to coverage on the levels whose picture is
// multisampled (look/post.js: Medium 2x, High and up 4x). One shader chunk change, made once before any program
// compiles (look/index.js), like the shadow edge and the mip bias: no new uniform, define or program.
//
// three's ramp for a material with alphaToCoverage (alphatest_fragment):
//     a = smoothstep(alphaTest, alphaTest + fwidth(a), a)
// starts at the cut-off and runs inward only. Every cut edge moves half a pixel into the leaf and keeps a hard
// outer step: a leaflet two pixels wide loses a quarter of its width, so a crown thins and turns grey with
// distance. The game made up for that with alpha lifts per mip level (src/render/palm-models.ts +35 %,
// src/render/foliage.ts KEEP_COVERAGE +22 %), which then over-cover far crowns and leave near edges stepped.
//
// Here the ramp is one pixel wide and centred on the cut-off: the share of the pixel inside the cut edge,
// as a box filter sees it ("anti-aliased alpha test", Golus 2017; the same as the alpha a hard test at that
// cut-off would give a supersampled pixel):
//     a = clamp((a - alphaTest) / max(fwidth(a), 1e-4) + 0.5, 0, 1)
// FC_COVERAGE_CENTRED is defined in programs that use it, so the two lifts step aside there. The floor on the
// width keeps a constant alpha (no texture) from dividing by zero, where three's smoothstep(e, e, a) is undefined.
//
// Off (chunks untouched) without a multisampled picture (Low draws to the screen, no MSAA): there coverage is
// ignored and the hard cut with the lifts stays as it was. Programs without alphaToCoverage are unchanged.
// Offline check against a supersampled hard cut of the palm, fan palm and street-tree atlases (rms coverage
// error at 1.5 / 3 / 6 / 12 texels per pixel, 4x): feather palm 0.096 0.095 0.146 0.226 -> 0.036 0.061 0.100 0.144,
// street-tree broadleaf 0.063 0.063 0.080 0.111 -> 0.021 0.036 0.055 0.080 (anti-aliasing round 1, 2026-12-15).

/** three's ramp in alphatest_fragment (three 0.186); the patch fails closed if three changes it. */
export const THREE_RAMP = 'diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );';
/** The centred ramp. */
export const CENTRED_RAMP = 'diffuseColor.a = clamp( ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), 1e-4 ) + 0.5, 0.0, 1.0 );';
/** Defined (in alphatest_pars_fragment) in every program that has alpha to coverage, once the ramp is centred. */
export const CENTRED_DEFINE = 'FC_COVERAGE_CENTRED';
const PARS = `#ifdef ALPHA_TO_COVERAGE\n#define ${CENTRED_DEFINE}\n#endif\n`;

/** Coverage of a pixel from its alpha, the cut-off and the alpha's change over the pixel (fwidth). */
export function centredCoverage(a, cut, fw) {
  return Math.min(1, Math.max(0, (a - cut) / Math.max(fw, 1e-4) + 0.5));
}

/** three's coverage, for comparison (GLSL smoothstep, with the same floor on the width). */
export function threeCoverage(a, cut, fw) {
  const t = Math.min(1, Math.max(0, (a - cut) / Math.max(fw, 1e-4)));
  return t * t * (3 - 2 * t);
}

/**
 * The two chunks with the centred ramp, or null when three's chunk no longer has the ramp this replaces
 * (or already has the centred one).
 */
export function coverageChunks(chunks) {
  const test = chunks?.alphatest_fragment, pars = chunks?.alphatest_pars_fragment;
  if (typeof test !== 'string' || typeof pars !== 'string' || !test.includes(THREE_RAMP)) return null;
  return { alphatest_fragment: test.replace(THREE_RAMP, CENTRED_RAMP), alphatest_pars_fragment: PARS + pars };
}

/** Centre the ramp in `chunks` (THREE.ShaderChunk) when `on` (the picture is multisampled). True when changed. */
export function patchCoverage(chunks, on) {
  if (!on) return false;
  const next = coverageChunks(chunks);
  if (!next) return false;
  Object.assign(chunks, next);
  return true;
}
