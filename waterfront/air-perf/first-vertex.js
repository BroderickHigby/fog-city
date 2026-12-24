// A `flat` value (src/render/materials.ts: one seed a building; street-life/index.js: one a window) comes from one
// corner of its triangle: the last one in WebGL, the first one in Metal. Safari and Chrome on Apple devices close that
// gap by writing a turned copy of the index list for every draw call, and for every piece of a multi-draw: at least
// 64 KB each, kept until the graphics chip has drawn the frame. On an iPhone all of that counts as memory of the page.
// Every corner of our triangles carries the same flat value, so either rule draws the same picture. This asks for
// Metal's own, and no copy is made. (Where the browser does not know the extension, nothing changes.)

/**
 * @param {WebGL2RenderingContext} gl
 * @returns {boolean} whether the context now takes flat values from the first corner
 */
export function takeFirstVertex(gl) {
  const ext = gl?.getExtension?.('WEBGL_provoking_vertex');
  if (!ext) return false;
  ext.provokingVertexWEBGL(ext.FIRST_VERTEX_CONVENTION_WEBGL);
  return true;
}

/** The same for the game's renderer, and again when its graphics come back after a loss. */
export function installFirstVertex(renderer) {
  const state = { on: takeFirstVertex(renderer.getContext()) };
  renderer.domElement?.addEventListener('webglcontextrestored', () => { state.on = takeFirstVertex(renderer.getContext()); });
  return state;
}
