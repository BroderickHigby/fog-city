// Four fabric canopies are visible in the 2015 and 2024 SF Public Works aerials.
// The 2010 building layer attaches one to the east wall and maps two small roofs.
import survey from './site.json' with { type: 'json' };
import canopyRecords from './fitted-canopies.json' with { type: 'json' };

export const hillstoneShop = 'sf-4bd1843e89ee';
const umbrellaBuildings = new Set(canopyRecords.map((record) => record.id));
export const walls = survey.footprint.filter(
  (_, index) => index < 12 || index > 15,
);
export const roundShades = [
  [-1005.33, -1150.84],
  [-1003.07, -1149.08],
];
export const squareShades = [
  [-988.6, -1157.48],
  [-988.33, -1153.78],
  [-984.27, -1156.81],
  [-983.8, -1153.45],
];
export const terraceTables = [...roundShades, ...squareShades].map(
  ([x, z], index) => {
    const southCourt = index < roundShades.length;
    return {
      key: 'hillstone-table-' + index,
      kind: 'bistro-set',
      x: x + (southCourt ? 0.2 : 0),
      z: z - (southCourt ? 0.7 : 0),
      yaw: southCourt ? 0.16 : 0.16 + index * 0.9,
      floorY: 3.64,
      probes: [],
    };
  },
);

export function correctHillstoneTile(tile) {
  if (!tile?.buildings?.length || !['t-2_-3', 't-3_-3'].includes(tile.tileId))
    return tile;
  const buildings = tile.buildings
    .filter((record) => !umbrellaBuildings.has(record.id))
    .map((record) =>
      record.id === survey.id && record.footprint !== walls
        ? { ...record, footprint: walls }
        : record,
    );
  return { ...tile, buildings };
}
