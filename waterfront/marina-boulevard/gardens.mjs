// What grows in each front garden of the row. Pure: the plan is a list of plants in world metres, made from
// the free ground-floor spans that marina-houses/model.js records on every lot (lot.garden).
// Built to the photographs (SOURCES.md): a clipped hedge at the sidewalk edge of the bed, a flowering or
// evergreen shrub against the wall, and clipped "lollipop" trees or a column juniper beside the garage and door.
const rand = (seed, n) => { const s = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Plants of one lot: [{ kit: 'shrub' | 'tree', kind, x, y, z, turn, scale, shade }]. */
export function planGarden(lot) {
  const g = lot.garden, out = [];
  if (!g) return out;
  const turn = Math.atan2(-lot.uz, lot.ux);   // hedge tiles run along the wall (their local +x)
  const y = lot.base + .1;
  g.spans.forEach(([a, b], index) => {
    const len = b - a, seed = lot.seed + index * 17;
    // Hedge along the front edge of the bed: 1 m tiles, stretched to fill the span.
    if (len >= 1.4) {
      const n = Math.max(1, Math.round((len - .3) / 1.05)), tile = (len - .3) / n, height = .72 + rand(seed, 1) * .3;
      for (let i = 0; i < n; i++) {
        const p = g.point(a + .15 + tile * (i + .5), 0, g.depth - .42);
        out.push({ kit: 'shrub', kind: 'hedge-boxwood-1m', x: p[0], y, z: p[2], turn, scale: [tile / 1.0, height / .96, 1], shade: 1 });
      }
    }
    // Shrubs against the wall.
    const shrubs = len >= 3.4 ? 2 : len >= 1.2 ? 1 : 0;
    for (let i = 0; i < shrubs; i++) {
      const r = rand(seed, 3 + i), kind = r < .34 ? 'shrub-flowering' : r < .78 ? 'shrub-evergreen' : r < .9 ? 'shrub-flax' : 'shrub-agave';
      const p = g.point(a + len * (i + .5) / shrubs + (rand(seed, 5 + i) - .5) * .3, 0, .5);
      out.push({ kit: 'shrub', kind, x: p[0], y, z: p[2], turn: rand(seed, 7 + i) * 6.283, scale: .62 + rand(seed, 9 + i) * .3, shade: 1 });
    }
    // A clipped tree or a column juniper at the end of the span next to the garage or the door.
    const pick = rand(lot.seed, 11 + index);
    if (len >= 1.1 && pick < .62) {
      const end = a < g.width - b ? b - .55 : a + .55, p = g.point(end, 0, 1.0);
      if (pick < .4) {
        const s = .4 + rand(seed, 13) * .14;
        out.push({ kit: 'tree', kind: 'broadleaf-young', x: p[0], y: y - .05, z: p[2], turn: rand(seed, 15) * 6.283, scale: [s * 1.25, s, s * 1.25], shade: 1.05 + rand(seed, 17) * .2 });
      } else {
        out.push({ kit: 'shrub', kind: 'shrub-evergreen', x: p[0], y, z: p[2], turn: rand(seed, 15) * 6.283, scale: [.52, 1.9 + rand(seed, 19) * .7, .52], shade: 1 });
      }
    }
  });
  // A potted plant in each nook (the pot is drawn by model.js): a clipped column, a ball, or a spiky accent.
  (g.nooks ?? []).forEach(([a, b], index) => {
    const seed = lot.seed + 300 + index * 23, pick = rand(seed, 1), p = g.point((a + b) / 2, 0, .42), top = y + .32;
    if (pick < .42) out.push({ kit: 'shrub', kind: 'shrub-evergreen', x: p[0], y: top, z: p[2], turn: rand(seed, 2) * 6.283, scale: [.4, 1.25 + rand(seed, 3) * .6, .4], shade: 1 });
    else if (pick < .68) out.push({ kit: 'shrub', kind: 'shrub-evergreen', x: p[0], y: top, z: p[2], turn: rand(seed, 2) * 6.283, scale: .46 + rand(seed, 3) * .1, shade: 1 });
    else if (pick < .84) out.push({ kit: 'shrub', kind: rand(seed, 4) < .5 ? 'shrub-flax' : 'shrub-agave', x: p[0], y: top, z: p[2], turn: rand(seed, 2) * 6.283, scale: .4, shade: 1 });
    else if (pick < .94) out.push({ kit: 'shrub', kind: 'shrub-flowering', x: p[0], y: top, z: p[2], turn: rand(seed, 2) * 6.283, scale: .44, shade: 1 });
  });
  return out;
}
