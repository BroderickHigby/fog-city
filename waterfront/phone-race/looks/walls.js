// The city's walls for the phone race: the same houses, windows and garage doors as the full city's wall program, with much
// less work in each pixel. What is the same for a whole building (its paint, trim, window size, glass and brick) is worked
// out at the corners, of which there are only 38,000. A pixel is either wall or glass and does the work of one of them: no
// room behind a brick, no brick behind a window. The light is plain (matte), and glass shows the sky by the formula of
// even-light.mjs. Pictures: at most two reads, for brick or for a room.
import * as T from 'three';
import { matte } from './even-light.mjs';
import { DOORS, PAINT } from './homes.js';
import { SUN } from './sky-light.mjs';

const FLAT = `flat VARY vec4 wWin, wGrid, wTrim, wTint, wPart, wOrn, wKit; // (one value for a whole building)
VARY vec2 vFcUv; VARY vec3 wInk, vFcBuildingWorld; VARY float vFcGround;`;
/** What the two programs take over from the full city's wall program, so a window is the same window in both. */
const CORNER_PARTS = ['vec4 fcGrid(', 'vec4 fcCharacterWindowRect('];
const PIXEL_PARTS = ['float fcHash(', 'float fcNoise(', 'float fcBand(', 'float fcLine(', 'float fcOpening(', 'float fcSide(', 'vec4 fcShopPiece(', 'vec3 fcShopRoom('];
const ROOM_PARTS = ['vec2 fcAtlasCell(', 'vec2 fcAtlasNominal(', 'vec2 fcAtlasUv('];

/** The text of one function or constant of a shader. */
export function part(text, name) {
  const at = text.indexOf(name);
  if (at < 0) throw new Error(`the wall shader has changed: ${name}`);
  let deep = 0;
  for (let i = text.indexOf('{', at); i < text.length; i++) { if (text[i] === '{') deep++; else if (text[i] === '}' && --deep === 0) return text.slice(at, i + 1); }
  throw new Error(`the wall shader has changed: ${name}`);
}
const constants = (text) => { const all = text.match(/^const (float|vec2) FC_ATLAS_\w+ = [^;]+;/gm); if (!all || all.length < 5) throw new Error('the wall shader has changed: the rooms'); return all.join('\n'); };

