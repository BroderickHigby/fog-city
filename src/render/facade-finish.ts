// Finishes for ordinary city parcels. The surveyed parcel ID keeps both halves of
// a building, its streamed copies, and its fallback geometry in the same livery.
import { rand01 } from "./hash.ts";
import { HOME_TALLEST_M, HOME_WEIGHT, homePaint } from "./home-paint.ts";
import { srgb, type RGB } from "./tile-geometry.ts";

export type FacadeFamily = 0 | 1 | 2 | 3 | 4;

// Sash code (one byte). The bottom and top each have 1–4 equal vertical lights.
// The meeting rail is absent, half-height, two-thirds, or at transom height.
// A further cross rail in either tier creates multi-light wood or steel sash.
function sash(bottom: number, top: number, meeting: number, upperRail = false, lowerRail = false): number {
  return (bottom - 1) + 4 * (top - 1) + 16 * meeting + (upperRail ? 64 : 0) + (lowerRail ? 128 : 0);
}

const DOUBLE_HUNG = sash(1, 1, 1);
const SIX_OVER_ONE = sash(1, 3, 1, true);
const SIX_OVER_SIX = sash(3, 3, 1, true, true);
const PAIRED_CASEMENT = sash(2, 2, 0);
const TRANSOM = sash(2, 3, 3);
const PICTURE = sash(1, 3, 3);
const DECO = sash(3, 3, 2);
const INDUSTRIAL = sash(4, 4, 1, true, true);
const INDUSTRIAL_PIVOT = sash(3, 3, 2, false, true);
const RIBBON = sash(2, 2, 0);
const AWNING = sash(1, 2, 2);
const SINGLE = sash(1, 1, 0);

// House paint as photos of the city show it (2026-12-24: Outer Sunset, Alamo Square, Panhandle, Castro): most
// fronts are cream, white, beige or a warm gray, about one in five a clear pastel, a few a strong old color.
// A color listed twice is twice as common. No lavender and no blue-gray: shade and sky make walls blue enough.
const HOUSES = [
  0xe6d4ad, 0xe6d4ad, 0xdfcca2, 0xdfcca2, 0xd9c598, 0xe9dcbc, // cream
  0xefe8d6, 0xefe8d6, 0xe8e0cc, 0xebe2cb, 0xe3dbc6, // white
  0xd0b98e, 0xc8af84, 0xd4bd94, 0xbca680, // beige and tan
  0xc9bfab, 0xbab09c, 0xd4cab6, // warm gray
  0xead08a, 0xeec5ae, 0xc6cfae, 0xbccfc6, 0xe4bf7c, // yellow, pink, sage, pale blue-green, gold
  0xa04c2a, 0x826a48, // brick red, brown shingle
] as const;

// Downtown fronts, from the same kind of photos: cream and buff terra cotta, tan sandstone, brick, white, and only
// some gray granite. Neighbors draw from many clearly different colors, so a row does not read as one block.
const FINISHES = [
  { colors: [0xe0cda2, 0xcfae7c, 0xc0976a, 0x9c5a40, 0xb67d56, 0xeae2cf, 0xb7b1a2, 0xd8bd92, 0x8f7a60], sash: [DOUBLE_HUNG, SIX_OVER_ONE, PAIRED_CASEMENT, TRANSOM, SIX_OVER_SIX] },
  { colors: [0xdcc498, 0xe9dfc6, 0xc6a273, 0xb4815c, 0xbab4a4, 0xd3b98d, 0xa2674c, 0x94836a], sash: [DECO, TRANSOM, PICTURE, PAIRED_CASEMENT] },
  { colors: [0xa9603a, 0xb0764f, 0xba985e, 0xc7ab7d, 0x9c8a74, 0x945230, 0x8a4a38], sash: [INDUSTRIAL, INDUSTRIAL_PIVOT, SIX_OVER_SIX, DECO] },
  { colors: HOUSES, sash: [DOUBLE_HUNG, SIX_OVER_ONE, SIX_OVER_SIX, PAIRED_CASEMENT, PICTURE, TRANSOM] },
  { colors: [0x7d8d8c, 0xcdbb9a, 0xb09a78, 0x8c7a62, 0xddd2ba, 0xa9a08f], sash: [RIBBON, AWNING, SINGLE, PICTURE] },
] as const;

/** How much of a wall is the finish; the rest is how light the wall is in the tile. */
const WEIGHT = [.72, .72, .78, .88, .72] as const;

/** `place`: the middle of the parcel and its height, m. Without it a home gets the city's own paint. */
export function parcelFinish(id: string, family: FacadeFamily, source: readonly number[], place?: { x: number; z: number; height: number }): { wall: RGB; sash: number } {
  const choices = FINISHES[family];
  const home = family === 3 && place && place.height < HOME_TALLEST_M ? homePaint(place.x, place.z) : null, colors = home ?? choices.colors;
  const tone = srgb(colors[Math.floor(rand01(id, 41) * colors.length)]!);
  const weight = home ? HOME_WEIGHT : WEIGHT[family];
  // The tile's own hue is a guess, often lavender or blue-gray: only a modern tower keeps it, other walls get a warm gray.
  const light = source[0]! * .2126 + source[1]! * .7152 + source[2]! * .0722;
  const rest = family === 4 ? source : [light * 1.08, light, light * .86];
  const channel = (i: number) => rest[i]! * (1 - weight) + tone[i]! * weight;
  return {
    wall: [channel(0), channel(1), channel(2)],
    sash: choices.sash[Math.floor(rand01(id, 67) * choices.sash.length)]!,
  };
}

/** Inside the Presidio: west of Lyon Street, north of the West Pacific Avenue wall, east of the bridge's toll plaza. */
export const inPresidio = (x: number, z: number): boolean => x < -4690 + 0.12 * z && x > -7500 && z > -1350 && z < 250;

/** The five barracks of 1895 to 1897 on Montgomery Street, at the west side of the Main Post parade ground: red brick. */
const BRICK_BARRACKS = new Set(["201006.0001569", "201006.0002027", "201006.0002089", "201006.0002093", "201006.0002101"]);
// "A consistent white paint and red roof scheme" (Presidio Trust, West Letterman design guidelines, 2024).
const ARMY_WHITE = [0xeee8da, 0xeee8da, 0xe9e2d0, 0xe4dcc7, 0xf0ece1];

/** Walls of an Army building in the Presidio: white or cream paint, multi-light wood sash; the Montgomery Street barracks are brick. */
export function armyFinish(id: string, source: readonly number[]): { wall: RGB; sash: number } {
  const brick = BRICK_BARRACKS.has(id);
  const tone = srgb(brick ? 0x94503a : ARMY_WHITE[Math.floor(rand01(id, 41) * ARMY_WHITE.length)]!);
  const light = (source[0]! * .2126 + source[1]! * .7152 + source[2]! * .0722) * .06;
  const channel = (i: number) => tone[i]! * .94 + light;
  return { wall: [channel(0), channel(1), channel(2)], sash: brick || rand01(id, 67) < .6 ? SIX_OVER_SIX : SIX_OVER_ONE };
}
