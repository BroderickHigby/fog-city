// Flow, on the street or not: moves count only on the roadway. People walk on the sidewalks, the lawns and the
// plazas, and the game's rule is that people are never part of a move, so nothing done there scores. Pure: no DOM,
// no clock.
//
// The index is a grid of the street segments of ctx.roads, each stored in every cell its corridor (the street's
// half width and STREET.slack) reaches. It is built in slices (add(n) at a time, from an idle callback), so it
// never costs a frame; until it is whole, every place counts as street (the benefit of the doubt).
//   const index = createStreetIndex(roads);
//   while (!index.done) index.add(1500);       // (in idle slices in the game)
//   index.on(x, z)                              // true on the street, false off it

export const STREET = Object.freeze({
  /** Grid cell, m. */
  cell: 32,
  /** Beyond the street's half width (m): the car's own half width and a little more (a parking lane, a wide corner). */
  slack: 2.5,
  /** A street with no width in the data is this wide (m). */
  width: 10,
});

/** Walk-only ways: the city's stairways and pedestrian streets (`pedestrian: true` in roads.json), paths. */
const walkOnly = (e) => e.pedestrian === true || e.kind === 'path' || e.kind === 'stairs';

/** `roads`: { edges: [{ kind, widthM, pedestrian?, points: [[x, z], ...] }] } (ctx.roads). Walk-only ways are left out. */
export function createStreetIndex(roads) {
  const edges = (roads?.edges ?? []).filter((e) => e?.points?.length > 1 && !walkOnly(e));
  let total = 0;
  for (const e of edges) total += e.points.length - 1;
  // (each segment: ax, az, bx, bz, the reach from its centerline that is still street)
  const seg = new Float32Array(total * 5);
  const cells = new Map();
  let next = 0, used = 0;
  const key = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);

  const index = {
    done: edges.length === 0,
    /** Add up to `n` more edges. Returns true when the index is whole. */
    add(n = 1500) {
      const end = Math.min(edges.length, next + n);
      for (; next < end; next++) {
        const e = edges[next], reach = (e.widthM > 0 ? e.widthM : STREET.width) / 2 + STREET.slack;
        for (let i = 1; i < e.points.length; i++) {
          const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], k = used++;
          seg[k * 5] = ax; seg[k * 5 + 1] = az; seg[k * 5 + 2] = bx; seg[k * 5 + 3] = bz; seg[k * 5 + 4] = reach;
          const x0 = Math.floor((Math.min(ax, bx) - reach) / STREET.cell), x1 = Math.floor((Math.max(ax, bx) + reach) / STREET.cell);
          const z0 = Math.floor((Math.min(az, bz) - reach) / STREET.cell), z1 = Math.floor((Math.max(az, bz) + reach) / STREET.cell);
          for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
            const c = key(cx, cz);
            let list = cells.get(c);
            if (!list) cells.set(c, list = []);
            list.push(k);
          }
        }
      }
      if (next >= edges.length) index.done = true;
      return index.done;
    },
    /** Is (x, z) on the street? True while the index is not whole, and everywhere when there are no streets at all. */
    on(x, z) {
      if (!index.done || !edges.length) return true;
      const list = cells.get(key(Math.floor(x / STREET.cell), Math.floor(z / STREET.cell)));
      if (!list) return false;
      for (let i = 0; i < list.length; i++) {
        const k = list[i] * 5, ax = seg[k], az = seg[k + 1], dx = seg[k + 2] - ax, dz = seg[k + 3] - az, reach = seg[k + 4];
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + t * dx - x, pz = az + t * dz - z;
        if (px * px + pz * pz <= reach * reach) return true;
      }
      return false;
    },
    info: () => ({ edges: edges.length, segments: total, built: next, cells: cells.size, done: index.done }),
  };
  return index;
}
