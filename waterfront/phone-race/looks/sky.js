// Sky, sun, water and far shores of the phone race: three draws, one 256 px picture made at the start, no download but
// 0.2 MB of shapes. Takes the place of createAtmosphere() for this race: { sunDirection, update(dt, camera, seconds) }.
import * as T from 'three';
import { displayHexToScene, hexToLinear } from '../../art/tonemap.js';
import { LIGHT, SKY, SUN } from './sky-light.mjs';
import landUrl from './far-land.bin?url';

const vec = (rgb) => `vec3( ${rgb.map((v) => v.toFixed(5)).join(', ')} )`, seen = (hex) => vec(displayHexToScene(hex, 1));
const AIR = /* glsl */ `
const vec3 sunDir = ${vec(SUN)};
vec3 skyLow( vec3 d ) { // the horizon: pale, and brighter under the sun
  float side = .5 + .5 * dot( normalize( d.xz + 1e-5 ), normalize( sunDir.xz ) );
  return mix( ${seen(SKY.low)}, ${seen(SKY.sunny)}, side * side );
}
vec3 skyAt( vec3 d ) {
  float y = max( d.y, 0. );
  vec3 c = mix( skyLow( d ), ${seen(SKY.mid)}, smoothstep( 0., 1., sqrt( min( y / .34, 1. ) ) * .98 ) );
  c = mix( c, ${seen(SKY.top)}, smoothstep( .16, .92, y ) );
  float mu = max( dot( d, sunDir ), 0. );
  return c + vec3( 1., .93, .8 ) * ( .22 * pow( mu, 5. ) + .55 * pow( mu, 60. ) );
}`;
const END = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <dithering_fragment>';

const SKY_VERTEX = /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * position, 1. ) ).xyww; }`;
const SKY_FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D waves; uniform float drift; varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize( vDir ), c = skyAt( d );
  if ( d.y > .015 ) { // thin high cloud, drawn out along the wind
    vec2 p = d.xz / ( d.y + .17 );
    vec2 q = vec2( p.x * .8 + p.y * .6, ( p.y * .8 - p.x * .6 ) * 1.7 ) * .085 + vec2( drift, 0. );
    float broad = texture2D( waves, q * .5 + .2 ).b, fine = texture2D( waves, q * vec2( 2.3, 2.9 ) + .37 ).b, hair = texture2D( waves, q * vec2( 5., 9. ) + .11 ).b;
    float veil = smoothstep( .69, 1.15, broad * .78 + fine * .27 + hair * .16 ) * smoothstep( .015, .16, d.y );
    float mu = max( dot( d, sunDir ), 0. );
    c = mix( c, ${seen('#f1f4f6')} * ( .9 + .5 * pow( mu, 8. ) ), veil * .58 );
  }
  // the fog bank that waits outside the Golden Gate
  float az = atan( d.x, - d.z ), west = 1. - smoothstep( .25, 1.0, abs( az + 1.45 ) );
  float lumps = texture2D( waves, vec2( az * .8 + drift * .2, .3 ) ).b * .7 + texture2D( waves, vec2( az * 2.7, .6 ) ).b * .3;
  float bank = west * ( 1. - smoothstep( .5, 1., d.y / ( .012 + .042 * west * lumps ) ) );
  c = mix( c, ${seen('#dfe6ea')}, bank * .85 );
  gl_FragColor = vec4( c + vec3( 1., .95, .85 ) * 40. * smoothstep( .99992, .99998, dot( d, sunDir ) ), 1. );
  ${END}
}`;

