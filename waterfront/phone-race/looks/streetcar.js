// Two historic streetcars roll along the median tracks in front of the Ferry Building, as in the street photos: a round front
// with two panes, cream over green with an orange belt, and the wire on its poles. The tracks lie in round stones. Three draws, one small picture for the sign.
import * as T from 'three';
import { signTexture } from '../../streetcar/model.js';
import { SPEC } from '../../streetcar/layout.mjs';
import { createCaster } from '../caster.js';
import { loadPicture, PLAIN_READ } from './picture.js';
import { beside, bedShape, carShape, CARS, joined, shuttle, wireParts } from './streetcar-shape.mjs';

const FAR_M = 480; // the race passes the tracks in its first 400 m

const LOOK = /* glsl */ `#include <color_fragment>
{ vec3 paint = vColor.rgb * vColor.rgb; float px = max( length( fwidth( vAt.yz ) ), .001 ), front = smoothstep( 5.6, 6.6, abs( vAt.z ) );
  isGlass = step( .5, vKind ) * step( vKind, 1.5 ); isMetal = step( 1.5, vKind ) * step( vKind, 2.5 ); isLamp = step( 2.5, vKind ) * step( vKind, 3.5 );
  if ( vKind > 5.5 ) paint = vStripe; else if ( vKind > 4.5 ) paint = vBody;
  if ( isGlass > .5 ) { // seen through: seat backs below, the light of the windows on the other side above
    float seat = smoothstep( .30, .34, abs( fract( vAt.z * 1.18 ) - .5 ) ) * ( 1. - smoothstep( 1.72, 1.76, vAt.y ) );
    paint = mix( vec3( .030, .036, .040 ), vec3( .105, .125, .135 ), smoothstep( 1.62, 1.8, vAt.y ) * ( 1. - .55 * front ) * step( .28, fract( vAt.z * .59 + .2 ) ) );
    paint = mix( paint, vec3( .020, .045, .032 ), seat * ( 1. - front ) );
    paint *= 1. - .6 * smoothstep( 2.12, 2.24, vAt.y ); // the shade of the window's head
  } else if ( vKind < .5 || vKind > 4.5 ) {
    vec3 grain = texture2D( grainMap, vec2( vAt.z * .23 + vBody.r * 3., vAt.y * .31 ) ).rgb;
    float seam = 1. - smoothstep( .004, .004 + px, abs( fract( vAt.z / 1.62 + .5 ) - .5 ) * 1.62 );
    paint *= 1. - .30 * seam * step( vAt.y, 1.22 ) * ( 1. - front );
    paint *= 1. - .45 * ( 1. - smoothstep( .012, .012 + px, abs( vAt.y - 2.27 ) ) ) - .35 * ( 1. - smoothstep( .010, .010 + px, abs( vAt.y - 1.215 ) ) ); // the drip rail, the edge of the belt
    paint *= ( .90 + .20 * grain.g ) * mix( vec3( .60, .56, .50 ), vec3( 1. ), smoothstep( .42, .95, vAt.y + ( grain.r - .5 ) * .3 ) );
  }
  if ( vKind > 3.5 && vKind < 4.5 ) { paint = texture2D( signMap, vColor.xy ).rgb; isLamp = .5; }
  diffuseColor.rgb = paint;
}`;

