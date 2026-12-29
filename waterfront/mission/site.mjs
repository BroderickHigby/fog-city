// The Mission's street life and colour (issue #725): where things stand. Pure numbers, no three.js.
// Local metres from the Ferry Building clock tower (east +x, south +z), headings clockwise from north.
//
// Places, from the game's own street centre lines (public/tiles/sf/roads.json, DataSF):
// - 24th St and Mission St meet at (-2179, 4802); 16th St and Mission St at (-2287, 3380).
// - The BART plazas: open paving at the north-east and south-west corners of both crossings.

/** Everything new in the Mission lies in this box [x0, z0, x1, z1]. Nothing is built far from it. */
export const MISSION_BOX = [-2700, 3250, -1100, 5450];
/** Built when the camera comes this close to the box, hidden past HIDE_M. */
export const WAKE_M = 700, HIDE_M = 900;
/** The centre lines that count as the Mission's shopping streets, each inside its own box. */
export const STREET_BOXES = {
  'Mission St': [-2320, 3250, -2120, 5450],
  '24th St': [-2200, 4700, -1100, 4900],
  '16th St': [-2500, 3330, -2050, 3440],
  'Valencia St': [-2520, 3250, -2300, 5450],
};

const TACO_WORDS = /taquer|taco|burrito|farolito|cancun/i;
/** A storefront name that says it sells tacos. */
export const isTaqueria = (name) => TACO_WORDS.test(name ?? '');

/** Papel picado runs: 24th Street from Mission to Potrero, Mission Street from 20th to 26th Street. */
export const PICADO_RUNS = [
  { street: '24th St', box: [-2172, 4700, -1110, 4900] },
  { street: 'Mission St', box: [-2320, 4085, -2120, 5150] },
];
export const PICADO = {
  spacing: 28, // metres between strands along the street
  endGap: 9, // no strand this close to a crossing
  maxSidewalk: 12, // a wall must stand within this distance of the kerb, or no strand there
  tieHeight: 6.4, // tied to the walls this high over the ground
  sag: 0.75, // the middle hangs this much lower
  flagGap: 0.5, // one flag every half metre
  flag: [0.34, 0.42], // width and height of a flag
  clearance: 4.9, // the lowest flag's foot stays this high over the street below
};
/** The cut paper colours, as in the real strings: pink, orange, yellow, green, turquoise, blue, purple, red. */
export const PICADO_COLORS = [0xff3d8b, 0xff8a1f, 0xffd21f, 0x3fc25a, 0x18c7c0, 0x3a7bff, 0x9b4dff, 0xe8283c];

/** Awnings over the taco shops: stripes in three Mexican palettes, chosen per shop. */
export const AWNING = { top: 2.78, depth: 1.05, drop: 0.43, valance: 0.24 };
export const AWNING_STRIPES = [
  [0xd7262e, 0xf6efe0, 0x1f8a46], // red, cream, green
  [0xff7a1a, 0xff3d8b, 0xffd21f], // orange, pink, yellow
  [0x18b8b0, 0xffd21f, 0xe8283c], // turquoise, yellow, red
  [0x8a3ee0, 0xff8a1f, 0x18c7c0], // purple, orange, turquoise
];

/** Heading (clockwise from north) that faces from a to b. */
const toward = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1]));
const AT_24TH = [-2179, 4802], AT_16TH = [-2287, 3380];

/**
 * Salsa on the street (park-life activity 'salsa'): couples on the two BART plazas at 24th and Mission and on
 * the north-east plaza at 16th and Mission. Each group faces the crossing; its drummer and speaker stand behind.
 */
export const SALSA = [
  { at: [-2156, 4781], heading: toward([-2156, 4781], AT_24TH) },
  { at: [-2201, 4826], heading: toward([-2201, 4826], AT_24TH) },
  { at: [-2262, 3363], heading: toward([-2262, 3363], AT_16TH) },
];

/**
 * Taco carts (park-life activity 'taco-cart'): a cart under a striped umbrella, its cook, and a short line. In the
 * group frame the line runs along x, the cook stands at +z (the kerb side) and the customers at -z.
 * `heading` turns local +x along the street; set so that local +z points at the kerb.
 */
export const TACO_CARTS = [
  { at: [-2302, 3393], heading: Math.PI - 0.069 }, // 16th and Mission, south-west plaza
  { at: [-1935.96, 4775.51], heading: -0.0769 }, // 24th St at Folsom, north sidewalk, 1.6 m in from the kerb
  { at: [-1829.97, 4767.34], heading: -0.0769 }, // 24th St at Treat, north sidewalk
  { at: [-2218.09, 4385.24], heading: -1.6469 }, // Mission St at 21st, west sidewalk
];
