// Render lookups on the finalized collider tiles. Keep hits and misses only for IDs
// requested by building models. A new world's tile array gets its own cache.
const worlds = new WeakMap();

export function buildingRecords(tiles, ids) {
  const wanted = ids instanceof Set ? ids : new Set(ids);
  if (!wanted.size) return [];
  let cache = worlds.get(tiles);
  // (a tile array filled again in place, the full world after a start-area world, starts a new cache:
  // load-time/start-area.mjs)
  if (!cache || cache.first !== tiles[0] || cache.count !== tiles.length) {
    cache = new Map();
    cache.first = tiles[0];
    cache.count = tiles.length;
    worlds.set(tiles, cache);
  }
  const missing = new Set();
  for (const id of wanted) if (!cache.has(id)) missing.add(id);
  if (missing.size) {
    for (const id of missing) cache.set(id, []);
    let ordinal = 0;
    for (const tile of tiles) {
      for (const record of tile.buildings ?? []) {
        if (missing.has(record.id)) cache.get(record.id).push({ ordinal, record });
        ordinal++;
      }
    }
  }
  const matches = [];
  for (const id of wanted) for (const entry of cache.get(id)) matches.push(entry);
  matches.sort((a,b) => a.ordinal - b.ordinal);
  return matches.map(entry => entry.record);
}

// Map order comes from the first record for each ID. Its value comes from the last.
// Each caller owns its map so substitutions for authored lots cannot alter later queries.
export function buildingRecordMap(tiles, ids) {
  return new Map(buildingRecords(tiles, ids).map(record => [record.id, record]));
}
