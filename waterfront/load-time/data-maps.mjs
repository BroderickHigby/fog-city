// Which pictures of a model hold no colour: normals, roughness and metalness, shade (2026-12-23). Each costs as much
// graphics memory as the colour picture beside it, and shows far less of it on a phone's screen. On a phone or tablet
// at Low the texture gate decodes them at a smaller side (air-perf/texture-gate.js, dataPx). A decoded picture does
// not say what it is for, so this GLTFLoader plugin names them: they load through an ImageBitmapLoader whose options
// carry `fcData`. The gate reads that; the browser ignores it.
import { ImageBitmapLoader } from 'three';

/** The image indexes of a glTF file that only maps without colour use. */
export function dataImages(json) {
  const colour = new Set(), data = new Set();
  const note = (set, info) => {
    const texture = info && json.textures?.[info.index];
    if (!texture) return;
    if (texture.source !== undefined) set.add(texture.source);
    for (const extension of Object.values(texture.extensions ?? {})) if (extension?.source !== undefined) set.add(extension.source); // (WebP, AVIF)
  };
  for (const material of json.materials ?? []) {
    const pbr = material.pbrMetallicRoughness;
    note(colour, pbr?.baseColorTexture);
    note(colour, material.emissiveTexture);
    note(data, pbr?.metallicRoughnessTexture);
    note(data, material.normalTexture);
    note(data, material.occlusionTexture);
    for (const extension of Object.values(material.extensions ?? {})) {
      for (const [slot, info] of Object.entries(extension ?? {})) if (/Texture$/.test(slot)) note(/colou?r|diffuse/i.test(slot) ? colour : data, info);
    }
  }
  for (const image of colour) data.delete(image);
  return data;
}

/** The plugin: `loader.register(smallDataMaps)`. */
export function smallDataMaps(parser) {
  return {
    name: 'FC_small_data_maps',
    beforeRoot() {
      const usual = parser.textureLoader, data = dataImages(parser.json);
      if (!data.size || !usual?.isImageBitmapLoader) return;
      const small = new ImageBitmapLoader(parser.options.manager);
      small.setCrossOrigin(parser.options.crossOrigin);
      small.setRequestHeader(parser.options.requestHeader);
      small.setOptions({ ...usual.options, fcData: true });
      const load = parser.loadImageSource;
      parser.loadImageSource = function (index, loader) { return load.call(this, index, loader === usual && data.has(index) ? small : loader); };
    },
  };
}

/** The plugin that names a model's pictures: `loader.register(modelMaps)`. A computer at Low makes its large ones at half their size, and away
 * from the main thread (air-perf/texture-gate.js reads `fcModel`; the browser ignores it). */
export const modelMaps = (parser) => ({
  name: 'FC_model_maps',
  beforeRoot() { const l = parser.textureLoader; if (l?.isImageBitmapLoader) l.setOptions({ ...l.options, fcModel: true }); },
});

/** The plugins of every loader of models on this device, from the sides of its pictures (device-profile.mjs `pictureSides`: a small graphics chip of a computer takes them smaller too, issue 939). (`modelMaps` first: `smallDataMaps` takes its mark over) */
export const mapPlugins = (handheld, { capPx, dataPx }) => (handheld ? [smallDataMaps] : dataPx < capPx ? [modelMaps, smallDataMaps] : [modelMaps]);

/** A picture file that the page opens by itself says so with its name. (A mark for colours does not: a photo of the ground gets it after it was asked for, and
 * a scan of grass or sand, slopes and brightness in one, is the ground's look and never gets it.) */
export const named = (url, file) => Object.assign(file, { fcRelief: /[_-](normal|orm|rough)(?![a-z])/i.test(url) });
