// The baked cloud strip's shape, shared by the bake (bake.mjs) and the shader (shader.js).
// span: radians of bearing one copy covers (it repeats behind you); top: radians above the horizon.
export const STRIP = Object.freeze({ width: 2048, height: 512, span: Math.PI, top: 0.6 });
