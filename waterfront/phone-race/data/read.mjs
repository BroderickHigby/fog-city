// Reads the opening race's part of the finished city (made by scripts/assets/phone-route.mjs).
// Only src/sim and small route files are imported: none of the correction code of waterfront/world.mjs.
import { decodeColliderPack } from '../../../src/sim/pack.ts';
import { buildWorld, groundWater } from '../../../src/sim/world.ts';
import { buildWalls } from '../../../src/sim/boundary.ts';
import { makeRoute } from '../../route.mjs';
import { CURB_BEVEL, binHeight, curbCellKey, curbSegment, insertCurbCell } from '../../curbs.mjs';

export const FILES = Object.freeze(['world.colliders.bin', 'boundary.json', 'street.json', 'route.json']);
/** Not every course has it: more tiles of the first file's kind, with a height every 2.5 m. */
export const FINE = 'world.fine.bin';

/**
 * The race's world from its files: { pack, fine (bytes; not every course has the second), boundary, street, race } (the parsed JSON).
 * Returns { world, route, race, curbs }: `world` for the car (src/sim), `route` as makeRoute gives it,
 * `race` = route.json, `curbs` = { segments, contact(x, z) } as makeCurbs gives them.
 */
export function readPhoneRace({ pack, fine = null, boundary, street, race }) {
  const tiles = [pack, fine].filter(Boolean).flatMap((bytes) => decodeColliderPack(bytes).tiles);
  for (const [tile, building, underY] of street.undersides) tiles[tile].buildings[building].underY = underY;
  const world = buildWorld(tiles);
  world.walls = buildWalls(boundary, null, { water: (x, z) => groundWater(world, x, z) });
  world.props = street.props;
  return { world, race, route: makeRoute(race.itinerary), curbs: readCurbs(street.curbs) };
}

function readCurbs(lines) {
  const segments = [], grid = new Map();
  for (const { width, edge, points } of lines) {
    const samples = points.map(([x, z, nx, nz, y, outerY]) => ({ x, z, nx, nz, y, outerY, width }));
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i], item = curbSegment(a, b);
      if (!item) continue;
      item.edge = edge;
      segments.push(item);
      const reach = item.width + CURB_BEVEL;
      insertCurbCell(grid, [Math.min(a.x, b.x) - reach, Math.min(a.z, b.z) - reach, Math.max(a.x, b.x) + reach, Math.max(a.z, b.z) + reach], item);
    }
  }
  return { segments, contact: (x, z) => binHeight(grid.get(curbCellKey(x, z)), x, z) };
}
