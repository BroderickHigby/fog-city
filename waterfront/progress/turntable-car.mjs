// The car on the garage's turntable (issue 793). The turntable has a renderer of its own, so its car is a copy that nobody else wears.
//
// The page's picture gate (air-perf/texture-gate.js) keeps every large picture back until a draw of the city asks for it, gives it to
// the city's graphics memory, and closes the page's copy. No draw of the city ever asked for this car: it stood on the turntable black,
// and a car that is also in the streets found its pictures closed. Now the gate leaves these pictures alone, the page's copy goes when
// the turntable has it, and the rest goes when the car leaves.
import { ImageBitmapLoader } from 'three';

/**
 * GLTFLoader plugin for the turntable: the gate leaves the pictures alone, and decodes them before the city's, for somebody waits.
 * (three reads pictures as <img> in Safari 16 and in the other browsers of an iPhone. The gate makes bitmaps of those too, but only
 * once a draw of the city asks. So this car's pictures are bitmaps from the start there as well.)
 */
export const forTurntable = (parser) => ({
  name: 'FC_turntable',
  beforeRoot() {
    if (!parser.textureLoader.isImageBitmapLoader) {
      if (typeof createImageBitmap !== 'function' || /Firefox\//.test(navigator.userAgent)) return; // (no bitmaps, or a Firefox before 98, that takes no options for them)
      const { manager, crossOrigin, requestHeader } = parser.options;
      parser.textureLoader = new ImageBitmapLoader(manager).setCrossOrigin(crossOrigin).setRequestHeader(requestHeader);
    }
    const pictures = parser.textureLoader;
    pictures.setOptions({ ...pictures.options, fcUrgent: true, fcElsewhere: true });
  },
  /** three takes a model for loaded when a picture of it did not come, and leaves that paint away. Here the car did not load: it can be chosen again. */
  async afterRoot() {
    const textures = await Promise.all(Object.values(parser.textureCache));
    if (!textures.includes(null)) return;
    for (const texture of textures) if (texture) closePicture(texture.source);
    throw new Error('a picture of the car did not come');
  },
});

/** Every texture that a model's materials wear. */
export function texturesOf(root) {
  const textures = new Set();
  root.traverse((o) => {
    for (const material of o.isMesh ? [o.material].flat() : []) for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
  });
  return [...textures];
}

/** The page's copy of a picture goes. (three reads its size later, and may ask for its pixels no more.) */
function closePicture(source) {
  const picture = source.data;
  if (!picture?.close) return;
  source.data = { width: picture.width, height: picture.height };
  source.dataReady = false;
  picture.close();
}

/** A model just read, before anything is put on it, as the turntable's own: `{ root, free }`. free() gives back what the chip and the page hold of it. */
export function ownCar(root) {
  const textures = texturesOf(root), shapes = new Set(), missing = new Map(); // (missing: a picture → its textures that the chip does not have yet)
  root.traverse((o) => { if (o.isMesh) shapes.add(o.geometry); });
  for (const texture of textures) {
    const { source } = texture;
    if (!missing.has(source)) missing.set(source, new Set());
    missing.get(source).add(texture);
    texture.onUpdate = () => { if (missing.get(source).delete(texture) && !missing.get(source).size) closePicture(source); };
  }
  return {
    root,
    free() {
      for (const texture of textures) { closePicture(texture.source); texture.dispose(); }
      for (const shape of shapes) shape.dispose();
    },
  };
}

/**
 * Which car stands on the turntable: the one chosen last, in the paint chosen last, in whatever order the files come.
 * load(id) reads a car (ownCar), put(root) sets it on the turntable (null: nothing), coatOf(id) is the paint on view, paint(root, id, coat)
 * puts it on, say('loading' | 'failed' | '') tells the player.
 */
export function createTurntableCar({ load, put, coatOf, paint, say }) {
  let here = null, coming = null;
  /** This car stands there now, or none: its name is on view already, so another car would stand under a wrong name. */
  function stand(car) {
    const before = here;
    put(car?.root ?? null);
    here = car;
    coming = null;
    say(car ? '' : 'failed');
    before?.free();
  }
  return {
    async show(id) {
      if (here?.id === id) {
        coming = null; // (a car chosen in between does not come any more)
        say('');
        const coat = coatOf(id);
        if (coat !== here.coat) paint(here.root, id, (here.coat = coat));
        return;
      }
      if (coming?.id === id) return;
      const mine = coming = { id };
      say('loading');
      let car = null;
      try {
        car = await load(id);
        if (coming === mine) {
          const coat = coatOf(id);
          paint(car.root, id, coat);
          stand({ ...car, id, coat });
          return;
        }
      } catch (error) {
        console.warn('[garage] car model', error);
        if (coming === mine) stand(null); // (it can be chosen again)
      }
      car?.free(); // (nobody asks for it any more, or it could not be put there)
    },
    /** The garage closes. */
    empty() { coming = null; say(''); here?.free(); here = null; },
    /** `id|paint` of the car that stands there. */
    shown: () => here && here.id + '|' + here.coat,
  };
}
