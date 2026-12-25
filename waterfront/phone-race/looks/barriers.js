// The race barriers: water-filled plastic blocks in white and orange along the curb, and black and yellow chevron boards
// on the outside of the corners. Two shapes drawn many times; dents, seams, scuffs and chevrons come from the shader.
import * as T from 'three';
import { shadowPicture } from '../cars.js';
import { barrier, barrierPlaces, board, curbTop, DEPTH_M, LENGTH_M } from './barrier-shape.mjs';
import { loadPicture } from './picture.js';

const LIFT_M = .2, SEEN_M = 250, MOST = 176; // (at most 168 are in view, at metre 1,995; with 88 boards under 11,000 triangles)

const BLOCK = /* glsl */ `#include <color_fragment>
{ vec3 worn = texture2D( grainMap, vec2( vAt.z * .55 + vOwn * 7.3, vAt.y * .6 + vOwn * 3.1 ) ).rgb; float px = max( length( fwidth( vAt ) ), .002 ), side = step( abs( vFace.z ), .5 );
  // two shallow panels between three ribs, a seam along the mold, two slots for a fork in the foot
  vec2 q = vec2( abs( abs( vAt.z ) - .45 ), abs( vAt.y - .575 ) ), e = vec2( .36, .185 ) - q; float in_ = smoothstep( -px, px, min( e.x, e.y ) ) * side, lip = in_ * ( 1. - smoothstep( .0, .035 + px, min( e.x, vAt.y > .575 ? e.y : 9. ) ) );
  float light_ = in_ * step( vAt.y, .575 ) * ( 1. - smoothstep( .0, .03 + px, e.y ) );
  float slot = smoothstep( -px, px, min( .13 - abs( abs( vAt.z ) - .42 ), .085 - abs( vAt.y - .02 ) ) ) * side;
  diffuseColor.rgb *= ( 1. - .10 * in_ - .42 * lip + .12 * light_ ) * ( 1. - .9 * slot );
  float scuff = smoothstep( .57, .70, texture2D( grainMap, vec2( vAt.z * .16 + vOwn * 5.7, vAt.y * 1.9 + vOwn ) ).g ) * smoothstep( .15, .3, vAt.y ) * ( 1. - smoothstep( .5, .75, vAt.y ) ) * side;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .07, .065, .06 ), scuff * .38 );
  diffuseColor.rgb *= ( .84 + .28 * worn.g ) * mix( vec3( .52, .48, .42 ), vec3( 1. ), smoothstep( .0, .34, vAt.y + ( worn.r - .5 ) * .25 ) );
}`;
const SIGN = /* glsl */ `#include <color_fragment>
{ float px = max( length( fwidth( vAt.yz ) ), .001 ), face = step( .5, vFace.x ) * step( ${(-DEPTH_M / 2 + .04).toFixed(3)}, vAt.x );
  vec2 p = vec2( - vAt.z * vOwn, vAt.y - 1.375 ); // seen from the road: x points the way of the turn
  float v = p.x + abs( p.y ) * .85, ink = smoothstep( -px, px, .115 - abs( v - .13 ) ), rim = smoothstep( -px, px, max( abs( p.x ), abs( p.y ) ) - .345 );
  vec3 plate = mix( vec3( .86, .52, .015 ), vec3( .018 ), max( ink, rim * .0 ) ); plate *= .86 + .22 * texture2D( grainMap, vAt.zy * .7 ).g;
  diffuseColor.rgb = mix( vec3( .20, .205, .21 ), plate, face );
}`;

function paint(name, body, grain, roughness) {
  const m = new T.MeshStandardMaterial({ name, roughness, metalness: 0, envMapIntensity: 1.1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grain };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float own; varying float vOwn; varying vec3 vAt; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = own; vAt = position; vFace = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOwn; varying vec3 vAt; varying vec3 vFace; uniform sampler2D grainMap;').replace('#include <color_fragment>', body);
  };
  m.customProgramCacheKey = () => `phone-look:${name}:1`;
  return m;
}

