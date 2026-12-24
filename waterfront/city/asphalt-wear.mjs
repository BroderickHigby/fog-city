// The tile ribbons already measure their kerb-to-kerb width for paint. Keep that
// measurement when the waterfront removes the paint. Widths in tiles/sf/roads.json
// include ~4.2 m of extra pavement, e.g. 11 m = 2 lanes, 14.7 m = 3, 18 m = 4.
const WET = 'float fcWetAmt = fcWet';
const SHEEN = 'roughnessFactor = mix( roughnessFactor, 0.14, 0.85 * fcWetAmt );';
const WIDTH = 'widthM = clamp( widthM, 4.0, 60.0 );';
// Lane-wide work reads from much farther than a saw cut, so it has its own fade (fcBroad).
const TRACKS = (streets) => /* glsl */ `
    float lanes = clamp( floor( ( fcRibbonM - 4.2 ) / 3.3 + 0.5 ), 1.0, 4.0 );
    float lateral = ( fract( vFcRoadUv.x * lanes ) - 0.5 ) * fcRibbonM / lanes;
    float wheel = abs( abs( lateral + ( age - 0.5 ) * 0.31 ) - 0.79 );
    float polish = ( 1.0 - smoothstep( 0.05, 0.52, wheel ) ) * smoothstep( 4.0, 13.0, vFcRoadUv.y );
    tone *= 1.0 - polish * ( 0.045 + 0.19 * fcG );
    ${streets ? STREET : ''}
`;

// What a San Francisco street collects: lane-long repaving of different ages, an oil band between the
// wheels, tar-sealed cracks along and across the lane, and pale grit against the curb. All of it is
// arithmetic on the ribbon's own coordinates: no texture, no draw.
const STREET = /* glsl */ `
    float laneId = floor( vFcRoadUv.x * lanes ), along = vFcRoadUv.y;
    float edgeM = min( vFcRoadUv.x, 1.0 - vFcRoadUv.x ) * fcRibbonM;
    // Repaved lengths: each lane is cut at its own places, 26 m on average.
    float cutAt = along / 26.0 + fcRand( vec2( laneId, 3.7 ) );
    float cutSeed = fcRand( vec2( floor( cutAt ), laneId * 7.0 + lanes ) );
    tone *= 1.0 + ( cutSeed - 0.5 ) * 0.34;
    float cutM = min( fract( cutAt ), 1.0 - fract( cutAt ) ) * 26.0;
    // Oil drips between the wheels.
    float oil = ( 1.0 - smoothstep( 0.12, 0.62, abs( lateral + ( fcG - 0.5 ) * 0.3 ) ) ) * ( 0.45 + 0.55 * fcN( vec2( along * 0.21, laneId * 5.0 ) ) );
    tone *= 1.0 - 0.25 * oil;
    fcWearGloss += 0.07 * oil + 0.03 * polish;
    // Tar: the cold joint beside the lane line, the ends of a repaved length, and wandering cracks.
    float tarFade = 1.0 - smoothstep( 0.022, 0.085, fcPixelM );
    if ( tarFade > 0.0 ) {
      float wander = ( fcN( vec2( along * 0.55, laneId * 9.0 + 2.0 ) ) - 0.5 ) * 0.5;
      float laneM = fcRibbonM / lanes;
      float joint = abs( abs( lateral ) - laneM * 0.5 + 0.32 + wander * 0.16 );
      joint += step( fcN( vec2( along * 0.09, laneId + 21.0 ) ), 0.47 );
      float crossAt = along / 11.0 + fcRand( vec2( laneId, 8.1 ) );
      float crossSeed = fcRand( vec2( floor( crossAt ), laneId + 40.0 ) );
      float crossM = abs( ( fract( crossAt ) - 0.3 - 0.4 * crossSeed ) * 11.0
        + ( fcN( fcP * 0.8 ) - 0.5 ) * 2.2 );
      crossM += step( crossSeed, 0.42 );
      float tarM = min( min( joint, crossM * 0.8 ), cutM );
      // (a line thinner than a pixel keeps its share of the pixel: it thins out, it does not break into dots)
      float tar = ( 1.0 - smoothstep( 0.03, 0.045 + fcPixelM, tarM ) ) * tarFade * min( 1.0, 0.09 / ( 0.045 + fcPixelM ) );
      tone *= 1.0 - 0.52 * tar;
      fcWearGloss += 0.08 * tar; // (more shine turns a seam into a pale line against the sun)
    }
    // Grit and leaf dust the sweeper leaves, broken up so it never reads as a painted stripe.
    float grit = ( 1.0 - smoothstep( 0.25, 1.35, edgeM + ( fcN( fcP * 0.8 ) - 0.5 ) * 0.9 ) ) * ( 0.35 + 0.65 * fcG );
    tone = mix( tone, tone * vec3( 1.62, 1.50, 1.28 ), grit * 0.7 );
    fcWearGloss -= 0.12 * grit;
`;

