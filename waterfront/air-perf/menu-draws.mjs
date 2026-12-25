// First draws in the menu (air-perf, 2026-12-24).
//
// The graphics process finishes a program at its first draw (first-draw-pace.mjs), some 54 ms each on a first visit. The
// menu shows a small part of the start, so about 100 programs got their first draw in the first two frames of a drive:
// one stop of 5 s (Mac M5 Max, 15 s in the menu). Here, while the menu shows, one object of each program that no frame has
// drawn is let through the view test (src/render/look-around.ts) and drawn once, a few a frame, into the scene's own
// picture: the chip's version depends on that picture's format. The draw may touch one pixel in a corner, and it does not
// wait for the object's own pictures: small stand-ins take their place, as the program does not depend on them.
import * as T from 'three';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'displacementMap',
  'specularMap', 'specularColorMap', 'specularIntensityMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap', 'lightMap', 'gradientMap'];

/** Objects read a frame. */
export const READ_A_FRAME = 500;
/** The largest shape that is sent to the chip for this, in bytes. */
export const MOST_BYTES = 3_000_000;

const bytesOf = (geometry) => {
  let n = geometry.index?.array?.byteLength ?? 0;
  for (const k in geometry.attributes) n += (geometry.attributes[k].array ?? geometry.attributes[k].data?.array)?.byteLength ?? 0;
  return n;
};

/**
 * Finds one object for each program that is not drawn yet, the one with the smallest shape. programOf(material) and
 * drawn(program) come from the shader gate; able(object) says whether it may be drawn out of view. frame(root) reads a
 * share of the scene and returns the finds of the last whole reading, by rank(object, material): [{ object, program, rank }].
 */
export function createDrawPicker({ programOf, drawn, able, rank = () => 0, read = READ_A_FRAME, mostBytes = MOST_BYTES }) {
  let stack = null, found = new Map(), list = [];
  return {
    frame(root) {
      stack ??= [root];
      for (let n = 0; n < read && stack.length; n++) {
        const o = stack.pop();
        if (!o.visible) continue;
        for (const c of o.children) stack.push(c);
        if (!o.material || !able(o)) continue;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          const program = m.visible ? programOf(m) : undefined;
          if (program === undefined || drawn(program)) continue;
          const bytes = bytesOf(o.geometry), had = found.get(program);
          if (bytes <= mostBytes && !(had?.bytes <= bytes)) found.set(program, { object: o, program, bytes, rank: rank(o, m) });
        }
      }
      if (!stack.length) { stack = null; list = [...found.values()].sort((a, b) => a.rank - b.rank); found = new Map(); }
      list = list.filter((f) => !drawn(f.program) && f.object.parent);
      return list;
    },
  };
}

const standIns = new Map(); // color space and uv channel -> a texture of one pixel
function standIn(like) {
  const key = `${like.colorSpace}|${like.channel}`;
  let t = standIns.get(key);
  if (!t) {
    t = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    t.colorSpace = like.colorSpace; t.channel = like.channel; t.needsUpdate = true;
    standIns.set(key, t);
  }
  return t;
}

/** Runs draw() with stand-ins for the material's plain pictures, and puts them back. */
export function withStandIns(material, draw) {
  const own = [];
  for (const k of MAPS) {
    const t = material[k];
    if (!t?.isTexture || t.isCubeTexture || t.isRenderTargetTexture || t.isDataArrayTexture || t.isCompressedArrayTexture || t.isVideoTexture) continue;
    own.push([k, t]);
    material[k] = standIn(t);
  }
  try { draw(); } finally { for (const [k, t] of own) material[k] = t; }
}
