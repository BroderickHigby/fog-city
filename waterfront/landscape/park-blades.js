// The park lawns' part of the grass blade field (blades.js): loads what each park's lawn rule needs
// (park-turf.mjs) when the viewer comes near, then adds the park to the shared field. The field keeps
// its one draw and its tuft limit, so a park costs what the Marina Green costs.
import { LAWN_REACH_M, parkRaster, goldenGateGrass, panhandleGrass, alamoGrass, GGP_BOUNDS, PANHANDLE_BOUNDS, ALAMO_BOUNDS } from './park-turf.mjs';
import { boxWithin } from './turf.mjs';
import { MASK } from '../ggp-ground/mask-codec.mjs';

const MASK_URL = new URL('../ggp-ground/mask.png', import.meta.url).href;
const ALAMO_CLASSES_URL = new URL('../alamo-square/park-classes.png', import.meta.url).href;
const image = (url) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image ' + url)); i.src = url; });

/** Reads a big image in 128 px squares as they are asked for, so its whole bitmap never sits in script memory. */
function tiledPixels(img, size = 128, keep = 24) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true }), tiles = new Map(), pixel = [0, 0, 0];
  let lastKey = -1, last = null;
  return (col, row) => {
    if (col < 0 || row < 0 || col >= img.width || row >= img.height) return null;
    const i = Math.floor(col / size), k = Math.floor(row / size), key = k * 4096 + i;
    if (key !== lastKey) {
      last = tiles.get(key);
      if (!last) {
        context.clearRect(0, 0, size, size); context.drawImage(img, -i * size, -k * size);
        last = context.getImageData(0, 0, size, size).data;
        if (tiles.size >= keep) tiles.delete(tiles.keys().next().value);
        tiles.set(key, last);
      }
      lastKey = key;
    }
    const at = ((row - k * size) * size + col - i * size) * 4;
    pixel[0] = last[at]; pixel[1] = last[at + 1]; pixel[2] = last[at + 2];
    return pixel;
  };
}

const PARKS = [
  { id: 'golden-gate-park', bounds: GGP_BOUNDS, async load() {
    const [{ default: data }, { default: walks }, mask] = await Promise.all([import('../ggp-ground/data.json'), import('../ggp-ground/walks.json'), image(MASK_URL)]);
    const pixel = tiledPixels(mask);
    return goldenGateGrass({ outline: data.outline, drives: walks.drives, maskAt: (x, z) => pixel(Math.floor(x - MASK.x0), Math.floor(z - MASK.z0)) });
  } },
  { id: 'panhandle', bounds: PANHANDLE_BOUNDS, load: async () => panhandleGrass() },
  { id: 'alamo-square', bounds: ALAMO_BOUNDS, async load() {
    const [{ default: survey }, img] = await Promise.all([import('../alamo-square/park-survey.json'), image(ALAMO_CLASSES_URL)]);
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
    const context = canvas.getContext('2d'); context.drawImage(img, 0, 0);
    const rgba = context.getImageData(0, 0, img.width, img.height).data;
    return alamoGrass({ survey, classes: Uint8Array.from({ length: img.width * img.height }, (_, i) => Math.round(rgba[i * 4] / 32)) });
  } },
];

export function createParkBlades(field) {
  const started = new Set();
  return {
    update(viewer) {
      for (const park of PARKS) {
        if (started.has(park.id) || !boxWithin(park.bounds, viewer.x, viewer.z, LAWN_REACH_M)) continue;
        started.add(park.id);
        park.load().then((lawn) => field.addSite(parkRaster(park.id, park.bounds, lawn)), (error) => console.warn('Park grass', park.id, error));
      }
    },
  };
}
