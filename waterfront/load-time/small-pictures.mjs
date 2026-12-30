// The pictures of the start view come as small copies first: the poster stands in front of the game until the street behind it
// is ready to be seen (../menu-starts/curtain.mjs).
//
// Roads, walls, windows, leaves and far hills wear some 40 pictures, 12 MB in all. They came after the first frame, many
// after the loading picture had gone, and the street changed under the player. scripts/assets/small-pictures.mjs makes
// copies of them, the build puts all copies into one file (packPictures), and the start loads it with its own files. The
// city is built with the copies. A copy is a Blob with one more thing on it, full(): it asks for the whole file, which then
// waits for its turn like any other held file. The texture gate calls it once something wears the copy, and changes the
// pictures one by one (waterfront/air-perf/texture-gate.js).

/**
 * [[key, bytes, whole], ...] -> one file: the length of its list (four bytes), the list as JSON [[key, at, length, whole], ...],
 * the pictures. whole: this is no copy but the file itself.
 */
export function packPictures(pictures) {
  const at = new Map(); // (two keys may share one picture)
  let end = 0;
  for (const [, bytes] of pictures) if (!at.has(bytes)) { at.set(bytes, end); end += bytes.length; }
  const list = new TextEncoder().encode(JSON.stringify(pictures.map(([key, bytes, whole = false]) => [key, at.get(bytes), bytes.length, whole])));
  const out = new Uint8Array(4 + list.length + end);
  new DataView(out.buffer).setUint32(0, list.length, true);
  out.set(list, 4);
  for (const [bytes, from] of at) out.set(bytes, 4 + list.length + from);
  return out;
}

/** The file's pictures: key -> { blob, whole }. */
export function readPictures(buffer) {
  const start = 4 + new DataView(buffer).getUint32(0, true);
  return new Map(JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4))).map(([key, at, length, whole]) =>
    [key, { blob: new Blob([new Uint8Array(buffer, start + at, length)], { type: whole && key.endsWith('.png') ? 'image/png' : 'image/webp' }), whole }]));
}

/**
 * May this page wear the copy of this picture? A phone asks for the pictures of its walls and windows themselves (smaller ones), and the photo
 * waits for them. The others came last of all files there: until then the street trees stood bare, and every lawn and hill was pale.
 */
export const wearsCopy = (key, { handheld = false } = {}) => !handheld || !key.startsWith('textures/facades/');

/**
 * `keys`: what the file holds (policy.mjs assetKey). `load()`: the file's bytes, asked for with the first picture.
 * `on(key)`: may its copy be used now?
 */
export function createSmallPictures({ keys = [], load, on = () => true }) {
  const known = new Set(keys);
  let pack = null, failed = false;
  return {
    /** Is there a copy, and is its full picture still to come? */
    has: (key) => known.has(key) && !failed && on(key),
    /** The copy. `full()` gets the whole file's Blob; it is called once at most, when something wears the copy. */
    async get(key, full) {
      pack ??= load().then(readPictures).catch((error) => { failed = true; throw error; });
      const { blob, whole } = (await pack).get(key);
      let coming = null;
      if (!whole) blob.full ??= () => (coming ??= full().then((file) => { known.delete(key); return file; }));
      return blob;
    },
    /** Did the file not come? The full pictures are then used, as they come. */
    get failed() { return failed; },
  };
}
