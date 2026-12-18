// Hand-traced items of the Marina small craft harbors that the generated walkway trace
// (traced.mjs) does not carry: gangways and breakwaters, plus the photo's provenance.
// Coordinates: Fog City metres (src/geo/project.ts: origin the Ferry Building clock tower,
// +x east, +z south). Traced on the photo below; see README.md for the method.

/** The orthophoto the harbor was traced from. Public domain (USDA FSA NAIP via USGS). */
export const PHOTO = Object.freeze({
  source: 'USDA Farm Service Agency NAIP natural-colour orthophoto, served by the USGS The National Map ImageServer USGSNAIPImagery',
  licence: 'Public domain (US Government work)',
  service: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer',
  /** World box the image covers: [x0, z0, x1, z1] metres (image 2213 x 973 px, 0.75 m pixels). */
  bounds: Object.freeze([-4840, -1650, -3180, -920]),
  /** EPSG:3857 envelope requested and returned (adjustAspectRatio=false). */
  mercator: Object.freeze([-13630921.664923659, 4551744.7172008, -13628823.581108062, 4552671.396415396]),
  pixels: Object.freeze([2213, 973]),
  sha256: '9953c6246c37dbae8bf5a2a3eb5203cb38b73a10fce9508e5d661642acec2187',
});

/**
 * Gangways from a floating walkway up to the sea wall, as photographed: `from` near the foot on
 * the walkway (planHarbor moves it onto the walkway's edge, after any nudge), `to` the top.
 */
export const GANGWAYS = Object.freeze([
  { id: 'W-S-g1', dock: 'W-S', from: [-4617.2, -1118.1], to: [-4604.1, -1114.4] },
  { id: 'W-S-g2', dock: 'W-S', from: [-4356.6, -1158.9], to: [-4343.5, -1155.7] },
  { id: 'W-NWB-g', dock: 'W-NWB', from: [-4468.6, -1300.75], to: [-4471.75, -1312] },
  { id: 'W-ES-g', dock: 'W-ES', from: [-4167.4, -1277.2], to: [-4167.4, -1266.9] },
  { id: 'E-3-g', dock: 'E-3', from: [-3587.4, -1282], to: [-3587.4, -1270.7] },
  { id: 'E-4-g', dock: 'E-4', from: [-3551.5, -1247.7], to: [-3563, -1246] },
  { id: 'E-5-g', dock: 'E-5', from: [-3552.5, -1213.4], to: [-3564, -1211.8] },
  { id: 'E-6-g', dock: 'E-6', from: [-3548.5, -1180.1], to: [-3560, -1178.5] },
  { id: 'E-7-g', dock: 'E-7', from: [-3540, -1145.9], to: [-3551.5, -1144.3] },
].map(Object.freeze));

/** Low rubble breakwaters the game's shore does not draw (none yet). */
export const BREAKWATERS = Object.freeze([]);