const corners = (kit) => /* glsl */ `
vFcUv = uv; vFcGround = _ground.x * 25.5; vFcBuildingWorld = ( modelMatrix * vec4( transformed, 1. ) ).xyz;
{
  float seed = clamp( _building.x, 0., 1. ), family = _building.w, glaze = _facade.y, roof = step( .5, _facade.w );
  float stone = float( family < .5 ), deco = float( family > .5 && family < 1.5 ), brick = float( family > 1.5 && family < 2.5 ), home = float( family > 2.5 && family < 3.5 ), modern = float( family > 3.5 );
  float house = home * step( _building.z, 26. ) * ( 1. - roof );
  vec3 ink = mix( _frontage.rgb, color.rgb, roof );
  if ( house > .5 ) ink = phPaint( ink, seed );
  if ( roof + modern < .5 && ink.b > ink.r * .7 ) ink = mix( ink, dot( ink, vec3( .3, .55, .15 ) ) * vec3( 1.10, 1., .82 ), .85 - .3 * house ); // (no lavender walls in this city)
  vec3 trim = mix( ink * 1.14, vec3( .53, .49, .42 ), .12 );
  trim = mix( trim, mix( ink * 1.15, vec3( .68, .67, .60 ), .58 ), home );
  trim = mix( trim, mix( vec3( .105, .11, .098 ), trim, step( .44, seed ) ), home * .72 );
  trim = mix( trim, vec3( .09, .096, .08 ), brick * .78 );
  trim = mix( trim, mix( vec3( .085, .105, .115 ), vec3( .17, .14, .10 ), seed * .45 ), modern );
  vec4 win, grid = fcGrid( _facade.x * 8., glaze, win );
  if ( _facade.z > .01 && _facade.z < .37 ) win = vec4( .5 + ( win.xy - .5 ) * .78, win.z * .8, min( .95, win.w + .06 ) );
  wWin = fcCharacterWindowRect( win, family, seed );
  wGrid = vec4( grid.xy, grid.w, stone * step( .35, seed ) + home * step( .72, seed ) );
  // The office towers of the 1970s behind the Ferry Building: pale concrete piers and floor bands round wide bays of dark
  // glass, half a metre deep (measured on a photo of One Market Plaza). wGrid.w = -1 marks them, 2 the brick block below.
  vec2 at = vFcBuildingWorld.xz; float tall = _building.z - _building.y;
  float pair = step( length( at - vec2( -55., 238. ) ), 57. ) * step( 120., tall ), tower = max( pair, modern * step( 48., tall ) * step( fract( seed * 53.3 ), .55 ) );
  float lower = pair * step( tall, 168. ); // (the survey has the nearer tower 48 m too high)
  if ( lower > .5 ) transformed.y -= max( vFcBuildingWorld.y - ( _building.y + 112.5 ), 0. );
  if ( roof < .5 && tower > .5 ) {
    float bay = pair > .5 ? 7.4 : 3.6 + 2. * fract( seed * 19.7 ), pier = pair > .5 ? .067 : .1;
    wGrid = vec4( bay, 3.9, wGrid.z, -1. ); wWin = vec4( pier, 1. - pier, .25, .98 );
    ink = mix( vec3( .68, .64, .56 ), vec3( .53, .485, .41 ), pair > .5 ? 0. : fract( seed * 7.9 ) ); trim = vec3( .055, .05, .045 );
  }
  if ( roof < .5 && deco > .5 && abs( tall - 47.9 ) < 1. && length( at - vec2( -97., 178. ) ) < 80. ) { wGrid.w = 2.; ink = vec3( .56, .455, .35 ); trim = ink * .9; }
  wInk = ink * ( .965 + seed * .07 );
  wTrim = vec4( trim, seed );
  float tint = fract( seed * 17.41 + seed * seed * 41.27 );
  wTint = vec4( tint < .25 ? vec3( .105, .071, .048 ) : ( tint < .52 ? vec3( .047, .104, .098 ) : ( tint < .78 ? vec3( .057, .088, .143 ) : vec3( .087, .082, .091 ) ) ), family );
  wPart = vec4( _building.y, _building.z - lower * 48.2, floor( _frontage.w * 255. + .5 ), house + roof * 2. );
  if ( wGrid.w < -.5 ) wTint.rgb = vec3( .060, .054, .048 );
  wOrn = vec4( stone * .55 + deco * .8 + home * .25, stone * .3 + deco * .75, stone + deco + home * .5, glaze );
${kit ? `  vec4 kit = fcKitLayer[ fcKitLayerFor( family, seed, _building.z / grid.y ) ];
  wKit = vec4( 1. / kit.xyz, 1. / kit.w );` : '  wKit = vec4( 0. );'}
  if ( wGrid.w < -.5 ) wOrn.xyz = vec3( 0., 0., 1. );
}`;

