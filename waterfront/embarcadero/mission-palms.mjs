// SF Public Works measured five Canary Island date palms in the median at 400 The
// Embarcadero. These three fit between the game's carriageways and walking routes.
// The remaining two lie at the narrow Mission end of the modeled median.
// Columns are city tree ID, fitted x/z, estimated height and measured DBH in inches.
const records = [
  [194322, 73.3, 154.0, 15.6, 22],
  [194323, 62.7, 144.7, 11.8, 15],
  [194324, 54.8, 135.5, 13.4, 18],
];

export function registerMissionPalms(inventory) {
  const palm = inventory.classes.indexOf('palm');
  if (inventory.world !== 'sf' || palm < 0) return inventory;
  const fitted = new Map(records.map(([id, x, z, height, dbh]) =>
    [id, [id, x, z, palm, height, 7, dbh * .0254]]));
  // Keep a single shared record for rendering and collision if an inventory
  // refresh restores one of these IDs. Crown widths are estimated from NAIP.
  const trees = inventory.trees.filter(([id]) => !fitted.has(id));
  return {...inventory, trees: trees.concat([...fitted.values()])};
}
