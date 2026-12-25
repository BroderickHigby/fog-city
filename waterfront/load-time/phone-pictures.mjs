// A phone's own small copies of the large loose pictures (2026-12-24): street and park trees, streets, decks, house and
// pier materials. The phone draws a picture with color at most 512 px a side and one without color at most 256
// (air-perf/texture-gate.js capPx, dataPx), but the browser decodes the whole file first: 17 MB for 2048 x 2048. On Bay
// Street the trees of several parks come in at once, and each part of the game loads its own leaf pictures: 24 of that
// size in 6 seconds. In a race that took the page past the 2,048 MB at which iOS stops it.
//   - the load gate (./index.js) fetches the copy in place of the file, and the file itself when there is no copy;
//   - it hands one <img> to everybody who asks for the same picture, so the gate decodes and uploads it once.
// The copies are made by scripts/assets/phone-pictures.py into public/textures/phone/; ./phone-pictures.json lists them by
// the load gate's key (policy.mjs assetKey). No DOM here: the node spec tests it.

/** Where the copy of a picture lies, under the asset root. */
export const phoneFile = (key) => 'textures/phone/' + key.replace(/^textures\//, '').replace(/^asset:/, 'asset/');

/** phonePictures(list, root) -> (key) => the address of the picture's small copy, or null when it has none. */
export function phonePictures(list, root) {
  const has = new Set(list);
  return (key) => (key !== null && has.has(key) ? root + phoneFile(key) : null);
}

/** A server that answers an unknown address with its start page: no copy there either. */
const found = (response) => response.ok && !response.headers.get('content-type')?.includes('text/html');

/** The copy when there is one, else the file: `get(address)` fetches. */
export const withCopy = (get, copy, address) => (copy
  ? get(copy).then((response) => (found(response) ? response : get(address)), () => get(address))
  : get(address));

/**
 * One <img> for everybody who asks for the same picture. load(address, done, failed) loads it the first time; a picture
 * that failed is asked for again by the next one. The small files stay here for as long as the page lives (4 MB when all
 * of them were asked for).
 */
export function sharedImages() {
  const images = new Map(); // address -> Promise<HTMLImageElement>
  return (address, load, done, failed) => {
    let image = images.get(address);
    if (!image) {
      image = new Promise((resolve, reject) => load(resolve, reject));
      images.set(address, image);
      image.catch(() => images.delete(address));
    }
    image.then(done, failed);
  };
}
