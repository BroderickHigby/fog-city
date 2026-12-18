// SF Public Works tree IDs and trunk diameters (DataSF tkzw-k3nq).
// The 2015 orthophoto and KartaView 6147730 show three pairs of date palms
// across from the restaurant, with London planes along its sidewalk. Only
// three palms fit the modeled median without entering a lane or walking route.
// Positions fit the game curbs. Heights and crown widths are estimates.
const datePalms = [
  // id, x, z, height, crown width (metres), trunk diameter (inches)
  [132110, -989.6, -1187.8, 14.0, 6.5, 21],
  [132089, -966.4, -1165.4, 14.0, 6.6, 23],
  [132109, -961.9, -1172.8, 13.7, 6.5, 21],
];
const londonPlanes = [
  [135197, -985.5, -1160.3, 9.4, 6.7, 10],
  [135198, -979.0, -1154.7, 8.8, 6.2, 9],
  [135199, -975.0, -1151.1, 8.6, 6.1, 9],
];

export function registerHillstoneTrees(inventory) {
  if (inventory.world !== 'sf') return inventory;
  const palm = inventory.classes.indexOf('palm');
  if (palm < 0) return inventory;
  const classes = [...inventory.classes];
  let plane = classes.indexOf('london-plane');
  if (plane < 0) plane = classes.push('london-plane') - 1;

  const trees = [...inventory.trees];
  const existingIds = new Set(trees.map((tree) => tree[0]));
  for (const [kind, records] of [
    [palm, datePalms],
    [plane, londonPlanes],
  ]) {
    for (const [id, x, z, height, width, dbh] of records) {
      if (existingIds.has(id)) continue;
      // A future inventory may supply the same trunk under a different ID.
      if (trees.some((tree) => Math.hypot(tree[1] - x, tree[2] - z) < 2))
        continue;
      trees.push([id, x, z, kind, height, width, dbh * 0.0254]);
    }
  }
  return { ...inventory, classes, trees };
}
