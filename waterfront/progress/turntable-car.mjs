// The car on the garage's turntable (issue 793). The turntable has a renderer of its own, so its car is a copy that nobody else wears.
//
// The page's picture gate (air-perf/texture-gate.js) keeps every large picture back until a draw of the city asks for it, gives it to
// the city's graphics memory, and closes the page's copy. No draw of the city ever asked for this car: it stood on the turntable black,
// and a car that is also in the streets found its pictures closed. Now the gate leaves these pictures alone, the page's copy goes when
// the turntable has it, and the rest goes when the car leaves.

/** GLTFLoader plugin for the turntable: the gate leaves the pictures alone, and decodes them before the city's, for somebody waits. */
export const forTurntable = (parser) => ({
  name: 'FC_turntable',
  beforeRoot() {
    const pictures = parser.textureLoader;
    if (pictures?.isImageBitmapLoader) pictures.setOptions({ ...pictures.options, fcUrgent: true, fcElsewhere: true });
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
 * load(id) reads a car (ownCar), put(root) sets it on the turntable, coatOf(id) is the paint on view, paint(root, id, coat) puts it on,
 * busy(on) says that a car is on its way.
 */
export function createTurntableCar({ load, put, coatOf, paint, busy }) {
  let here = null, coming = null;
  return {
    async show(id) {
      if (here?.id === id) {
        coming = null; // (a car chosen in between does not come any more)
        busy(false);
        const coat = coatOf(id);
        if (coat !== here.coat) paint(here.root, id, (here.coat = coat));
        return;
      }
      if (coming?.id === id) return;
      const mine = coming = { id };
      busy(true);
      try {
        const car = await load(id);
        if (coming !== mine) { car.free(); return; }
        const coat = coatOf(id), before = here;
        paint(car.root, id, coat);
        put(car.root);
        here = { ...car, id, coat };
        before?.free();
      } catch (error) { console.warn('[garage] car model', error); }
      finally { if (coming === mine) { coming = null; busy(false); } }
    },
    /** The garage closes. */
    empty() { coming = null; busy(false); here?.free(); here = null; },
    /** `id|paint` of the car that stands there. */
    shown: () => here && here.id + '|' + here.coat,
  };
}
