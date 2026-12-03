import { ImageLoader, Texture, TextureSource } from 'three';

// Facades opt in for static finish scans. Each keeps its own UV transform, sampler
// and disposal lifetime. Three can share the GPU allocation for equal samplers.
const finishes = new Map();
const loader = new ImageLoader();

export function loadFinishMap(url) {
  const texture = new Texture();
  let entry = finishes.get(url);
  if (!entry) {
    const ready = loader.loadAsync(url).then(image => new TextureSource(image));
    entry = { ready, owners: 0 };
    finishes.set(url, entry);
    ready.catch(() => { if (finishes.get(url) === entry) finishes.delete(url); });
  }

  entry.owners++;
  let disposed = false;
  const release = () => {
    disposed = true;
    texture.removeEventListener('dispose', release);
    if (--entry.owners === 0 && finishes.get(url) === entry) finishes.delete(url);
  };
  texture.addEventListener('dispose', release);
  texture.userData.src = url; // the district load-policy capture reads this tag
  entry.ready.then(source => {
    if (disposed) return;
    texture.source = source;
    texture.needsUpdate = true;
  }, () => {});
  return texture;
}
