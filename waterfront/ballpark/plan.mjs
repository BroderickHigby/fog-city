// Site plan of the ballpark at King St and 3rd St (Oracle Park), in the game frame: metres,
// origin the Ferry Building clock tower, +x east, +z south (src/geo/project.ts). Pure data and
// arithmetic, no three.js.
//
// Sources (links and method in README.md):
//  - Outer outline: DataSF Building Footprints (ynuv-fyni) record 201006.0000003, as baked in
//    public/tiles/sf/t0_3.collider.json. It wraps the whole ballpark, field included.
//  - Field, seat front, upper-deck rim, arcade, Portwalk edge, plaza, scoreboard and light-tower
//    sites: traced on the USGS NAIP natural-colour orthophoto (public domain), registered to this
//    frame with the same Web Mercator transform as the harbor tracing (a 50 m grid overlay checks
//    the footprint and the street centrelines against the photo).
//  - Dimensions and heights: official ballpark facts (MLB / San Francisco Giants), Port of San
//    Francisco documents and the DataSF LiDAR heights of the source record.

/** The two baked records the ballpark replaces: the outline podium and the LiDAR "tower" box
 * (a 55 m prism the light towers left over the infield). */
export const ODOUL_GATE = Object.freeze({ centerFraction:.77, halfWidth:8.2, setback:14.2 });
export const SOURCE_RECORDS = Object.freeze(['201006.0000003', '201006.0000003-tower', '201006.0168987']);

/** DataSF footprint of record 201006.0000003 (game frame), as baked. */
export const FOOTPRINT = Object.freeze([
  [425.47, 1800.92], [435.13, 1791.64], [433.04, 1789.5], [433.61, 1788.93], [396.04, 1750.79], [391.73, 1755.11],
  [389.29, 1752.65], [388.12, 1752.65], [380.02, 1760.66], [380.02, 1761.77], [382.55, 1764.3], [378.29, 1768.57],
  [374.57, 1765.03], [241.67, 1898.37], [241.66, 1899.44], [249.51, 1907.5], [250.78, 1907.54], [253.36, 1904.97],
  [256.74, 1908.12], [257.18, 1913.82], [254.23, 1918.27], [252.11, 1916.8], [250.97, 1918.58], [252.28, 1919.46],
  [239.84, 1937.37], [238.39, 1936.39], [237.2, 1938.1], [240.13, 1940.13], [223.42, 1962.73], [257.57, 1996.63],
  [275.9, 1970.24], [306.13, 1992.56], [304.09, 1995.41], [308.53, 1998.35], [308.14, 1999.89], [311.02, 2001.93],
  [312.47, 2000.99], [321.85, 2008.5], [337.36, 2001.08], [340.39, 2003.21], [506.5, 1923.9], [504.42, 1901.68],
  [498.17, 1902.34], [497.78, 1896.45], [505.38, 1894.11], [511.16, 1890.41], [517.01, 1881.86], [518.18, 1881.65],
  [519.15, 1878.17], [518.36, 1877.34], [518.71, 1874.16], [440.06, 1794.51], [429.83, 1805.27],
].map(Object.freeze));

/** Home plate (apex), traced: the centre of the home-plate dirt circle on the orthophoto. */
export const HOME = Object.freeze([333.7, 1900.8]);
/** Home plate to centre field, compass bearing (radians clockwise from north). Photo: 85.9 deg. */
export const BEARING = (85.9 * Math.PI) / 180;

// Field frame: u from home toward centre field, v to the batter's right (first base side).
const F = [Math.sin(BEARING), -Math.cos(BEARING)];
const R = [Math.cos(BEARING), Math.sin(BEARING)];
/** World x,z of a field-frame point. */
export const toWorld = (u, v) => [HOME[0] + u * F[0] + v * R[0], HOME[1] + u * F[1] + v * R[1]];
/** Field-frame u,v of a world point. */
export const toField = (x, z) => [(x - HOME[0]) * F[0] + (z - HOME[1]) * F[1], (x - HOME[0]) * R[0] + (z - HOME[1]) * R[1]];

const FT = 0.3048;
/** Official field facts (feet) and the derived metres. */
export const FIELD = Object.freeze({
  leftLineFt: 339, leftCenterFt: 364, centerFt: 391, rightCenterFt: 415, rightLineFt: 309,
  rightWallFt: 24, leftWallFt: 8, centerWallFt: 8,
  basePathM: 90 * FT, moundM: 60.5 * FT, skinRadiusM: 95 * FT, homeCircleM: 13 * FT, moundCircleM: 9 * FT,
});

