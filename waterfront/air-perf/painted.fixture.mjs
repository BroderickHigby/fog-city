// A canvas with real pixels for the unit tests, as a browser keeps them: each color multiplied by its opacity.
export class Canvas {
  #width; #height; #pixels; #pen = null;
  constructor(width = 300, height = 150) { this.#width = width; this.#height = height; this.#clear(); }
  #clear() { this.#pixels = new Uint8ClampedArray(this.#width * this.#height * 4); }
  get width() { return this.#width; }
  set width(value) { this.#width = value; this.#clear(); }
  get height() { return this.#height; }
  set height(value) { this.#height = value; this.#clear(); }
  /** What it holds. */
  get kept() { return this.#pixels; }
  getContext(kind) {
    if (kind !== '2d') return null;
    const canvas = this, at = (x, y) => (y * canvas.#width + x) * 4;
    return this.#pen ??= {
      canvas, reads: 0,
      getImageData(x, y, w, h) {
        if (canvas.foreign) throw new Error('SecurityError');
        this.reads++;
        const image = new ImageData(new Uint8ClampedArray(w * h * 4), w);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const from = at(x + i, y + j), to = (j * w + i) * 4, a = canvas.#pixels[from + 3];
          for (let k = 0; k < 3; k++) image.data[to + k] = a === 0 ? 0 : Math.round(canvas.#pixels[from + k] * 255 / a);
          image.data[to + 3] = a;
        }
        return image;
      },
      putImageData(image, x, y) {
        for (let j = 0; j < image.height; j++) for (let i = 0; i < image.width; i++) {
          const from = (j * image.width + i) * 4, to = at(x + i, y + j), a = image.data[from + 3];
          for (let k = 0; k < 3; k++) canvas.#pixels[to + k] = Math.round(image.data[from + k] * a / 255);
          canvas.#pixels[to + 3] = a;
        }
      },
      /** One color, not multiplied. */
      fill(r, g, b, a = 255, x = 0, y = 0, w = canvas.#width, h = canvas.#height) {
        const image = new ImageData(new Uint8ClampedArray(w * h * 4), w);
        for (let i = 0; i < image.data.length; i += 4) { image.data[i] = r; image.data[i + 1] = g; image.data[i + 2] = b; image.data[i + 3] = a; }
        this.putImageData(image, x, y);
      },
      /** The nearest pixel, as the tests need no more. */
      drawImage(from, x, y, w, h) {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const to = at(x + i, y + j), source = (Math.floor(j * from.height / h) * from.width + Math.floor(i * from.width / w)) * 4;
          for (let k = 0; k < 4; k++) canvas.#pixels[to + k] = from.kept[source + k];
        }
      },
    };
  }
}

class Image {
  constructor(data, width) { if (data.length % (width * 4)) throw new Error('no whole rows'); this.data = data; this.width = width; this.height = data.length / 4 / width; }
}

/** The page's names for these for one test, and references that go when the test says so: collect(thing). */
export function painter(t) {
  const gone = new Set(), names = { HTMLCanvasElement: Canvas, ImageData: Image, WeakRef: class { constructor(o) { this.o = o; } deref() { return gone.has(this.o) ? undefined : this.o; } } };
  const before = Object.keys(names).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  Object.assign(globalThis, names);
  t.after(() => { for (const [name, own] of before) if (own) Object.defineProperty(globalThis, name, own); else delete globalThis[name]; });
  return { collect: (canvas) => { gone.add(canvas); gone.add(canvas.getContext('2d')); }, forget: (canvas) => gone.add(canvas) };
}
