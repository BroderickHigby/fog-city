// What flies when cars crash (crash.mjs): the parts that come off, and sparks. Two draws with a fixed number of pieces, made before
// the race; nothing is drawn while nothing flies. The parts have the material of the cars (one-shape.js), each with a finish of its own.
import * as T from 'three';
import { CRASH } from './crash.mjs';
import { roomForDents } from './dents.js';

const SPARKS = 320, LIFE = [.2, .55]; // (s, the shortest and how much more)

/**
 * A torn and bent plate of 1 x 1 x 1: a piece of sheet metal when it is made thin, a splinter when it is made small. Its rim is
 * ragged, and the middle stands higher than the rim, so that no two of them look alike when they turn.
 */
function shard() {
  const RIM = [[-.5, .08], [-.36, -.34], [-.21, -.27], [-.04, -.5], [.17, -.36], [.31, -.45], [.5, -.12], [.41, .13], [.46, .38], [.2, .31], [.03, .5], [-.17, .36], [-.33, .44]], bend = (x, z) => 1.1 * Math.cos(x * 4.2 + .6) + .8 * Math.sin(z * 5 + x * 3);
  const at = [], face = (a, b, c) => at.push(...a, ...b, ...c), up = (x, z) => [x, bend(x, z) + .5, z], down = (x, z) => [x, bend(x, z) - .5, z], fold = [.06, -.05];
  RIM.forEach((a, i) => {
    const b = RIM[(i + 1) % RIM.length];
    face(up(...fold), up(...b), up(...a)); face(down(...fold), down(...a), down(...b)); face(up(...a), up(...b), down(...b)); face(up(...a), down(...b), down(...a));
  });
  const g = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(at), 3)); g.computeVertexNormals();
  return g;
}

const GLASS = [[.52, .6, .63], [.36, .43, .46]], LAMPS = [[.72, .06, .05], [.92, .9, .84], [.9, .5, .1]];
/** The finish of a part: [tone, coat] as one-shape.js writes them (the tone is the root of the light; rough, metal, glow, brake lamp). */
function finishOf({ color, whose }, i, paintOf) {
  if (color === 'car') { const c = paintOf(whose); return [[c.r, c.g, c.b].map(Math.sqrt), [.32, .3, 0, 0]]; }
  if (color === 'glass') return [GLASS[i % 2], [.06, 0, 0, 0]];
  if (color === 'lamp') return [LAMPS[i % 3], [.12, 0, 0, 0]];
  return [[.16, .16, .17], [.55, .1, 0, 0]];
}

function partsDraw(scene, coat, paintOf) {
  const most = CRASH.parts.most, geometry = shard(), tone = new T.InstancedBufferAttribute(new Uint8Array(most * 4), 4, true), finish = new T.InstancedBufferAttribute(new Uint8Array(most * 4), 4, true);
  for (const it of [tone, finish]) it.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('tone', tone); geometry.setAttribute('coat', finish);
  const mesh = roomForDents(new T.InstancedMesh(geometry, coat, most));
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); Object.assign(mesh, { name: 'phone:parts', count: 0, visible: false, frustumCulled: false, castShadow: false, receiveShadow: true });
  scene.add(mesh);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), p = new T.Vector3(), s = new T.Vector3();
  return (list) => {
    list.forEach((it, i) => {
      const left = Math.min(1, (CRASH.parts.life + CRASH.parts.gone - it.age) / CRASH.parts.gone), [a, b] = finishOf(it, i, paintOf);
      mesh.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e.set(it.tip, it.turn, it.roll)), s.set(...it.size).multiplyScalar(Math.max(.001, left))));
      tone.setXYZW(i, ...a, 1); finish.setXYZW(i, ...b);
    });
    mesh.count = list.length; mesh.visible = list.length > 0;
    if (list.length) mesh.instanceMatrix.needsUpdate = tone.needsUpdate = finish.needsUpdate = true;
  };
}

