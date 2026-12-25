// The city's building heights come from an aerial LiDAR survey. In the Presidio, tall cypress and
// eucalyptus hang over two and three storey houses, and the survey took the crowns for building: a 23 m
// tower on a 10 m barracks, a 31 m high shed. The federal land has no assessor record, so the pipeline
// could not tell. These are the records on the first route's hills; no building there has a tower, and the
// real roofs (9 to 14 m) stay.
import { housesIn } from '../../src/sim/pack.ts';

const TOWERS = ['0001249', '0001303', '0001366', '0002656', '0005456', '0006472', '0008699', '0009168', '0009430', '0010037', '0010058',
  '0014402', '0015795', '0015859', '0017836', '0021344', '0021484', '0022103', '0024315', '0024484', '0026893', '0034060'];
/** Small sheds and houses whose whole recorded height is a tree: 23 to 38 m over 50 to 270 square meters. */
const UNDER_TREES = ['0015253', '0021605', '0084153', '0086180', '0141644', '0154317', '0156918', '0158762', '0160274', '0160549'];
export const TREE_TOWERS = new Set([...TOWERS.map((n) => `201006.${n}-tower`), ...UNDER_TREES.map((n) => `201006.${n}`)]);

/** The tile without them. `sources` collects what the city must stop drawing (world.mjs). */
export function removeTreeTowers(tile, sources) {
  const gone = housesIn(tile, TREE_TOWERS);
  if (!gone.length) return tile;
  sources.push(...gone);
  return { ...tile, buildings: tile.buildings.filter((b) => !TREE_TOWERS.has(b.id)) };
}
