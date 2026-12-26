// Windows that sit back in their wall. The openings of a tile's wall were cut out of one flat plane; here the pane
// lies 8 to 22 cm (3 to 9 in) behind it, so along a street the near side of every opening hides part of its glass, the
// head throws a shadow on it, and the sash has a painted edge. Arithmetic on coordinates the wall shader already has
// (src/render/materials.ts): no geometry, no texture. Goes in with the street wear (street-age.mjs), so not at Low.

/** How far the pane lies behind the wall, in metres, by the building's family; a shop front is deepest. */
export const REVEAL_M = Object.freeze({ home: 0.12, masonry: 0.2, modern: 0.08, shop: 0.22 });

export const WINDOW_DEPTH_ANCHOR = '    vec2 roomUv = ( f - win.xz ) / max( win.yw - win.xz, vec2( 0.05 ) );';

export const WINDOW_DEPTH_GLSL = /* glsl */ `
    float fcDeep = ( 1.0 - far ) * ( 1.0 - smoothstep( 0.05, 0.16, fcPixelM ) );
    if ( fcDeep > 0.001 && w > 0.001 ) {
      float backM = shop ? ${REVEAL_M.shop.toFixed(2)} : mix( mix( ${REVEAL_M.masonry.toFixed(2)}, ${REVEAL_M.home.toFixed(2)}, fcHome ), ${REVEAL_M.modern.toFixed(2)}, fcModern );
      // Where the eye's line through this point meets the pane. (shift is clamped for the rooms; a street is seen along)
      vec2 slope = vec2( dot( eyeView, tangent ), eye.y ) / max( abs( dot( eyeView, wallView ) ), 0.08 );
      f -= clamp( slope, vec2( -7.0 ), vec2( 7.0 ) ) * backM * fcDeep / cell;
      float seen = fcOpening( f, win, fw * 0.75, cell, arch );
      // The side, sill or head of the opening that covers the pane from here: the head is darkest, the sill gets the sky.
      vec2 past = max( win.xz - f, f - win.yw ) * cell;
      float side = step( past.y, past.x ), low = step( f.y, win.z );
      vec3 cheek = mix( diffuseColor.rgb, frameColor, 0.45 ) * mix( mix( 0.42, 1.04, low ), 0.74, side );
      // Sash: 5 cm of painted wood or metal round the glass.
      vec2 edgeM = vec2( shop ? 0.045 : 0.055 ) / cell;
      float glassOnly = fcOpening( f, win + vec4( edgeM.x, -edgeM.x, edgeM.y, -edgeM.y ), fw * 0.75, cell, arch );
      vec3 sash = frameColor * 0.86;
      vec3 rim = mix( cheek, sash, seen );
      // The head's shadow lies on the sash and on the top of the glass.
      float headM = max( ( win.w - f.y ) * cell.y, 0.0 );
      rim *= mix( 1.0, mix( 0.62, 1.0, smoothstep( 0.3 * backM, 1.1 * backM, headM ) ), seen );
      float keep = mix( 1.0, seen * glassOnly, fcDeep );
      diffuseColor.rgb = mix( diffuseColor.rgb, rim, w * ( 1.0 - keep ) );
      w *= keep; fcWin *= keep; fcLit *= keep;
    }
`;
