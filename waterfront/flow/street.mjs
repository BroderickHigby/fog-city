// Flow, on the street or not: moves count only on the roadway. People walk on the sidewalks, the lawns and the
// plazas, and the game's rule is that people are never part of a move, so nothing done there scores. Pure: no DOM,
// no clock.
//
// The index is a flat grid of the street segments of ctx.roads, each stored in every cell its corridor (the
// street's half width and STREET.slack) may reach. It is built in small slices (add(n) at a time, from an idle
// callback), so it never costs a frame; until it is whole, every place counts as street (the benefit of the doubt).
//   const index = createStreetIndex(roads);
//   while (!index.done) index.add(600);        // (in idle slices in the game)
//   index.on(x, z)                              // true on the street, false off it

export const STREET = Object.freeze({
  /** Grid cell, m. */
  cell: 32,
  /**
   * How far past the kerb the car's centre may be and still count (m). roads.json's widthM runs kerb to kerb, parking
   * lanes included, so this is only a wheel over the kerb. (The real game, session 2: clean driving in the lanes kept
   * the centre 1.5 m or more inside the kerb; a car on the sidewalk was 1.2 to 3.3 m past it, where people walk.)
   */
  slack: 0.5,
  /** A street with no width in the data is this wide (m). */
  width: 10,
});

/** Walk-only ways: the city's stairways and pedestrian streets (`pedestrian: true` in roads.json), paths. */
const walkOnly = (e) => e.pedestrian === true || e.kind === 'path' || e.kind === 'stairs';
const reachOf = (e) => (e.widthM > 0 ? e.widthM : STREET.width) / 2 + STREET.slack;

/**
 * `roads`: { edges: [{ kind, widthM, pedestrian?, points: [[x, z], ...] }] } (ctx.roads). Walk-only ways are left out.
 * The build is three passes, each in slices of about `n` segments: the bounds of the city, how many segments each
 * cell holds, then the segments into their cells. Typed arrays of a size known in advance: nothing grows while it
 * is built, so no slice stalls (a Map of growing lists did: up to 50 ms in one slice when it rehashed).
 */
export function createStreetIndex(roads) {
  const edges = (roads?.edges ?? []).filter((e) => e?.points?.length > 1 && !walkOnly(e));
  const S = STREET.cell;
  let pass = 0, next = 0, used = 0, total = 0;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  // the grid: its first cell, its size, and per cell the range start[c]..start[c + 1] of `items` (segment numbers)
  let gx = 0, gz = 0, nx = 0, nz = 0;
  let seg = null, start = null, items = null, fill = null;

  /** Count (pass 1) or file (pass 2) segment k in every cell of its corridor's box. */
  function file(k, write) {
    const o = k * 5, ax = seg[o], az = seg[o + 1], bx = seg[o + 2], bz = seg[o + 3], r = seg[o + 4];
    const x0 = Math.max(0, Math.floor(((ax < bx ? ax : bx) - r) / S) - gx), x1 = Math.min(nx - 1, Math.floor(((ax > bx ? ax : bx) + r) / S) - gx);
    const z0 = Math.max(0, Math.floor(((az < bz ? az : bz) - r) / S) - gz), z1 = Math.min(nz - 1, Math.floor(((az > bz ? az : bz) + r) / S) - gz);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0, c = cx * nz + z0; cz <= z1; cz++, c++) {
        if (write) items[fill[c]++] = k;
        else start[c + 1]++;
      }
    }
  }

  const index = {
    done: edges.length === 0,
    /** About `n` more segments of work. Returns true when the index is whole. */
    add(n = 600) {
      let budget = n;
      while (!index.done && budget > 0) {
        if (pass === 0) {
          // the bounds, with each street's reach
          for (; next < edges.length && budget > 0; next++) {
            const e = edges[next], pts = e.points, r = reachOf(e);
            for (let i = 0; i < pts.length; i++) {
              const x = pts[i][0], z = pts[i][1];
              if (x - r < minX) minX = x - r;
              if (x + r > maxX) maxX = x + r;
              if (z - r < minZ) minZ = z - r;
              if (z + r > maxZ) maxZ = z + r;
            }
            total += pts.length - 1;
            budget -= pts.length;
          }
          if (next < edges.length) break;
          gx = Math.floor(minX / S); gz = Math.floor(minZ / S);
          nx = Math.floor(maxX / S) - gx + 1; nz = Math.floor(maxZ / S) - gz + 1;
          seg = new Float32Array(total * 5);
          start = new Int32Array(nx * nz + 1);
          pass = 1; next = 0;
        } else if (pass === 1) {
          // the segments, and how many fall in each cell
          for (; next < edges.length && budget > 0; next++) {
            const e = edges[next], pts = e.points, r = reachOf(e);
            for (let i = 1; i < pts.length; i++) {
              const k = used++, o = k * 5;
              seg[o] = pts[i - 1][0]; seg[o + 1] = pts[i - 1][1]; seg[o + 2] = pts[i][0]; seg[o + 3] = pts[i][1]; seg[o + 4] = r;
              file(k, false);
            }
            budget -= pts.length - 1;
          }
          if (next < edges.length) break;
          for (let c = 1; c < start.length; c++) start[c] += start[c - 1];
          items = new Int32Array(start[start.length - 1]);
          fill = start.slice(0, nx * nz);
          pass = 2; next = 0;
        } else {
          // each segment into its cells
          const end = Math.min(used, next + budget);
          budget -= end - next;
          for (; next < end; next++) file(next, true);
          if (next < used) break;
          fill = null;
          index.done = true;
        }
      }
      return index.done;
    },
    /** Is (x, z) on the street? True while the index is not whole, and everywhere when there are no streets at all. */
    on(x, z) {
      if (!index.done || !edges.length) return true;
      const cx = Math.floor(x / S) - gx, cz = Math.floor(z / S) - gz;
      if (!(cx >= 0 && cx < nx && cz >= 0 && cz < nz)) return false;
      const c = cx * nz + cz;
      for (let i = start[c], end = start[c + 1]; i < end; i++) {
        const o = items[i] * 5, ax = seg[o], az = seg[o + 1], dx = seg[o + 2] - ax, dz = seg[o + 3] - az, r = seg[o + 4];
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + t * dx - x, pz = az + t * dz - z;
        if (px * px + pz * pz <= r * r) return true;
      }
      return false;
    },
    info: () => ({ edges: edges.length, segments: total, pass, cells: nx * nz, entries: items?.length ?? 0, done: index.done }),
  };
  return index;
}