/** Every spark flies by itself in the shader: it needs its start, its way, and when it began. */
function sparksDraw(scene) {
  const quad = new T.PlaneGeometry(1, 1), geometry = new T.InstancedBufferGeometry(); geometry.index = quad.index; geometry.setAttribute('position', quad.attributes.position); geometry.setAttribute('uv', quad.attributes.uv);
  const from = new T.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4).setUsage(T.DynamicDrawUsage), go = new T.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4).setUsage(T.DynamicDrawUsage), now = { value: 0 };
  geometry.setAttribute('from', from); geometry.setAttribute('go', go); geometry.instanceCount = SPARKS;
  const material = new T.ShaderMaterial({
    name: 'phone:sparks', transparent: true, depthWrite: false, uniforms: { now },
    // (it adds light and covers what is behind it a little: light alone does not show on a road in the sun)
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 from; attribute vec4 go; uniform float now; varying vec2 vAt; varying float vHot;
vec3 place( float t ) {
  vec3 p = from.xyz + go.xyz * ( 1. - exp( - 1.8 * t ) ) / 1.8; p.y -= 4.9 * t * t;
  if ( p.y < go.w ) p.y = go.w + ( go.w - p.y ) * .4; // (it jumps off the road once more)
  return p;
}
void main() {
  float own = fract( sin( float( gl_InstanceID ) * 12.9898 ) * 43758.5453 ), life = ${LIFE[0].toFixed(2)} + ${LIFE[1].toFixed(2)} * own * own, t = now - from.w;
  vAt = uv; vHot = 1. - t / life;
  if ( from.w <= 0. || t < 0. || t > life ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
  vec4 a = viewMatrix * vec4( place( t ), 1. ), b = viewMatrix * vec4( place( max( 0., t - .03 ) ), 1. ), p = mix( b, a, uv.y );
  vec2 way = a.xy / max( .2, - a.z ) - b.xy / max( .2, - b.z ); way = length( way ) > 1e-5 ? normalize( way ) : vec2( 0., 1. );
  p.xy += vec2( way.y, - way.x ) * ( uv.x - .5 ) * ( .012 + .0034 * max( 0., - p.z ) ) + way * ( uv.y - .5 ) * .012;
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: `varying vec2 vAt; varying float vHot;
void main() {
  float across = 1. - abs( vAt.x * 2. - 1. ), light = across * across * ( .25 + .75 * vAt.y ) * smoothstep( 0., .3, vHot );
  gl_FragColor = vec4( mix( vec3( 1., .34, .06 ), vec3( 1., .82, .46 ), smoothstep( .15, .8, vHot ) ) * light * 1.5, light * .85 );
}`,
  });
  const mesh = new T.Mesh(geometry, material); Object.assign(mesh, { name: 'phone:sparks', visible: false, frustumCulled: false, renderOrder: 8, matrixAutoUpdate: false }); scene.add(mesh);
  let next = 0, clock = 1, end = 0;
  return (dt, list, road) => {
    clock += dt; now.value = clock;
    for (const it of list) { from.setXYZW(next, it.x, it.y, it.z, clock); go.setXYZW(next, it.vx, it.vy, it.vz, road(it.x, it.z) + .01); next = (next + 1) % SPARKS; }
    if (list.length) { from.needsUpdate = go.needsUpdate = true; end = clock + LIFE[0] + LIFE[1]; }
    mesh.visible = clock < end;
  };
}

/**
 * coat: the material of the cars' parts without a picture (coatMaterial); paintOf(key): the color of a car; ground(x, z): the drawn road's height.
 * Call it once a drawn frame, with what crash.take() gave since the last one.
 */
export function createCrashView(scene, { coat, paintOf, ground }) {
  const parts = partsDraw(scene, coat, paintOf), sparks = sparksDraw(scene); let had = 0;
  return (dt, crash, fresh) => { const moves = crash.fly(dt); if (moves || had !== crash.parts.length) parts(crash.parts); had = crash.parts.length; sparks(dt, fresh.sparks, ground); };
}
