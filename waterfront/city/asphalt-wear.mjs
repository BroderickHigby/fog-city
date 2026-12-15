// The tile ribbons already measure their kerb-to-kerb width for paint. Keep that
// measurement when the waterfront removes the paint. Widths in tiles/sf/roads.json
// include ~4.2 m of extra pavement, e.g. 11 m = 2 lanes, 14.7 m = 3, 18 m = 4.
//
// v2 (2026-12-15): the wear used to fade out as a whole once a pixel covered 0.16 m of
// road, so from a chase camera everything past ~20 m was one flat tone. Now each scale is
// filtered by its own footprint and carries a roughness, applied after the asphalt scan:
//  - macro tone: 10 m ageing blotches and ~45 m sections of fresher (darker, binder-rich,
//    smoother) surfacing, faded only when a pixel spans metres.
//  - wheel paths and the oil strip run along the ribbon, so they are filtered by the
//    pixel's footprint ACROSS the road (not its long grazing footprint) and settle to
//    their exact lane average: they reach down the whole street without shimmer.
//    Polished wheel paths are smoother, so at grazing angles they catch the sky and a
//    low sun in long streaks, as worn asphalt does.
//  - near detail (saw-cut patches, glossy crack sealer) keeps its near fade.
// v3 (jefferson-fixes, 2026-12-15): with the sky light at full sky brightness (look/sky-fill.js) and the clear sun at
// 1.44, a roughness share of 0.32 on ~1 m wide wheel paths (0.78 -> 0.53) tripled the sky's grazing reflection
// (three's DFG at n.v 0.22: 0.033 -> 0.133), so the whole carriageway read milky grey with one broad sheen. The paths
// now polish to ~0.64 (the streak stays, narrower, the asphalt keeps its dark albedo) and the floor is 0.58. The crack
// sealer was drawn at full strength across its anti-aliasing band (5 cm of sealer spread over ~15 cm at 20 m) and
// cut its roughness by 0.4, so every saw-cut patch toward a low sun showed as a light, hard-edged rectangle. The
// band now keeps the sealer's true area (coverage 0.05 / (0.05 + aa)) and the sealer and patch lose little roughness.
const WIDTH = 'widthM = clamp( widthM, 4.0, 60.0 );';
const ROUGHNESS_ANCHOR = '#include <normal_fragment_begin>';

const f = (x) => { const s = String(+x.toFixed(4)); return s.includes('.') ? s : `${s}.0`; };

/** The wear's look numbers: profiles in metres, roughness shares (multipliers on the scan's roughness). */
export const ASPHALT_WEAR = Object.freeze({
  /** Wheel paths sit this far either side of the lane centre; full polish within `wheelCore`, none past `wheelEdge`. */
  wheelOffset: 0.79, wheelCore: 0.05, wheelEdge: 0.52,
  /** The oil strip on the lane centre between the wheel paths. */
  oilCore: 0.1, oilEdge: 0.42,
  /** Footprint across the road (m per pixel) over which the paths settle to their lane average. */
  settle: Object.freeze([0.3, 1.2]),
  /** Roughness removed at a wheel-path centre, on the oil strip, on fresh surfacing, on crack sealer and in a patch. */
  wheelGloss: 0.18, oilGloss: 0.06, freshGloss: 0.06, sealGloss: 0.15, patchGloss: 0.03,
  /** Roughness added (+) or removed (-) per unit of ageing noise away from 0.5. */
  ageRough: 0.2,
  /** Darkening of the oil strip, and the albedo of fresh surfacing against the aged remainder (mean kept near 1). */
  oilDark: 0.09, fresh: Object.freeze([0.84, 0.85, 0.87]), aged: 1.05,
  /** Fresh sections: the share of the ~45 m noise above these values. */
  freshBand: Object.freeze([0.56, 0.68]),
  /** Width (m) of the crack sealer's band: wider anti-aliasing spreads that much sealer, it does not add more. */
  sealWidth: 0.05,
  /** The wear never takes the roughness below this (or below what the surface already had). */
  roughFloor: 0.58,
});