// In world metres so a utility cut crosses a tile boundary or two overlapping
// carriageways intact. Use the shared grain shader's filtered detail and pixel
// footprint. Colour changes before the scan, lane paint and rain layers; shine waits for the scan.
const wear = (ribbon, streets) => /* glsl */ `
  {
    // Shipped SF asphalt peaks at .051–.071 in linear vertex colour. The warmer
    // mixed-use ribbons start at .094. Never classify by a shadow or dark texel.
    float top = max( vColor.r, max( vColor.g, vColor.b ) );
    float range = top - min( vColor.r, min( vColor.g, vColor.b ) );
    vec3 face = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
    float fcWear = 1.0 - smoothstep( ${streets ? '0.14, 0.42' : '0.055, 0.16'}, fcPixelM );
    if ( fcWear > 0.0 && top < 0.08 && range < 0.015 && face.y * face.y > 0.75 * dot( face, face ) ) {
      float age = fcN( fcP * 0.095 );
      vec3 tone = 1.0 + ( age - 0.5 ) * vec3( 0.42, 0.37, 0.29 );
      ${streets ? '// Decades of sun bleach asphalt toward grey: the shipped colour is a fresh overlay.\n      tone *= 1.12 + 0.36 * age;' : ''}
      ${ribbon ? TRACKS(streets) : ''}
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
        seal *= 1.0 - smoothstep( 0.025, 0.11, fcPixelM );
        tone *= ( 1.0 - fill * ( 0.24 + offset.y * 0.11 ) ) * ( 1.0 - seal * ( 0.19 + 0.28 * fcG ) );
      }
      diffuseColor.rgb *= mix( vec3( 1.0 ), tone, fcWear );
    }
  }
`;

// The shipped ribbons have the color of fresh blacktop (5 to 7 percent reflectance). San Francisco's
// streets are mostly old: sun and tires take the binder off and the gray stone shows, near 11 percent
// (matched to sunny photos of The Embarcadero on Wikimedia Commons, 2026: about 104, 93, 88 on screen).
// It runs after the wear, the paint and the scan, so all three keep their own thresholds, and squeezes
// their contrast: old asphalt is even, and its stones are packed flush, so the scan's grain is halved.
// Water fills the pores: a soaked street goes nearly as dark as blacktop, and its film is smooth
// enough to carry the sky and the lamps (a pale base drowned them). Fog's damp stays below `soak`.
export const AGED = Object.freeze({ from: 0.075, to: 0.112, contrast: 0.62, wetContrast: 1.0, grain: 0.32, relief: 0.5, tint: 0.35,
  soak: Object.freeze([0.42, 0.72]), soaked: 0.75, gloss: 0.4, lowRough: 0.56 });
