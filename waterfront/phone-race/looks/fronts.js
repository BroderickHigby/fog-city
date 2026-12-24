// The Ferry Building and the pier fronts of the phone race, from flat walls and one material (no pictures but the
// road's 512 px one for stains). Openings are really deep: the eye's ray goes on into the wall, meets the side of the
// opening or the glass, and the sun's ray from there says whether it is in the shade. So no shadow map is needed.
import * as T from 'three';
import { cityWalls, createWalls, ferryBuilding } from './fronts-kit.mjs';
import blankWalls from './blank-walls.json';
import { SUN } from './sky-light.mjs';
import { loadPicture } from './picture.js';

const OPENINGS = /* glsl */ `
// One opening: half its width, its foot, its top (of an arch: where the round part begins), 1 for an arch. All convex.
float edgeOf( vec2 q, vec4 o ) { // metres to its edge, negative inside
  float d = q.y > o.z ? ( o.w > .5 ? length( vec2( q.x, q.y - o.z ) ) - o.x : max( abs( q.x ) - o.x, q.y - o.z ) ) : max( abs( q.x ) - o.x, o.w > .5 ? -1e3 : q.y - o.z );
  return max( d, o.y - q.y );
}
float leave( vec2 q, vec2 v, vec4 o ) { // how much of v a ray from q, inside, goes until it meets a side
  float t = ( o.x - sign( v.x ) * q.x ) / max( abs( v.x ), 1e-4 );
  if ( q.y + v.y * t > o.z ) {
    if ( o.w > .5 ) { vec2 c = vec2( q.x, q.y - o.z ); float a = dot( v, v ), b = dot( c, v ); t = ( sqrt( max( b * b - a * ( dot( c, c ) - o.x * o.x ), 0. ) ) - b ) / a; }
    else t = ( o.z - q.y ) / v.y;
  }
  return max( v.y < 0. ? min( t, ( o.y - q.y ) / v.y ) : t, 0. );
}
void take( inout float d, inout vec4 shape, inout vec2 inner, vec2 q, vec4 o ) { float e = edgeOf( q, o ); if ( e < d ) { d = e; shape = o; inner = q; } }
float bays( float x, float len, float want, out float id, out float size ) { float n = max( 1., floor( len / want + .5 ) ); size = len / n; id = floor( x / size ); return ( fract( x / size ) - .5 ) * size; }
// Metres to the nearest opening of this wall (negative: inside), and that opening: its shape, and p in its own metres.
// what: 1 window, 2 open passage, 3 dark gap; deep: metres
float opening( vec2 p, vec2 size, float look, out float what, out float deep, out vec2 inner, out vec4 shape, out float id ) {
  float d = 1e3, w, y = p.y; what = 1.; deep = .5; inner = p; shape = vec4( 1. ); id = 0.;
  if ( look < 1.5 ) { // the wings: an arcade below, tall arched windows above
    float x = bays( p.x, size.x, 4.13, id, w );
    take( d, shape, inner, vec2( x, y ), vec4( 1.5, .0, 3.25, 1. ) ); take( d, shape, inner, vec2( x, y ), vec4( 1.3, 6.3, 10.6, 1. ) );
    if ( shape.y < 1. ) { what = 2.; deep = 1.6; } else deep = .75;
  } else if ( look < 2.5 ) { // the hall: three great arches over three wide doors, small bays at the ends
    float u = p.x - size.x * .5, k = clamp( floor( u / 9.6 + .5 ), -1., 1. ), x = u - k * 9.6, e = u - sign( u ) * 18.3;
    take( d, shape, inner, vec2( x, y ), vec4( 3.2, 6.4, 8.55, 1. ) ); take( d, shape, inner, vec2( x, y ), vec4( 3.2, .0, 4.4, 0. ) );
    take( d, shape, inner, vec2( e, y ), vec4( 1.7, 5.2, 5.6, 1. ) ); take( d, shape, inner, vec2( e, y ), vec4( 1.7, .0, 4.2, 0. ) );
    take( d, shape, inner, vec2( abs( e ) < .72 ? e : e - sign( e ) * 1.44, y ), vec4( .56, 9.2, 11.3, 0. ) );
    id = k + 4.; if ( shape.y < 1. ) { what = 2.; deep = 2.4; } else deep = 1.;
  } else if ( look < 3.5 ) { // the tower's shaft: three small windows
    float x = p.x - size.x * .5;
    take( d, shape, inner, vec2( x, y ), vec4( .35, 30.6, 32.6, 0. ) ); take( d, shape, inner, vec2( x - sign( x ) * 3.1, y ), vec4( .3, 25.6, 27.8, 0. ) );
  } else if ( look < 4.5 ) { // open colonnade
    float edge = size.x > 5. ? size.x * .17 : 0., x = bays( p.x - edge, size.x - 2. * edge, size.x > 5. ? 1.75 : 1.2, id, w ); what = 3.; deep = 1.5;
    take( d, shape, inner, vec2( x, y ), vec4( w * .5 - .26, .9, size.y - .8, 0. ) ); d = max( d, max( edge - p.x, p.x - size.x + edge ) );
  } else if ( look < 5.5 ) { // square lights under the tower's cornice
    float x = bays( p.x - 1.2, size.x - 2.4, 1.42, id, w ); what = 3.; deep = .4;
    take( d, shape, inner, vec2( x, y ), vec4( .42, .45, 1.35, 0. ) ); d = max( d, max( 1.2 - p.x, p.x - size.x + 1.2 ) );
  } else if ( look < 6.5 ) { // pier offices: pairs of tall windows below, a row of small ones above
    float x = bays( p.x, size.x, 5.4, id, w ); deep = .42;
    take( d, shape, inner, vec2( x - sign( x ) * .95, y ), vec4( .52, 6., 7.7, 0. ) );
    if ( mod( id, 5. ) == 2. ) take( d, shape, inner, vec2( x, y ), vec4( 1.9, .0, 4.3, 0. ) ); else take( d, shape, inner, vec2( x - sign( x ) * 1.05, y ), vec4( .8, 1.15, 4.3, 0. ) );
  } else if ( look < 7.5 ) { // a pier's great door
    take( d, shape, inner, vec2( p.x - size.x * .5, y ), vec4( 4.6, .0, 5.6, 1. ) ); deep = 2.6;
  } else if ( look > 10.5 && look < 11.5 ) { // towers: deep punched windows, bands of glass, or all glass
    float own = fract( sin( floor( size.y ) * 12.9898 + dot( floor( vKind.yzw * 255. + .5 ), vec3( 3.1, 7.7, 1.3 ) ) ) * 4375.85 ), floor_ = floor( ( y - 5.4 ) / 3.7 ), foot = 5.4 + floor_ * 3.7, lid = size.y - 1.6 - foot;
    float x = bays( p.x, size.x, own < .45 ? 2.9 : own < .7 ? 5.8 : 1.6, id, w ); id += floor_ * 17.; vec4 o;
    if ( y < 5.4 ) { o = vec4( w * .5 - .35, .0, 4.3, 0. ); deep = 1.2; what = 2.; foot = 0.; }
    else if ( own < .45 ) { o = vec4( w * .5 - .38, .75, min( 3.15, lid ), 0. ); deep = .5; }
    else if ( own < .7 ) { o = vec4( w * .5 - .12, 1., min( 2.95, lid ), 0. ); deep = .3; }
    else { o = vec4( w * .5 - .07, .55, min( 3.62, lid ), 0. ); deep = .1; }
    take( d, shape, inner, vec2( x, y - foot ), o ); d = max( d, max( .5 - p.x, p.x - size.x + .5 ) );
  } else if ( look > 11.5 ) { // blocks of a few storeys: sash windows over tall openings at the street
    float own = fract( sin( floor( size.y ) * 7.13 + dot( floor( vKind.yzw * 255. + .5 ), vec3( 3.1, 7.7, 1.3 ) ) ) * 4375.85 ), tall = 3.4 + .5 * own, floor_ = floor( ( y - 4.4 ) / tall ), foot = 4.4 + floor_ * tall;
    float x = bays( p.x - .6, size.x - 1.2, 2.7 + 1.5 * own, id, w ); vec4 o = vec4( .62 + .3 * own, .85, min( 2.75, size.y - 1.1 - foot ), 0. ); deep = .28;
    if ( y < 4.4 ) { o = vec4( w * .5 - .4, .35, 3.4, 0. ); deep = .4; foot = 0.; } else id += floor_ * 17.;
    take( d, shape, inner, vec2( x, y - foot ), o ); d = max( d, max( .6 - p.x, p.x - size.x + .6 ) );
  } else if ( look > 9.5 ) { // a plain long side with a row of windows
    float x = bays( p.x, size.x, 3.2, id, w ); take( d, shape, inner, vec2( x, y ), vec4( 1.2, size.y * .3, min( size.y * .78, size.y * .3 + 4.6 ), 0. ) ); deep = .15;
  }
  return d;
}`;