function finish(grain, sign) {
  const m = new T.MeshStandardMaterial({ name: 'phone-streetcar', vertexColors: true, roughness: .32, metalness: 0, envMapIntensity: 1.5 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { grainMap: { value: grain }, signMap: { value: sign } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; attribute vec3 body, stripe; varying float vKind; varying vec3 vAt, vBody, vStripe;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind; vAt = position; vBody = body; vStripe = stripe;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind; varying vec3 vAt, vBody, vStripe; uniform sampler2D grainMap, signMap; float isGlass = 0., isMetal = 0., isLamp = 0.;')
      .replace('#include <color_fragment>', LOOK)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( mix( roughnessFactor, .07, isGlass ), .55, max( isMetal, isLamp ) );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * isLamp * .9;');
  };
  m.customProgramCacheKey = () => 'phone-look:streetcar:1';
  return m;
}

// The bed: round beach stones set in tan concrete, dark steel rails with rust beside them, measured on a photo from Washington Street.
const BED = /* glsl */ `#include <color_fragment>
{ float px = max( length( fwidth( vRoad ) ), .001 ), fine = 1. - smoothstep( .05, .16, px ), level = plainLevel( vRoad );
  vec3 wide = plain( grainMap, vRoad, .11, level ), grain = fine > 0. ? plain( grainMap, vRoad, .8, level ) : vec3( .5 );
  float broad = slow( vRoad * 3. );
  vec3 ink = vec3( .285, .240, .182 ) * ( .72 + .42 * wide.g + ( grain.r - .5 ) * .35 * fine ) * ( .86 + .28 * broad );
  // one stone in each cell, pushed to the side, turned and sized by chance
  vec2 cell = vec2( vRoad.x / .21, vRoad.y / .24 ); cell.x += .5 * mod( floor( cell.y ), 2. );
  vec2 id = floor( cell ), dice = fract( sin( vec2( dot( id, vec2( 12.9898, 78.233 ) ), dot( id, vec2( 39.346, 11.135 ) ) ) ) * 43758.5453 ), at = ( fract( cell ) - .5 ) * vec2( .21, .24 ) - ( dice - .5 ) * vec2( .05, .08 );
  vec2 size = vec2( .066, .050 ) * ( .78 + .42 * dice.y ), q = at / size; float r = length( q ), edge = px / size.y, stone = ( 1. - smoothstep( 1. - edge * .5, 1. + edge * .5, r ) ) * step( .1, min( -9.6 - vRoad.x, vRoad.x + 16.42 ) ), dome = sqrt( max( 0., 1. - r * r ) );
  float lit = clamp( dot( vec3( q.x, dome, q.y ), normalize( vec3( -.75, 1.15, -.25 ) ) ), 0., 1. );
  vec3 pebble = mix( vec3( .105, .110, .118 ), vec3( .20, .165, .135 ), step( .74, dice.x ) ) * ( .55 + .75 * lit ) + vec3( .30 ) * pow( lit, 26. );
  float ring = smoothstep( 1.5, 1., r ) * ( 1. - stone );
  ink = mix( ink * mix( vec3( 1. ), vec3( .77, .78, .82 ), ( 1. - fine ) ), mix( ink * ( 1. - .38 * ring ), pebble, stone ), fine );
  // rails
  float track = abs( abs( vRoad.x - ( vRoad.x > -13.1 ? -11.4 : -14.8 ) ) - .7175 ), inner = abs( abs( vRoad.x - ( vRoad.x > -13.1 ? -11.4 : -14.8 ) ) - .655 );
  ink = mix( ink, vec3( .235, .135, .075 ), .55 * ( 1. - smoothstep( .05, .24, track + ( wide.g - .5 ) * .12 ) ) );
  ink *= 1. - .85 * clamp( ( .022 - inner ) / px + .5, 0., 1. ) * min( 1., .044 / px );
  float steel = clamp( ( .036 - track ) / px + .5, 0., 1. ) * min( 1., .072 / px + .15 );
  ink = mix( ink, vec3( .27, .28, .30 ), steel );
  // a joint in the concrete every 6 m, and between the tracks
  float joint = max( clamp( ( .012 - abs( mod( vRoad.y, 6.1 ) - 3. ) ) / px + .5, 0., 1. ), clamp( ( .012 - abs( vRoad.x + 13.1 ) ) / px + .5, 0., 1. ) ) * min( 1., .024 / px );
  ink *= 1. - .5 * joint * ( 1. - steel );
  ink *= mix( .72, 1., smoothstep( 0., .35, min( -9.6 - vRoad.x, vRoad.x + 16.42 ) + ( wide.r - .5 ) * .2 ) );
  diffuseColor.rgb = ink;
}`;
function bedFinish(grain) {
  const m = new T.MeshStandardMaterial({ name: 'phone-tracks', roughness: .85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grain };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 road; varying vec2 vRoad;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = road;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad; uniform sampler2D grainMap;' + PLAIN_READ).replace('#include <color_fragment>', BED);
  };
  m.customProgramCacheKey = () => 'phone-look:tracks:1';
  return m;
}

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, renderer, data, ground, shadows = true }) {
  const grain = await loadPicture(), sign = signTexture('F', "Fisherman's Wharf"), material = finish(grain, sign), group = new T.Group(), drop = function () { this.array = null; }, { points } = data.race;
  group.name = 'phone-streetcar';
  let bytes = 512 * 96 * 4 * 4 / 3, triangles = 0;
  const shapeOf = ({ position, normal, color, kind, index }, cars) => {
    const g = new T.BufferGeometry(), put = (name, a) => { a.onUpload(drop); bytes += a.array.byteLength; g.setAttribute(name, a); };
    put('position', new T.BufferAttribute(new Float32Array(position), 3)); put('normal', new T.BufferAttribute(Int8Array.from(normal, (v) => Math.round(v * 127)), 3, true));
    put('color', new T.BufferAttribute(Uint8Array.from(color, (v) => Math.round(v * 255)), 3, true)); put('kind', new T.BufferAttribute(Uint8Array.from(kind), 1));
    for (const name of ['body', 'stripe']) g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(cars.flatMap((car) => new T.Color(car[name]).toArray())), 3));
    const list = new T.BufferAttribute(new Uint16Array(index), 1); bytes += list.array.byteLength; list.onUpload(drop); g.setIndex(list);
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5); triangles += index.length / 3 * cars.length;
    return g;
  };
  const add = (name, shape, cars) => { const mesh = new T.InstancedMesh(shapeOf(shape, cars), material, cars.length); mesh.name = 'phone-streetcar:' + name; mesh.frustumCulled = false; mesh.receiveShadow = shadows; group.add(mesh); return mesh; };
  const height = (x, z) => ground(x, z) + SPEC.railLift, cars = add('cars', carShape(), CARS), still = new T.Matrix4();
  cars.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const wire = add('wire', joined([wireParts((a, d) => { const p = beside(points, a, d); return { ...p, y: height(p.x, p.z) }; })]), [CARS[0]]);
  wire.setMatrixAt(0, still);
  const paved = bedShape((a, d) => { const p = beside(points, a, d); return { ...p, y: height(p.x, p.z) + .004 }; }), g = new T.BufferGeometry();
  for (const [name, list, items] of [['position', paved.position, 3], ['road', paved.road, 2], ['normal', paved.position.map((_, i) => +(i % 3 === 1)), 3]]) { const a = new T.BufferAttribute(new Float32Array(list), items); a.onUpload(drop); bytes += a.array.byteLength; g.setAttribute(name, a); }
  g.setIndex(paved.index); g.computeBoundingSphere(); triangles += paved.index.length / 3;
  const bed = Object.assign(new T.Mesh(g, bedFinish(grain)), { name: 'phone-streetcar:bed', receiveShadow: shadows, matrixAutoUpdate: false, renderOrder: 3 }); group.add(bed);
  // The shadow: a plain box of the car's size.
  const { length, width, height: top } = SPEC.car, hull = new T.Mesh(new T.BoxGeometry(width * .97, top - .42, length - .9).translate(0, (top + .42) / 2, 0), new T.MeshBasicMaterial({ name: 'hull' })), caster = shadows ? createCaster(renderer, hull, CARS.length) : null;
  if (caster) { caster.set(0, still); group.add(caster.mesh); }
  scene.add(group);
  const right = new T.Vector3(), up = new T.Vector3(), back = new T.Vector3(), m = new T.Matrix4(); let clock = 0;
  function update(dt, camera) {
    clock += dt;
    const first = beside(points, 220, SPEC.trackCentres), near = Math.hypot(camera.position.x - first.x, camera.position.z - first.z) < FAR_M;
    cars.visible = wire.visible = near; if (caster) caster.count = near ? CARS.length : 0;
    if (!near) return;
    CARS.forEach((car, i) => {
      const { a, way } = shuttle(car, clock), truck = SPEC.car.truckCentres / 2, f = beside(points, a + way * truck, car.d), b = beside(points, a - way * truck, car.d), yf = height(f.x, f.z), yb = height(b.x, b.z);
      back.set(b.x - f.x, yb - yf, b.z - f.z).normalize(); right.set(back.z, 0, -back.x).normalize(); up.crossVectors(back, right); // (on its two trucks)
      m.makeBasis(right, up, back).setPosition((f.x + b.x) / 2, (yf + yb) / 2, (f.z + b.z) / 2);
      cars.setMatrixAt(i, m); caster?.set(i, m);
    });
    cars.instanceMatrix.needsUpdate = true;
  }
  return { group, update, dispose() { group.removeFromParent(); for (const mesh of [cars, wire, bed]) { mesh.geometry.dispose(); mesh.dispose?.(); } bed.material.dispose(); material.dispose(); sign.dispose(); caster?.mesh.geometry.dispose(); }, info: () => ({ cars: CARS.length, draws: 3, triangles: Math.round(triangles), MB: +(bytes / 1e6).toFixed(2) }) };
}
