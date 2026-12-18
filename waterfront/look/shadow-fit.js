// Fit the sun's one shadow map to what the camera sees (waterfront/look/index.js).
//
// The slice of the view frustum from the near plane to `reach` metres is wrapped in a sphere (its centre
// lies on the view axis, so turning the camera on the spot does not move it), and the shadow camera is an
// orthographic box around that sphere, looking along the sun. The centre is snapped to whole shadow
// texels in the sun's frame, so the shadows do not crawl when the camera moves. The reach grows with
// the camera's height over the ground (an aerial view sees far) and is held to steps of 10 % so the
// texel size does not change every frame on a climb.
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
export function fitShadow(light, camera, sunDir, reach, { mapSize = 2048, headroom = 350 } = {}) {
  const { center, radius } = frustumSphere(camera, reach);
  _l.copy(sunDir).normalize();
  // the sun's frame: right and up across the light direction
  _u.set(0, 1, 0);
  if (Math.abs(_u.dot(_l)) > 0.99) _u.set(0, 0, 1);
  _r.crossVectors(_u, _l).normalize();
  _u.crossVectors(_l, _r).normalize();
  const R = radius * (1 + 2 / mapSize);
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
