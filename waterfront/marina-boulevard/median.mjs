// The divided blocks of Marina Boulevard (alignment.json): the planted median between the two carriageways
// and the lane paint a divided road carries. Pure: plans in world metres; view.js draws them.
import alignment from './alignment.json' with { type: 'json' };

export const MEDIAN = Object.freeze({
  width: 1.9,        // metres over the kerbs; the gap between the carriageways is about 2.6 m
  kerb: .15,         // kerb face height above the road
  setback: 5,        // metres from each end of the full-width run to the island nose
  roadLift: .157,    // the drawn road ribbons stand this far above the ground mesh (measured in the game)
  paintLift: .19,    // paint: 3 cm above the road, so a low camera sees it on the asphalt
  edgeLine: .45,     // yellow median edge line, metres off the island kerb line
  parkingLine: 2.3,  // white parking-lane line, metres off the outer kerb
  tick: 6.2,         // metres between parking stall ticks
  minFree: 2.2,      // metres of bare strip a block needs to carry an island
});

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(v[0], v[1]);

/**
 * Each block as a frame: origin on the centre line between the carriageways at its west end, `along` (unit,
 * toward the east), `across` (unit, toward the Green), length. `spacing` is the distance between the two
 * carriageway centre lines and `free` the bare strip between them. Only a block with MEDIAN.minFree of free
 * strip has an island; on the others the carriageways meet and a double yellow line parts them.
 */
export function medianBlocks(blocks = alignment.blocks) {
  return blocks.map((b) => {
    const s0 = b.south[0], s1 = b.south.at(-1), n0 = b.north[0], n1 = b.north.at(-1);
    const a = [(s0[0] + n0[0]) / 2, (s0[1] + n0[1]) / 2], z = [(s1[0] + n1[0]) / 2, (s1[1] + n1[1]) / 2];
    const d = sub(z, a), length = len(d), along = [d[0] / length, d[1] / length];
    let across = [-along[1], along[0]];
    const toGreen = sub(n0, s0);
    if (across[0] * toGreen[0] + across[1] * toGreen[1] < 0) across = [-across[0], -across[1]];
    const spacing = (len(sub(n0, s0)) + len(sub(n1, s1))) / 2, free = spacing - b.widthM;
    return { id: b.id, origin: a, along, across, length, spacing, free, island: free >= MEDIAN.minFree, widthM: b.widthM,
      at: (s, t = 0) => [a[0] + along[0] * s + across[0] * t, a[1] + along[1] * s + across[1] * t] };
  });
}

/** (x, z) => the top of the island drawn there, or null: some of the city's trees stand in it. `ground(x, z)`: the road's. */
export function medianTop(ground, blocks = medianBlocks()) {
  const islands = blocks.filter((b) => b.island), lift = MEDIAN.roadLift + MEDIAN.kerb;
  return (x, z) => {
    for (const { origin, along, across, length } of islands) {
      const dx = x - origin[0], dz = z - origin[1], s = dx * along[0] + dz * along[1];
      if (s >= MEDIAN.setback && s <= length - MEDIAN.setback && Math.abs(dx * across[0] + dz * across[1]) <= MEDIAN.width / 2) return ground(x, z) + lift;
    }
    return null;
  };
}

/** Paint stripes of one block: [{ s0, s1, t, half, color: 'yellow' | 'white' }] in the block frame. */
export function lanePaint(block) {
  const out = [], kerbT = block.spacing / 2 + block.widthM / 2;
  for (const side of [-1, 1]) {
    // Left of the fast lane: the yellow median edge line, or one line of the double yellow where there is no island.
    out.push({ s0: 0, s1: block.length, t: side * (block.island ? MEDIAN.width / 2 + MEDIAN.edgeLine : .14), half: block.island ? .055 : .065, color: 'yellow' });
    // Parking lane: white, solid, with a stall tick every MEDIAN.tick metres.
    const park = side * (kerbT - MEDIAN.parkingLine);
    out.push({ s0: 4, s1: block.length - 4, t: park, half: .05, color: 'white' });
    for (let s = 4 + MEDIAN.tick; s < block.length - 5; s += MEDIAN.tick) out.push({ s0: s - .05, s1: s + .05, t: park + side * .45, half: .45, color: 'white' });
  }
  return out;
}

/** Plants on the island of one block: a low shrub, a flax or an agave every three metres or so, in bark mulch. */
export function medianPlants(block, index = 0) {
  if (!block.island) return [];
  const out = [], rand = (n) => { const v = Math.sin((index + 1) * 91.7 + n * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const from = MEDIAN.setback + 1.2, to = block.length - MEDIAN.setback - 1.2, turn = Math.atan2(-block.along[1], block.along[0]);
  for (let s = from + .4, i = 0; s < to - .4; s += 2.7 + rand(i) * 1.5, i++) {
    const r = rand(i + 40), kind = r < .34 ? 'shrub-flax' : r < .74 ? 'shrub-evergreen' : r < .9 ? 'shrub-flowering' : 'shrub-agave';
    const scale = kind === 'shrub-flax' ? .5 + rand(i + 160) * .14 : kind === 'shrub-agave' ? .5 : .4 + rand(i + 160) * .16;
    out.push({ kind, s, t: (rand(i + 80) - .5) * .3, turn: turn + rand(i + 120) * 6.283, scale });
  }
  return out;
}
