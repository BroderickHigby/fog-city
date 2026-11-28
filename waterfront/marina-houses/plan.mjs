import { ELEVATIONS } from './elevations.mjs';

// Cut a shallow slice off the street side of the survey polygon. Bays, porches and eaves
// occupy this slice, leaving the remaining walls, rear courts and roof on the survey outline.
export function planHouse(building, angle, address, style) {
  const theta = angle * Math.PI / 180;
  const ux = Math.cos(theta), uz = Math.sin(theta), nx = uz, nz = -ux;
  const along = p => p[0] * ux + p[1] * uz;
  const across = p => p[0] * nx + p[1] * nz;
  const ring = building.footprint, front = Math.max(...ring.map(across));
  // On irregular footprints a narrow projecting window can be two metres ahead of the
  // full-width street wall. Find the shallowest cut that reaches the main room behind it.
  const span = Math.max(...ring.map(along)) - Math.min(...ring.map(along));
  let shell, section, station;
  for (const inset of [0.95, 1.4, 1.9, 2.6, 3.25]) {
    station = front - inset;
    shell = [];
    section = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const da = across(a) - station, db = across(b) - station;
      if (da < 0) shell.push(a);
      if ((da < 0) !== (db < 0)) {
        const t = da / (da - db);
        const hit = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        shell.push(hit);
        section.push(along(hit));
      }
    }
    if (Math.max(...section) - Math.min(...section) >= Math.min(5.8, span * .8)) break;
  }
  const lo = Math.min(...section), hi = Math.max(...section), middle = (lo + hi) / 2;
  const x = ux * middle + nx * station, z = uz * middle + nz * station;
  const top = building.topY, base = building.baseY, height = top - base;
  const seed = Number(building.id.split('.')[1]) || address;
  const measuredFloors=Math.max(1,Math.min(4,Math.round((height-2.85)/3.3)));
  const upperFloors=[145,151,155,445,479].includes(address)?1:([369,393,499,565,575,653,655,715,725,805].includes(address)?3:2);
  return { id: building.id, address, style, shell, x, z, ux, uz, nx, nz,
    width: hi - lo, base, top, height, projection: front - station,
    floors: ELEVATIONS[address] ? Math.min(measuredFloors,upperFloors) : measuredFloors, seed };
}
