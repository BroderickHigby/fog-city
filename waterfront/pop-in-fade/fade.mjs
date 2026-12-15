// Pop-in fade: the pure part (no three.js, Node-testable). waterfront/pop-in-fade/index.js puts it on materials.
//
// A layer that draws a thing only inside some distance (the promenade crowd to 175 m, street-life's shop
// fronts to 110 m and its kerb cars to 380 m) used to switch it on in one frame: a person, an awning or a car
// popped into the picture as the cab drove up. Here the thing dissolves in instead, as engines do it: a
// screen-door dither over a short band of distance just inside the layer's own cut, so it is fully gone where
// the layer stops drawing it and fully there a few tens of metres closer. A near and a far form of the same thing
// (street-life's detailed bay window and its simple far bay) cross-dissolve: the near form keeps the pixels whose
// dither value is under its share and the far form the others, so every pixel is drawn exactly once.
//
//   - No transparency, no sorting: a fragment is kept or discarded, depth and MSAA stay exact (one shader run
//     per pixel, so a pixel's samples are kept or dropped together and the pattern does not shimmer).
//   - The dither is interleaved gradient noise (Jimenez 2014) on the pixel position: even coverage at every
//     share, no visible tile.
//   - Distance, not time: the fade follows the same distance the layer already cuts at, so a frozen game clock
//     (postcards, film takes) shows the same picture as play, and nothing per thing is stored.
//   - Per draw it is a few vertex operations and one branch on a flat varying; the discard only runs for a thing
//     inside its band. The code goes only into the materials of the layers below (their existing hook, one
//     constant added to their program key): no new program, no new draw, no new texture. Shadow and depth
//     passes keep their own materials (no fade there: the bands lie past the sun shadow's 80 m street reach).
//   - Off on Low (the light path for phones keeps its programs exactly), and with ?popFade=off.
//   - ?popFade=0.5 (any share 0..1) freezes every fading thing at that share, wherever it is: the evidence view.
//
// A band is [upFrom, upTo, downFull, downGone] in metres: the share rises 0 -> 1 from upFrom to upTo (a far form
// taking over from a near one) and falls 1 -> 0 from downFull to downGone (the layer's own cut). A pair with
// equal ends is off. A band with a rising part dithers on the complementary pixels (see the GLSL below).

/** Constant added to a faded material's program key (keep it stable: one program per material kind). */
export const POP_FADE_KEY = 'fc-pop-fade-1';

/** Interleaved gradient noise constants (Jimenez, "Next generation post processing in Call of Duty AW", 2014). */
export const IGN = Object.freeze([0.06711056, 0.00583715, 52.9829189]);

const fract = (v) => v - Math.floor(v);

/** The dither value 0..1 of pixel (x, y) (gl_FragCoord: pixel centres at .5), as the shader works it out. */
export function ign(x, y) {
  return fract(IGN[2] * fract(x * IGN[0] + y * IGN[1]));
}

/** Share 0..1 drawn of a thing `d` metres away under a band (see the header). */
export function bandShare(band, d) {
  const [upFrom, upTo, downFull, downGone] = band;
  const up = upTo > upFrom ? Math.min(1, Math.max(0, (d - upFrom) / (upTo - upFrom))) : 1;
  const down = downGone > downFull ? Math.min(1, Math.max(0, (downGone - d) / (downGone - downFull))) : 1;
  return up * down;
}

/** True when a band fades at all (class 0 of a table is the no-fade band). */
export const bandFades = (band) => band[1] > band[0] || band[3] > band[2];

/** True when a band is the far side of a cross-dissolve (it keeps the complementary pixels). */
export const bandFlipped = (band) => band[1] > band[0];

/** Whether the pixel (x, y) of a thing at share `share` is drawn (the fragment shader's test). */
export function keeps(x, y, share, flipped = false) {
  if (share >= 1) return true;
  const n = ign(x, y);
  return (flipped ? 1 - n : n) < share;
}

