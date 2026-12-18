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

const FINISHES = [
  { colors: [0xc4ae8e, 0xd7cbb0, 0xbcaa9b, 0xb6b6ab, 0xd6c2a4], sash: [DOUBLE_HUNG, SIX_OVER_ONE, PAIRED_CASEMENT, TRANSOM, SIX_OVER_SIX] },
  { colors: [0xd5bf9e, 0xa6aea8, 0xcfb999, 0xbbaca7, 0xb4bbba], sash: [DECO, TRANSOM, PICTURE, PAIRED_CASEMENT] },
  { colors: [0xa45f49, 0xae7654, 0xba985e, 0xb4ada3, 0x98897b, 0x865044], sash: [INDUSTRIAL, INDUSTRIAL_PIVOT, SIX_OVER_SIX, DECO] },
  { colors: [0xd9cdaf, 0xa5bda9, 0x9caec1, 0xc79083, 0xd1b083, 0xbcacbe, 0xdac5ac, 0x92a69f, 0xc0b8a6, 0xd8d6c9], sash: [DOUBLE_HUNG, SIX_OVER_ONE, SIX_OVER_SIX, PAIRED_CASEMENT, PICTURE, TRANSOM] },
  { colors: [0x789090, 0x838d99, 0xafada5, 0x908b80, 0x839a91], sash: [RIBBON, AWNING, SINGLE, PICTURE] },
] as const;

export function parcelFinish(id: string, family: FacadeFamily, source: readonly number[]): { wall: RGB; sash: number } {
  const choices = FINISHES[family];
  const tone = srgb(choices.colors[Math.floor(rand01(id, 41) * choices.colors.length)]!);
  const weight = family === 2 ? .78 : .72;
  const channel = (i: number) => source[i]! * (1 - weight) + tone[i]! * weight;
  return {
    wall: [channel(0), channel(1), channel(2)],
    sash: choices.sash[Math.floor(rand01(id, 67) * choices.sash.length)]!,
  };
}
