// The drive core reaches a few render modules for pure helpers (src/render/grass.ts grassShapes, via
// waterfront/landscape/driving-surface.mjs). Their three.js imports resolve here in the
// JavaScriptCore bundle, which has no renderer: any use throws, and the bundle tests would fail.
const absent = (name) => function three() { throw Error(`three.js (${name}) is not part of the drive core`); };
export const MeshBasicNodeMaterial = absent('MeshBasicNodeMaterial');
export const MeshPhysicalNodeMaterial = absent('MeshPhysicalNodeMaterial');
export const MeshStandardNodeMaterial = absent('MeshStandardNodeMaterial');
export const InterpolationSamplingMode = Object.freeze({});
export const InterpolationSamplingType = Object.freeze({});
export const interleaveAttributes = absent('interleaveAttributes');
export default {};
// (module-level constants in the render modules build these at load: inert values here)
// (any method on one returns it again, so chained set-up like new Color(c).toArray() still loads)
class Inert {
  constructor(...args) {
    const self = new Proxy(this, { get: (target, key) => (key in target ? target[key] : () => self) });
    this.args = args;
    return self;
  }
}
export class Vector2 extends Inert {}
export class Vector3 extends Inert {}
export class Vector4 extends Inert {}
export class Color extends Inert {}
export class Matrix3 extends Inert {}
export class Matrix4 extends Inert {}
export class Quaternion extends Inert {}
export class Euler extends Inert {}
// (air-perf/look-around.js, reached through Fort Mason's yard edge, reads these at load: `T.Object3D.prototype.onBeforeRender`,
// `new T.Sphere()`, `new T.Frustum()`; air-perf's texture gate a `new T.TextureLoader()`)
export class Object3D extends Inert {}
export class Sphere extends Inert {}
export class Frustum extends Inert {}
export class Box3 extends Inert {}
export class TextureLoader extends Inert {}
// The one piece of three.js the drive core runs: waterfront/fare-arrows.mjs takes `smoothstep` at
// load, to size a fare's chevrons along the street. These are three's own lines
// (src/math/MathUtils.js), compared with three's over a sweep of values by
// visionos/tests/fares.spec-node.mjs.
export const MathUtils = Object.freeze({
  smoothstep(x, min, max) {
    if (x <= min) return 0;
    if (x >= max) return 1;
    x = (x - min) / (max - min);
    return x * x * (3 - 2 * x);
  },
});