/**
 * ?popFade=: null (live fades), 'off' (no fade code at all: the layers draw as before), or a share 0..1 that every
 * fading thing is frozen at. Anything else is ignored.
 */
export function popFadeParam(search = '') {
  const raw = new URLSearchParams(search).get('popFade');
  if (raw === null || raw === '') return null;
  if (raw === 'off' || raw === 'false' || raw === 'no') return 'off';
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

/** True when the fade is in use for this page: not on Low, not with ?popFade=off. */
export function popFadeOn(search = '', level = 'high') {
  return level !== 'low' && popFadeParam(search) !== 'off';
}

// ---------------------------------------------------------------------------------------------------- the layers

/** Metres the layer's camera may move between two of its refreshes, plus one frame's drive. */
const slack = (step) => step + 1;

/**
 * Street-life (street-life/index.js, two BatchedMeshes refreshed each time the camera has moved `step` metres):
 * the band of each class of piece, by RANGES (3D camera distances), and where the far set also draws a piece's far
 * form so that it can take over from the near one. Classes go in each instance's colour alpha.
 *   0 nothing fades (a real-car patch)          3 a far bay or cornice (rises as the near one goes, goes at facadeFar)
 *   1 a small near piece (gone at smallNear)    4 a near kerb car (goes at carNear)
 *   2 a near bay or cornice (goes at facadeNear) 5 a far kerb car (rises as the near one goes, goes at carFar)
 * A piece drawn from a refresh at d0 is seen at most `step` metres away from d0 until the next one, so each band
 * ends `step` + 1 m inside the layer's cut, and a far form is drawn from `step` + 1 m before its rise starts.
 */
export function streetLifeFade(ranges, step = 10, { near = 20, far = 40 } = {}) {
  const s = slack(step);
  const fall = (cut, w) => [cut - s - w, cut - s];
  const [smallFull, smallGone] = fall(ranges.smallNear, near);
  const [facadeFull, facadeGone] = fall(ranges.facadeNear, near);
  const [carFull, carGone] = fall(ranges.carNear, near);
  const bands = [
    [0, 0, 0, 0],
    [0, 0, smallFull, smallGone],
    [0, 0, facadeFull, facadeGone],
    [facadeFull, facadeGone, ...fall(ranges.facadeFar, far)],
    [0, 0, carFull, carGone],
    [carFull, carGone, ...fall(ranges.carFar, far)],
  ];
  return { bands, farFrom: { facade: facadeFull - s, car: carFull - s }, classes: STREET_LIFE_CLASSES };
}

export const STREET_LIFE_CLASSES = Object.freeze({ none: 0, small: 1, facade: 2, facadeFar: 3, car: 4, carFar: 5 });

/**
 * The promenade crowd (promenade/view.js): its mid and far tiers are drawn inside `farM` metres of the camera
 * (ground distance, worked out every frame), so the band ends 1 m inside it.
 */
export function crowdFade(farM, width = 25) {
  return { bands: [[0, 0, 0, 0], [0, 0, farM - 1 - width, farM - 1]] };
}

// ---------------------------------------------------------------------------------------------------- the shader

/**
 * Patch a three.js shader ({ vertexShader, fragmentShader }, as onBeforeCompile gets it) with the fade.
 *   classes  how many bands the material holds (uniform vec4 fcPopBands[classes])
 *   metric   'xz' (ground distance) or 'xyz', from the camera to the thing's origin (its instance's, in a batch
 *            or an instanced mesh)
 *   classOf  'batch' (each instance's batching colour alpha, BatchedMesh.setColorAt with a Vector4) or a fixed
 *            class number for every draw
 * Returns false (and changes nothing) when an anchor is missing, so a shader this does not know draws as before.
 */
export function patchPopFade(shader, { classes = 2, metric = 'xz', classOf = 1 } = {}) {
  const vs = shader.vertexShader, fs = shader.fragmentShader;
  const anchors = [[vs, '#include <common>'], [vs, '#include <project_vertex>'], [fs, '#include <common>'], [fs, '#include <clipping_planes_fragment>']];
  if (anchors.some(([src, a]) => typeof src !== 'string' || !src.includes(a))) return false;
  if (vs.includes('vFcPop')) return true; // (already patched)
  const n = Math.max(1, Math.floor(classes));
  const last = n - 1;
  const cls = classOf === 'batch'
    ? `#ifdef USE_BATCHING_COLOR\n  int fcPopC = clamp( int( getBatchingColor( getIndirectIndex( gl_DrawID ) ).a + 0.5 ), 0, ${last} );\n#else\n  int fcPopC = 0;\n#endif`
    : `  int fcPopC = ${Math.min(last, Math.max(0, Math.floor(Number(classOf) || 0)))};`;
  const dist = metric === 'xyz' ? 'length( fcPopO.xyz - cameraPosition )' : 'length( fcPopO.xz - cameraPosition.xz )';
  shader.vertexShader = vs
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS(n)}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_MAIN(cls, dist)}`);
  shader.fragmentShader = fs
    .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FRAGMENT_MAIN}`);
  return true;
}