/** Add them. places: [{ x, z, heading, corner, turn, side }]. Returns { group, update(dt, camera), turn(back), dispose(), info() }. (turn: on the way back the arrows point the other way) */
export async function build({ scene, data, ground, places, shadows = true }) {
  const grain = await loadPicture(), group = new T.Group(), drop = function () { this.array = null; }, forward = new T.Vector3(), up = new T.Vector3(), right = new T.Vector3();
  group.name = 'phone-barriers';
  const top = curbTop(data.curbs.segments), BACK_M = .06; // (on the walk, just behind the edge of the curb; on the road where there is none)
  const list = barrierPlaces(places).map((p, i) => {
    const dx = Math.sin(p.turned), dz = -Math.cos(p.turned), high = (t) => { const x = p.x + dx * t, z = p.z + dz * t; return top(x, z) ?? ground(x, z) + LIFT_M; }, a = high(.9), b = high(-.9);
    forward.set(dx * 1.8, a - b, dz * 1.8).normalize(); right.set(-dz, 0, dx); up.crossVectors(right, forward);
    return { ...p, own: (i * .618) % 1, matrix: new T.Matrix4().makeBasis(right, up, forward.clone().negate()).setPosition(p.x + dz * BACK_M, (a + b) / 2, p.z - dx * BACK_M) };
  });
  const make = (name, shape, material, most) => {
    const g = new T.BufferGeometry(), index = new T.BufferAttribute(new Uint16Array(shape.index), 1);
    for (const [key, a] of [['position', new T.BufferAttribute(new Float32Array(shape.position), 3)], ['normal', new T.BufferAttribute(Int8Array.from(shape.normal, (v) => Math.round(v * 127)), 3, true)]]) { a.onUpload(drop); g.setAttribute(key, a); }
    index.onUpload(drop); g.setIndex(index); g.boundingSphere = new T.Sphere(new T.Vector3(), 3);
    const own = new T.InstancedBufferAttribute(new Float32Array(most), 1).setUsage(T.DynamicDrawUsage); g.setAttribute('own', own);
    const mesh = new T.InstancedMesh(g, material, most); mesh.name = 'phone-barriers:' + name; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = shadows; group.add(mesh);
    return { mesh, own, triangles: shape.index.length / 3 };
  };
  const blocks = make('blocks', barrier(), paint('barrier', BLOCK, grain, .48), MOST), signs = make('signs', board(), paint('chevron', SIGN, grain, .42), MOST / 2);
  blocks.mesh.setColorAt(0, new T.Color()); blocks.mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  const under = new T.InstancedMesh(new T.PlaneGeometry(DEPTH_M * 2.3, LENGTH_M * 1.12).rotateX(-Math.PI / 2).translate(-DEPTH_M / 2, .015, 0), new T.MeshBasicMaterial({ name: 'phone-barrier-shadow', color: 0, alphaMap: shadowPicture(4), transparent: true, opacity: .7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }), MOST);
  under.name = 'phone-barriers:under'; under.renderOrder = 5; under.count = 0; under.visible = false; under.frustumCulled = false; under.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(under); scene.add(group);
  const ORANGE = new T.Color(.80, .115, .012), WHITE = new T.Color(.70, .69, .65), ahead = new T.Vector3(); let wait = 0, triangles = 0, way = 1;
  function update(dt, camera) {
    if ((wait -= dt) > 0) return;
    wait = .15; camera.getWorldDirection(ahead);
    const seen = [];
    for (const p of list) { const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz); if (d < SEEN_M && (d < 8 || dx * ahead.x + dz * ahead.z > d * .1)) seen.push([d, p]); }
    seen.sort((a, b) => a[0] - b[0]); seen.length = Math.min(seen.length, MOST);
    let n = 0, k = 0;
    for (const [, p] of seen) {
      blocks.mesh.setMatrixAt(n, p.matrix); blocks.mesh.setColorAt(n, p.orange ? ORANGE : WHITE); under.setMatrixAt(n, p.matrix); blocks.own.setX(n++, p.own);
      if (p.sign && k < MOST / 2) { signs.mesh.setMatrixAt(k, p.matrix); signs.own.setX(k++, p.sign * way); }
    }
    for (const [mesh, count] of [[blocks.mesh, n], [under, n], [signs.mesh, k]]) { mesh.count = count; mesh.visible = count > 0; mesh.instanceMatrix.needsUpdate = true; }
    blocks.mesh.instanceColor.needsUpdate = blocks.own.needsUpdate = signs.own.needsUpdate = true; triangles = n * (blocks.triangles + 2) + k * signs.triangles;
  }
  return { group, update, turn(back) { way = back ? -1 : 1; wait = 0; }, dispose() { group.removeFromParent(); for (const mesh of [blocks.mesh, signs.mesh, under]) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); } }, info: () => ({ barriers: list.length, draws: 3, triangles }) };
}
