// People beside the phone race: on their way along the sidewalks, running at the water, and cheering at the start and at both finish lines.
// Eight bodies of the full game's crowd, about 1,000 triangles each (scripts/assets/phone-people.mjs). Nothing has bones: a
// picture of places has one row for every corner of a body and one column for every moment of its steps. A second one says
// which corner comes next, so that all of them, whatever their body, are one draw, and their shadows another.
// Everybody stands well behind the rails that no car leaves. Where they stand comes from people.json (phone-people-places.mjs).
import * as T from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { shadeOnly } from '../caster.js';
import PLACES from './people.json';
import { matte } from './even-light.mjs';
import { createWalk, personOf } from './people-walk.mjs';
import shapesUrl from './people.bin?url';
import pictureUrl from './people.webp?url';

let asked = null;
/** Its picture comes as a picture, not as a file: the website asks for it at its start (main.js). */
export const peoplePicture = () => (asked ??= new T.TextureLoader().loadAsync(pictureUrl));

const SEEN_M = 170, ALONE = { full: 32, shadow: 60 }, CROWD = { full: 13, shadow: 28 }, MOST = 96, ROWS = 2048, WIDE = 1024; // (full: metres from which a body has 300 triangles; shadow: from which it throws none. MOST: people in one picture. ROWS: of the picture of places; WIDE: corners in a row of the other one)

const MOVE = /* glsl */ `
uniform highp usampler2D motionMap, cornerMap; attribute vec4 moment;
uvec4 placeAt( uvec4 corner, float column ) { return texelFetch( motionMap, ivec2( int( corner.y ) + int( column ), int( corner.x ) ), 0 ); }
vec3 wayOf( uint both ) { // a direction in two bytes
  vec2 e = vec2( float( both >> 8u ), float( both & 255u ) ) / 127.5 - 1.; vec3 n = vec3( e.x, 1. - abs( e.x ) - abs( e.y ), e.y );
  if ( n.y < 0. ) n.xz = ( 1. - abs( n.zx ) ) * vec2( n.x < 0. ? -1. : 1., n.z < 0. ? -1. : 1. );
  return normalize( n );
}`;
const CORNER = `int nth = int( position.x ) + int( moment.w ); uvec4 corner = texelFetch( cornerMap, ivec2( nth % ${WIDE}, nth / ${WIDE} ), 0 ), now = placeAt( corner, moment.x ), next = placeAt( corner, moment.y );`;

function moving(material, uniforms, { size, lo }) {
  const v = (list) => `vec3( ${list.map((n) => n.toFixed(9)).join(', ')} )`;
  material.userData.moves = true; // (its program makes the shape: another material would draw nothing)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>' + MOVE)
      .replace('#include <uv_vertex>', CORNER + (material.map ? '\nvMapUv = vec2( corner.zw ) / 65535.;' : ''))
      .replace('#include <beginnormal_vertex>', material.map ? 'vec3 objectNormal = normalize( mix( wayOf( now.w ), wayOf( next.w ), moment.z ) );' : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', `vec3 transformed = mix( vec3( now.xyz ), vec3( next.xyz ), moment.z ) * ${v(size.map((n) => n / 4095))} + ${v(lo)};`);
  };
  material.customProgramCacheKey = () => 'phone-look:people:2';
  return material;
}

/**
 * The soft dark place under somebody's feet. The sun's own shadow is 10 ft long but only a hand high in the picture, and it
 * starts a little beside the feet: without this, people seem to float over the walk. It counts as 2 % nearer than it is.
 */