const color = (kit, atlas) => /* glsl */ `
float fcSeed = wTrim.w, fcFamily = wTint.w, phHouse = step( .5, wPart.w ) * step( wPart.w, 1.5 ), fcRelief = 0., glassy = 0.;
float fcDeco = float( fcFamily > .5 && fcFamily < 1.5 ), fcModern = float( fcFamily > 3.5 );
vec4 fcBaseGrid = wGrid;
vec3 fcTrimColor = wTrim.rgb, wallShine = vec3( 0. ), wallGrain = vec3( 0., 0., 1. );
vec2 ux = dFdx( vFcUv ), uy = dFdy( vFcUv ), wide = abs( ux ) + abs( uy );
vec3 wx = dFdx( vFcBuildingWorld ), wy = dFdy( vFcBuildingWorld );
float fcPixelM = sqrt( max( dot( ux, ux ), dot( uy, uy ) ) ), detail = 1. - smoothstep( .08, .32, fcPixelM );
vec2 along = vec2( ux.x, uy.x );
float fcRiseSlope = clamp( dot( vec2( dFdx( vFcGround ), dFdy( vFcGround ) ), along ) / max( dot( along, along ), 1e-9 ), -.6, .6 );
float uvDet = ux.x * uy.y - ux.y * uy.x;
vec3 tangent = abs( uvDet ) > 1e-9 ? ( wx * uy.y - wy * ux.y ) / uvDet : vec3( 1., 0., 0. ); // one metre along the wall
diffuseColor.rgb = wInk;
if ( wPart.w > 1.5 ) { // a roof: joints and patches of gravel
  vec2 roof = ( vFcUv + fcSeed * 11. ) / 3.2, edge = min( fract( roof ), 1. - fract( roof ) ), soft = max( wide / 3.2, vec2( .0001 ) );
  float joint = 1. - smoothstep( .003, .003 + soft.x, edge.x ) * smoothstep( .003, .003 + soft.y, edge.y );
  diffuseColor.rgb *= 1. + detail * ( ( fcHash( floor( roof ) + fcSeed * 31. ) - .5 ) * .055 - joint * .08 );
}
else {
  bool shop = wGrid.z > 0. && vFcUv.y < wGrid.z && vFcUv.y > 0.;
  vec4 win = shop ? vec4( .08, .92, .12, .8 ) : wWin;
  vec2 cell = shop ? vec2( wGrid.x * 2., wGrid.z ) : wGrid.xy, g = vFcUv / cell, f = fract( g ), id = floor( g ), fw = max( wide / cell, vec2( .0001 ) );
  // Each opening starts above the ground at its own uphill edge and steps up the street with it.
  float ground = vFcGround + fcRiseSlope * ( ( id.x + .5 ) * cell.x - vFcUv.x ), rise = ground + abs( fcRiseSlope ) * cell.x * .5 * ( win.y - win.x );
  float open = ( !shop && vFcUv.y < max( wGrid.z, .8 ) ) || vFcUv.y < 0. ? 0. : 1.;
  if ( rise > .15 ) {
    win.z = max( win.z, ( rise + ( shop ? .45 : .8 ) ) / cell.y - id.y );
    if ( ( win.w - win.z ) * cell.y < .7 ) open = 0.; // too little left for a window
  }
  if ( phHouse > .5 && ( id.y + win.z ) * cell.y - ground < 2.5 ) open = 0.; // the garage and the door are there
  float far = smoothstep( .3, .75, max( fw.x, fw.y ) ), w = 0., frame = 0., sill = 0.;
  vec2 span = win.yw - win.xz;
  if ( open > .5 ) {
    float arch = shop || wGrid.w > 1.5 ? 0. : max( wGrid.w, 0. ), rx = span.x * .5, ry = min( span.y * .32, rx * cell.x / cell.y );
    vec2 reveal = vec2( .065 ) / cell;
    w = mix( fcOpening( f, win, fw * .75, cell, arch ), span.x * span.y - arch * .429204 * rx * ry, far );
    if ( far < 1. ) {
      frame = max( fcOpening( f, win + vec4( -reveal.x, reveal.x, -reveal.y, reveal.y ), fw, cell, arch ) - w, 0. ) * ( 1. - far );
      sill = fcBand( win.x - reveal.x * 1.7, win.y + reveal.x * 1.7, f.x, fw.x ) * fcBand( win.z - reveal.y * 2.4, win.z - reveal.y * .5, f.y, fw.y ) * ( 1. - far ) * ( 1. - smoothstep( .7, .95, wOrn.w ) );
    }
  }
  // Ledges, piers, the cornice and the foot of the wall.
  float localY = vFcBuildingWorld.y - wPart.x, ornament = 0., plinth = 0.;
  if ( detail > .001 ) {
    float course = fcBand( 0., .10 + .08 * fcDeco, mod( max( localY, 0. ), wGrid.y ), fcPixelM ), pier = fcBand( 0., .15 + fcDeco * .08, mod( vFcUv.x, wGrid.x * ( 2. + step( .55, fcSeed ) ) ), fcPixelM );
    ornament = clamp( max( max( course * wOrn.x, pier * wOrn.y ), fcBand( 0., fcFamily < .5 ? .56 : .38, wPart.y - localY, fcPixelM ) * wOrn.z ) * detail, 0., 1. );
    plinth = fcBand( 0., .65, localY, fcPixelM ) * detail * ( fcFamily > 1.5 && fcFamily < 2.5 ? .2 : .1 );
  }
  // Windows stand back in the wall: from the side one sees the reveal, and the wall throws the sun's shadow on the pane.
  vec3 out_ = normalize( cross( wx, wy ) ), eye = normalize( cameraPosition - vFcBuildingWorld ), wall = diffuseColor.rgb, glass = vec3( 0. ); vec2 inner = f;
  float facing = abs( dot( eye, out_ ) ), jamb = 0., jambLight = 1., shade = 0., deep = ( shop ? .25 : ( wGrid.w < -.5 ? .5 : ( fcModern > .5 ? .07 : ( phHouse > .5 ? .13 : .24 ) ) ) );
  if ( w > .004 && far < 1. ) {
    vec2 back_ = vec2( dot( eye, tangent ), eye.y ) * deep / max( facing, .12 ) / cell, sunward = vec2( dot( SUN_AT, tangent ), SUN_AT.y ) * deep / max( dot( SUN_AT, out_ ), .1 ) / cell, soft_ = max( fw * .75, vec2( .004 ) );
    inner = f - back_;
    jamb = ( 1. - fcOpening( inner, win, soft_, cell, 0. ) ) * ( 1. - far );
    float side = inner.x < win.x ? 1. : ( inner.x > win.y ? -1. : 0. );
    jambLight = side == 0. ? ( inner.y > win.w ? .42 : 1.05 ) : ( side * dot( SUN_AT, tangent ) > 0. && dot( SUN_AT, out_ ) > 0. ? .95 : .5 );
    shade = ( 1. - fcOpening( inner + sunward, win, soft_ + .01, cell, 0. ) ) * step( 0., dot( SUN_AT, out_ ) ) * ( 1. - far );
    w *= 1. - jamb;
  }
  glassy = w * ( 1. - ornament );
  if ( glassy < .995 ) {
    if ( wGrid.w > 1.5 ) wall = mix( wall, vec3( .33, .145, .095 ), step( 13.4, localY ) * step( localY, wPart.y - wPart.x - 8.6 ) ); // brick between a stone foot and a stone crown
    // rain: wide pale and dark runs down the wall, and a darker foot
    float run = sin( vFcUv.x * 1.9 + fcSeed * 40. + sin( vFcUv.y * .11 ) ) * sin( vFcUv.x * .83 + 2. );
    wall *= 1. - ( 1. - smoothstep( .15, 2.3, max( vFcUv.y, 0. ) ) ) * .075 - run * .012;
    wall = mix( wall, fcTrimColor, frame ); wall = mix( wall, fcTrimColor * 1.08, sill ); wall = mix( wall, fcTrimColor, ornament ); wall *= 1. - plinth;
    wall = mix( wall, wInk * jambLight, jamb * step( .5, open ) * ( 1. - ornament ) * fcOpening( f, win, fw, cell, 0. ) );
    // A long wall was built and painted in parts: each has its own tone, with a rain pipe between two of them.
    if ( fcModern < .5 ) { // (a wall starts at 0: a house of one part keeps its own paint)
      float part_ = vFcUv.x / ( wGrid.x * ( 4. + floor( 3. * fract( fcSeed * 23. ) ) ) ), nth = floor( part_ ), own = nth < .5 ? .5 : fcHash( vec2( nth, fcSeed * 61. ) );
      wall *= mix( vec3( 1. ), mix( vec3( .74, .74, .75 ), vec3( 1.22, 1.18, 1.10 ), own ), 1. - ornament * .5 );
      float pipe = fcBand( 0., .11, fract( part_ ) * vFcUv.x / max( part_, .01 ) - .1, fcPixelM ) * step( .3, own ); wall *= 1. - .55 * pipe * detail;
    }
${kit ? `    float kit = 1. - smoothstep( .22, .45, fcPixelM );
    if ( kit > .001 ) { // brick, stone or stucco, from the city's pictures of walls
      vec3 at = vec3( vFcUv * wKit.w + vec2( fract( fcSeed * 7.13 ), 0. ), float( fcKitLayerFor( fcFamily, fcSeed, wPart.y / wGrid.y ) ) );
      wall *= mix( vec3( 1. ), clamp( textureGrad( fcKitAlbedo, at, ux * wKit.w, uy * wKit.w ).rgb * wKit.xyz, vec3( .2 ), vec3( 2.5 ) ), kit );
      wall = mix( wall, vec3( dot( wall, vec3( .3, .55, .15 ) ) ) * vec3( 1.10, 1., .84 ), .75 * smoothstep( .45, .7, 1. - wall.b / max( wall.r, .001 ) ) * smoothstep( .45, .6, wall.g / max( wall.r, .001 ) ) ); // (yellow brick and shingles gray with the weather; red brick stays red)
      if ( fcPixelM < .03 ) wallGrain = vec3( ( textureGrad( fcKitDetail, at, ux * wKit.w, uy * wKit.w ).xy * 2. - 1. ) * ( 1. - glassy ) * smoothstep( .03, .02, fcPixelM ), 1. );
    }` : ''}
  }
  if ( glassy > .004 ) {
    vec3 back = reflect( -eye, out_ );
    float tone = fcHash( id * 1.7 + 3.1 + fcSeed * 29. );
    vec2 shift = clamp( vec2( dot( eye, tangent ), eye.y ) / max( facing, .28 ), vec2( -1.5 ), vec2( 1.5 ) ), pane = ( inner - win.xz ) / max( span, vec2( .05 ) ), roomUv = pane - shift * vec2( .09, .065 ) * ( 1. - far );
    glass = mix( vec3( .038, .052, .065 ), vec3( .074, .087, .092 ), tone );
    glass = mix( glass, wTint.rgb * ( .7 + tone * .55 ), .64 + .13 * fcModern );
    glass *= mix( .65, 1., smoothstep( .02, .18, roomUv.x ) * ( 1. - smoothstep( .82, .98, roomUv.x ) ) );
    if ( shop ) {
      if ( far < .99 ) glass = mix( glass, fcShopRoom( ( inner - win.xz ) * cell, span * cell, shift, fract( fcSeed * 7.77 + fcHash( id + 3.7 ) ), max( fw.x * cell.x, fw.y * cell.y ), wPart.y > 26. && fcSeed < .7 ? 0. : .7 ) * .3, 1. - far );
    }
${atlas ? `    else if ( far < .985 ) { // a room, in the proportions it was baked for
      vec2 room = fcAtlasCell( id, fcFamily, fcSeed ), nominal = fcAtlasNominal( room.y ), size = span * cell, k;
      float aspect = ( size.x / max( size.y, .05 ) ) / ( nominal.x / nominal.y );
      k.x = clamp( sqrt( aspect ), .8, 1.14 ); k.y = clamp( k.x / aspect, .8, 1.14 ); k.x = clamp( k.y * aspect, .8, 1.14 );
      vec2 ax = ux / size * k, ay = uy / size * k; float inner = 1. - 2. * FC_ATLAS_GUARD;
      vec2 at = fcAtlasUv( room, clamp( .5 + ( pane - .5 ) * k, vec2( -.07 ), vec2( 1.07 ) ), log2( max( length( ax ), length( ay ) ) * inner * FC_ATLAS_CELL_PX + 1e-6 ) );
      glass = mix( glass, textureGrad( fcWindowDay, at, ax * inner / FC_ATLAS_CELLS, ay * inner / FC_ATLAS_CELLS ).rgb * FC_ATLAS_TRANSMISSION, 1. - smoothstep( .45, .985, far ) );
    }` : ''}
    if ( !shop && wGrid.w > -.5 ) { // blinds and curtains: pale cloth, let down as far as somebody liked
      float who = fcHash( id * 2.3 + fcSeed * 53. ), down = who > .46 ? .18 + .8 * fract( who * 9.7 ) : 0., soft_ = fw.y / max( span.y, .05 );
      vec3 cloth = mix( vec3( .36, .345, .31 ), vec3( .25, .225, .185 ), fract( who * 31. ) ) * ( .93 + .07 * sin( pane.y * span.y * cell.y * 40. ) * detail );
      glass = mix( glass, cloth, mix( smoothstep( 1. - down - soft_, 1. - down + soft_, pane.y ), .3, far ) );
    }
    glass *= 1. - .45 * shade; if ( wGrid.w < -.5 ) glass *= .5; // (bronze glass)
    // Some rooms have their lamps on by day too.
    float lamp = fcHash( id + vec2( floor( wOrn.w * 31. ) * 17. + fcSeed * 79., fcSeed * 137. ) ), many = mix( .36, .2, wOrn.w ) * ( .2 + .9 * fcHash( floor( id / vec2( 5., 3. ) ) + 7.3 + fcSeed * 43. ) );
    wallShine = shop ? glass * .15 : LAMPS * mix( step( 1. - many, lamp ) * mix( .4, 1., fract( lamp * 13.7 ) ), many * .5, far ) * ( wGrid.w < -.5 ? .35 : 1. );
    vec2 rim = min( roomUv, 1. - roomUv );
    glass *= 1. - ( 1. - smoothstep( 0., .08, min( rim.x, rim.y ) ) ) * ( 1. - far ) * .24;
    // The sky in the pane: above the roof line one reflection runs over many rooms.
    float skyline = smoothstep( .02, .42, back.y + localY * .002 ), oblique = 1. - min( facing, 1. ), coating = fcModern * ( shop ? .35 : ( wGrid.w < -.5 ? .15 : 1. ) );
    float o3 = oblique * oblique * oblique, veil = ( .053 + .16 * coating + .24 * o3 ) * .96;
    vec3 sky = mix( mix( vec3( .58, .70, .85 ), fogColor, .55 ), vec3( .25, .46, .75 ), smoothstep( .15, .78, back.y ) );
    vec2 q = back.xz * 8. + back.y * 3.;
    wallShine += sky * mix( vec3( 1. ), wTint.rgb * 10., .48 * coating ) * mix( .22, .72 + .49 * fcNoise( q ), skyline ) * ( 1. + ( tone - .5 ) * ( 1. - far ) * .16 ) * veil;
    glass *= 1. - min( .82, veil * 2.35 );
#ifdef EVEN_SKY
    wallShine += dot( evenSky( back ), vec3( .33 ) ) * vec3( 1., .93, .84 ) * envMapIntensity * ( .04 + .3 * o3 * oblique * oblique ); // (the street across, not only sky)
#endif
    if ( far < .99 && detail > .001 ) { // sash bars
      float code = shop ? 57. : wPart.z, bottomCols = 1. + mod( code, 4. ), upperCols = 1. + mod( floor( code / 4. ), 4. ), meeting = mod( floor( code / 16. ), 4. ), bars = 0.;
      float rail = meeting < 1.5 ? .48 : ( meeting < 2.5 ? .68 : .80 ), cols = meeting > .5 && pane.y > rail ? upperCols : bottomCols, bar = floor( pane.x * cols + .5 ), thick = phHouse > .5 || ( fcFamily > 2.5 && fcFamily < 3.5 ) ? .019 : .011;
      vec2 soft = fw / max( span, vec2( .05 ) );
      if ( bar > .5 && bar < cols - .5 ) bars = fcLine( bar / cols, pane.x, thick, soft.x );
      if ( meeting > .5 ) bars = max( bars, fcLine( rail, pane.y, thick * 1.2, soft.y ) );
      if ( mod( floor( code / 64. ), 2. ) > .5 ) bars = max( bars, fcLine( ( 1. + rail ) * .5, pane.y, thick, soft.y ) );
      if ( code > 127.5 ) bars = max( bars, fcLine( rail * .5, pane.y, thick, soft.y ) );
      bars *= ( 1. - far ) * detail;
      glass = mix( glass, fcTrimColor, bars ); wallShine *= 1. - bars;
    }
  }
  diffuseColor.rgb = mix( wall, max( glass - .03, 0. ), glassy * .94 ); // (matte light has a pale sheen of about .03, which glass has not)
}`;