/**
 * Lane averages of the wheel-path polish and the oil strip (0..1 coverage), for a lane `laneM`
 * wide: the exact integral of the shader's smoothstep profiles, which the far settle blends to.
 * A smoothstep from a to b integrates to a + (b - a) / 2 on each side of its centre line.
 */
export function laneAverages(laneM, w = ASPHALT_WEAR) {
  const side = (core, edge) => core + (edge - core) / 2;
  return {
    polish: Math.min(1, (4 * side(w.wheelCore, w.wheelEdge)) / laneM),
    oil: Math.min(1, (2 * side(w.oilCore, w.oilEdge)) / laneM),
  };
}

const W = ASPHALT_WEAR;
const POLISH_SPAN = 4 * (W.wheelCore + (W.wheelEdge - W.wheelCore) / 2);
const OIL_SPAN = 2 * (W.oilCore + (W.oilEdge - W.oilCore) / 2);

const TRACKS = /* glsl */ `
      float lanes = clamp( floor( ( fcRibbonM - 4.2 ) / 3.3 + 0.5 ), 1.0, 4.0 );
      float laneM = fcRibbonM / lanes;
      float lateral = ( fract( vFcRoadUv.x * lanes ) - 0.5 ) * laneM + ( age - 0.5 ) * 0.31;
      // Box-filter the profiles by the footprint across the road, then settle to the lane average.
      float soft = 0.5 * fcAcrossM;
      float started = smoothstep( 4.0, 13.0, vFcRoadUv.y );
      float settle = smoothstep( ${f(W.settle[0])}, ${f(W.settle[1])}, fcAcrossM );
      float polish = mix( 1.0 - smoothstep( ${f(W.wheelCore)} - soft, ${f(W.wheelEdge)} + soft, abs( abs( lateral ) - ${f(W.wheelOffset)} ) ),
        min( ${f(POLISH_SPAN)} / laneM, 1.0 ), settle ) * started;
      float oil = mix( 1.0 - smoothstep( ${f(W.oilCore)} - soft, ${f(W.oilEdge)} + soft, abs( lateral ) ),
        min( ${f(OIL_SPAN)} / laneM, 1.0 ), settle ) * started;
      float blot = mix( fcG, 0.5, smoothstep( 0.05, 0.2, fcPixelM ) );
      tone *= ( 1.0 - polish * ( 0.045 + 0.19 * blot ) ) * ( 1.0 - oil * ${f(W.oilDark)} );
      rough *= ( 1.0 - polish * ${f(W.wheelGloss)} ) * ( 1.0 - oil * ${f(W.oilGloss)} );
`;