function footing() {
  const material = new T.ShaderMaterial({ name: 'phone-people-feet', transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; vec4 at = modelViewMatrix * instanceMatrix * vec4( position.x * .5, .01, position.z * .5, 1. ); at.xyz *= .98; gl_Position = projectionMatrix * at; }',
    fragmentShader: 'varying vec2 vAt; void main() { gl_FragColor = vec4( 0., 0., 0., .7 * ( 1. - smoothstep( .05, 1., length( vAt ) ) ) ); }' });
  material.userData.moves = true;
  return Object.assign(new T.InstancedMesh(new T.CircleGeometry(1, 12).rotateX(-Math.PI / 2), material, MOST), { name: 'phone-people:feet', renderOrder: 5, frustumCulled: false, count: 0 });
}

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, renderer, shadows = true, get = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status} people`); return r.arrayBuffer(); }) }) {
  const [bytes, picture] = await Promise.all([get(shapesUrl).then((b) => new Uint8Array(b)), peoplePicture(), MeshoptDecoder.ready]);
  Object.assign(picture, { colorSpace: T.SRGBColorSpace, flipY: false, anisotropy: 2 });
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), { clips, box, bodies } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + long))), blocks = bytes.subarray(4 + long), part = ([at, length]) => blocks.subarray(at, at + length);
  const moments = clips.reduce((n, [, count]) => n + count, 0), full = Math.max(...bodies.map((it) => it.ids)), less = Math.max(...bodies.map((it) => it.light));
  let row = 0; const places = bodies.map((it) => { if (row % ROWS + it.rows > ROWS) row = (Math.floor(row / ROWS) + 1) * ROWS; const first = row; row += it.rows; return { row: first % ROWS, column: Math.floor(first / ROWS) * moments }; });
  const wide = (Math.floor((row - 1) / ROWS) + 1) * moments, steps = new Uint16Array(wide * ROWS * 4), corners = new Uint16Array(WIDE * Math.ceil((full + less) * bodies.length / WIDE) * 4);
  bodies.forEach((it, k) => {
    const own = new Uint8Array(it.rows * moments * 8), uv = new Uint8Array(it.corners * 4), rows = new Uint8Array(it.corners * 4), index = new Uint8Array(it.ids * 2), few = new Uint8Array(it.light * 2);
    MeshoptDecoder.decodeVertexBuffer(own, it.rows * moments, 8, part(it.motion)); MeshoptDecoder.decodeVertexBuffer(uv, it.corners, 4, part(it.uv)); MeshoptDecoder.decodeVertexBuffer(rows, it.corners, 4, part(it.row)); MeshoptDecoder.decodeIndexBuffer(index, it.ids, 2, part(it.index)); MeshoptDecoder.decodeIndexBuffer(few, it.light, 2, part(it.less));
    const all = new Uint16Array(own.buffer), uvs = new Uint16Array(uv.buffer), at = new Uint32Array(rows.buffer);
    for (let r = 0; r < it.rows; r++) steps.set(all.subarray(r * moments * 4, (r + 1) * moments * 4), ((places[k].row + r) * wide + places[k].column) * 4); // (in the file the moments of one place follow each other)
    // first all full bodies, then the light ones; a body with fewer triangles than the others ends with empty ones
    for (const [ids, first, most] of [[new Uint16Array(index.buffer), k * full, full], [new Uint16Array(few.buffer), bodies.length * full + k * less, less]]) for (let i = 0; i < most; i++) { const c = ids[Math.min(i, ids.length - 1)]; corners.set([places[k].row + at[c], places[k].column, uvs[c * 2], uvs[c * 2 + 1]], (first + i) * 4); }
  });
  const numbers = (data, w) => Object.assign(new T.DataTexture(data, w, data.length / 4 / w, T.RGBAIntegerFormat, T.UnsignedShortType), { internalFormat: 'RGBA16UI', minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false, needsUpdate: true });
  const uniforms = { motionMap: { value: numbers(steps, wide) }, cornerMap: { value: numbers(corners, WIDE) } };

  const material = matte(moving(new T.MeshStandardMaterial({ name: 'phone-people', map: picture, side: T.DoubleSide, roughness: .95, metalness: 0 }), uniforms, box)), shade = moving(new T.MeshDepthMaterial({ side: T.DoubleSide }), uniforms, box);
  const group = new T.Group(), layers = []; group.name = 'phone-people';
  /** One draw: up to MOST bodies of `long` corners, from `first` on in the picture of corners. */
  const layer = (name, long, first, material) => {
    const g = new T.BufferGeometry(), count = new Float32Array(long * 3), moment = new T.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(T.DynamicDrawUsage), mesh = new T.InstancedMesh(g, material, MOST);
    for (let i = 0; i < long; i++) count[i * 3] = i; // (in place of a place: the how manieth corner this is)
    g.setAttribute('position', new T.BufferAttribute(count, 3)); g.setAttribute('moment', moment); g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
    mesh.name = name; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0; mesh.receiveShadow = shadows; group.add(mesh);
    const it = { mesh, add(body, pose, matrix) { if (mesh.count < MOST) { mesh.setMatrixAt(mesh.count, matrix); moment.setXYZW(mesh.count++, pose.from, pose.to, pose.mix, first + body * long); } }, send() { mesh.instanceMatrix.needsUpdate = moment.needsUpdate = mesh.count > 0; } };
    layers.push(it); return it;
  };
  const close = layer('phone-people', full, 0, material), off = layer('phone-people:light', less, bodies.length * full, material), thrown = shadows ? layer('phone-people:shadow', less, bodies.length * full, shadeOnly(renderer, T.DoubleSide)) : null;
  if (thrown) Object.assign(thrown.mesh, { castShadow: true, receiveShadow: false, customDepthMaterial: shade });
  const feet = thrown ? footing() : null; if (feet) { feet.instanceMatrix = thrown.mesh.instanceMatrix; group.add(feet); } // (the same people)
  scene.add(group);

  const starts = {}; clips.reduce((at, [name, n]) => { starts[name] = [at, n]; return at + n; }, 0);
  const walks = bodies.map((it) => createWalk({ starts, seconds: Object.fromEntries(clips.map(([name], i) => [name, it.seconds[i]])), speed: { walk: it.speed[0], run: it.speed[1] } })), people = PLACES.rows.map(personOf);
  // (at a finish line many stand together: all of them there get the light body and lose their shadow sooner)
  const fans = people.filter((p) => p.clip === 'cheer' || p.clip === 'fist');
  for (const p of people) p.near = fans.some((it) => Math.hypot(it.x - p.x, it.z - p.z) < 30) ? CROWD : ALONE;
  const ahead = new T.Vector3(), m = new T.Matrix4(), turn = new T.Quaternion(), up = new T.Vector3(0, 1, 0), spot = new T.Vector3(), size = new T.Vector3(), pose = { x: 0, y: 0, z: 0, heading: 0, from: 0, to: 0, mix: 0 };
  let clock = 0;
  function update(dt, camera) {
    clock += dt; for (const it of layers) it.mesh.count = 0; camera.getWorldDirection(ahead); const { x, z } = camera.position;
    for (const p of people) {
      const dx = p.x - x, dz = p.z - z, away = dx * dx + dz * dz;
      if (away > SEEN_M * SEEN_M) { if (away > 4 * SEEN_M * SEEN_M) p.since = -1; continue; }
      if (p.since < 0) p.since = clock;
      if (dx * ahead.x + dz * ahead.z < -9) continue; // (behind the camera; but a shadow may still fall into the picture)
      walks[p.body](p, clock - p.since, clock, pose); m.compose(spot.set(pose.x, pose.y, pose.z), turn.setFromAxisAngle(up, -pose.heading), size.setScalar(p.size));
      (away < p.near.full ** 2 ? close : off).add(p.body, pose, m); if (away < p.near.shadow ** 2) thrown?.add(p.body, pose, m);
    }
    for (const it of layers) it.send(); if (feet) feet.count = thrown.mesh.count;
  }
  return {
    group, update,
    dispose() { group.removeFromParent(); for (const { mesh } of layers) { mesh.geometry.dispose(); mesh.dispose(); } for (const it of [material, shade, picture, uniforms.motionMap.value, uniforms.cornerMap.value, ...(feet ? [feet.geometry, feet.material] : [])]) it.dispose(); },
    info: () => ({ people: people.length, close: close.mesh.count, off: off.mesh.count, bytes: Math.round(steps.byteLength + corners.byteLength + (full + 2 * less) * 12 + 1024 * 1024 * 4 * 4 / 3) }),
  };
}
