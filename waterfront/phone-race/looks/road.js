// The road of the phone race: worn gray asphalt, paint, gutter and curbs, matched to street photos of The Embarcadero.
// Two meshes and one 512 px picture. All the paint is drawn in the shader from three numbers a corner carries: metres
// from the right curb, metre of the race, and metres to the next crossing. So it stays sharp close up and costs no memory.
import * as T from 'three';
import { STONE, bands } from './concrete.mjs';
import { crossings, curbShape, finder, inPieces, roadShape } from './road-shape.mjs';
import { drawStretches } from '../stretches.mjs';
import { loadPicture, PICTURE_BYTES, PLAIN_READ } from './picture.js';

const HEAD = /* glsl */ `
varying vec4 vRoad; varying vec2 vAt; varying float vFar, vBroad;
uniform sampler2D roadMap;` + PLAIN_READ;
const VERTEX = /* glsl */ `#include <begin_vertex>
vRoad = road; vAt = position.xz; vFar = - ( modelViewMatrix * vec4( position, 1. ) ).z;
{ // slow changes along the road, worked out at the corners
  float at = road.y / 17. + road.x * .05, i = floor( at ), f = fract( at ); f *= f * ( 3. - 2. * f );
  vBroad = .5 + .30 * ( mix( fract( sin( i * 12.9898 ) * 43758.5 ), fract( sin( ( i + 1. ) * 12.9898 ) * 43758.5 ), f ) - .5 );
}`;

// a line of width w at distance d from its middle; px: metres in one pixel
const LINES = /* glsl */ `
float line( float d, float w, float px ) { return clamp( ( w * .5 - abs( d ) ) / px + .5, 0., 1. ) * min( 1., w / px + .15 ); }
float span( float v, float a, float b, float px ) { return clamp( ( v - a ) / px + .5, 0., 1. ) * clamp( ( b - v ) / px + .5, 0., 1. ); }
float dash( float s, float on, float period, float px ) {
  float m = mod( s, period ), hard = span( m, 0., on, px );
  return mix( hard, on / period, smoothstep( period * .25, period * .6, px ) );
}`;

