// The one tone of every sidewalk and plaza, for the programs that draw them (ground.js, surfaces.js). Measured on street photos
// of The Embarcadero in full sun: walks 154, 138, 128 and 167, 161, 144 on the screen, asphalt 104, 93, 88.
export const STONE = 'vec3( .213, .190, .152 )';
/** Along the water from the Ferry Building to the first piers the walk has bands of pale granite between darker fields. at: metres along and across the street grid (vec2), own: 0 to 1 for each slab. */
export const bands = (at, own) => /* glsl */ `
  { vec2 at_ = ${at}, field = vec2( mod( at_.x, 9.12 ), mod( at_.y - 2.28, 7.6 ) ); float light_ = max( step( field.x, 1.52 ), step( field.y, 1.52 ) );
    float here = step( -430., at_.x ) * step( at_.x, 330. ) * step( -130., at_.y ) * step( at_.y, 19. );
    stone *= mix( vec3( 1. ), mix( vec3( .74, .70, .68 ) + .10 * ${own}, vec3( 1.22, 1.20, 1.20 ), light_ ), here ); }`;
