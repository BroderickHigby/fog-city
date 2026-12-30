// The pictures of the start view come as small copies first: the poster stands in front of the game until the street behind it
// is ready to be seen (../menu-starts/curtain.mjs).
//
// Roads, walls, windows, leaves and far hills wear some 50 pictures, 16 MB in all. They came after the first frame, many
// after the loading picture had gone, and the street changed under the player. scripts/assets/small-pictures.mjs makes
// copies of them, the build puts all copies into one file (packPictures), and the start loads it with its own files. The
// city is built with the copies. A copy is a Blob with one more thing on it, full(): it asks for the whole file, which then
// waits for its turn like any other held file. The texture gate calls it once something wears the copy, and changes the
// pictures one by one (waterfront/air-perf/texture-gate.js).
//
// Some places wear large pictures of their own: the start at North Beach waited for 4 MB of decks, sheds and boat clubs. Their
// copies are files of their own, and only a slow line brings them first (`singles`).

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
 * `keys`: what the file holds (policy.mjs assetKey). `load()`: the file's bytes, asked for with the first picture.
 * `on()`: may the copies be used now?
 * `singles`: { key: address }, copies of pictures that only a few starts wear, each a file of its own, and `loadSingle(address, key)`: its Blob. They are worn
 * while `slow()` says that the line is slow; on a quick one the start waits for the pictures themselves. That is asked once for each picture, with the
 * first question about it: the loading picture either waits for a picture or for its copy, and this must not change while the picture is on its way.
 */
export function createSmallPictures({ keys = [], load, singles = {}, loadSingle, slow = () => false, on = () => true }) {
  const known = new Set(keys), single = (key) => Object.hasOwn(singles, key), worn = new Map(), loaded = new Map();
  let pack = null, failed = false;
  const has = (key) => {
    if (!single(key)) return known.has(key) && !failed;
    if (!worn.has(key)) worn.set(key, slow());
    return worn.get(key);
  };
  const copy = async (key) => {
    if (!single(key)) {
      pack ??= load().then(readPictures).catch((error) => { failed = true; throw error; });
      return (await pack).get(key);
    }
    if (!loaded.has(key)) loaded.set(key, loadSingle(singles[key], key).then((blob) => ({ blob, whole: false })).catch((error) => { worn.set(key, false); throw error; }));
    return loaded.get(key);
  };
  return {
    /** Is there a copy, and is its full picture still to come? */
    has: (key) => on() && has(key),
    /** The copy. `full()` gets the whole file's Blob; it is called once at most, when something wears the copy. */
    async get(key, full) {
      const { blob, whole } = await copy(key);
      let coming = null;
      if (!whole) blob.full ??= () => (coming ??= full().then((file) => { known.delete(key); worn.set(key, false); return file; }));
      return blob;
    },
    /** Did the file not come? The full pictures are then used, as they come. */
    get failed() { return failed; },
  };
}