const CURB_M = 420; // further away a curb is thinner than a pixel
const BIKES_END = 2026; // metre of the race where the bike lane ends: the road gets too narrow for it
const ROAD = /* glsl */ `
#define BIKES_END ${BIKES_END}.
float d = vRoad.x, s = vRoad.y, ahead = vRoad.z, code = abs( vRoad.w ), width = mod( code, 100. );
bool lights = code > 100., oneWay = vRoad.w > 0., crossing = ahead < 0.;
bool bikes = oneWay && width > 11. && s < BIKES_END; // the bike lane of The Embarcadero
float pd = max( fwidth( d ), .002 ), ps = max( fwidth( s ), .002 );
float close = 1. - smoothstep( 18., 60., vFar );
float level = plainLevel( vAt ), broad = vBroad; vec3 wide = plain( roadMap, vAt.yx, .043, level ), fine = vec3( .5 );
if ( close > 0. ) fine = plain( roadMap, vAt, .5, level );
float grain = ( fine.r - .5 ) * close, left = width - d;

// Aged asphalt: warm mid gray, lighter where tires polish it, darker where oil drips between them.
float tone = .106 * ( 1. + ( wide.g - .5 ) * .5 + ( broad - .5 ) * .42 + grain * .95 );
float lane0 = oneWay ? ( bikes ? 3.9 : 2.3 ) : 2.35, lanes = oneWay ? ( width > 12. ? 3. : width > 9. ? 2. : 1. ) : ( width > 14. ? 4. : 2. );
float edge0 = oneWay ? .5 : lane0, laneW = ( width - lane0 - edge0 ) / lanes, inLane = ( d - lane0 ) / laneW, lane = floor( inLane );
float mid = abs( fract( inLane ) - .5 ) * laneW, onLane = step( 0., inLane ) * step( inLane, lanes );
if ( ! crossing ) {
  float oil = 1. - smoothstep( .15, .75, mid ), track = 1. - smoothstep( .1, .45, abs( mid - .82 ) );
  tone *= 1. - onLane * oil * ( .16 + .24 * wide.g ) + onLane * track * .11;
  tone *= 1. - .10 * ( 1. - onLane ) * smoothstep( .35, .8, wide.g ); // drips under parked cars
}
// Utility cuts: long patches with their own tone, one here and there.
float plot = floor( s / 23. ), dice = fract( sin( plot * 12.9898 + lane * 78.233 ) * 43758.5453 );
float rimOf = 0.; // the tar around a patch
if ( dice > .5 ) {
  float a = mod( s, 23. ), patchOn = 1., from = 3. + dice * 4., to = from + 2.5 + 12. * fract( dice * 17. ), x0 = .14 * laneW, x1 = ( .62 + .3 * fract( dice * 31. ) ) * laneW, x = fract( inLane ) * laneW;
  // (how far inside the patch: its edge is sealed with a line of tar as wide as a hand)
  float inA = min( a - from, to - a ), inX = min( x - x0, x1 - x ); patchOn = clamp( inA / ps + .5, 0., 1. ) * clamp( inX / pd + .5, 0., 1. );
  rimOf = max( line( inA, .05, ps ) * step( -.05, inX ), line( inX, .05, pd ) * step( -.05, inA ) ) * onLane * step( .35, fract( dice * 97. ) );
  tone *= mix( 1., .60 + .52 * fract( dice * 53. ), patchOn * onLane * ( crossing ? .6 : 1. ) );
}
vec3 ink = vec3( 1.10, 1., .87 ) * tone;
float net = wide.b;
// Cracks, and tar on the seam between two lanes.
float cracked = ( 1. - smoothstep( .01, .10 + vFar * .006, net ) ) * ( 1. - smoothstep( 20., 55., vFar ) );
float seam = line( ( fract( inLane + .5 ) - .5 ) * laneW + ( fine.g - .5 ) * .10 - .16, .03, pd ) * step( .5, inLane ) * step( inLane, lanes - .5 ) * smoothstep( .42, .56, broad );
ink *= 1. - .38 * cracked * ( .25 + .75 * smoothstep( .42, .56, broad ) ); ink *= 1. - .5 * seam;
// Sealed cracks: tar poured in a wandering line right across the road, and along one lane or another.
if ( ! crossing ) {
  float cell = floor( s / 8.7 ), own = fract( sin( cell * 41.37 ) * 4375.85 ), shake = ( fine.g - .5 ) * .16;
  float across = line( mod( s, 8.7 ) - 4.35 + shake + .30 * sin( d * 1.3 + own * 40. ) + .13 * sin( d * 3.7 + own * 90. ) + ( own - .5 ) * ( d - width * .5 ) * .16, .07, ps ) * step( .42, own ) * step( width * ( fract( own * 7. ) - .5 ), d ) * step( d, width * ( .6 + fract( own * 13. ) ) );
  float along = line( ( fract( inLane ) - .5 ) * laneW + shake + .20 * sin( s * .9 + dice * 60. ) + .08 * sin( s * 2.9 ) + .9 * ( fract( dice * 11. ) - .5 ), .06, pd ) * onLane * step( .55, fract( dice * 23. ) ) * span( mod( s, 23. ), 1., 13. + 9. * fract( dice * 5. ), ps );
  ink *= 1. - .52 * max( rimOf, max( across, along ) );
}
// Manhole covers.
vec2 lid = vec2( ( fract( inLane ) - .5 ) * laneW - .9, mod( s, 61. ) - 20. - 20. * dice );
float hole = 1. - smoothstep( .33, .33 + pd * 1.5, length( lid ) );
hole *= step( .55, dice ) * onLane;
ink = mix( ink, vec3( .105, .098, .088 ) * ( .8 + .4 * wide.g ) * ( 1. - .45 * line( length( lid ) - .30, .04, pd ) ), hole );

// --- paint ---
float white = 0., yellow = 0., green = 0.;
bool halt = ahead >= 0. && ahead < 400.;
float solid = halt ? smoothstep( 26., 25., ahead ) : 0., gate = halt && lights ? 1. - span( ahead, -1., 1.5, ps ) : 1.; // solid lane lines before a stop
if ( ! crossing ) {
  float marks = max( dash( s, 2.1, 7.3, ps ), solid ) * gate;
  if ( oneWay ) {
    for ( float i = 1.; i < lanes; i ++ ) white = max( white, line( d - lane0 - i * laneW, .13, pd ) * marks );
    if ( bikes ) { // parking, then the bike lane
      white = max( white, max( line( d - 2.3, .11, pd ), line( d - 3.9, .15, pd ) ) * gate );
      green = span( d, 2.38, 3.82, pd ) * ( halt ? 1. - span( ahead, -1., 1.2, ps ) : 1. );
      green *= mix( 1., dash( s, 1.2, 2.4, ps ), step( BIKES_END - 24., s ) ); // it ends in blocks, not in a hard edge
    }
    yellow = line( left - .55, .11, pd ) * gate;
  } else {
    float half_ = width * .5;
    yellow = max( line( d - half_ - .13, .11, pd ), line( d - half_ + .13, .11, pd ) ) * gate;
    if ( lanes > 3. ) white = max( line( d - lane0 - laneW, .12, pd ), line( left - lane0 - laneW, .12, pd ) ) * marks;
  }
  // parking marks: a T every 6.4 m
  float t = abs( mod( s + 3.2, 6.4 ) - 3.2 ), rim = min( d, oneWay ? 1e3 : left );
  if ( width > 9. && ( ! halt || ahead > 9. ) ) white = max( white, max( line( t, .1, ps ) * span( rim, .5, 2.3, pd ), line( rim - 2.3, .1, pd ) * span( t, 0., .55, ps ) ) );
  if ( halt && lights ) white = max( white, line( ahead - 1.1, .35, ps ) * ( oneWay ? step( 2.4, d ) : step( d, width * .5 ) ) ); // the stop line
} else {
  float deep = - ahead; // ladder crosswalks at both sides of the crossing
  float bars = dash( d + .3, .61, 1.22, pd ) * span( deep, 1.6, 4.6, ps );
  white = bars * ( lights ? 1. : .0 );
  // The bike lane goes on over the crossing as green blocks between two broken lines.
  if ( bikes ) {
    float clear = lights ? smoothstep( 5.2, 5.3, deep ) : 1., block = dash( s, 1.2, 2.4, ps ) * clear;
    green = span( d, 2.38, 3.82, pd ) * block; white = max( white, max( line( d - 2.3, .11, pd ), line( d - 3.9, .15, pd ) ) * block );
  }
}
// Paint wears off: along the cracks, on the grain, more in some places.
float worn = smoothstep( .3, .62, .5 + grain * 1.1 + ( .5 - wide.g ) * .55 + ( broad - .5 ) * .5 + .12 );
worn = mix( .82, worn, close ) * ( 1. - .75 * cracked );
ink = mix( ink, vec3( .045, .175, .072 ) * ( .72 + tone * 1.7 + grain * .5 ), green * mix( .9, worn, .45 ) );
ink = mix( ink, vec3( .60, .585, .545 ) * ( .9 + grain * .3 ), white * worn );
ink = mix( ink, vec3( .56, .36, .055 ), yellow * worn );
// The concrete gutter with its dirt.
float rim2 = min( d, left ), gutter = crossing ? 0. : 1. - smoothstep( .42, .42 + pd, rim2 );
ink = mix( ink, vec3( .195, .180, .152 ) * ( .72 + .5 * wide.g + grain * .3 ) * mix( .62, 1., smoothstep( .0, .22, rim2 ) ), gutter );
diffuseColor.rgb = ink;`;