const WATER_VERTEX = /* glsl */ `varying vec3 vAt; void main() { vec4 w = modelMatrix * vec4( position, 1. ); vAt = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WATER_FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D waves; uniform float drift; varying vec3 vAt;
${AIR}
void main() {
  vec3 to = vAt - cameraPosition; float far = length( to ); vec3 d = to / far;
  vec2 p = vAt.xz, wind = vec2( drift * 420., drift * 90. );
  vec2 slope = ( texture2D( waves, ( p + wind ) / 61. ).rg - .5 ) * .34 + ( texture2D( waves, ( p.yx * vec2( 1., -1. ) + wind * .6 ) / 17.3 ).rg - .5 ) * .30 + ( texture2D( waves, ( p + p.yx * .3 - wind ) / 389. ).rg - .5 ) * .16;
  float calm = 1. / ( 1. + far / 900. );
  vec3 n = normalize( vec3( slope.x * ( .35 + .65 * calm ), 1., slope.y * ( .35 + .65 * calm ) ) );
  float facing = max( dot( n, - d ), .02 ), mirror = .02 + .98 * pow( 1. - facing, 5. ) * ( .55 + .25 * calm );
  vec3 r = reflect( d, n ); r.y = abs( r.y ) * .8 + .03;
  vec3 deep = ${vec(hexToLinear('#35585c'))} * ( .75 + 1.2 * ( slope.x + slope.y ) ), c = mix( deep, skyAt( normalize( r ) ), mirror );
  float glint = max( dot( normalize( sunDir - d ), n ), 0. );
  c += vec3( 1., .9, .72 ) * ( 9. * pow( glint, 900. ) + .9 * pow( glint, 90. ) ) * mirror * 2.2;
  float gust = texture2D( waves, ( p + wind * 2. ) / 1900. ).b; c *= .84 + .3 * gust; c = mix( c, vec3( dot( c, vec3( .3, .59, .11 ) ) ) * vec3( .93, 1.02, 1.05 ), .38 );
  gl_FragColor = vec4( mix( c, skyLow( d ), 1. - exp( - far / 9000. ) ), 1. );
  ${END}
}`;

