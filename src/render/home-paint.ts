// House paint by district. The rows of the Sunset and the Richmond are stucco: cream and white with many
// clear pastels. The older streets of the south, from the Haight to the Excelsior, have stronger old paint.
// Estimates from the look of these districts, not counts; weather and shade take a third of each color away,
// so the lists are a little clearer than the walls look.

/** West: Sunset, Richmond, Parkside, Ingleside. Neighbors draw from many colors, so few next-door pairs match. */
export const WEST = [
  0xf3ecdc, 0xece4d0, 0xefdfbc, 0xe8d6ac, 0xdcc79c, 0xd3bd94, 0xd2c8b4, 0xdfd6c4, 0xc2b8a4, 0xf0e6c8, // cream, white, beige, gray
  0xf8dc7c, 0xf2c25e, 0xf4ad98, 0xe8917c, 0xfac58c, 0xf2a878, 0xb0dea2, 0x92cc9c, 0x92d4c0, 0x9ad0dc, 0x82bcc8, // yellow, gold, pink, coral, peach, apricot, mint, green, sea green, pale blue, blue-green
] as const;

/** South: Haight, Castro, Mission, Noe Valley, Potrero Hill, Bernal Heights, Excelsior, Bayview. */
export const SOUTH = [
  0xf3ecdc, 0xeae0ca, 0xecdebc, 0xe2cea2, 0xd4bd94, 0xd0c6b2, 0xbfb5a1, 0xccb286, 0xddd4c0, // cream, white, beige, gray
  0xf4c850, 0xe6a040, 0xec8a60, 0xc8583a, 0xf2a896, 0x9cd094, 0x66aa80, 0x7cc4bc, 0x4a9498, 0xa2b45c, 0x9c3c30, // yellow, ocher, coral, brick, pink, greens, teals, olive, dark red
] as const;

/** North: Marina, Cow Hollow, Pacific Heights, Russian Hill, North Beach. White and cream first, softer colors than the west. */
export const NORTH = [
  0xfaf5ea, 0xf6f0e2, 0xf8f2e6, 0xf5ecd8, 0xf2ead8, 0xf4e8cc, 0xf6ebd0, 0xefe2c4, 0xe8dfcc, 0xe4dccb, 0xf0eade, // whites and creams: in shade a darker cream looks brown
  0xf8dc7c, 0xf0c468, 0xf4ad98, 0xe8957e, 0xfac890, 0xb4dca4, 0x94d2bc, 0x9cd0dc, 0x88bcd0, // yellow, gold, pink, coral, peach, sage, sea green, pale blue, blue
] as const;

/** How much of a home's wall is this paint; the rest is how light the wall is in the tile. */
export const HOME_WEIGHT = .96;

/** Homes only: a taller block or a shop front keeps the city's paint. */
export const HOME_TALLEST_M = 15.5;

/** The paint list of a home at a place (m; +x east, +z south from the Ferry Building), or null for the city's own. */
export function homePaint(x: number, z: number): readonly number[] | null {
  // North of California Street, west of Kearny Street and east of the Presidio's barracks.
  if (z < 700 && x < -950 && x > -4650) return NORTH;
  if (x < -5250 && z > 700) return WEST;
  if (z > 5900 && x < -4700) return WEST;
  // South of the Panhandle and of 14th Street, down to the county line.
  if (z > 2150 && x < -2600) return SOUTH;
  if (z > 3000 && x < 900) return SOUTH;
  return null;
}