const CURB = /* glsl */ `
float o = vRoad.x, m = vRoad.y, kind = vRoad.z, pm = max( fwidth( m ), .002 ), po = max( fwidth( o ), .002 );
float close = 1. - smoothstep( 16., 50., vFar );
float level = plainLevel( vAt ); vec3 wide = plain( roadMap, vAt, .06, level ), fine = vec3( .5 ); if ( close > 0. ) fine = plain( roadMap, vAt, .52, level );
float slab = floor( m / 1.52 ), own = fract( sin( slab * 91.7 ) * 4375.85 );
float walk = step( 1.5, kind ) * step( .17, o ); // (behind the curb stone the walk begins, in the tone of ground.js)
vec3 stone = mix( vec3( .285, .262, .220 ), ${STONE}, walk ) * ( .66 + .60 * wide.g + ( fine.r - .5 ) * .28 * close );
if ( walk > .5 )${bands( 'vec2( dot( vAt, vec2( .5918, .8061 ) ), dot( vAt, vec2( -.8061, .5918 ) ) )', 'own' )}
stone *= 1. - .07 * own * close;
float joint = max( line( mod( m + .76, 1.52 ) - .76, .03, pm ), kind > 1.5 ? line( mod( o - .2, 1.5 ), .02, po ) : 0. );
stone *= 1. - .5 * joint;
if ( kind < 1.5 ) stone *= mix( .62, 1., smoothstep( -.2, .9, kind + ( wide.g - .5 ) ) ); // tire marks and dirt on the face
diffuseColor.rgb = stone;`;

