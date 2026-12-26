// Canary Island date palms in the median of The Embarcadero from Pier 1 to Pier 29. The city's street tree
// inventory leaves out the Port's trees, so the wide median stood empty. They stand on the city side of
// the streetcar tracks (track-line.mjs), as in the photos, 18 m apart and clear of the crossings; the exact spots and
// the heights are estimates.
// Each row is x, z and height in meters.
export const MEDIAN_PALMS = Object.freeze([
  [-336.9, -390.2, 12.4], [-326.4, -375.3, 11.7], [-315.8, -360.5, 13.6], [-305.2, -345.5, 12.2],
  [-294.6, -330.6, 12.9], [-284, -315.7, 13.3], [-273.4, -300.7, 11.1], [-262.8, -285.8, 11.9],
  [-252.2, -270.8, 12.5], [-241.9, -256, 10.5], [-231.3, -241, 12.9], [-220.7, -226.1, 10.5],
  [-210.2, -211.2, 11.8], [-199.6, -196.3, 10.7], [-188.8, -181.5, 13.5], [-178, -166.6, 13.5],
  [-167.4, -151.8, 12.1], [-465.7, -575.3, 13.5], [-454.7, -559.7, 12.6], [-443.8, -544.2, 11],
  [-432.8, -528.6, 11.7], [-422, -513.1, 10.6], [-411, -497.5, 12], [-400.1, -482, 13.1],
  [-389.1, -466.4, 11.7], [-378.2, -450.9, 11.8], [-367.3, -435.3, 11.7], [-713.6, -926, 12.9],
  [-702.8, -910.6, 12.9], [-691.9, -895.2, 12.7], [-681.1, -879.7, 11.8], [-670.3, -864.3, 12.1],
  [-659.5, -848.9, 13], [-648.6, -833.5, 13], [-637.7, -818.1, 12.5], [-626.9, -802.7, 10.8],
  [-616, -787.3, 10.4], [-605.1, -771.9, 10.9], [-594.3, -756.5, 10.6], [-583.4, -741.2, 10.8],
  [-572.6, -725.8, 13.3], [-561.7, -710.3, 11.8], [-550.9, -695, 13.3], [-540, -679.6, 10.3],
  [-529.1, -664.2, 13.7], [-518.1, -648.8, 10.4], [-507.3, -633.5, 11.9], [-496.4, -618.1, 10.5],
  [-839.8, -1053.1, 13.2], [-825, -1039.6, 10.7], [-810.1, -1026.1, 12.7], [-795.3, -1012.6, 12.5],
  [-780.4, -999.1, 13.6], [-765.5, -985.6, 12.2], [-983.3, -1180.1, 12.4], [-968.4, -1168.3, 12.3],
  [-952.6, -1154.8, 12.7], [-938.3, -1142, 11.3], [-924, -1129.3, 12.6], [-909.7, -1116.6, 11.7],
  [-895.4, -1104, 13.7], [-881, -1091.3, 12.9],
].map(Object.freeze));
/** Above every number in the city's inventory. */
const FIRST_ID = 9125000;

export function registerMedianPalms(inventory) {
  const palm = inventory.classes.indexOf('palm');
  if (inventory.world !== 'sf' || palm < 0) return inventory;
  const own = MEDIAN_PALMS.map(([x, z, height], i) => [FIRST_ID + i, x, z, palm, height, 6.4, 0.56]);
  return { ...inventory, trees: inventory.trees.filter(([id]) => id < FIRST_ID || id >= FIRST_ID + own.length).concat(own) };
}
