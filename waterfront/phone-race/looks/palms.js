// The palms of the phone race: one shape at three levels of detail, drawn many times. The leaflets of a frond are cut out
// in the shader, so there is no leaf picture. The palms beside the car throw their shadow over the road, as in the photos.
import * as T from 'three';
import { crossings } from './road-shape.mjs';
import { palmPlaces, palmShape } from './palm-shape.mjs';
import { SUN } from './sky-light.mjs';
import { loadPicture } from './picture.js';

const LEVELS = [{ to: 38, fronds: 84, steps: 5, sides: 9, rings: 6 }, { to: 120, fronds: 46, steps: 3, sides: 6, rings: 3, wide: 1.2 }, { to: 900, fronds: 22, steps: 2, sides: 4, rings: 1, wide: 1.6 }];

const DECLARE = 'attribute vec4 leaf; attribute vec2 palm; uniform float wind; varying vec4 vLeaf; varying vec3 vSpot;';
const PLACE = /* glsl */ `#include <begin_vertex>
vLeaf = leaf;
if ( leaf.w < -.5 ) { transformed.y *= palm.x; vSpot = vec3( transformed.y, palm.y, 0. ); }
else { float sway = leaf.x * leaf.x * .006; transformed.y += palm.x + sin( wind * 1.7 + instanceMatrix[ 3 ].x + leaf.w * 40. ) * sway; transformed.x += sin( wind * .9 + instanceMatrix[ 3 ].z ) * sway; vSpot = vec3( 0., palm.y, position.y ); }`;
// leaflets: 8 cm apart, pointing forward, each one thinner to its tip
const CUT = /* glsl */ `
float own = .5, blade = .5, px = 1.;
if ( vLeaf.w > -.5 ) {
  float out_ = abs( vLeaf.y ), m = ( vLeaf.x - out_ * vLeaf.z * .75 ) / .085; px = fwidth( m );
  blade = abs( fract( m ) - .5 ) * 2.; own = fract( sin( floor( m ) * 12.9 + sign( vLeaf.y ) * 3.7 + vLeaf.w * 91. ) * 4375.5 );
  float fill = .98 - .74 * out_; // how much of the pitch the leaflet covers
  if ( out_ * vLeaf.z > .03 && ( mix( blade, .55, smoothstep( .5, 1.3, px ) ) > fill || out_ > .62 + .38 * own ) ) discard;
}`;
const PAINT = /* glsl */ CUT + `
vec3 ink;
if ( vLeaf.w < -.5 ) { // the trunk: thin uneven ridges of old leaf scars, worn away here and there (as on the photos of the median)
  vec3 stain = texture2D( barkMap, vec2( vLeaf.x * .16, vSpot.x * .11 ) ).rgb, chip = texture2D( barkMap, vec2( vLeaf.x * .47, vSpot.x * .9 ) ).rgb;
  float row = vSpot.x / .062 + stain.r * 2.2 + sin( vLeaf.x * 3. + floor( vSpot.x / .7 ) * 2.4 ) * .45, near_ = 1. - smoothstep( .35, .95, fwidth( row ) ), ridge = abs( fract( row ) - .5 ) * 2.;
  ink = vec3( .112, .092, .072 ) * ( .55 + .8 * stain.g ) * ( .72 + .56 * chip.g ) * mix( .95, .50 + .85 * smoothstep( .1, .75, ridge ), near_ * ( .45 + .55 * smoothstep( .35, .6, chip.r ) ) );
} else {
  float along = clamp( vLeaf.x / 4.4, 0., 1. ), old = smoothstep( .66, .93, vLeaf.w + ( vSpot.y - .5 ) * .12 );
  ink = mix( vec3( .020, .036, .009 ), vec3( .098, .115, .024 ), along * .8 + .2 * vSpot.y );
  ink = mix( ink, mix( vec3( .085, .052, .026 ), vec3( .165, .118, .070 ), along ), old );
  ink = mix( vec3( .115, .100, .040 ), ink, smoothstep( .010, .024, abs( vLeaf.y ) * vLeaf.z ) ); // the rib
  ink *= ( .62 + .72 * own ) * mix( 1.25, .72, blade * ( 1. - smoothstep( .4, 1., px ) ) );
  ink *= mix( .22, 1., smoothstep( .1, 2.3, vLeaf.x + ( 1. - vLeaf.w ) * .7 ) ); // deep shade in the middle of the crown
}
diffuseColor.rgb = ink;`;