const LAND_VERTEX = /* glsl */ `
attribute vec4 tint; varying vec4 vTint; varying vec3 vTo; varying vec3 vAt;
void main() {
  vec3 at = ( modelMatrix * vec4( position, 1. ) ).xyz, to = at - cameraPosition; float l = length( to.xz );
  vAt = at; vTint = vec4( tint.rgb * tint.rgb, tint.a ); vTo = vec3( to.x, to.y - l * l / 1.46e7, to.z );
  float shown = l > 8000. ? 8000. + 5000. * ( 1. - exp( - ( l - 8000. ) / 5000. ) ) : l; // (all of it before the far plane)
  gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + vTo * ( shown / max( l, 1. ) ), 1. );
}`;
const LAND_FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D waves; varying vec4 vTint; varying vec3 vTo, vAt;
${AIR}
void main() {
  float far = length( vTo ); vec3 d = vTo / far;
  float grain = texture2D( waves, vAt.xz / 900. ).b * .6 + texture2D( waves, vAt.xz / 210. ).b * .4;
  vec3 c = vTint.rgb * mix( 1., .55 + .9 * grain, vTint.a ), air = mix( skyLow( vec3( d.x, 0., d.z ) ), ${seen('#7ea9d6')}, .45 );
  gl_FragColor = vec4( mix( c, air, vTint.a * ( 1. - exp( - far / 11000. ) ) * exp( - max( vAt.y, 0. ) / 900. ) ), 1. ); // (vTint.a: the bridge keeps more of its color)
  ${END}
}`;

/** Slopes (red, green) and soft clouds (blue) that repeat without a seam. */
function wavePicture(px = 256) {
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), data = new Uint8Array(px * px * 4), waves = [];
  for (let i = 0; i < 34; i++) { const l = 2 + Math.floor(i * .8), a = random() * 6.283; waves.push([Math.round(Math.cos(a) * l), Math.round(Math.sin(a) * l), random() * 6.283, Math.pow(l, -.55)]); }
  const table = Float32Array.from({ length: px }, (_, i) => Math.sin(i / px * 2 * Math.PI)), sin = (v) => table[v & (px - 1)];
  const lattice = [8, 16, 32, 64].map((n) => ({ n, v: Float32Array.from({ length: n * n }, random) })), ease = (t) => t * t * (3 - 2 * t);
  const cloud = (x, y) => { let sum = 0, share = .52; for (const { n, v } of lattice) { const fx = x / px * n, fy = y / px * n, i = Math.floor(fx), j = Math.floor(fy), a = ease(fx - i), b = ease(fy - j), at = (p, q) => v[(q % n) * n + p % n]; sum += share * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b); share *= .5; } return sum; };
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    let sx = 0, sy = 0;
    for (const [kx, ky, at, high] of waves) { const s = sin(Math.round(kx * x + ky * y + at * 40.7)) * high, l = Math.hypot(kx, ky) || 1; sx += s * kx / l; sy += s * ky / l; }
    const o = (y * px + x) * 4;
    data[o] = 127.5 + sx * 42; data[o + 1] = 127.5 + sy * 42; data[o + 2] = Math.min(255, cloud(x, y) * 262); data[o + 3] = 255;
  }
  const picture = new T.DataTexture(data, px, px);
  Object.assign(picture, { name: 'phone-waves', wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, magFilter: T.LinearFilter, minFilter: T.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return picture;
}

function readLand(buffer) {
  const [n, count] = new Uint32Array(buffer, 0, 2), f = new Float32Array(buffer, 8, 6), wide = n > 65535, g = new T.BufferGeometry(), drop = function () { this.array = null; };
  const at = new T.InterleavedBuffer(new Int16Array(buffer, 32, n * 4), 4), tint = new T.BufferAttribute(new Uint8Array(buffer, 32 + n * 8, n * 4), 4, true);
  g.setAttribute('position', new T.InterleavedBufferAttribute(at, 3, 0)); g.setAttribute('tint', tint); tint.onUpload(drop); at.onUpload(drop);
  g.setIndex(new T.BufferAttribute(new (wide ? Uint32Array : Uint16Array)(buffer, 32 + n * 12, count), 1));
  return { g, scale: f.subarray(0, 3), origin: f.subarray(3, 6), triangles: count / 3 };
}

/** The sky with its light. Adds a sun named 'atmosphere-sun' (scene.js aims its shadow) and the light of the open sky. */
export async function createPhoneSky(scene, { shadows = true, get = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status} far-land`); return r.arrayBuffer(); }) } = {}) {
  const file = await get(landUrl), group = new T.Group(), waves = wavePicture(), uniforms = { waves: { value: waves }, drift: { value: 0 } };
  group.name = 'phone-sky';
  const add = (geometry, vertexShader, fragmentShader, name, order, options = {}) => {
    const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ name, vertexShader, fragmentShader, uniforms, ...options }));
    mesh.name = name; mesh.renderOrder = order; mesh.frustumCulled = false; geometry.boundingSphere = new T.Sphere(new T.Vector3(), 1e5); group.add(mesh); return mesh;
  };
  const bytes = file.byteLength + 256 * 256 * 4 * 4 / 3, land = readLand(file);
  const shore = add(land.g, LAND_VERTEX, LAND_FRAGMENT, 'far-land', 10);
  shore.scale.fromArray(land.scale); shore.position.fromArray(land.origin);
  const water = add(new T.RingGeometry(1, 13000, 48, 10).rotateX(-Math.PI / 2), WATER_VERTEX, WATER_FRAGMENT, 'bay', 11);
  add(new T.IcosahedronGeometry(1, 2), SKY_VERTEX, SKY_FRAGMENT, 'sky', 12, { side: T.BackSide, depthWrite: false });
  const sunDirection = new T.Vector3(...SUN), sun = new T.DirectionalLight(LIGHT.sun, LIGHT.sunPower), open = new T.HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.skyPower);
  sun.name = 'atmosphere-sun'; sun.castShadow = shadows; sun.position.copy(sunDirection).multiplyScalar(740);
  group.add(sun, sun.target, open); scene.add(group);
  const fog = scene.fog = new T.FogExp2(SKY.low, LIGHT.haze);
  scene.background = null;
  return {
    group, sun, sunDirection, waterY: 0,
    update(dt, camera, seconds = 0) {
      uniforms.drift.value = (seconds * .0016) % 1000;
      water.position.set(camera.position.x, 0, camera.position.z);
    },
    dispose() { group.removeFromParent(); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); waves.dispose(); if (scene.fog === fog) scene.fog = null; },
    info: () => ({ MB: +(bytes / 1e6).toFixed(2), triangles: land.triangles + 960 + 180, draws: 3 }),
  };
}
