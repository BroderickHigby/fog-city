// Fit the sun's one shadow map to what the camera sees (waterfront/look/index.js).
//
// The slice of the view frustum from the near plane to `reach` metres is wrapped in a sphere (its centre
// lies on the view axis, so turning the camera on the spot does not move it), and the shadow camera is an
// orthographic box around that sphere, looking along the sun. The centre is snapped to whole shadow
// texels in the sun's frame, so the shadows do not crawl when the camera moves. The reach grows with
// the camera's height over the ground (an aerial view sees far) and is held to steps of 10 % so the
// texel size does not change every frame on a climb.
//
// Steady texels (sun-shadows, 2026-12-15): the sphere also grows with the field of view, and the chase camera
// widens it with speed (chase.js: 56 to 67 degrees, more on a boost or a drift), so the texel size changed on
// every frame of a race and every shadow edge crawled. The box's half size now takes values on a ladder of 8 %
// steps (steadyRadius): it steps up as soon as the view needs more, and down only once the view needs two steps
// less, so the texel grid stands still in the world while the speed and the view angle swing.
//
// The filter (tentShadowChunk, ?quality=medium and high): three r186's PCF takes 5 hardware-filtered taps on a
// Vogel disk turned per pixel by interleaved gradient noise. Nothing averages that noise over frames here, so a
// penumbra was grain: a palm's dappled shade on a car read as dirt, and the grain stood still on the screen
// while the shadow slid under it. 'tent' takes 4 taps placed and weighted from the pixel's position in its texel
// (Castano's optimised PCF, The Witness, 2013): a tent reaching 2 texels each way, the same at every pixel, no
// noise, one tap fewer, no new uniform. At street level (texels of 4 to 8 cm) its edge is about as wide as the
// sun's own penumbra (the sun is half a degree across) 20 m behind a cornice; the turned disk spread 1.6 times as far.
import * as T from 'three';

const _v = new T.Vector3(), _c = new T.Vector3(), _r = new T.Vector3(), _u = new T.Vector3(), _l = new T.Vector3();
const corners = Array.from({ length: 8 }, () => new T.Vector3());

/** Metres of view the shadow covers for a camera `height` metres over the ground. */
export function shadowReach(shadow, height) {
  const h = Math.max(0, Number(height) || 0);
  const raw = Math.min(shadow.maxDistance, shadow.distance + shadow.heightGain * h);
  if (raw <= shadow.distance) return shadow.distance;
  if (raw >= shadow.maxDistance) return shadow.maxDistance;
  // 10 % steps above the street reach (a steady texel size on a climb)
  const step = Math.round(Math.log(raw / shadow.distance) / Math.log(1.1));
  return Math.min(shadow.maxDistance, shadow.distance * 1.1 ** step);
}

/**
 * The sphere around the camera's frustum from its near plane to `reach` (world space).
 * Returns { center: Vector3 (new), radius }.
 */
export function frustumSphere(camera, reach) {
  const n = camera.near, f = Math.max(n + 0.01, Math.min(reach, camera.far));
  const ty = Math.tan((camera.fov * Math.PI) / 360), tx = ty * (camera.aspect || 1);
  let k = 0;
  for (const d of [n, f]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) corners[k++].set(sx * tx * d, sy * ty * d, -d);
  // On the view axis: the centre that minimises the farthest corner, found from the near and far rims.
  const rn2 = (tx * tx + ty * ty) * n * n, rf2 = (tx * tx + ty * ty) * f * f;
  // distance c along the axis with |c-n|^2 + rn2 = |f-c|^2 + rf2 ; clamp into [n, f]
  let c = (f * f + rf2 - n * n - rn2) / (2 * (f - n));
  c = Math.min(f, Math.max(n, c));
  const radius = Math.sqrt(Math.max((c - n) ** 2 + rn2, (f - c) ** 2 + rf2));
  camera.updateMatrixWorld();
  const center = new T.Vector3(0, 0, -c).applyMatrix4(camera.matrixWorld);
  return { center, radius };
}

/**
 * Place `light` (a DirectionalLight with a shadow) so its shadow covers `camera` to `reach` metres.
 * sunDir: unit vector toward the sun. headroom: metres above the covered ground where casters may stand.
 * Returns { center, radius, texel } for tests and the info panel.
 */
/** Ladder ratio of the shadow box's half size (steadyRadius). */
export const RADIUS_STEP = 1.08;

/**
 * The box half size on the ladder RADIUS_STEP^k for a view that needs `need` metres. With no `held` step (a
 * ladder index from the frames before): the smallest step that covers it. Else the held step, kept within
 * [smallest, smallest + 1]: up at once when the view needs more, down one step (to one step of slack) only once
 * the view needs two steps less. Returns { index, radius } (radius >= need).
 */
