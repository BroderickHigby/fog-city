// The room behind a shop window, drawn in the pixel shader: lit ceiling strips, shelves of goods on the back
// wall and a few display pieces just inside the glass. No texture and no geometry. The footprint buildings'
// shop bands (materials.ts) and the street-life shopfronts (waterfront/street-life) share it, so a shop
// looks the same whichever of the two draws it. The caller supplies fcHash( vec2 ).
export const SHOP_INTERIOR_GLSL = /* glsl */ `
// p: metres from the opening's lower left corner; size: the opening in metres; shift: tangent of the view
// angle along and up the wall (0 = straight on); px: metres a pixel covers, for the fade to flat tones;
// stock: share of the back wall with shelves (a shop 0.7, an office lobby 0: plain panels).
vec3 fcShopRoom( vec2 p, vec2 size, vec2 shift, float seed, float px, float stock ) {
  float soft = smoothstep( 0.035, 0.16, px );
  float s = fract( seed * 13.7 );
  vec3 wall = s < 0.3 ? vec3( 0.46, 0.41, 0.32 ) : ( s < 0.55 ? vec3( 0.29, 0.34, 0.31 ) : ( s < 0.8 ? vec3( 0.47, 0.46, 0.44 ) : vec3( 0.31, 0.19, 0.13 ) ) );
  vec2 back = p - shift * 1.9;
  vec3 room = wall * mix( 0.5, 0.95, smoothstep( 0.0, size.y, back.y ) );
  float fixture = fcHash( vec2( floor( back.x / 1.35 ), seed * 91.0 ) );
  if ( fixture < stock && back.y > 0.3 && back.y < 2.4 ) {
    float row = floor( ( back.y - 0.3 ) / 0.35 ), up = mod( back.y - 0.3, 0.35 );
    float pick = fcHash( vec2( floor( back.x / 0.12 ), row * 7.0 + seed * 37.0 ) );
    float family = fcHash( vec2( floor( back.x / 1.35 ) + 5.0, row + seed * 11.0 ) );
    // Mostly cream, wood and dark boxes, with a coloured line here and there.
    vec3 hue = 0.36 + 0.3 * cos( 6.2832 * ( family * 0.9 + vec3( 0.0, 0.25, 0.5 ) ) );
    vec3 goods = mix( mix( vec3( 0.16, 0.12, 0.09 ), vec3( 0.58, 0.53, 0.44 ), pick ), hue, 0.18 + 0.42 * step( 0.72, family ) );
    vec3 shelf = up < 0.03 ? wall * 0.95 : ( up < 0.11 + 0.17 * fract( pick * 5.0 + family ) ? goods * ( 0.75 + 0.35 * pick ) : wall * 0.3 );
    room = mix( shelf, wall * 0.62, soft );
  }
  else if ( stock < 0.1 ) room *= 0.86 + 0.14 * step( 0.03, fract( back.x / 1.2 ) );
  // Ceiling with its strip lights, and the floor.
  float ceiling = smoothstep( size.y - 0.42, size.y - 0.34, back.y );
  float strip = 1.0 - smoothstep( 0.62, 0.7, abs( fract( back.x / 2.3 + seed ) - 0.5 ) * 2.0 );
  room = mix( room, vec3( 0.5 ) + strip * vec3( 1.3, 1.2, 1.0 ), ceiling * 0.85 );
  room *= mix( 0.45, 1.0, smoothstep( -0.15, 0.1, back.y ) );
  // Display pieces half a metre in: they slide less than the back wall, which is what gives the depth.
  vec2 front = p - shift * 0.42;
  float stand = floor( front.x / 0.85 ), sh = fcHash( vec2( stand, seed * 53.0 + 2.0 ) );
  float half_ = 0.12 + 0.2 * fract( sh * 7.0 ), high = 0.3 + 0.95 * fract( sh * 13.0 );
  float dx = abs( fract( front.x / 0.85 ) - 0.5 ) * 0.85;
  float piece = step( stock < 0.1 ? 0.72 : 0.32, sh ) * ( 1.0 - smoothstep( half_ - px, half_ + px, dx ) ) * ( 1.0 - smoothstep( high - px, high + px, front.y + dx * dx * 1.6 ) );
  vec3 cloth = mix( vec3( 0.08 + 0.5 * fract( sh * 17.0 ) ), 0.32 + 0.24 * cos( 6.2832 * ( fract( sh * 31.0 ) + vec3( 0.0, 0.22, 0.45 ) ) ), 0.5 );
  if ( stock < 0.1 ) cloth = vec3( 0.07, 0.13, 0.05 ); // a lobby's planters
  return mix( room, cloth * ( 0.7 + 0.5 * smoothstep( 0.0, high, front.y ) ), piece * ( 1.0 - soft * 0.6 ) );
}
`;
/** A lit shop by day against the street outside, and its lamps' share of the emission after dark. */
export const SHOP_DAY_LEVEL = 0.42;