/**
 * Outfield wall, inner face (left-field pole to right-field pole), traced on the orthophoto at
 * the outer edge of the warning track. The right-field segment, from the pole to the bend at
 * right-centre, is the 24 ft brick wall below the arcade on McCovey Cove.
 */
export const OUTFIELD_WALL = Object.freeze([
  [400.5, 1827.9], [450.75, 1867.3], [456.6, 1930.5], [437.8, 1942.0], [405.2, 1959.7],
].map(Object.freeze));
/** Index in OUTFIELD_WALL where the 24 ft right-field wall starts (it runs to the end). */
export const RIGHT_WALL_FROM = 3;

/** Front of the seats in foul territory (left-field pole, behind home, right-field pole). */
export const SEAT_FRONT = Object.freeze([
  [400.5, 1827.9], [379, 1841], [360, 1856], [343, 1869], [331.4, 1877.75], [324, 1886], [320.6, 1894.5],
  [320.2, 1902], [321.8, 1909.5], [325.5, 1916.5], [332, 1922.5], [341, 1928], [355, 1935.5], [375, 1946],
  [390, 1952.5], [405.2, 1959.7],
].map(Object.freeze));

/** Upper-deck rim, outer edge (traced: the dark rear band of the view level). */
export const RIM = Object.freeze([
  [440.5, 1792.2], [418, 1779], [397.75, 1769.2], [377.5, 1778.75], [343.75, 1803.5], [321.25, 1823.75],
  [298.75, 1846.25], [285.25, 1863.1], [279, 1880], [278, 1895], [280, 1910], [285, 1925], [295, 1936],
  [305, 1944], [319, 1956], [335, 1968], [350, 1978], [366, 1988],
].map(Object.freeze));

/** Water edge of McCovey Cove's north shore (traced): from the Lefty O'Doul Bridge east. */
export const COVE_EDGE = Object.freeze([
  [292, 2030.5], [318, 2021], [340, 2011.5], [360, 2003], [375, 1995.5], [395, 1985.5], [415, 1974.5], [430.6, 1967.1],
  [473.7, 1946.2], [516.9, 1929], [545.6, 1917.5], [551, 1907],
].map(Object.freeze));

/** The Portwalk deck: from the ballpark's south corner along the arcade to Seals Plaza, out to
 * the cove edge. Its top is flat at PORTWALK_Y: the highest surveyed ground along its land edge
 * plus 5 cm (DEM in public/tiles/sf; the spec recomputes it). */
export const PORTWALK_Y = 3.76;
export const PORTWALK = Object.freeze([
  FOOTPRINT[35], FOOTPRINT[36], FOOTPRINT[37], FOOTPRINT[38], FOOTPRINT[39], FOOTPRINT[40], [512.5, 1918.6], [530, 1909.5],
  [548.6, 1906.3], ...COVE_EDGE.slice().reverse().slice(1), [300.5, 2014],
].map(Object.freeze));
/** Land-side points whose ground sets the deck height. */
export const PORTWALK_LAND = Object.freeze([35, 36, 37, 38, 39, 40].map((i) => FOOTPRINT[i]).concat([[512.5, 1918.6], [530, 1909.5]]));

/** China Basin Park's rock edge on the south side of the cove (traced water line, west to east). */
export const SOUTH_SHORE = Object.freeze([
  [338, 2091], [360, 2088], [390, 2084.5], [430, 2081], [470, 2079], [510, 2079.5], [540, 2078], [556, 2083],
  [562, 2090], [564, 2100], [564, 2114], [566, 2126],
].map(Object.freeze));

/** Willie Mays Plaza: open paving between King St, 3rd St and the gate front. */
export const PLAZA = Object.freeze([
  [195.5, 1940.6], [240.2, 1903.0], [249.51, 1907.5], [250.78, 1907.54], [253.36, 1904.97], [256.74, 1908.12],
  [257.18, 1913.82], [240.13, 1940.13], [223.42, 1962.73], [213, 1959.6], [199, 1945.6],
].map(Object.freeze));
/** The statue's round base (traced circle); modelled as a plain plinth, no likeness. */
export const PLINTH = Object.freeze({ x: 201, z: 1936, r: 4.3 });

/** Ground-level sites of the big parts (traced). */
export const SITES = Object.freeze({
  /** Brick tower at the Willie Mays Plaza gate (square roof seen on the photo). */
  plazaTower: Object.freeze({ x: 262, z: 1898.5, size: 12.5 }),
  /** Brick tower at 2nd St and King St. */
  kingTower: Object.freeze({ x: 389, z: 1761, size: 13 }),
  /** Centre-field scoreboard (roof seen on the photo), facing home. */
  scoreboard: Object.freeze({ x: 490.5, z: 1891 }),
});
