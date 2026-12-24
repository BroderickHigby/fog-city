// What three keeps of a model file (2026-12-23). GLTFLoader hands over { scene, animations, ..., parser }, and the
// parser holds the file's bytes, the pieces cut from them, the decoded buffers and pictures and every object made
// from them, for as long as anything holds the loaded model: some 75 MB of files and pieces once the city has
// settled, on a page that iPhone Safari stops near 2 GB. Nothing in the game reads the parser, so it is emptied
// once the model has been handed over (index.js, around GLTFLoader.parse).

/** Empty the parser of a loaded model and take it off the result. The scene, clips and materials are untouched. */
export function releaseParser(gltf) {
  const parser = gltf?.parser;
  if (!parser) return;
  gltf.parser = null;
  parser.cache?.removeAll?.();
  parser.associations?.clear?.();
  for (const cache of ['primitiveCache', 'nodeCache', 'sourceCache', 'textureCache']) if (parser[cache]) parser[cache] = {};
  for (const cache of ['meshCache', 'cameraCache', 'lightCache']) if (parser[cache]) parser[cache] = { refs: {}, uses: {} };
  const file = parser.extensions?.KHR_binary_glTF;
  if (file) file.body = null;
}
