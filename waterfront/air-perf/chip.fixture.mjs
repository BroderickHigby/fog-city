// three's own code for pictures on the graphics chip (unit tests), over a chip that keeps nothing but their sizes and pixels and
// refuses what a real one refuses: a picture gets its room once, and nothing larger goes into it.
import { WebGLInfo } from 'three/src/renderers/webgl/WebGLInfo.js';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLTextures } from 'three/src/renderers/webgl/WebGLTextures.js';

export function createChip() {
  const uploads = []; // [name, width, height] of each picture that went up
  let bound = null, asked = null;
  const gl = new Proxy({ createTexture: () => ({ room: null, pixels: null }), deleteTexture() {} }, { get: (own, name) => own[name] ?? (/^[A-Z0-9_]+$/.test(String(name)) ? String(name) : () => {}) });
  const put = (level, width, height, picture) => {
    if (level > 0) return;
    if (!bound?.room || width > bound.room[0] || height > bound.room[1]) throw new Error(`GL: ${width} x ${height} into ${bound?.room}`);
    bound.pixels = picture.kept?.slice() ?? null;
    uploads.push([asked.name, width, height]);
  };
  const state = new Proxy({
    bindTexture(type, handle) { bound = handle ?? null; }, unbindTexture() { bound = null; },
    texStorage2D(type, levels, format, width, height) { if (bound.room) throw new Error('GL: a picture gets its room once'); bound.room = [width, height]; },
    texSubImage2D(type, level, x, y, ...rest) { if (rest.length === 3) put(level, rest[2].width, rest[2].height, rest[2]); else put(level, rest[0], rest[1], { kept: rest[4] }); },
  }, { get: (own, name) => own[name] ?? (() => {}) });
  const properties = new WebGLProperties(), info = new WebGLInfo(gl);
  const textures = new WebGLTextures(gl, { has: () => false, get: () => null }, state, properties, { maxTextures: 16, maxTextureSize: 8192, maxCubemapSize: 8192, maxSamples: 4, getMaxAnisotropy: () => 1 }, { convert: (value) => value }, info);
  const handle = (texture) => (properties.has(texture) ? properties.get(texture).__webglTexture : undefined);
  return {
    uploads,
    renderer: { info, properties, initTexture(texture) { asked = texture; textures.setTexture2D(texture, 0); state.unbindTexture(); } },
    /** The width of what the chip has of it, 0 for nothing. */
    size: (texture) => handle(texture)?.room?.[0] ?? 0,
    pixels: (texture) => handle(texture)?.pixels,
    count: () => info.memory.textures,
  };
}