function dress(material, shared, paint) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + DECLARE).replace('#include <begin_vertex>', PLACE);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vLeaf; varying vec3 vSpot; uniform sampler2D barkMap; const vec3 sunDir = vec3( ${SUN.map((v) => v.toFixed(5)).join(', ')} );`)
      .replace(paint ? '#include <color_fragment>' : '#include <map_fragment>', paint ? PAINT : CUT)
      .replace('#include <normal_fragment_begin>', T.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0')) // a leaf has no dark back
      .replace('#include <emissivemap_fragment>', `if ( vLeaf.w > -.5 ) { vec3 eye = normalize( vViewPosition ), sun_ = normalize( ( viewMatrix * vec4( sunDir, 0. ) ).xyz ); totalEmissiveRadiance += ink * vec3( 1.1, 1., .5 ) * ( .05 + .9 * pow( max( - dot( eye, sun_ ), 0. ), 3. ) ); }`); // sun through the leaves
  };
  material.customProgramCacheKey = () => `phone-look:palm:${paint}:3`;
  return material;
}

/** Add the palms. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, data, ground, shadows = true }) {
  const group = new T.Group(), shared = { wind: { value: 0 }, barkMap: { value: await loadPicture() } }, drop = function () { this.array = null; };
  const places = palmPlaces(data.race, crossings(data.race, data.curbs.segments, data.world.props));
  const matrix = new T.Matrix4(), turn = new T.Quaternion(), up = new T.Vector3(0, 1, 0), spot = new T.Vector3(), size = new T.Vector3();
  for (const p of places) { p.y = ground(p.x, p.z) - .12; p.matrix = new T.Matrix4().compose(spot.set(p.x, p.y, p.z), turn.setFromAxisAngle(up, p.turn), size.setScalar(p.size)); }
  const leafy = dress(new T.MeshStandardMaterial({ name: 'phone-palm', side: T.DoubleSide, roughness: .9, envMapIntensity: .5 }), shared, true);
  const shade = dress(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }), shared, false);
  let bytes = 0;
  const levels = LEVELS.map((level, i) => {
    const s = palmShape(level), g = new T.BufferGeometry(), put = (name, a) => { bytes += a.array.byteLength; a.onUpload(drop); g.setAttribute(name, a); };
    put('position', new T.BufferAttribute(new Float32Array(s.position), 3)); put('normal', new T.BufferAttribute(Int8Array.from(s.normal, (v) => Math.round(v * 127)), 3, true)); put('leaf', new T.BufferAttribute(new Float32Array(s.leaf), 4));
    const index = new T.BufferAttribute(new Uint16Array(s.index), 1); bytes += index.array.byteLength; index.onUpload(drop); g.setIndex(index);
    g.boundingSphere = new T.Sphere(new T.Vector3(), 20);
    const palm = new T.InstancedBufferAttribute(new Float32Array(places.length * 2), 2); palm.setUsage(T.DynamicDrawUsage); g.setAttribute('palm', palm);
    const mesh = new T.InstancedMesh(g, leafy, places.length);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.customDepthMaterial = shade; mesh.frustumCulled = false; mesh.count = 0;
    mesh.name = `phone-palms:${i}`; mesh.castShadow = shadows && i < 2; mesh.receiveShadow = shadows && i < 1; mesh.renderOrder = 5; group.add(mesh); bytes += places.length * 72;
    return { mesh, palm, to: level.to, triangles: s.index.length / 3 };
  });
  group.name = 'phone-palms'; scene.add(group);
  const ahead = new T.Vector3(); let wait = 0;
  function update(dt, camera) {
    shared.wind.value += dt;
    if ((wait -= dt) > 0) return;
    wait = .15; camera.getWorldDirection(ahead);
    for (const l of levels) l.mesh.count = 0;
    for (const p of places) {
      const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz);
      if (d > 900 || (d > 30 && dx * ahead.x + dz * ahead.z < d * .1)) continue;
      const l = levels.find((it) => d < it.to), n = l.mesh.count++;
      l.mesh.setMatrixAt(n, p.matrix); l.palm.setXY(n, p.tall / p.size, p.tint);
    }
    for (const l of levels) { l.mesh.visible = l.mesh.count > 0; l.mesh.instanceMatrix.needsUpdate = l.palm.needsUpdate = true; }
  }
  return { group, update, dispose() { group.removeFromParent(); levels.forEach((l) => { l.mesh.geometry.dispose(); l.mesh.dispose(); }); leafy.dispose(); shade.dispose(); }, info: () => ({ MB: +(bytes / 1e6).toFixed(2), palms: places.length, each: levels.map((l) => l.triangles), triangles: levels.reduce((n, l) => n + l.triangles * l.mesh.count, 0), draws: levels.filter((l) => l.mesh.visible).length }) };
}
