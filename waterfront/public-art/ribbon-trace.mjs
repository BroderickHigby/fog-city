// The Promenade Ribbon's centreline from the south end of the Ferry Building to Broadway, traced on
// a public-domain orthophoto. Coordinates: Fog City metres (src/geo/project.ts).
//
// Method (README.md, "Calibration"): the photo was sampled across the bay-side promenade every
// 5 m of the route, with a matched filter for a 1.5 m bright strip between darker paving. A
// continuity pass (no more than 2 m of sideways jump per 5 m) chose one line, which was smoothed
// (3-point median, 5-point mean) and simplified (Douglas-Peucker, 0.08 m). The strip is clear on
// the photo along the whole stretch; the Pier 1 to Pier 5 roof edges, 5 m further out, were kept
// out of the search band.

/** The orthophoto the line was traced on. Not shipped; fetched 2026-11-26. */
export const RIBBON_PHOTO = Object.freeze({
  source: 'USDA Farm Service Agency NAIP natural-colour orthophoto, tile m_3712213_se_10_060_20220518 (acquired 2022-05-18, 0.6 m), served by the USGS The National Map ImageServer USGSNAIPImagery',
  licence: 'Public domain (US Government work)',
  service: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer',
  /** World box the image covers: [x0, z0, x1, z1] metres (0.5 m sampling of the 0.6 m source). */
  bounds: Object.freeze([-400, -480, 200, 240]),
  /** EPSG:3857 envelope requested and returned (adjustAspectRatio=false). */
  mercator: Object.freeze([-13625309.92266989, 4550272.355582207, -13624551.579122085, 4551186.210685084]),
  pixels: Object.freeze([1200, 1440]),
  sha256: '50ac0cd64da12ce545ef06741cc68b12b410b399afc7cd1604ef77cad77cf984',
});

/** Centreline points [x, z], south to north. */
export const RIBBON_LINE = Object.freeze([
  [53.73, 94.91], [50.5, 91.09], [48.07, 87.95], [33.42, 67.69], [18.45, 47.67], [-5.09, 15.33],
  [-17.01, -0.74], [-43.33, -37.24], [-55.24, -53.31], [-61.51, -61.11], [-64.72, -64.74],
  [-71.65, -72.07], [-74.98, -75.84], [-78.18, -79.69], [-81.24, -83.64], [-128.34, -148.41],
  [-145.61, -172.88], [-177.99, -217.34], [-192.51, -237.69], [-230.63, -290.05], [-254, -322.51],
  [-277, -355.24], [-320.66, -416.22], [-322.9, -419.55], [-328.07, -428.11],
].map((p) => Object.freeze(p)));

/**
 * The same points as [route metre, metres right of the northbound carriageway's centreline] on the
 * route of 2026-11-26. For reading only: the line above is what is drawn. In front of the Ferry
 * Building the strip runs 15.2 to 16.4 m out; past its north corner it steps in to 12.7 to 14.0 m.
 */
export const RIBBON_STATIONS = Object.freeze([
  [110, 15.17], [115, 15.19], [120, 15.2], [145, 15.5], [170, 15.4], [210, 15.75], [230, 15.75],
  [275, 16.35], [295, 16.35], [305, 15.96], [310, 15.53], [320, 14.22], [325, 13.74], [330, 13.41],
  [335, 13.25], [415, 13.25], [445, 13.75], [500, 13.75], [525, 14], [590, 13.95], [630, 13.5],
  [670, 13.5], [745, 12.85], [750, 12.75], [760, 12.67],
].map((p) => Object.freeze(p)));
