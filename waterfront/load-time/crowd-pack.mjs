import { shuffleBytes, unshuffleBytes } from '../../src/io/assets.ts';

// Keep each texture's byte planes together for gzip. Adjacent animation
// frames share most of their bytes. Morph rows are independent poses.
function transform(bytes, lod, restore) {
  const { width, rowsPerFrame, frames, position, rotation, morph } = lod;
  if (!(bytes instanceof Uint8Array) || ![width, rowsPerFrame, frames, morph.height]
    .every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Invalid crowd dimensions');
  const out = new Uint8Array(bytes.length);
  let offset = 0;
  for (const layer of [position, rotation, morph]) {
    const size = layer === rotation ? 4 : 8;
    const height = layer === morph ? morph.height : frames * rowsPerFrame;
    const end = offset + width * height * size;
    if (layer.format !== (size === 4 ? 'RGBA8' : 'RGBA16F') || layer.height !== height ||
        layer.byteOffset !== offset || layer.byteLength !== end - offset || end > bytes.length)
      throw Error('Invalid crowd texture layout');

    const block = bytes.subarray(offset, end);
    const values = restore ? unshuffleBytes(block, size) : new Uint8Array(block);
    if (layer !== morph) {
      const stride = width * rowsPerFrame * size;
      for (let i = stride; i < values.length; i++)
        values[i] = restore ? values[i] + values[i - stride] : block[i] - block[i - stride];
    }
    out.set(restore ? values : shuffleBytes(values, size), offset);
    offset = end;
  }
  if (offset !== bytes.length) throw Error('Unexpected crowd texture length');
  return out;
}

export const encodeCrowdPack = (bytes, lod) => transform(bytes, lod, false);
export const decodeCrowdPack = (bytes, lod) => transform(bytes, lod, true);