const FACADE = /* glsl */ `
float frontSun = 1., frontGlass = 0.; vec3 frontGlow = vec3( 0. );
{
  float look = floor( vKind.x * 255. + .5 );
  vec2 p = vWall.xy, size = vWall.zw; vec3 N = normalize( vFaceN );
  float far = length( vAt - cameraPosition ), px = max( max( fwidth( p.x ), fwidth( p.y ) ), .002 ), near = 1. - smoothstep( 25., 90., far );
  vec3 stain = texture2D( frontMap, vec2( p.x + vAt.x * .13, p.y ) * .043 ).rgb, streaks = texture2D( frontMap, vec2( ( p.x + vAt.z ) * .21, p.y * .017 ) ).rgb, grain = texture2D( frontMap, p * .31 ).rgb;
  vec3 stone = vKind.yzw * vKind.yzw * ( .84 + .3 * stain.g ) * ( .93 + .14 * streaks.g ) * ( 1. + ( grain.r - .5 ) * .16 * near );
  bool upright_ = abs( N.y ) < .3, ferry = look < 5.5 && look > .5;
  if ( ferry ) { // Colusa sandstone: warm, darker where rain runs and at the foot
    stone *= vec3( 1.10, 1., .86 ) * ( .90 + .20 * smoothstep( .25, .75, stain.g ) );
    float run = smoothstep( .45, .8, streaks.g ); stone *= 1. - .15 * run * smoothstep( 9., 0., size.y - p.y ); stone *= mix( vec3( .66, .62, .58 ), vec3( 1. ), smoothstep( -.6, 1.7, p.y + stain.r ) );
  }
  if ( look > 7.5 && look < 8.5 ) stone *= .8 + .4 * stain.g;
  else if ( upright_ ) {
    vec3 A = vec3( N.z, 0., - N.x ); // along the wall, the way p.x grows: to the right for someone in front of it
    vec3 to = normalize( vAt - cameraPosition ); float in_ = max( - dot( to, N ), .04 );
    vec2 slide = vec2( dot( to, A ), to.y ) / in_, sunward = vec2( dot( sunDir, A ), sunDir.y ) / max( dot( sunDir, N ), .05 );
    float sunlit = step( .0, dot( sunDir, N ) );
    float what, deep, id; vec2 inner; vec4 shape; float d = opening( p, size, look, what, deep, inner, shape, id );
    float open = ( look < .5 || ( look > 8.5 && look < 9.5 ) ) ? 0. : clamp( .5 - d / px, 0., 1. );
    // --- the wall itself ---
    if ( look > .5 && look < 2.5 || look > 5.5 && look < 7.5 ) {
      float course = look < 2.5 ? .62 : .72, joint = abs( mod( p.y, course ) - .5 * course ) - .5 * course;
      stone *= 1. - .30 * clamp( ( .025 + joint ) / px + .5, 0., 1. ) * smoothstep( .12, .02, px );
      stone *= 1. - .22 * smoothstep( 1.1, .0, p.y ) * ( .5 + stain.g ); // splashes at the foot
    }
    if ( look > 9.5 ) { // a course of stone above the street floor, a cap at the top, and rain marks below it
      stone *= 1. - .25 * clamp( ( .05 - abs( p.y - ( look > 11.5 ? 4.0 : 5. ) ) ) / px + .5, 0., 1. ) * step( 10.5, look ); stone *= 1. + .12 * step( size.y - .55, p.y );
      stone *= 1. - .22 * smoothstep( 7., 0., size.y - p.y ) * streaks.r; stone *= .82 + .18 * smoothstep( 0., 3., p.y );
    }
    if ( look > .5 && look < 2.5 ) { // raised ring round each arch, and a band between the storeys
      float ring = clamp( ( .42 - d ) / px + .5, 0., 1. ) * step( 0., d ); float lip = clamp( ( .06 - abs( d - .42 ) ) / px + .5, 0., 1. );
      if ( look < 1.5 || p.y > 4.6 ) { stone *= 1. + .10 * ring; stone *= 1. - .42 * lip; }
      float band = step( 5.0, p.y ) * step( p.y, 5.7 ); if ( look < 1.5 ) { stone *= 1. + .08 * band; stone *= 1. - .4 * smoothstep( .5, 0., 5.0 - p.y ) * step( p.y, 5.0 ); }
    }
    if ( look > 1.5 && look < 2.5 ) { // pairs of round columns between the arches
      float m = size.x * .5, c = 1e3; vec2 at_ = vec2( abs( p.x - m ), p.y );
      for ( int i = 0; i < 3; i ++ ) { float cx = i == 0 ? 4.8 : i == 1 ? 14.4 : 21.4; c = min( c, abs( abs( at_.x - cx ) - .62 ) ); }
      float r = c / .44; if ( r < 1. && p.y > 1.4 ) { float side = sqrt( max( 1. - r * r, min( 6. * px, 1. ) ) ); stone *= mix( .5, 1.16, side ); frontSun *= mix( .35, 1., side ); open = 0.; }
      if ( c < .62 && ( p.y < 1.4 || p.y > 11.5 ) ) { stone *= 1.08; open = 0.; }
    }
    if ( look > 2.5 && look < 3.5 ) { // the clock, and flat pilasters at the corners
      vec2 q = vec2( p.x - size.x * .5, p.y - 39.6 ); float r = length( q ), a = atan( q.x, q.y );
      float edge = min( p.x, size.x - p.x ); stone *= 1. - .3 * clamp( ( .05 - abs( edge - 1.35 ) ) / px + .5, 0., 1. );
      if ( r < 4.2 ) {
        float hour = abs( fract( a / 6.28319 * 12. + .5 ) - .5 ) / 12. * 6.28319 * r, minute = abs( fract( a / 6.28319 * 60. + .5 ) - .5 ) / 60. * 6.28319 * r;
        vec3 dial = vec3( .56, .54, .48 ); float ink = max( step( hour, .17 ) * step( 2.75, r ) * step( r, 3.45 ), step( minute, .05 ) * step( 3.5, r ) * step( r, 3.72 ) );
        ink = max( ink, step( abs( r - 3.78 ), .05 ) ); ink = max( ink, step( abs( r - 2.62 ), .04 ) );
        vec2 h = vec2( sin( 3.9 ), cos( 3.9 ) ), m = vec2( sin( 5.0 ), cos( 5.0 ) );
        ink = max( ink, step( abs( q.x * h.y - q.y * h.x ), .16 ) * step( 0., dot( q, h ) ) * step( r, 2.0 ) ); ink = max( ink, step( abs( q.x * m.y - q.y * m.x ), .1 ) * step( 0., dot( q, m ) ) * step( r, 3.2 ) );
        dial = mix( dial, vec3( .03 ), ink * .92 );
        stone = r < 3.85 ? dial : stone * ( r < 4.05 ? .55 : 1.05 );
      }
    }
    if ( look > 3.5 && look < 4.5 ) { float w = abs( fract( ( inner.x ) * 1.9 ) - .5 ); stone *= .92 + .1 * w; }
    // shade under whatever hangs over this wall
    float down = size.y - p.y, hang = look > 8.5 && look < 9.5 ? 0. : look < 2.5 && look > .5 ? 1.1 : .8;
    frontSun *= mix( .22, 1., smoothstep( hang * .85, hang * 1.15, down * step( .01, hang ) + ( hang < .01 ? 1. : 0. ) ) );
    // --- into the opening ---
    if ( open > 0. ) {
      vec2 way = slide * deep, back = sunward * deep; float t = leave( inner, way, shape );
      vec3 seen; float lit, glassy = 0.;
      if ( t < 1. ) { // the side of the opening: in the sun, where a step toward the sun leads into the open and meets no other side
        lit = sunlit * step( edgeOf( inner + way * t + sunward * max( deep * t, .12 ), shape ), 0. ) * .75; seen = stone * .8;
      } else {
        vec2 in2 = inner + way; float e = edgeOf( in2, shape ); lit = sunlit * step( edgeOf( in2 + back, shape ), 0. );
        if ( what > 2.5 ) { seen = stone * .16; lit *= .5; }
        else {
          // bars, frames, and what stands behind the glass
          vec2 pane = what > 1.5 ? vec2( 1.6, 2.6 ) : look > 10.5 && look < 11.5 ? vec2( 90. ) : look > 5.5 ? vec2( .62, .95 ) : vec2( .66, .86 );
          vec2 g = abs( fract( in2 / pane ) - .5 ) * pane; float bar = max( clamp( ( .035 - ( .5 * pane.x - g.x ) ) / px + .5, 0., 1. ), clamp( ( .035 - ( .5 * pane.y - g.y ) ) / px + .5, 0., 1. ) );
          bar = max( bar, clamp( ( .09 + e ) / px + .5, 0., 1. ) ); bar *= mix( .35, 1., smoothstep( .16, .03, px ) );
          if ( look < 2.5 && what < 1.5 ) bar = max( bar, max( clamp( ( .11 - abs( in2.y - ( look < 1.5 ? 10.6 : 8.55 ) ) ) / px + .5, 0., 1. ), clamp( ( .07 - abs( abs( in2.x ) - ( look < 1.5 ? .43 : 1.07 ) ) ) / px + .5, 0., 1. ) ) ); // the heavy frame, seen from far
          float room = fract( sin( dot( vec2( id, shape.y ), vec2( 12.99, 78.2 ) ) ) * 43758.5 );
          seen = vec3( .020, .024, .026 ) + vec3( .05, .04, .026 ) * room * smoothstep( 1.6, -.4, abs( in2.x ) );
          if ( what > 1.5 ) { seen = vec3( .028, .024, .02 ); frontGlow += open * vec3( 1., .62, .3 ) * .055 * smoothstep( .5, 1., room ) * ( 1. - bar ); }
          vec3 frame_ = what > 1.5 ? vec3( .05, .06, .058 ) : look > 5.5 ? vec3( .10, .15, .14 ) : vec3( .20, .205, .185 );
          glassy = 1. - bar; seen = mix( seen, frame_, bar );
          vec3 r = reflect( to, N ); float mirror = ( ( look > 10.5 && look < 11.5 ? .20 : look > 2.5 ? .07 : what > 1.5 ? .08 : .24 ) + .7 * pow( 1. - in_, 4. ) ) * glassy;
          float cloud = texture2D( frontMap, r.xz / ( r.y + .35 ) * .11 + room * .3 ).g; // each pane hangs a little askew
          frontGlow += open * mirror * mix( mix( vec3( .52, .63, .74 ), vec3( .16, .30, .55 ), smoothstep( .0, .6, r.y ) ), vec3( .80, .84, .88 ), .6 * smoothstep( .45, .7, cloud ) ) * ( .45 + .75 * room );
        }
      }
      stone = mix( stone, seen, open ); frontSun = mix( frontSun, mix( .10, 1., lit ), open ); // (.10: what the sunny ground and the other side throw back)
      frontGlass = open * glassy;
    }
  }
  diffuseColor.rgb = stone;
}`;