const f = (x) => { const s = String(x); return s.includes('.') ? s : `${s}.0`; };
const AGE_PARS = /* glsl */ `
  float fcAgeAmt = 0.0, fcAgeSoak = 0.0;
  float fcToneL = max( dot( diffuseColor.rgb, vec3( 0.3333 ) ), 0.0005 ); // (the street before the scan's grain)
`;
const AGE = /* glsl */ `
  {
    float fcAgeTop = max( vColor.r, max( vColor.g, vColor.b ) );
    float fcAgeRange = fcAgeTop - min( vColor.r, min( vColor.g, vColor.b ) );
    if ( fcAgeTop < 0.08 && fcAgeRange < 0.015 ) {
      float fcL = max( dot( diffuseColor.rgb, vec3( 0.3333 ) ), 0.0005 );
      float fcHi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
      float fcLo = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
      // (yellow lines and pale marks drawn by this shader keep their color)
      float fcBare = ( 1.0 - smoothstep( 0.32, 0.55, ( fcHi - fcLo ) / max( fcHi, 0.001 ) ) ) * ( 1.0 - smoothstep( 0.2, 0.34, fcL ) );
      fcAgeAmt = fcBare;
      fcAgeSoak = fcBare * smoothstep( ${f(AGED.soak[0])}, ${f(AGED.soak[1])}, fcWet );
      vec3 fcAged = mix( vec3( 1.13, 1.0, 0.83 ), diffuseColor.rgb / fcL, ${f(AGED.tint)} )
        * ${f(AGED.to)} * pow( fcToneL / ${f(AGED.from)}, mix( ${f(AGED.contrast)}, ${f(AGED.wetContrast)}, fcAgeSoak ) ) * pow( fcL / fcToneL, ${f(AGED.grain)} );
      diffuseColor.rgb = mix( diffuseColor.rgb, fcAged * ( 1.0 - ${f(1 - AGED.soaked)} * fcAgeSoak ), fcBare );
    }
  }
`;

/** streets false keeps only the cheap wear (the Low level: phones draw this shader over half the screen). */
export function installAsphaltWear(material, { streets = true, aged = true } = {}) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let src = shader.fragmentShader;
    const ribbon = src.includes(WIDTH);
    if (ribbon) src = src.replace('#include <color_fragment>', '#include <color_fragment>\n  float fcRibbonM = 0.0;')
      .replace(WIDTH, `${WIDTH}\n    fcRibbonM = widthM;`);
    const anchor = '#include <roughnessmap_fragment>';
    src = src.replace(anchor, `${streets ? '  float fcWearGloss = 0.0;\n' : ''}${wear(ribbon, streets)}\n${aged ? AGE_PARS : ''}${anchor}${aged ? `\n${AGE}` : ''}`);
    // After the scan has set its roughness and before rain covers it (materials.ts WET_FRAGMENT).
    if (streets) src = src.replace(WET, `roughnessFactor = clamp( roughnessFactor - fcWearGloss, 0.3, 1.0 );\n    ${WET}`);
    if (aged) {
      // (Low has no mirror pass and few shadows: gloss there is only a white sun spot on the street, so it is held back)
      if (!streets) src = src.replace(SHEEN, `${SHEEN}\n    roughnessFactor = max( roughnessFactor, ${f(AGED.lowRough)} * fcAgeSoak );`);
      else src = src.replace(WET, `roughnessFactor *= 1.0 - ${f(AGED.gloss)} * fcAgeSoak;\n    ${WET}`);
      // (here, after the scan's normal map and the shader's own grain relief have both bent the normal)
      src = src.replace(WET, `normal = normalize( mix( normal, nonPerturbedNormal, mix( ${f(AGED.relief)}, 1.0, fcAgeSoak ) * fcAgeAmt ) );\n    ${WET}`);
    }
    shader.fragmentShader = src;
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:asphalt-wear-v5${streets ? ':streets' : ''}${aged ? ':aged' : ''}`;
}
