// The apartment houses from Bay Street to the Marina: garage doors, entries and a plain stone foot at street level, and
// painted stucco in the pale tones of the real street. All of it is drawn by the shader of the packed walls: no new
// picture and no new shapes. Call before the first frame.

export const PAINT = /* glsl */ `
// Most houses here are cream, white or gray; the strong paints lose about half of their color.
vec3 phPaint( vec3 ink, float seed ) {
  float light = dot( ink, vec3( .3, .55, .15 ) ), pick = fract( seed * 31.7 );
  vec3 pale = pick < .3 ? vec3( .62, .555, .43 ) : ( pick < .55 ? vec3( .62, .585, .52 ) : ( pick < .7 ? vec3( .56, .42, .26 ) : mix( vec3( light ), ink, .68 ) * vec3( 1.2, 1.12, 1.02 ) ) );
  return mix( ink, pale, .85 );
}
float phBox( vec2 p, vec2 lo, vec2 hi, float px ) { vec2 a = smoothstep( lo - px, lo + px, p ) - smoothstep( hi - px, hi + px, p ); return a.x * a.y; }`;

const FINISH = 'if ( fcHasFinish > 0.5 && vFcFacade.w < 0.5 ) diffuseColor.rgb = vFcFrontage.rgb;';
const FLOOR = 'w *= floorMask;';
const NORMAL = 'normal = fcReliefNormal( -vViewPosition, normal, fcRelief );';
const STREET = '#include <roughnessmap_fragment>';

/** The share of house bays with a garage door; the others have a plain window. parked cars keep clear of the doors (scripts/assets/phone-parked.mjs). */
export const GARAGE = .45;
export const DOORS = /* glsl */ `
#define GARAGE ${GARAGE.toFixed(2)}
float phPlain = 0.; // (1 on doors, windows and their frames: the wall's boards or bricks end there)
if ( phHouse > .5 && fcPixelM < .5 ) {
  float bay = fcBaseGrid.x * 2., at = floor( vFcUv.x / bay ), x = vFcUv.x - ( at + .5 ) * bay, px = max( fcPixelM * .7, .004 );
  float up = vFcUv.y - vFcGround - fcRiseSlope * ( ( at + .5 ) * bay - vFcUv.x ), own = fcHash( vec2( at + 3.1, fcSeed * 91. ) ), far = smoothstep( .08, .3, fcPixelM );
  vec3 wall = diffuseColor.rgb;
  if ( up < 3.1 && up > -1.5 ) {
    // the foot of the house: a darker painted band with a ledge above it
    float foot = 1. - smoothstep( 2.72 - px, 2.72 + px, up ), ledge = phBox( vec2( x, up ), vec2( -99., 2.72 ), vec2( 99., 2.90 ), px );
    wall = mix( wall, wall * vec3( .80, .79, .77 ), foot );
    wall = mix( wall, fcTrimColor, ledge * .7 );
    wall *= 1. - .30 * phBox( vec2( x, up ), vec2( -99., 2.52 ), vec2( 99., 2.72 ), px * 3. );
    float mirror = fract( fcSeed * 57. ) > .5 ? -1. : 1.; x *= mirror;
    // the garage: a door of four rows of panels, set back in the wall
    if ( own < GARAGE ) {
      vec2 p = vec2( x + .75, up ); float hole = phBox( p, vec2( -1.32, 0. ), vec2( 1.32, 2.28 ), px ), door = phBox( p, vec2( -1.26, .03 ), vec2( 1.26, 2.12 ), px );
      float stock = fract( own * 17.3 ); vec3 paint = stock < .45 ? vec3( .50, .48, .43 ) : ( stock < .7 ? vec3( .16, .085, .045 ) : ( stock < .85 ? vec3( .23, .24, .24 ) : wall * .75 ) );
      vec2 q = vec2( ( p.x + 1.26 ) / .63, ( p.y - .03 ) / .5225 ), e = ( .5 - abs( fract( q ) - .5 ) ) * vec2( .63, .5225 );
      float rim = min( e.x, e.y ), groove = 1. - smoothstep( .012, .012 + px * 1.5, abs( rim - .075 ) ), seam = 1. - smoothstep( .008, .008 + px * 1.5, e.y );
      paint *= mix( 1. - .34 * groove - .45 * seam, .88, far );
      if ( stock > .3 && stock < .6 ) paint = mix( paint, vec3( .045, .055, .065 ), step( 3., q.y ) * smoothstep( .07, .08, rim ) );
      paint *= mix( .55, 1., smoothstep( 2.25, 1.75, up ) ) * mix( .72, 1., smoothstep( .0, .45, up ) );
      wall = mix( wall, vec3( .035 ), hole ); wall = mix( wall, paint, door ); fcRelief -= hole * .03 * ( 1. - far ); phPlain = hole;
    }
    else { // a low window with a deep sill
      vec2 p = vec2( x + .75, up ); float pane = phBox( p, vec2( -.85, 1.0 ), vec2( .85, 2.2 ), px ), casing = phBox( p, vec2( -.97, .86 ), vec2( .97, 2.32 ), px );
      float bars = max( 1. - smoothstep( .025, .025 + px, abs( p.x ) ), 1. - smoothstep( .025, .025 + px, abs( p.y - 1.66 ) ) );
      vec3 glass = mix( vec3( .05, .06, .07 ), vec3( .30, .29, .26 ), step( .72, own ) * smoothstep( 1.5, 1.52, up ) );
      wall = mix( wall, fcTrimColor, casing ); wall = mix( wall, mix( glass * mix( .6, 1., smoothstep( 2.2, 1.95, up ) ), fcTrimColor, bars ), pane ); fcRelief -= pane * .03 * ( 1. - far ); phPlain = casing;
    }
    // the entry: a dark porch, a door with a glass light, a lamp beside it
    if ( own > .22 ) {
      vec2 p = vec2( x - 1.55, up ); float porch = phBox( p, vec2( -.62, 0. ), vec2( .62, 2.42 ), px ), leaf = phBox( p, vec2( -.45, .16 ), vec2( .45, 2.2 ), px ), light_ = phBox( p, vec2( -.27, 1.05 ), vec2( .27, 2.0 ), px );
      float casing = phBox( p, vec2( -.74, -1. ), vec2( .74, 2.54 ), px ); vec3 paint = own < .5 ? vec3( .11, .05, .03 ) : ( own < .7 ? vec3( .045, .07, .10 ) : vec3( .055, .075, .055 ) );
      wall = mix( wall, fcTrimColor, casing ); wall = mix( wall, vec3( .05, .047, .042 ), porch ); wall = mix( wall, paint, leaf ); wall = mix( wall, vec3( .10, .115, .125 ), light_ );
      wall = mix( wall, vec3( .30, .28, .25 ), phBox( p, vec2( -.62, -1. ), vec2( .62, .15 ), px ) ); fcRelief -= porch * .03 * ( 1. - far ); phPlain = max( phPlain, casing );
    }
    wall *= mix( vec3( 1. ), vec3( .70, .68, .64 ), 1. - smoothstep( .0, .55, up + fcNoise( vFcUv * vec2( 1.7, .6 ) ) * .35 ) );
  }
  diffuseColor.rgb = wall;
}`;

