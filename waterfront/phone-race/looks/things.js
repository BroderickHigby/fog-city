// The small things beside the phone race: litter bins, benches, lamps, signals, lane posts, hydrants. One light shape for each kind,
// drawn many times with one material; slats, wire mesh, glass and lights are drawn in the shader. The places come from the
// packed street (things.json, made by scripts/assets/phone-street-things.mjs), whose own shapes of them are left out.
import * as T from 'three';
import ROWS from './things.json';
import PLAZA from './plaza.json';
import { SKIN, thing, thingPlaces, thingReplaced } from './things-shape.mjs';
import { loadPicture } from './picture.js';

export const replacedThing = thingReplaced(ROWS);
const SEEN_M = { bin: 130, bench: 130, lamp: 420, streetlamp: 420, post: 260, mast: 420, arm: 420, head: 420, stake: 150, hydrant: 110, tent: 330, planter: 170, rail: 130, shelter: 330, cafe: 200, shrub: 210, parapet: 210, bollard: 130 }, SHADOW = /^(bin|bench|lamp|streetlamp|mast|arm|hydrant|tent|planter|rail|shelter|cafe|bollard)$/;

const PAINT = /* glsl */ `#include <color_fragment>
float glow = 0., worn = texture2D( grainMap, vSpot.xy * .7 + vSpot.z * .37 ).g; int skin = int( vSkin.x + .5 );
if ( skin == ${SKIN.slats} ) { float slat = abs( fract( vSkin.z * 1.5 ) - .5 ) * 2.; if ( slat > .82 ) discard; diffuseColor.rgb *= 1.5 - slat * slat * .8; }
else if ( skin == ${SKIN.mesh} ) { // expanded metal over a dark liner
  vec2 q = vec2( vSkin.y * 44., vSkin.z * 26. ); float d = min( abs( fract( q.x + q.y ) - .5 ), abs( fract( q.x - q.y ) - .5 ) ), soft = fwidth( q.x ) + fwidth( q.y );
  float wire = mix( 1. - smoothstep( .10, .10 + soft, d ), .4, smoothstep( .5, 1.4, soft ) ), rib = step( .88, fract( vSkin.y * 5. + .06 ) );
  diffuseColor.rgb *= mix( .16, 1.25, max( wire, rib ) );
}
else if ( skin == ${SKIN.globe} ) diffuseColor.rgb *= .8 + .2 * smoothstep( 5.4, 5.75, vSkin.z );
else if ( skin == ${SKIN.signal} ) {
  vec2 q = vec2( ( vSkin.y - .5 ) * .34, ( vSkin.z - .5 ) * 1.04 ); float row = clamp( floor( q.y / .345 + .5 ), -1., 1. ), r = length( q - vec2( 0., row * .345 ) );
  float disc = 1. - smoothstep( .128, .136, r ), on = row == ( vLit > .5 ? -1. : 1. ) ? 1. : 0.;
  vec3 tone = row > .5 ? vec3( 1., .035, .012 ) : row < -.5 ? vec3( .0, .60, .20 ) : vec3( 1., .42, .02 );
  diffuseColor.rgb = mix( diffuseColor.rgb, tone * .035 + .006, disc ); glow = disc * on;
  signalTone = tone * ( .75 + .25 * smoothstep( .13, .0, r ) );
}
else if ( skin == ${SKIN.cloth} ) { // white, red, turquoise or orange, as on the photos of the market
  vec3 dye = vLit < .5 ? vec3( .66, .65, .61 ) : vLit < 1.5 ? vec3( .46, .035, .040 ) : vLit < 2.5 ? vec3( .035, .30, .40 ) : vLit < 3.5 ? vec3( .62, .19, .025 ) : vec3( .030, .085, .060 );
  diffuseColor.rgb *= dye;
}
else if ( skin == ${SKIN.goods} ) { // boxes of fruit and greens
  vec2 q = vSkin.yz * vec2( 7., 2. ), id = floor( q ), in_ = abs( fract( q ) - .5 ); float pick = fract( sin( dot( id, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  vec3 crop = pick < .2 ? vec3( .50, .16, .02 ) : pick < .4 ? vec3( .40, .035, .025 ) : pick < .62 ? vec3( .10, .20, .03 ) : pick < .8 ? vec3( .55, .40, .05 ) : vec3( .17, .035, .10 );
  diffuseColor.rgb = mix( crop * ( .55 + .9 * texture2D( grainMap, vSkin.yz * vec2( 3.1, .9 ) ).r ), vec3( .16, .11, .06 ), step( .44, max( in_.x, in_.y ) ) );
}
else if ( skin == ${SKIN.leaf} ) diffuseColor.rgb *= .75 + .5 * texture2D( grainMap, vSpot.xz * .9 ).r;
else if ( skin == ${SKIN.stake} ) { float band = step( .62, vSkin.z ) * step( vSkin.z, .7 ) + step( .78, vSkin.z ) * step( vSkin.z, .86 ); diffuseColor.rgb *= mix( mix( .55, 1., smoothstep( .0, .5, vSkin.z + worn * .3 ) ), .72, band ); }
if ( skin != ${SKIN.globe} && skin != ${SKIN.signal} ) diffuseColor.rgb *= .72 + .5 * worn;`;

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, shadows = true }) {
  const grain = await loadPicture(), group = new T.Group(), drop = function () { this.array = null; }, places = thingPlaces([...ROWS, ...PLAZA]);
  const material = new T.MeshStandardMaterial({ name: 'phone-things', vertexColors: true, side: T.DoubleSide, roughness: .52, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grain };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 skin; attribute float lit; varying vec3 vSkin; varying vec3 vSpot; varying float vLit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = skin; vLit = lit; vSpot = position + instanceMatrix[ 3 ].xyz * .31;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkin; varying vec3 vSpot; varying float vLit; uniform sampler2D grainMap; vec3 signalTone = vec3( 0. );')
      .replace('#include <color_fragment>', PAINT)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nif ( skin == ${SKIN.leaf} ) roughnessFactor = 1.;`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += signalTone * glow * 1.6; if ( skin == ${SKIN.globe} ) totalEmissiveRadiance += vec3( .10, .095, .08 );`);
  };
  material.customProgramCacheKey = () => 'phone-look:things:4';
  let bytes = 0; const matrix = new T.Matrix4(), turn = new T.Quaternion(), up = new T.Vector3(0, 1, 0), spot = new T.Vector3(), size = new T.Vector3();
  const kinds = Object.entries(places).filter(([, list]) => list.length).map(([kind, list]) => {
    const s = thing(kind), g = new T.BufferGeometry(), put = (name, a) => { bytes += a.array.byteLength; a.onUpload(drop); g.setAttribute(name, a); };
    put('position', new T.BufferAttribute(new Float32Array(s.position), 3)); put('normal', new T.BufferAttribute(Int8Array.from(s.normal, (v) => Math.round(v * 127)), 3, true)); put('color', new T.BufferAttribute(new Float32Array(s.color), 3)); put('skin', new T.BufferAttribute(new Float32Array(s.skin), 3));
    const index = new T.BufferAttribute(new Uint16Array(s.index), 1); bytes += index.array.byteLength; index.onUpload(drop); g.setIndex(index);
    const lit = new T.InstancedBufferAttribute(new Float32Array(list.length), 1); lit.setUsage(T.DynamicDrawUsage); g.setAttribute('lit', lit); g.boundingSphere = new T.Sphere(new T.Vector3(), 10);
    const mesh = new T.InstancedMesh(g, material, list.length); mesh.name = 'phone-things:' + kind; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0;
    mesh.castShadow = shadows && SHADOW.test(kind); mesh.receiveShadow = shadows; group.add(mesh); bytes += list.length * 68;
    for (const p of list) p.matrix = matrix.compose(spot.set(p.x, p.y, p.z), turn.setFromAxisAngle(up, p.turn), size.set(p.long, 1, 1)).clone();
    return { kind, list, mesh, lit, far: SEEN_M[kind], triangles: s.index.length / 3 };
  });
  group.name = 'phone-things'; scene.add(group);
  const ahead = new T.Vector3(); let wait = 0;
  function update(dt, camera) {
    if ((wait -= dt) > 0) return;
    wait = .15; camera.getWorldDirection(ahead);
    for (const { list, mesh, lit, far } of kinds) {
      let n = 0;
      for (const p of list) { const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz); if (d > far || (d > 16 && dx * ahead.x + dz * ahead.z < d * .1)) continue; mesh.setMatrixAt(n, p.matrix); lit.setX(n++, p.lit); }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = lit.needsUpdate = true;
    }
  }
  return { group, update, dispose() { group.removeFromParent(); for (const k of kinds) { k.mesh.geometry.dispose(); k.mesh.dispose(); } material.dispose(); }, info: () => ({ MB: +(bytes / 1e6).toFixed(2), each: Object.fromEntries(kinds.map((k) => [k.kind, k.triangles])), triangles: kinds.reduce((n, k) => n + k.triangles * k.mesh.count, 0), draws: kinds.filter((k) => k.mesh.visible).length }) };
}
