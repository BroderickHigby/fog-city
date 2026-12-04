// Starting coverage is measured from the cab, including an adjoining block at any tile seam.
export const DRIVE_START_RADIUS = 120;
export function startingTiles(terrain, x, z) {
  const own = terrain.idAt(x, z);
  return terrain.around(own).filter(id => {
    const b = terrain.specs.get(id)?.bbox;
    return b && Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3])) <= DRIVE_START_RADIUS;
  });
}

// Use the actual municipal footprint where available. A long facade can be on the
// starting block even though its placement origin is on the next one.
export function footprintBounds(records) {
  let left = Infinity, north = Infinity, right = -Infinity, south = -Infinity;
  for (const r of records) for (const [x,z] of r.footprint ?? []) {
    left=Math.min(left,x); north=Math.min(north,z); right=Math.max(right,x); south=Math.max(south,z);
  }
  return left <= right ? [left,north,right,south] : null;
}

export function pendingLandmark(sites, bounds, at, attached) {
  for (const site of sites) {
    const id = site.entry.id, b = bounds.get(id);
    const dx = b ? Math.max(b[0]-at.x,0,at.x-b[2]) : site.x-at.x;
    const dz = b ? Math.max(b[1]-at.z,0,at.z-b[3]) : site.z-at.z;
    if (Math.hypot(dx,dz) <= DRIVE_START_RADIUS && !attached(id)) return id;
  }
  return null;
}

// Use the same bounding sphere Three used for culling. Instanced meshes can cover an
// entire block. Without a bound, conservatively include the draw in the starting view.
export function nearStartingDraw(object, geometry, at) {
  const sphere = object?.boundingSphere ?? geometry?.boundingSphere;
  const e = object?.matrixWorld?.elements;
  if (!sphere || !e) return true;
  const c = sphere.center;
  const x = e[0]*c.x + e[4]*c.y + e[8]*c.z + e[12];
  const z = e[2]*c.x + e[6]*c.y + e[10]*c.z + e[14];
  const scale = object.matrixWorld.getMaxScaleOnAxis();
  return Math.hypot(x-at.x, z-at.z) <= DRIVE_START_RADIUS + sphere.radius*scale;
}

export function createDriveStart({ camera, scene, at, street }) {
  const transitions = [];
  let reason = 'first render', ready = false, draws = 0, block = null, centre = null;
  return {
    begin() { block = null; centre = typeof at === 'function' ? at() : at; },
    held(cam, sc, geometry, object, why) {
      if (!block && cam === camera && sc === scene && nearStartingDraw(object, geometry, centre)) block = why;
    },
    drawn() {
      draws++;
      const next = street(centre) || block;
      if (reason !== next && transitions.length < 120) transitions.push([Math.round(performance.now()), next]);
      reason = next; ready = !reason;
    },
    get ready() { return ready; },
    info: () => ({ ready, reason, draws, radiusM: DRIVE_START_RADIUS, centre: centre && { x:centre.x, z:centre.z }, transitions: transitions.slice() }),
  };
}
