// Wet-pavement mirror math: the road plane under the view, the mirrored camera, its oblique near
// plane and the projective texture matrix. No WebGL here: wet-pavement.spec-node.mjs runs it.
//
// The plane is fitted to the drawn surface a few metres ahead of the camera: its height and its
// grade along the view (a camber is not fitted, so a crowned road stays a level mirror). The
// mirrored camera follows three's Reflector (examples/jsm/objects/Reflector.js): a reflected
// position, target and up, the main camera's projection, and Lengyel's oblique near plane at the
// water so nothing under the road is drawn and no clipping-plane shader variant is compiled.
import * as T from 'three';

/** Plane fit: samples along the view's horizontal direction, metres from the anchor. */
export const FIT_OFFSETS = Object.freeze([-8, -4, 0, 4, 8]);

/**
 * Least-squares height and grade of the surface along `dir` (unit, horizontal) through `anchor`.
 * `heightAt(x, z)` returns metres or a non-finite value where nothing is known.
 * Returns {height, grade, samples} or null if fewer than three samples are known.
 */
export function fitGrade(heightAt, anchor, dir, offsets = FIT_OFFSETS) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const s of offsets) {
    const h = heightAt(anchor.x + dir.x * s, anchor.z + dir.z * s);
    if (!Number.isFinite(h)) continue;
    n++; sx += s; sy += h; sxx += s * s; sxy += s * h;
  }
  if (n < 3) return null;
  const den = n * sxx - sx * sx;
  const grade = Math.abs(den) > 1e-9 ? (n * sxy - sx * sy) / den : 0;
  return { height: (sy - grade * sx) / n, grade, samples: n };
}

/** Unit plane normal for a surface rising `grade` metres per metre along horizontal `dir`. */
export function gradeNormal(grade, dir, out = new T.Vector3()) {
  return out.set(-grade * dir.x, 1, -grade * dir.z).normalize();
}

/** Signed height of `p` above the plane (normal n, point a): the plane's w is -n·a. */
export function heightAbove(normal, w, p) {
  return normal.x * p.x + normal.y * p.y + normal.z * p.z + w;
}

const _pos = new T.Vector3(), _look = new T.Vector3(), _target = new T.Vector3(), _up = new T.Vector3();
const _clip = new T.Vector4(), _q = new T.Vector4(), _plane = new T.Plane(), _rot = new T.Matrix4();

/** Reflect point p through the plane (normal n, offset w), in place. */
export function reflectPoint(p, normal, w) {
  return p.addScaledVector(normal, -2 * heightAbove(normal, w, p));
}

/**
 * Point `mirror` (a PerspectiveCamera) at the reflection of `camera` in the plane (unit normal,
 * offset w) and set its projection with the oblique near plane lifted `clipLift` metres above the
 * water. `textureMatrix` receives bias * projection * view, so world positions map to the mirror
 * image's uv. Returns false (and leaves the mirror unchanged) when the camera is not above the plane.
 */
export function aimMirror(mirror, camera, normal, w, textureMatrix, clipLift = 0) {
  camera.updateMatrixWorld();
  _pos.setFromMatrixPosition(camera.matrixWorld);
  if (heightAbove(normal, w, _pos) <= 1e-3) return false;
  _rot.extractRotation(camera.matrixWorld);
  _look.set(0, 0, -1).applyMatrix4(_rot).add(_pos);
  _up.set(0, 1, 0).applyMatrix4(_rot);
  reflectPoint(_pos, normal, w);
  reflectPoint(_target.copy(_look), normal, w);
  _up.reflect(normal);
  mirror.position.copy(_pos);
  mirror.up.copy(_up);
  mirror.lookAt(_target);
  mirror.near = camera.near;
  mirror.far = camera.far;
  mirror.layers.mask = camera.layers.mask;
  mirror.updateMatrixWorld();
  const projection = mirror.projectionMatrix.copy(camera.projectionMatrix);
  textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(projection).multiply(mirror.matrixWorldInverse);
  // Oblique near plane (Lengyel 2005, as Reflector.js): only the z row changes, so uv is unaffected.
  _plane.normal.copy(normal);
  _plane.constant = w - clipLift;
  _plane.applyMatrix4(mirror.matrixWorldInverse);
  _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const e = projection.elements;
  _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _clip.multiplyScalar(2 / _clip.dot(_q));
  e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1; e[14] = _clip.w;
  mirror.projectionMatrixInverse.copy(projection).invert();
  return true;
}

const _corner = new T.Vector3();
/**
 * Whether any edge ray of the camera's frustum looks down at the plane steeper than `minDrop`
 * (the sine of the angle below it). A view of only sky or rooftops needs no reflection pass.
 */
export function viewSeesPlane(camera, normal, minDrop = 0.012) {
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1]]) {
    _corner.set(x, y, 1).unproject(camera).sub(camera.position).normalize();
    if (-_corner.dot(normal) > minDrop) return true;
  }
  return false;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Gate limits: each ramps the reflection pass from on (first value) to off (second). */
export const GATES = Object.freeze({
  /** Camera height above the plane, metres: an aerial view gets no road mirror. */
  cameraHeight: Object.freeze([28, 45]),
  /**
   * Fitted grade magnitude: on a hill one plane is a poor mirror. At 7.6% on Bay St the crest
   * mirrored parked cars and ground as a dark smear, so the image fades out from 5% to 8%.
   */
  grade: Object.freeze([0.05, 0.08]),
  /** Metres past the nearest road edge: a cab on a plaza or a pier has no road to mirror. */
  offRoad: Object.freeze([6, 16]),
});

/**
 * How much of the reflection pass to show (0..1) for this view: wetness above the masks' skip,
 * a camera above the plane but not too high, a moderate grade and a road within reach.
 */
export function passGate({ wet, skipBelow, cameraHeight, grade, offRoad = 0 }) {
  if (!(wet > skipBelow) || !(cameraHeight > 0.2)) return 0;
  return (1 - smooth(GATES.cameraHeight[0], GATES.cameraHeight[1], cameraHeight))
    * (1 - smooth(GATES.grade[0], GATES.grade[1], Math.abs(grade)))
    * (1 - smooth(GATES.offRoad[0], GATES.offRoad[1], offRoad));
}