/** The material of all fronts. */
export function frontMaterial(map) {
  const material = new T.MeshStandardMaterial({ name: 'phone-fronts', roughness: .88 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.frontMap = { value: map };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 wall, kind; varying vec4 vWall, vKind; varying vec3 vFaceN, vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall; vKind = kind; vFaceN = normal; vAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vWall, vKind; varying vec3 vFaceN, vAt; uniform sampler2D frontMap;\nconst vec3 sunDir = vec3( ${SUN.map((v) => v.toFixed(5)).join(', ')} );\n${OPENINGS}`)
      .replace('#include <color_fragment>', FACADE)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += frontGlow;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= frontSun; reflectedLight.directSpecular *= frontSun;');
  };
  material.customProgramCacheKey = () => 'phone-look:fronts:6';
  return material;
}

/** Add the Ferry Building and the facades over the street's blank walls. Returns { group, update(), dispose(), info() }. */
export async function build({ scene, ground, shadows = true }) {
  const map = await loadPicture(), group = new T.Group(), drop = function () { this.array = null; }, material = frontMaterial(map), over = frontMaterial(map);
  Object.assign(over, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 });
  let corners = 0;
  function add(name, walls, paint, casts) {
    const g = new T.BufferGeometry(), put = (key, list, n, normalized) => { const a = new T.BufferAttribute(list, n, normalized); g.setAttribute(key, a); return a; };
    const kind = Uint8Array.from(walls.kind, (v, i) => (i % 4 === 0 ? v : Math.round(Math.sqrt(v) * 255)));
    const all = [put('position', new Float32Array(walls.position), 3), put('normal', Int8Array.from(walls.normal, (v) => Math.round(v * 127)), 3, true), put('wall', new Float32Array(walls.wall), 4), put('kind', kind, 4, true)];
    g.computeBoundingSphere(); g.computeBoundingBox(); all.forEach((a) => a.onUpload(drop));
    const mesh = new T.Mesh(g, paint);
    mesh.name = name; mesh.matrixAutoUpdate = false; mesh.castShadow = shadows && casts; mesh.receiveShadow = shadows; group.add(mesh); corners += walls.position.length / 3;
  }
  const ferry = createWalls(), city = createWalls();
  ferryBuilding(ferry); add('phone-fronts', ferry, material, true);
  cityWalls(city, blankWalls, ground); add('phone-city-walls', city, over, false);
  group.name = 'phone-fronts'; scene.add(group);
  return { group, update() {}, dispose() { group.removeFromParent(); group.children.forEach((m) => m.geometry.dispose()); material.dispose(); over.dispose(); }, info: () => ({ MB: +(corners * 35 / 1e6).toFixed(2), triangles: corners / 3, draws: group.children.length }) };
}