// In world metres so a utility cut crosses a tile boundary or two overlapping
// carriageways intact. Use the shared grain shader's filtered detail and pixel
// footprint. Albedo changes here, before the scan, lane paint and rain layers; the
// roughness share waits in fcAsphaltRough until the scan has set its own.
const wear = (ribbon) => /* glsl */ `
  float fcAsphaltRough = 1.0;
  {
    // Shipped SF asphalt peaks at .051–.071 in linear vertex colour. The warmer
    // mixed-use ribbons start at .094. Never classify by a shadow or dark texel.
    float top = max( vColor.r, max( vColor.g, vColor.b ) );
    float range = top - min( vColor.r, min( vColor.g, vColor.b ) );
    vec3 face = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
    float fcWear = 1.0 - smoothstep( 0.055, 0.16, fcPixelM );
    ${ribbon ? '// Metres across the ribbon per pixel (derivatives stay outside the branch below).\n    float fcAcrossM = fwidth( vFcRoadUv.x ) * fcRibbonM;' : ''}
    if ( top < 0.08 && range < 0.015 && face.y * face.y > 0.75 * dot( face, face ) ) {
      // Ageing blotches until a pixel spans metres; fresher sections until it spans tens of metres.
      float age = mix( 0.5, fcN( fcP * 0.095 ), 1.0 - smoothstep( 1.5, 4.0, fcPixelM ) );
      float fresh = smoothstep( ${f(W.freshBand[0])}, ${f(W.freshBand[1])}, fcN( fcP * 0.022 + 5.3 ) )
        * ( 1.0 - smoothstep( 6.0, 15.0, fcPixelM ) );
      vec3 tone = ( 1.0 + ( age - 0.5 ) * vec3( 0.42, 0.37, 0.29 ) )
        * mix( vec3( ${f(W.aged)} ), vec3( ${W.fresh.map(f).join(', ')} ), fresh );
      float rough = ( 1.0 + ( age - 0.5 ) * ${f(W.ageRough)} ) * ( 1.0 - ${f(W.freshGloss)} * fresh );
      ${ribbon ? TRACKS : ''}
      if ( fcWear > 0.0 ) {
        // Sparse saw cuts, skewed along the waterfront or the city grid. Allow
        // enough inset for the rotated corners and sealer to stay inside one cell.
        vec2 cell = floor( fcP / 10.0 );
        float seed = fcRand( cell + 17.0 );
        if ( seed > 0.24 ) {
          vec2 halfSize = vec2( 0.34, 0.85 ) + vec2( 1.26, 2.7 ) * fract( seed * vec2( 17.3, 43.7 ) );
          vec2 offset = vec2( fcRand( cell ), fcRand( cell - 8.0 ) ) * 2.0 - 1.0;
          vec2 p = fcP - ( cell * 10.0 + 5.0 ) - offset * ( 4.6 - length( halfSize ) );
          vec2 axis = seed > 0.61 ? vec2( 0.766, -0.643 ) : vec2( 0.987, 0.161 );
          vec2 q = abs( vec2( dot( p, axis ), dot( p, vec2( -axis.y, axis.x ) ) ) );
          if ( offset.x < -0.48 ) q = q.yx;
          q -= halfSize;
          float edge = max( max( q.x, q.y ), ( q.x + q.y ) * 0.707 + 0.08 );
          edge += ( fcG - 0.5 ) * 0.16 + fcFine * fcFineVisible * 0.048;
          float aa = 0.012 + 0.65 * fcPixelM;
          float fill = 1.0 - smoothstep( -aa, aa, edge );
          float seal = 1.0 - smoothstep( 0.018, 0.05 + aa, abs( edge ) );
          // Keep the sealer's own area once the band widens past it (a sub-pixel line is no brighter, only fainter).
          seal *= ( ${f(W.sealWidth)} / ( ${f(W.sealWidth)} + aa ) ) * ( 1.0 - smoothstep( 0.025, 0.11, fcPixelM ) );
          // Patches are fresher (smoother) and the bitumen sealer is glossy.
          tone *= mix( 1.0, ( 1.0 - fill * ( 0.24 + offset.y * 0.11 ) ) * ( 1.0 - seal * ( 0.19 + 0.28 * fcG ) ), fcWear );
          rough *= mix( 1.0, ( 1.0 - fill * ${f(W.patchGloss)} ) * ( 1.0 - seal * ${f(W.sealGloss)} ), fcWear );
        }
      }
      diffuseColor.rgb *= tone;
      fcAsphaltRough = rough;
    }
  }
`;

// After every roughness edit before the normals (the asphalt scan's included), before rain.
const ROUGHNESS = /* glsl */ `
  // Asphalt wear (wf:asphalt-wear): smoother wheel paths, oil strip, sealer and fresh surfacing.
  roughnessFactor = min( max( roughnessFactor * fcAsphaltRough, min( roughnessFactor, ${f(W.roughFloor)} ) ), 1.0 );
`;

/** Fragment edit. Pure: returns the edited source (unchanged if the wear's anchor is missing). */
export function patchAsphaltWear(source) {
  let src = source;
  const ribbon = src.includes(WIDTH);
  if (ribbon) src = src.replace('#include <color_fragment>', '#include <color_fragment>\n  float fcRibbonM = 0.0;')
    .replace(WIDTH, `${WIDTH}\n    fcRibbonM = widthM;`);
  const anchor = '#include <roughnessmap_fragment>';
  if (!src.includes(anchor) || !src.includes(ROUGHNESS_ANCHOR)) return source;
  return src.replace(anchor, `${wear(ribbon)}\n${anchor}`).replace(ROUGHNESS_ANCHOR, `${ROUGHNESS}${ROUGHNESS_ANCHOR}`);
}

export function installAsphaltWear(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.fragmentShader = patchAsphaltWear(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:asphalt-wear-v3`;
}
