// The fog bank for the sutro-fog trailer shot: the marine layer lying over the city at a few hundred
// metres, Sutro Tower and Twin Peaks standing out of it. A stack of horizontal slices through one
// soft volume: its top is a slow, lumpy surface (value-noise fbm) at `top` m plus or minus `amp`, so
// the slices together read as billows from a drone and fade into the hills where they cut them.
// The tops are lit by the sun's colour and fall to grey below. Off unless a preset asks for it.
// The floor (trailer requests R9): an opaque disc a little under the lowest billow (`floor`, default
// top - 1.25 amp), drawn first and writing depth, so city blocks whose roofs are under the bank are hidden
// instead of showing as pale boxes through the thin lower slices. Hills above it stand out of it as before.
import * as T from 'three';

const VERT = `
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = `
uniform float uTime, uTop, uAmp, uBase, uSlice, uRadius, uSliceAlpha;
uniform vec2 uCentre, uWind;
uniform vec3 uSun, uLit, uShade, uSky;
varying vec3 vWorld;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float a = .5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= .5; }
  return s;
}
float surfaceAt(vec2 xz){
  vec2 p = xz * .00062 + uWind * uTime;
  return uTop + (fbm(p) - .5) * 2.2 * uAmp + (fbm(p * 2.6 + 4.0) - .5) * uAmp * .35;
}
void main(){
  vec2 xz = vWorld.xz;
  float r = length(xz - uCentre) / uRadius;
  float surf = surfaceAt(xz);
  float inside = surf - uSlice;
  #ifdef FOG_FLOOR
  float a = 1.0 - smoothstep(.72, 1.0, r);
  #else
  float a = smoothstep(-8.0, 22.0, inside) * uSliceAlpha;
  a *= 1.0 - smoothstep(.72, 1.0, r);
  #endif
  if (a < .003) discard;
  // a normal from the surface's slope: the billows catch the low sun on one side
  float e = 14.0;
  vec3 n = normalize(vec3(surfaceAt(xz - vec2(e, 0.0)) - surfaceAt(xz + vec2(e, 0.0)), 2.0 * e, surfaceAt(xz - vec2(0.0, e)) - surfaceAt(xz + vec2(0.0, e))));
  float lit = clamp(.8 + .6 * dot(n, uSun), .5, 1.3);
  float up = clamp((uSlice - uBase) / max(1.0, uTop + uAmp - uBase), 0.0, 1.0);
  vec3 col = mix(uShade, uLit, up * up) * lit;
  // far fog takes the sky's colour
  float far = 1.0 - exp(-length(vWorld - cameraPosition) / 9000.0);
  #ifdef FOG_FLOOR
  col *= .93; // (a shade under the billows, so their tops read over it)
  #endif
  col = mix(col, uSky, far * .55);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * createFogBank(scene, { centre: [x, z], radius, top, base, amp, layers, sun: { azimuth, elevation } (deg),
 * lit, shade, sky (hex) }). Returns { group, update(seconds), dispose(), info() }.
 */
export function createFogBank(scene, options) {
  const { centre, radius, top, base, layers = 10, amp = 18 } = options;
  const az = (options.sun?.azimuth ?? 82) * Math.PI / 180, el = (options.sun?.elevation ?? 17) * Math.PI / 180;
  const sun = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  const shared = {
    uTime: { value: 0 }, uTop: { value: top }, uAmp: { value: amp }, uBase: { value: base }, uRadius: { value: radius },
    uCentre: { value: new T.Vector2(centre[0], centre[1]) }, uWind: { value: new T.Vector2(.0021, .0009) },
    uSun: { value: sun }, uLit: { value: new T.Color(options.lit ?? '#fffaf2') }, uShade: { value: new T.Color(options.shade ?? '#cfd6dd') },
    uSky: { value: new T.Color(options.sky ?? '#c9d6e2') },
  };
  const group = new T.Group();
  group.name = 'trailer:fog-bank';
  const geometry = new T.CircleGeometry(radius, 96);
  geometry.rotateX(-Math.PI / 2);
  const low = base, high = top + amp * 1.2;
  for (let i = 0; i < layers; i++) {
    const y = low + (high - low) * i / (layers - 1);
    const material = new T.ShaderMaterial({
      uniforms: { ...shared, uSlice: { value: y }, uSliceAlpha: { value: i === layers - 1 ? .7 : .62 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: T.DoubleSide, fog: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(centre[0], y, centre[1]);
    mesh.renderOrder = 40 + i; // (bottom first: the camera looks down on it)
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  // the floor: opaque in the core, faded at the rim with the slices
  const floorY = options.floor === false ? null : Number.isFinite(options.floor) ? options.floor : top - amp * 1.25;
  if (floorY !== null) {
    const material = new T.ShaderMaterial({
      uniforms: { ...shared, uSlice: { value: floorY }, uSliceAlpha: { value: 1 } }, defines: { FOG_FLOOR: 1 },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true, side: T.DoubleSide, fog: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.name = 'trailer:fog-floor';
    mesh.position.set(centre[0], floorY, centre[1]);
    mesh.renderOrder = 39;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  scene.add(group);
  return {
    group,
    update(seconds) { shared.uTime.value = seconds; },
    info: () => ({ layers, top, base, radius, floor: floorY, visible: group.visible }),
    dispose() { scene.remove(group); geometry.dispose(); group.children.forEach((m) => m.material.dispose()); },
  };
}