const NORMAL = /* glsl */ `
wallGrain.xy *= 1. - phPlain;
if ( dot( wallGrain.xy, wallGrain.xy ) > 0. ) { // the grain of brick and stone, near the car
  vec3 side = mat3( viewMatrix ) * tangent, up = mat3( viewMatrix ) * vec3( 0., 1., 0. );
  normal = normalize( normal + side * wallGrain.x + up * wallGrain.y );
}`;

/** Both programs of the light walls. full: the finished text of the city's own wall program. */
export function wallPrograms(full, vertex, fragment, even, { kit = true, atlas = true } = {}) {
  const put = (text, at, next) => { if (!text.includes(at)) throw new Error(`three.js has changed: ${at}`); return text.replace(at, () => next); };
  // Each optional loader installs its own shader parts. Keep the painted walls, shop displays and glass without them.
  const layer = kit ? part(full, 'int fcKitLayerFor(') : '';
  const rooms = atlas ? ROOM_PARTS.map((n) => part(full, n)) : [];
  const pixels = [...PIXEL_PARTS.map((n) => part(full, n)), layer, ...rooms].join('\n');
  let v = put(vertex, '#include <common>', `#include <common>\nattribute vec4 _facade, _frontage, _ground; attribute highp vec4 _building;${kit ? ' uniform vec4 fcKitLayer[ 6 ];' : ''}\n${FLAT.replaceAll('VARY', 'varying')}\n${PAINT}\n${CORNER_PARTS.map((n) => part(full, n)).join('\n')}\n${layer}`);
  v = put(v, '#include <color_vertex>', ''); v = put(v, '#include <begin_vertex>', '#include <begin_vertex>' + corners(kit));
  let f = put(fragment, '#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${kit ? 'uniform highp sampler2DArray fcKitAlbedo, fcKitDetail;' : ''}${atlas ? ' uniform sampler2D fcWindowDay;' : ''}\n#define LAMPS vec3( .046, .036, .025 )
#define SUN_AT vec3( ${SUN.map((n) => n.toFixed(5)).join(', ')} )
${even ? '#define EVEN_SKY\n' : ''}${FLAT.replaceAll('VARY', 'varying')}\n${PAINT}\n${atlas ? constants(full) : ''}\n${pixels}`);
  f = put(f, '#include <color_fragment>', color(kit, atlas) + DOORS);
  f = put(f, '#include <normal_fragment_maps>', NORMAL);
  f = put(f, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += wallShine * glassy;');
  return { vertex: v, fragment: f };
}

const LEFT_OUT = ['fcRoomDay', 'fcRoomNight', 'fcWindowNight'];
/** shared: the city's surface materials with their pictures (loadSurfaces). Its walls get the light program. Call before the first frame. */
export function lightWalls(shared) {
  const m = shared.buildingFlat, before = m.onBeforeCompile, name = m.customProgramCacheKey.bind(m);
  matte(m);
  m.onBeforeCompile = function (shader, renderer) {
    const { vertexShader, fragmentShader } = shader;
    before.call(this, shader, renderer);
    const even = T.ShaderChunk.envmap_physical_pars_fragment.includes('vec3 evenSky(');
    const made = wallPrograms(shader.fragmentShader, vertexShader, fragmentShader, even, {
      kit: !!shader.uniforms.fcKitLayer, atlas: !!shader.uniforms.fcWindowDay,
    });
    shader.vertexShader = made.vertex; shader.fragmentShader = made.fragment;
    for (const name of LEFT_OUT) { shader.uniforms[name]?.value?.image?.close?.(); delete shader.uniforms[name]; }
  };
  m.customProgramCacheKey = () => name() + ':phone-look:walls:7';
  m.needsUpdate = true;
}
