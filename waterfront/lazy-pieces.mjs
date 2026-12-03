// Set pieces that phones build only when the player comes near (device-profile.mjs, `lite`).
// A phone keeps less memory and starts sooner when far districts are not built at start.
// On other devices every piece is built at once, as before.
//
// lazy.add(id, area, build) returns a stand-in for the piece (lazy.part(id, key) one for a part
// of it). Until the piece is built, the stand-in's methods do nothing and info() returns
// { deferred: true }. Once built, the stand-in passes every call to the real piece.
// lazy.update(points) builds the waiting piece nearest to any point (the car, the walker or the
// camera) if it is within `reach` metres. It builds at most one piece per call, so one frame
// never builds two districts. lazy.onBuilt(fn) runs fn(id) after each build by update().

/** Distance from (x, z) to an area { minX, maxX, minZ, maxZ } (0 inside it). */
export function areaDistance(area, x, z) {
  const dx = Math.max(area.minX - x, 0, x - area.maxX);
  const dz = Math.max(area.minZ - z, 0, z - area.maxZ);
  return Math.hypot(dx, dz);
}

function standIn(resolve) {
  return new Proxy({}, {
    get(_, key) {
      const real = resolve();
      if (real) {
        const value = real[key];
        return typeof value === 'function' ? value.bind(real) : value;
      }
      if (key === 'info') return () => ({ deferred: true });
      if (key === 'then') return undefined;
      return () => undefined;
    },
  });
}

export function createLazyPieces({ enabled, reach = 1200 }) {
  const pieces = new Map();
  const listeners = [];
  return {
    add(id, area, build) {
      const piece = { id, area, build, real: null };
      pieces.set(id, piece);
      if (!enabled) piece.real = build();
      return piece.real ?? standIn(() => piece.real);
    },
    part(id, key) {
      const piece = pieces.get(id);
      return piece.real ? piece.real[key] : standIn(() => piece.real?.[key]);
    },
    onBuilt(fn) { listeners.push(fn); },
    /** Build the nearest waiting piece within reach of any point. Returns its id, or null. */
    update(points) {
      let best = null, bestDistance = Infinity;
      for (const piece of pieces.values()) {
        if (piece.real) continue;
        for (const p of points) {
          if (!p) continue;
          const d = areaDistance(piece.area, p.x, p.z);
          if (d <= reach && d < bestDistance) { best = piece; bestDistance = d; }
        }
      }
      if (!best) return null;
      best.real = best.build();
      for (const fn of listeners) fn(best.id);
      return best.id;
    },
    info() {
      return Object.fromEntries([...pieces.values()].map(p => [p.id, p.real ? 'built' : 'waiting']));
    },
  };
}
