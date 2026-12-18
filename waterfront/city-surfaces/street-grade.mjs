import corrections from './street-grades.json' with {type:'json'};

// The tile renderer already conforms the original mesh to the physics heightfield.
// Apply centimetre corrections on its original 10 m lattice, before that comparison.
export function smoothStreetTile(tile) {
  const changes=corrections[tile.tileId];
  if (!changes || tile.ground?.cellSizeM!==10) return tile;
  const heights=tile.ground.heights.slice();
  for (const [index,cm] of changes) heights[index]+=cm/100;
  return {...tile,ground:{...tile.ground,heights}};
}
