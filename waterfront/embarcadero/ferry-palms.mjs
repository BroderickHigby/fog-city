// The row of Canary Island date palms on the plaza side of The Embarcadero, across from the Ferry Building.
// The tree survey has 15 of them with gaps of two to four trees; photographs of August 2026 show one close row, a palm
// about every 8 m. These nine stand in the gaps, on the line of their surveyed neighbors. Heights lie between theirs.
// Columns are our own ID (outside the survey's range), x/z, height and trunk diameter in meters.
const records = [
  [9900001, -113.2, -31.7, 15.2, .58],
  [9900002, -109.8, -25.1, 16.8, .61],
  [9900003, -106.3, -18.6, 14.1, .56],
  [9900004, -92.1, 12.1, 15.4, .6],
  [9900005, -87.7, 19.8, 14.6, .55],
  [9900006, -65.2, 57.4, 16.9, .62],
  [9900007, -59.3, 64.3, 15.8, .58],
  [9900008, -54.6, 72.0, 17.2, .6],
  [9900009, -48.6, 78.7, 16.1, .57],
];

export function registerFerryPalms(inventory) {
  const palm = inventory.classes.indexOf('palm');
  if (inventory.world !== 'sf' || palm < 0) return inventory;
  const own = new Set(records.map(([id]) => id));
  return { ...inventory, trees: inventory.trees.filter(([id]) => !own.has(id))
    .concat(records.map(([id, x, z, height, trunk]) => [id, x, z, palm, height, 8, trunk])) };
}
