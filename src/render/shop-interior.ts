// The room behind a shop window, drawn in the pixel shader: a real box of a room (ceiling lamps, floor, a back
// wall with shelves of goods) and display pieces just inside the glass: dressed mannequins, tables of boxes and
// plants. No texture and no geometry. The footprint buildings' shop bands (materials.ts) and the street-life
// shopfronts (waterfront/street-life) share it, so a shop looks the same whichever of the two draws it. The
// caller supplies fcHash( vec2 ).
export const SHOP_INTERIOR_GLSL = /* glsl */ `
float fcSide( float x, float halfWidth, float px ) { return 1.0 - smoothstep( halfWidth - px, halfWidth + px, abs( x ) ); }
// One display piece in its own 1.15 m stand: q is metres from its middle and up from the sill. rgb, and cover in a.
vec4 fcShopPiece( vec2 q, float h, float px, float stock ) {
  // An office lobby has a desk here and a plant there, and most of its window is free.
  float kind = fract( h * 3.7 );
  bool lobby = stock < 0.1;
  if ( lobby ) kind = kind < 0.28 ? 0.9 : ( kind < 0.62 ? 0.5 : 0.8 );
  float tone = fract( h * 17.0 );
  vec3 dye = mix( vec3( 0.06 + 0.5 * tone ), 0.30 + 0.26 * cos( 6.2832 * ( fract( h * 31.0 ) + vec3( 0.0, 0.28, 0.55 ) ) ), 0.55 );
  if ( kind < 0.45 ) {
    // A mannequin: garment from hem to shoulder, neck and head, on a stand.
    float hem = 0.42 + 0.4 * fract( h * 7.0 );
    float y = q.y, w = 0.0;
    w = y < 1.12 ? mix( 0.115 + ( 1.12 - hem ) * 0.17, 0.115, smoothstep( hem, 1.12, y ) ) : mix( 0.115, 0.195, smoothstep( 1.12, 1.38, y ) );
    w *= 1.0 - smoothstep( 1.38, 1.47, y ) * 0.72;
    float garment = fcSide( q.x, w, px ) * smoothstep( hem - px, hem + px, y ) * ( 1.0 - smoothstep( 1.47 - px, 1.47 + px, y ) );
    float head = 1.0 - smoothstep( 1.0 - px * 9.0, 1.0 + px * 9.0, length( ( q - vec2( 0.0, 1.62 ) ) / vec2( 0.082, 0.115 ) ) );
    float neck = fcSide( q.x, 0.042, px ) * step( 1.4, y ) * step( y, 1.6 );
    float stand = max( fcSide( q.x, 0.014, px ) * step( y, hem ), fcSide( q.x, 0.15, px ) * step( y, 0.035 ) );
    float round_ = 1.0 - 0.75 * pow( min( abs( q.x ) / max( w, 0.02 ), 1.0 ), 2.0 );
    float belt = 1.0 - 0.6 * fcSide( y - 1.12, 0.018, px ) * step( 0.5, tone );
    float fold = 1.0 - 0.16 * step( y, 1.1 ) * ( 0.5 + 0.5 * cos( q.x / max( w, 0.02 ) * 15.0 ) );
    vec3 c = mix( vec3( 0.10 ), vec3( 0.66, 0.60, 0.53 ) * ( 1.1 - 4.0 * abs( q.x + 0.02 ) ), max( head, neck ) );
    c = mix( c, dye * round_ * belt * fold, garment );
    return vec4( c, max( max( garment, stand ), max( head, neck ) ) );
  }
  if ( kind < 0.72 ) {
    if ( lobby ) {
      // A desk with a screen, a lamp and somebody's chair behind it.
      float slab = fcSide( q.x, 0.5, px ) * fcSide( q.y - 0.74, 0.02, px );
      float front_ = fcSide( q.x, 0.46, px ) * step( 0.12, q.y ) * step( q.y, 0.72 );
      float screen = fcSide( q.x + 0.14, 0.2, px ) * fcSide( q.y - 1.0, 0.125, px );
      float foot = fcSide( q.x + 0.14, 0.02, px ) * step( 0.76, q.y ) * step( q.y, 0.9 );
      float chair = fcSide( q.x - 0.24, 0.17 - 0.05 * smoothstep( 1.0, 1.2, q.y ), px ) * step( 0.76, q.y ) * step( q.y, 1.17 );
      vec3 wood = mix( vec3( 0.30, 0.20, 0.12 ), vec3( 0.42, 0.41, 0.39 ), step( 0.5, tone ) );
      vec3 d = mix( wood * ( 0.62 + 0.1 * step( 0.02, abs( abs( q.x ) - 0.16 ) ) ), wood * 1.3, slab );
      d = mix( d, vec3( 0.09, 0.10, 0.12 ), chair * ( 1.0 - max( slab, front_ ) ) );
      d = mix( d, vec3( 0.035 ), max( screen, foot ) );
      return vec4( d, max( max( slab, front_ ), max( max( screen, foot ), chair ) ) );
    }
    // A wooden table with stacked boxes.
    float top = fcSide( q.x, 0.44, px ) * fcSide( q.y - 0.56, 0.025, px );
    float legs = fcSide( abs( q.x ) - 0.39, 0.022, px ) * step( q.y, 0.56 );
    float col = floor( q.x / 0.2 ), pile = 0.585 + 0.09 + 0.3 * fract( h * 91.0 + col * 0.37 );
    float inBox = abs( fract( q.x / 0.2 ) - 0.5 ) * 0.2, box = step( abs( q.x ), 0.4 ) * step( inBox, 0.088 ) * step( 0.585, q.y ) * step( q.y, pile );
    float lid = step( 0.105, mod( q.y - 0.585, 0.12 ) );
    vec3 card = mix( dye, vec3( 0.62, 0.57, 0.47 ), step( 0.4, fract( col * 0.41 + tone + floor( ( q.y - 0.585 ) / 0.12 ) * 0.53 ) ) );
    vec3 c = mix( vec3( 0.21, 0.125, 0.07 ) * ( q.y > 0.53 ? 1.5 : 1.0 ), card * ( 0.95 - 0.35 * lid - 2.2 * inBox ), box );
    return vec4( c, max( box, max( top, legs ) ) );
  }
  if ( kind < 0.84 ) return vec4( 0.0 );
  // A plant in a pot.
  float pot = fcSide( q.x, 0.115 + 0.14 * q.y, px ) * step( 0.0, q.y ) * step( q.y, 0.34 );
  // Long leaves in two rings from the pot, each with a light rib; the ring behind is darker and taller.
  float tall_ = 0.8 + 0.45 * fract( h * 23.0 ), leaves = 7.0 + floor( 5.0 * fract( h * 41.0 ) );
  vec2 c0 = ( q - vec2( 0.0, 0.3 ) ) / vec2( 0.42, tall_ );
  float out_ = length( c0 ), turn = atan( c0.x, max( c0.y, 0.0 ) + 0.10 + 0.22 * out_ * out_ );
  float near_ = abs( sin( turn * leaves + h * 9.0 ) ), far_ = abs( sin( turn * ( leaves + 1.0 ) + h * 5.0 ) );
  float tip = 0.08 + px * 4.0;
  float ringA = ( 1.0 - smoothstep( -tip, tip, out_ - 0.86 * pow( near_, 0.8 ) ) ) * step( 0.0, c0.y );
  float ringB = ( 1.0 - smoothstep( -tip, tip, out_ - 1.02 * pow( far_, 0.8 ) ) ) * step( 0.0, c0.y );
  float crown = max( ringA, ringB );
  vec3 green = mix( vec3( 0.030, 0.062, 0.026 ) * ( 0.6 + 0.7 * far_ ), vec3( 0.062, 0.125, 0.045 ) * ( 0.45 + 0.8 * near_ * near_ ), ringA ) * ( 0.65 + 0.6 * out_ );
  vec3 clay = mix( vec3( 0.42, 0.40, 0.37 ), vec3( 0.36, 0.17, 0.10 ), step( 0.5, tone ) ) * ( 1.0 - 14.0 * q.x * q.x );
  return vec4( mix( clay, green, crown ), max( pot, crown ) );
}
// p: metres from the opening's lower left corner; size: the opening in metres; shift: tangent of the view
// angle along and up the wall (0 = straight on); px: metres a pixel covers, for the fade to flat tones;
// stock: share of the back wall with shelves (a shop 0.7, an office lobby 0: plain panels).
vec3 fcShopRoom( vec2 p, vec2 size, vec2 shift, float seed, float px, float stock ) {
  float soft = smoothstep( 0.035, 0.16, px );
  float s = fract( seed * 13.7 );
  vec3 wall = s < 0.3 ? vec3( 0.46, 0.41, 0.32 ) : ( s < 0.55 ? vec3( 0.29, 0.34, 0.31 ) : ( s < 0.8 ? vec3( 0.47, 0.46, 0.44 ) : vec3( 0.31, 0.19, 0.13 ) ) );
  // The view ray meets the back wall, the ceiling or the floor, whichever comes first.
  const float DEEP = 2.4;
  float high = size.y + 0.28, low = -0.35;
  float up = shift.y < -0.001 ? ( p.y - high ) / shift.y : 1e3;
  float down = shift.y > 0.001 ? ( p.y - low ) / shift.y : 1e3;
  float deep = min( DEEP, min( up, down ) );
  vec2 back = p - shift * deep;
  vec3 room;
  if ( up < min( DEEP, down ) ) {
    vec2 lamp = abs( fract( vec2( back.x / 1.9 + seed, deep / 1.2 ) ) - 0.5 ) * vec2( 1.9, 1.2 );
    float on = ( 1.0 - smoothstep( 0.55, 0.55 + px * 2.0, lamp.x ) ) * ( 1.0 - smoothstep( 0.07, 0.07 + px * 2.0, lamp.y ) );
    room = mix( vec3( 0.44, 0.43, 0.41 ) * ( 0.75 + 0.35 * exp( -lamp.y * 4.0 ) ), vec3( 1.9, 1.75, 1.5 ), on * ( 1.0 - soft ) + 0.16 * soft );
  } else if ( down < DEEP ) {
    float board = fcHash( vec2( floor( back.x / 0.16 ), seed * 19.0 ) );
    room = mix( vec3( 0.23, 0.155, 0.095 ), vec3( 0.27, 0.265, 0.25 ), step( 0.5, fract( seed * 5.3 ) ) ) * mix( 0.8 + 0.4 * board, 1.0, soft ) * ( 0.55 + 0.35 * deep / DEEP );
  } else {
    room = wall * mix( 0.55, 1.0, smoothstep( 0.0, size.y, back.y ) );
    float bay = floor( back.x / 1.35 ), fixture = fcHash( vec2( bay, seed * 91.0 ) );
    if ( fixture < stock && back.y < 2.05 && back.y > -0.05 ) {
      float row = floor( back.y / 0.35 ), rise = back.y - row * 0.35;
      float family = fcHash( vec2( bay + 5.0, row + seed * 11.0 ) );
      // Books and bottles stand narrow, boxes and folded cloth wide.
      float wide = family < 0.35 ? 0.055 : ( family < 0.65 ? 0.09 : 0.21 );
      float pick = fcHash( vec2( floor( back.x / wide ), row * 7.0 + seed * 37.0 ) );
      float side = ( fract( back.x / wide ) - 0.5 ) * 2.0;
      float tall = family < 0.35 ? 0.2 + 0.07 * pick : ( family < 0.65 ? 0.24 : 0.1 + 0.13 * floor( pick * 2.99 ) / 2.0 );
      float body = family >= 0.35 && family < 0.65 ? mix( 0.82, 0.3, smoothstep( 0.13, 0.18, rise ) ) : 0.93;
      vec3 hue = 0.32 + 0.26 * cos( 6.2832 * ( pick * 0.8 + family + vec3( 0.0, 0.3, 0.6 ) ) );
      vec3 goods = mix( mix( vec3( 0.13, 0.10, 0.08 ), vec3( 0.60, 0.55, 0.46 ), fract( pick * 9.0 ) ), hue, 0.3 );
      goods *= ( 1.05 - 0.5 * side * side ) * ( 0.8 + 0.8 * rise );
      if ( family >= 0.35 && family < 0.65 ) goods = mix( goods, vec3( 0.66, 0.62, 0.53 ), step( 0.05, rise ) * step( rise, 0.11 ) * 0.7 );
      vec3 dark = wall * ( 0.42 - 0.5 * rise );
      vec3 shelf = rise < 0.03 ? wall * 1.15 : ( rise < 0.03 + tall && abs( side ) < body ? goods : dark );
      // The uprights between two bays of shelves.
      shelf = mix( shelf, wall * 1.05, step( 0.65, abs( fract( back.x / 1.35 ) - 0.5 ) * 1.35 ) );
      room = mix( shelf, wall * 0.6, smoothstep( 0.02, 0.08, px ) );
    } else if ( stock < 0.1 ) {
      // Panels to the height of a chair, and a framed print on some of the wall above.
      room *= ( 0.86 + 0.14 * step( 0.03, fract( back.x / 1.2 ) ) ) * ( back.y < 0.95 ? 0.72 : 1.0 );
      float hang = floor( back.x / 2.4 ), art = fcHash( vec2( hang, seed * 77.0 ) );
      vec2 at = vec2( ( fract( back.x / 2.4 ) - 0.5 ) * 2.4, back.y - 1.55 ), half_ = vec2( 0.34 + 0.3 * fract( art * 7.0 ), 0.36 );
      float frame = fcSide( at.x, half_.x, px ) * fcSide( at.y, half_.y, px ) * step( art, 0.62 );
      float sheet = fcSide( at.x, half_.x - 0.04, px ) * fcSide( at.y, half_.y - 0.04, px );
      vec3 ink = vec3( 0.25, 0.22, 0.17 ) + vec3( 0.15, 0.11, 0.10 ) * cos( 6.2832 * ( art * 5.0 + 0.17 * floor( ( at.y + 0.3 * sin( at.x * 5.0 + art * 40.0 ) ) * 6.0 ) + vec3( 0.0, 0.08, 0.3 ) ) );
      room = mix( room, mix( vec3( 0.05 ), ink, sheet ), frame );
    }
    room *= 0.7 + 0.3 * smoothstep( -0.35, 0.3, back.y );
  }
  // Display pieces half a metre in: they slide less than the back wall, which is what gives the depth.
  vec2 front = p - shift * 0.45;
  float stand = floor( front.x / 1.15 ), sh = fcHash( vec2( stand, seed * 53.0 + 2.0 ) );
  vec4 piece = fcShopPiece( vec2( ( fract( front.x / 1.15 ) - 0.5 ) * 1.15, front.y ), sh, max( px, 0.002 ), stock );
  return mix( room, piece.rgb, piece.a * ( 1.0 - soft * 0.6 ) );
}
`;
/** A lit shop by day against the street outside, and its lamps' share of the emission after dark. */
export const SHOP_DAY_LEVEL = 0.42;