export function steadyRadius(need, held = null, step = RADIUS_STEP) {
  const n = Math.max(1e-3, Number(need) || 0);
  const k = Math.ceil(Math.log(n) / Math.log(step) - 1e-9);
  const index = Number.isInteger(held) ? Math.min(k + 1, Math.max(k, held)) : k;
  return { index, radius: Math.max(n, step ** index) };
}

const heldStep = new WeakMap(); // light -> ladder index of its last fit

export function fitShadow(light, camera, sunDir, reach, { mapSize = 2048, headroom = 350, steady = true } = {}) {
  const { center, radius } = frustumSphere(camera, reach);
  _l.copy(sunDir).normalize();
  // the sun's frame: right and up across the light direction
  _u.set(0, 1, 0);
  if (Math.abs(_u.dot(_l)) > 0.99) _u.set(0, 0, 1);
  _r.crossVectors(_u, _l).normalize();
  _u.crossVectors(_l, _r).normalize();
  let R = radius * (1 + 2 / mapSize);
  if (steady) {
    const st = steadyRadius(R, heldStep.get(light));
    heldStep.set(light, st.index);
    R = st.radius;
  }
  const texel = (2 * R) / mapSize;
  const a = Math.round(center.dot(_r) / texel) * texel, b = Math.round(center.dot(_u) / texel) * texel, c = center.dot(_l);
  _c.copy(_r).multiplyScalar(a).addScaledVector(_u, b).addScaledVector(_l, c);
  light.target.position.copy(_c);
  light.position.copy(_c).addScaledVector(_l, R + headroom);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
  const cam = light.shadow.camera;
  cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R;
  cam.near = 1; cam.far = 2 * R + headroom + 1;
  cam.updateProjectionMatrix();
  return { center: _v.copy(_c), radius: R, texel };
}

/**
 * Per axis, the two taps of the tent filter for a pixel at fraction `f` (0..1) of the way across its texel cell:
 * weights (their sum is 4) and offsets in texels from the cell's corner. The GLSL in TENT_SHADOW is the same.
 */
export function tentTaps(f) {
  const w0 = 3 - 2 * f, w1 = 1 + 2 * f;
  return { w: [w0, w1], o: [(2 - f) / w0 - 1, f / w1 + 1] };
}

// three r186's directional PCF: the per-pixel turn and its 5 Vogel taps (getShadow only; the point-light
// version is written differently and stays as it is)
const PCF5_TURNED = /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;

export const TENT_SHADOW = `// look (sun-shadows): a smooth tent, 2 texels each way, from 4 hardware-filtered taps, the same at every pixel
				vec2 lookTexel = shadowCoord.xy * shadowMapSize + 0.5;
				vec2 lookCell = floor( lookTexel );
				vec2 lookF = lookTexel - lookCell;
				vec2 lookW0 = 3.0 - 2.0 * lookF;
				vec2 lookW1 = 1.0 + 2.0 * lookF;
				vec2 lookA = ( lookCell - 0.5 + ( 2.0 - lookF ) / lookW0 - 1.0 ) * texelSize;
				vec2 lookB = ( lookCell - 0.5 + lookF / lookW1 + 1.0 ) * texelSize;
				shadow = (
					lookW0.x * lookW0.y * texture( shadowMap, vec3( lookA.x, lookA.y, shadowCoord.z ) ) +
					lookW1.x * lookW0.y * texture( shadowMap, vec3( lookB.x, lookA.y, shadowCoord.z ) ) +
					lookW0.x * lookW1.y * texture( shadowMap, vec3( lookA.x, lookB.y, shadowCoord.z ) ) +
					lookW1.x * lookW1.y * texture( shadowMap, vec3( lookB.x, lookB.y, shadowCoord.z ) )
				) * 0.0625;`;

/** shadowmap_pars_fragment with the tent in place of three's turned taps (unchanged when they are not there). */
export function tentShadowChunk(source) {
  return PCF5_TURNED.test(source) ? source.replace(PCF5_TURNED, () => TENT_SHADOW) : source;
}

let tentInstalled = false;
/** Once, before any program compiles. Returns true when the tent is in the chunk. */
export function installTentShadow(chunks = T.ShaderChunk) {
  if (tentInstalled) return true;
  const before = chunks.shadowmap_pars_fragment;
  chunks.shadowmap_pars_fragment = tentShadowChunk(before);
  tentInstalled = chunks.shadowmap_pars_fragment !== before;
  return tentInstalled;
}