/** The program key a faded material gets (`base` its own key): constant per kind of patch. */
export function popFadeKey(base, { classes = 2, metric = 'xz', classOf = 1 } = {}) {
  return `${base}|${POP_FADE_KEY}:${classes}:${metric}:${classOf}`;
}

const VERTEX_PARS = (n) => `uniform vec4 fcPopBands[ ${n} ];
uniform float fcPopFreeze;
flat varying vec2 vFcPop;`;

// The thing's origin: its own, moved by its batch or instance matrix (the same for all its vertices, so the whole
// thing has one share and the varying can be flat). x the share drawn, y 1 for the far side of a cross-dissolve.
const VERTEX_MAIN = (cls, dist) => `{
  vec4 fcPopO = vec4( 0.0, 0.0, 0.0, 1.0 );
#ifdef USE_BATCHING
  fcPopO = batchingMatrix * fcPopO;
#endif
#ifdef USE_INSTANCING
  fcPopO = instanceMatrix * fcPopO;
#endif
  fcPopO = modelMatrix * fcPopO;
  float fcPopD = ${dist};
${cls}
  vec4 fcPopB = fcPopBands[ fcPopC ];
  bool fcPopRise = fcPopB.y > fcPopB.x, fcPopFall = fcPopB.w > fcPopB.z;
  // (a GPU may evaluate both sides of ?:, so no side divides by zero: a band that does not rise or fall spans 0)
  float fcPopS = ( fcPopRise ? clamp( ( fcPopD - fcPopB.x ) / max( fcPopB.y - fcPopB.x, 0.01 ), 0.0, 1.0 ) : 1.0 )
    * ( fcPopFall ? clamp( ( fcPopB.w - fcPopD ) / max( fcPopB.w - fcPopB.z, 0.01 ), 0.0, 1.0 ) : 1.0 );
  if ( fcPopFreeze >= 0.0 && ( fcPopRise || fcPopFall ) ) fcPopS = fcPopFreeze;
  vFcPop = vec2( fcPopS, fcPopRise ? 1.0 : 0.0 );
}`;

const FRAGMENT_PARS = 'flat varying vec2 vFcPop;';

// Interleaved gradient noise on the pixel; the far side of a cross-dissolve keeps the complementary pixels.
const FRAGMENT_MAIN = `if ( vFcPop.x < 1.0 ) {
  float fcPopN = fract( ${IGN[2]} * fract( dot( gl_FragCoord.xy, vec2( ${IGN[0]}, ${IGN[1]} ) ) ) );
  if ( ( vFcPop.y > 0.5 ? 1.0 - fcPopN : fcPopN ) >= vFcPop.x ) discard;
}`;
