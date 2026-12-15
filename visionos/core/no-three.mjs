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