/** The house patch on a building material's shader text. Throws when the city's shader has changed under it. */
export function patchHomes(fragment) {
  const put = (text, at, next) => { if (!text.includes(at)) throw new Error(`no place for the street doors: ${at.slice(0, 40)}`); return text.replace(at, () => next); };
  let f = put(fragment, '#include <common>', '#include <common>' + PAINT);
  f = put(f, FINISH, `float phHouse = fcHome * fcHasFinish * step( vFcBuilding.z, 26. ) * step( vFcFacade.w, .5 );\n  ${FINISH}\n  if ( phHouse > .5 ) diffuseColor.rgb = phPaint( diffuseColor.rgb, fcSeed );`);
  // No window at street level: its place is taken by the garage and the door.
  f = put(f, FLOOR, `if ( phHouse > .5 && ( id.y + win.z ) * cell.y - ( vFcGround + fcRiseSlope * ( ( id.x + 0.5 ) * cell.x - vFcUv.x ) ) < 2.5 ) floorMask = 0.;\n    ${FLOOR}`);
  // An edge one pixel wide turned the wall to the sun: white dashes around every window.
  f = put(f, NORMAL, `{ vec3 flat_ = normal, bent = fcReliefNormal( -vViewPosition, normal, fcRelief ); normal = normalize( mix( flat_, bent, min( 1., .22 / max( length( bent - flat_ ), .001 ) ) ) ); }`);
  return put(f, STREET, DOORS + '\n' + STREET);
}

/** shared: the city's surface materials (city/surface.js). */
export function dressHomes(shared) {
  const m = shared.buildingFlat, before = m.onBeforeCompile, name = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = function (shader, renderer) { before.call(this, shader, renderer); shader.fragmentShader = patchHomes(shader.fragmentShader); };
  m.customProgramCacheKey = () => name() + ':phone-homes:4';
  m.needsUpdate = true;
}