function paint(material, body, map, rough) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roadMap = { value: map };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 road; varying vec4 vRoad; varying vec2 vAt; varying float vFar, vBroad;').replace('#include <begin_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + HEAD + LINES)
      .replace('#include <color_fragment>', body).replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${rough};`);
  };
  material.customProgramCacheKey = () => 'phone-look:' + material.name + ':7';
  return material;
}

/** Add the road. data: readPhoneRace(). Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, data, ground, shadows = true }) {
  const map = await loadPicture();
  const group = new T.Group(), near = finder(data.race), drop = function () { this.array = null; };
  group.name = 'phone-road';
  let bytes = PICTURE_BYTES, triangles = 0;
  const attribute = (Kind, list, items, normalized = false) => { const a = new T.BufferAttribute(new Kind(list), items, normalized); bytes += a.array.byteLength; a.onUpload(drop); return a; };
  const add = (geometry, material, name) => { const mesh = new T.Mesh(geometry, material); mesh.name = name; mesh.matrixAutoUpdate = false; mesh.receiveShadow = shadows; group.add(mesh); return mesh; };

  const cross = crossings(data.race, data.curbs.segments, data.world.props), shape = roadShape(data.race, ground, cross);
  const asphalt = paint(new T.MeshStandardMaterial({ name: 'phone-asphalt', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), ROAD, map, 'mix( .93, .72, max( white, yellow ) * worn ) - .12 * hole');
  const position = attribute(Float32Array, shape.position, 3), road = attribute(Float32Array, shape.road, 4), index = attribute(Uint16Array, shape.index, 1);
  const up = attribute(Int8Array, shape.position.map((_, i) => (i % 3 === 1 ? 127 : 0)), 3, true);
  const v = new T.Vector3(), pieces = shape.chunks.map(({ start, count }) => {
    const box = new T.Box3(); triangles += count / 3;
    for (let i = start; i < start + count; i++) box.expandByPoint(v.fromArray(shape.position, shape.index[i] * 3));
    return { start, count, box, on: false };
  });
  // (what is in view lies in one stretch of the list, or in two where the race turns back into view)
  const roads = pieces.slice(0, 3).map(({ start, count }) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', position); g.setAttribute('normal', up); g.setAttribute('road', road); g.setIndex(index); g.setDrawRange(start, count);
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
    return Object.assign(add(g, asphalt, 'phone-road'), { renderOrder: 1, frustumCulled: false });
  });
  // The curbs in the order of the race, one piece for every 40 m, so that only what is in view gets drawn.
  const stone = inPieces(curbShape(data.curbs.segments, (a, b) => near(a.x, a.z) && near(b.x, b.z)), data.race.points.filter((_, i) => i % 8 === 0));
  const curbLooks = paint(new T.MeshStandardMaterial({ name: 'phone-curb' }), CURB, map, '.92'), curbPlace = attribute(Float32Array, stone.position, 3), curbUp = attribute(Int8Array, stone.normal.map((n) => n * 127), 3, true), curbRoad = attribute(Float32Array, stone.data, 4);
  const curbs = stone.pieces.slice(0, 3).map(({ start, count }) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', curbPlace); g.setAttribute('normal', curbUp); g.setAttribute('road', curbRoad); g.setDrawRange(start, count);
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
    return Object.assign(add(g, curbLooks, 'phone-curbs'), { frustumCulled: false });
  });
  const stones = stone.pieces.map((it) => ({ ...it, box: new T.Box3().setFromArray(stone.position.slice(it.start * 3, (it.start + it.count) * 3)), on: false }));
  triangles += stone.position.length / 9;
  scene.add(group);
  const frustum = new T.Frustum(), seenBy = new T.Matrix4();
  function update(dt, camera) {
    frustum.setFromProjectionMatrix(seenBy.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const p of pieces) p.on = frustum.intersectsBox(p.box);
    drawStretches(pieces, roads);
    for (const p of stones) p.on = p.box.distanceToPoint(camera.position) < CURB_M && frustum.intersectsBox(p.box);
    drawStretches(stones, curbs, 0);
  }
  return { group, update, dispose() { group.removeFromParent(); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); map.dispose(); }, info: () => ({ MB: +(bytes / 1e6).toFixed(2), triangles: Math.round(triangles), draws: group.children.length, crossings: cross.length }) };
}
