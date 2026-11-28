// Clearance from the street graph: how far a point is outside the nearest carriageway
// (distance to the centreline less half the drawn width). Pure; built once per roads.json.
export function streetGapFn(roads, cell = 60) {
  const bins = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const e of roads?.edges ?? []) {
    const p = e.points;
    for (let k = 1; k < p.length; k++) {
      const [ax, az] = p[k - 1], [bx, bz] = p[k], half = e.widthM / 2;
      const seg = { ax, az, bx, bz, half };
      for (let i = Math.floor((Math.min(ax, bx) - half) / cell); i <= Math.floor((Math.max(ax, bx) + half) / cell); i++) {
        for (let j = Math.floor((Math.min(az, bz) - half) / cell); j <= Math.floor((Math.max(az, bz) + half) / cell); j++) {
          const k2 = key(i, j);
          if (!bins.has(k2)) bins.set(k2, []);
          bins.get(k2).push(seg);
        }
      }
    }
  }
  return (x, z) => {
    let best = Infinity;
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      for (const s of bins.get(key(i, j)) ?? []) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz;
        const t = l ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l)) : 0;
        best = Math.min(best, Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.half);
      }
    }
    return best;
  };
}

/** A ring shrunk toward its centre until every vertex is `clear` metres outside the streets. */
export function clearOfStreets(ring, gap, clear = 0.8) {
  const c = ring.reduce((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);
  for (let k = 1; k >= 0.5; k -= 0.02) {
    const r = ring.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);
    if (r.every(([x, z]) => gap(x, z) > clear)) return r;
  }
  return null;
}
