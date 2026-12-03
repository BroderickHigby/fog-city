// Fetch the actual spawn tile while main.js prepares the transport and street layers.
// The streamer consumes these same promises, then owns tile caching and retries.
export function createStartingBlock({ readManifest, readCollider, readModel }) {
  const manifest = readManifest();
  // The request starts before the spawn is known. createCity surfaces the original rejection.
  manifest.catch(() => {});
  const colliders = new Map();
  const models = new Map();
  function warm(cache, path, read) {
    if (!path || cache.has(path)) return;
    const request = read(path);
    cache.set(path, request);
    request.catch(() => {
      if (cache.get(path) === request) cache.delete(path);
    });
  }
  function consume(cache, path, read) {
    const request = cache.get(path);
    cache.delete(path);
    return request ?? read(path);
  }
  let warmed = false;
  return {
    manifest,
    warm({ x, z }) {
      if (warmed || !Number.isFinite(x) || !Number.isFinite(z)) return;
      warmed = true;
      void manifest.then(doc => {
        const size = doc.tileSizeM ?? 500;
        const ix = Math.floor(x / size), iz = Math.floor(z / size);
        const tile = doc.tiles.find(t => t.ix === ix && t.iz === iz);
        if (!tile?.glb) return;
        warm(models, tile.glb, readModel);
        // The terrain conform for this mesh samples its own collider and its eight neighbours.
        for (const neighbor of doc.tiles) {
          if (Math.abs(neighbor.ix - ix) <= 1 && Math.abs(neighbor.iz - iz) <= 1) {
            warm(colliders, neighbor.collider, readCollider);
          }
        }
      }).catch(() => {}); // createCity awaits the same manifest and reports a load failure.
    },
    collider: path => consume(colliders, path, readCollider),
    model: path => consume(models, path, readModel),
  };
}
