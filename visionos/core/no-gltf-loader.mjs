// The drive core never loads a model: the near bodies' PlayerBodies and activity bank are made from
// a record (core/near-bodies.mjs), so src/render/gltf-loader.ts, with the decoders it carries
// (Basis, Draco: megabytes of WebAssembly), is left out of the JavaScriptCore bundle.
export function createGltfLoader() {
  throw Error('the drive core loads no glTF models (visionos/core/no-gltf-loader.mjs)');
}
