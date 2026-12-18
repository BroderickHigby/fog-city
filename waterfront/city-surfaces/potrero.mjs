import samples from './potrero-heights.json' with { type: 'json' };

// A tile owns both of its border rows. Its neighbour must receive the same grades.
function tileIndices(coordinate) {
  const index = Math.floor(coordinate / 500);
  return coordinate % 500 === 0 ? [index - 1, index] : [index];
}

const columns = new Map();
const samplesByTile = new Map();
for (const [x, z, centimetres] of samples) {
  const metres = centimetres / 100;
  if (!columns.has(x)) columns.set(x, new Map());
  columns.get(x).set(z, metres);
  for (const tx of tileIndices(x)) {
    for (const tz of tileIndices(z)) {
      const tileId = 't' + tx + '_' + tz;
      if (!samplesByTile.has(tileId)) samplesByTile.set(tileId, []);
      samplesByTile.get(tileId).push([x, z, metres]);
    }
  }
}

export function potreroRoadGrade(x, z, original) {
  return columns.get(x)?.get(z) ?? original;
}

export function gradePotreroTile(tile) {
  const points = samplesByTile.get(tile.tileId);
  const ground = tile.ground;
  if (!points || ground?.cellSizeM !== 10) return tile;
  const heights = ground.heights.slice();
  for (const [x, z, height] of points) {
    const row = (z - ground.z0) / ground.cellSizeM;
    const column = (x - ground.x0) / ground.cellSizeM;
    heights[row * ground.nx + column] = height;
  }
  return { ...tile, ground: { ...ground, heights } };
}
