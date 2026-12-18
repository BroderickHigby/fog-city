// The tile ribbons already measure their kerb-to-kerb width for paint. Keep that
// measurement when the waterfront removes the paint. Widths in tiles/sf/roads.json
// include ~4.2 m of extra pavement, e.g. 11 m = 2 lanes, 14.7 m = 3, 18 m = 4.
const WIDTH = 'widthM = clamp( widthM, 4.0, 60.0 );';
const TRACKS = /* glsl */ `
    float lanes = clamp( floor( ( fcRibbonM - 4.2 ) / 3.3 + 0.5 ), 1.0, 4.0 );
    float lateral = ( fract( vFcRoadUv.x * lanes ) - 0.5 ) * fcRibbonM / lanes;
    float wheel = abs( abs( lateral + ( age - 0.5 ) * 0.31 ) - 0.79 );
    float polish = ( 1.0 - smoothstep( 0.05, 0.52, wheel ) ) * smoothstep( 4.0, 13.0, vFcRoadUv.y );
    tone *= 1.0 - polish * ( 0.045 + 0.19 * fcG );
`;

// In world metres so a utility cut crosses a tile boundary or two overlapping
// carriageways intact. Use the shared grain shader's filtered detail and pixel
// footprint. Only albedo changes, before the scan, lane paint and rain layers.
const wear = (ribbon) => /* glsl */ `
  {
    // Shipped SF asphalt peaks at .051–.071 in linear vertex colour. The warmer
    // mixed-use ribbons start at .094. Never classify by a shadow or dark texel.
    float top = max( vColor.r, max( vColor.g, vColor.b ) );
    float range = top - min( vColor.r, min( vColor.g, vColor.b ) );
    vec3 face = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
    float fcWear = 1.0 - smoothstep( 0.055, 0.16, fcPixelM );
    if ( fcWear > 0.0 && top < 0.08 && range < 0.015 && face.y * face.y > 0.75 * dot( face, face ) ) {
      float age = fcN( fcP * 0.095 );
      vec3 tone = 1.0 + ( age - 0.5 ) * vec3( 0.42, 0.37, 0.29 );
      ${ribbon ? TRACKS : ''}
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

export function installAsphaltWear(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let src = shader.fragmentShader;
    const ribbon = src.includes(WIDTH);
    if (ribbon) src = src.replace('#include <color_fragment>', '#include <color_fragment>\n  float fcRibbonM = 0.0;')
      .replace(WIDTH, `${WIDTH}\n    fcRibbonM = widthM;`);
    const anchor = '#include <roughnessmap_fragment>';
    shader.fragmentShader = src.replace(anchor, `${wear(ribbon)}\n${anchor}`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:asphalt-wear-v1`;
}
