// Finishes for ordinary city parcels. The surveyed parcel ID keeps both halves of
// a building, its streamed copies, and its fallback geometry in the same livery.
import { rand01 } from "./hash.ts";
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

const FINISHES = [
  { colors: [0xc9b594, 0xd9cdb2, 0xc2b19c, 0xbeb9aa, 0xd6c4a6], sash: [DOUBLE_HUNG, SIX_OVER_ONE, PAIRED_CASEMENT, TRANSOM, SIX_OVER_SIX] },
  { colors: [0xd8c4a4, 0xb9b5a6, 0xd2bf9f, 0xc4b5a2, 0xcac5b8], sash: [DECO, TRANSOM, PICTURE, PAIRED_CASEMENT] },
  { colors: [0xa9603a, 0xb0764f, 0xba985e, 0xb8ad9a, 0x9c8a74, 0x945230], sash: [INDUSTRIAL, INDUSTRIAL_PIVOT, SIX_OVER_SIX, DECO] },
  { colors: HOUSES, sash: [DOUBLE_HUNG, SIX_OVER_ONE, SIX_OVER_SIX, PAIRED_CASEMENT, PICTURE, TRANSOM] },
  { colors: [0x7d8d8c, 0xc2bbab, 0xafada5, 0x958e80, 0xa9a08f], sash: [RIBBON, AWNING, SINGLE, PICTURE] },
] as const;

/** How much of a wall is the finish; the rest is how light the wall is in the tile. */
const WEIGHT = [.72, .72, .78, .88, .72] as const;

export function parcelFinish(id: string, family: FacadeFamily, source: readonly number[]): { wall: RGB; sash: number } {
  const choices = FINISHES[family];
  const tone = srgb(choices.colors[Math.floor(rand01(id, 41) * choices.colors.length)]!);
  const weight = WEIGHT[family];
  // The tile's own hue is a guess, often lavender or blue-gray: only a modern tower keeps it, other walls get a warm gray.
  const light = source[0]! * .2126 + source[1]! * .7152 + source[2]! * .0722;
  const rest = family === 4 ? source : [light * 1.08, light, light * .86];
  const channel = (i: number) => rest[i]! * (1 - weight) + tone[i]! * weight;
  return {
    wall: [channel(0), channel(1), channel(2)],
    sash: choices.sash[Math.floor(rand01(id, 67) * choices.sash.length)]!,
  };
}
