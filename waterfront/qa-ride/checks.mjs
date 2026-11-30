// The agent ride's automatic checks: few, and each one a plain decision on measured numbers, so
// it can be tested on fixtures. probe.js takes the measurements in the drawn scene.
//
//   missing-building  a footprint 3 m or taller with nothing drawn over it (a ray down from
//                     above its roof meets only the ground)
//   floating          a building wall that starts more than 0.3 m above the pavement beside it
//   missing-texture   a texture a drawn material asks for that never loaded
//   sidewalk-gap      a run of road-level pavement at least 4.5 m long inside a sidewalk strip
//                     that is kerb-high on both sides, away from junctions and side streets
//   over-budget       a view over the triangle or draw-call budget

// The facade harness's whole-view caps (fog-city-codex-harness thresholds.json: viewTriangles, viewDrawCalls).
export const BUDGET = Object.freeze({ triangles: 3_000_000, calls: 800 });
export const FLOAT_LIMIT_M = 0.3;
export const KERB_MIN_M = 0.07;
export const GAP_MIN_M = 4.5;

/**
 * missing-building. f: {baseY, topY, area}; hit: the first drawn hit of a ray down from above
 * the roof ({y, building: bool}) or null.
 */
export function missingBuilding(f, hit) {
  const height = f.topY - f.baseY;
  if (height < 3 || f.area < 20) return false;
  if (!hit) return true;
  // Drawn when something stands over the footprint: higher than a third of its height (or 2.5 m).
  return hit.y < f.baseY + Math.min(2.5, height / 3);
}

/**
 * floating. samples: [{h, hit}] for horizontal rays toward the wall at height h above the
 * pavement. Returns the gap under the wall in metres as a lower bound (the highest ray that
 * passed under the wall), 0 when the lowest ray meets the wall, or null when no ray met the
 * wall (nothing to judge).
 */
export function floatGap(samples) {
  const sorted = [...samples].sort((a, b) => a.h - b.h);
  const lowest = sorted.find((s) => s.hit);
  if (!lowest) return null;
  const below = sorted.filter((s) => s.h < lowest.h);
  return below.length ? +below[below.length - 1].h.toFixed(2) : 0;
}
export const floats = (gap) => gap !== null && gap > FLOAT_LIMIT_M;

/** missing-texture. A texture slot whose image never arrived (or is zero-sized). */
export function textureMissing(texture) {
  if (!texture) return false;
  const img = texture.image ?? texture.source?.data;
  if (!img) return true;
  if (Array.isArray(img)) return img.some((i) => !i);
  const w = img.naturalWidth ?? img.videoWidth ?? img.width ?? img.data?.length;
  return !w;
}
export const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap'];

/**
 * sidewalk-gap. samples: [{d, kind}] along the kerb strip, d metres along the street, kind
 * 'kerb' (raised), 'road' (at road level) or 'skip' (a junction, a side street, nothing drawn).
 * Returns [{from, to, length}] for each road-level run of GAP_MIN_M or more with kerb on both
 * ends.
 */
export function sidewalkGaps(samples, minLength = GAP_MIN_M) {
  const s = [...samples].sort((a, b) => a.d - b.d), out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i].kind !== 'road') continue;
    let j = i;
    while (j + 1 < s.length && s[j + 1].kind === 'road') j++;
    const before = s[i - 1], after = s[j + 1];
    const length = (after?.d ?? s[j].d) - (before?.d ?? s[i].d);
    if (before?.kind === 'kerb' && after?.kind === 'kerb' && length >= minLength) out.push({ from: +s[i].d.toFixed(1), to: +s[j].d.toFixed(1), length: +length.toFixed(1) });
    i = j;
  }
  return out;
}
export const kerbKind = (surfaceY, roadY) => (surfaceY === null ? 'skip' : surfaceY - roadY >= KERB_MIN_M ? 'kerb' : 'road');

/** over-budget. info: {triangles, calls} of one rendered view. */
export function overBudget(info, budget = BUDGET) {
  const out = [];
  if (info.triangles > budget.triangles) out.push(`${info.triangles.toLocaleString('en-US')} triangles (budget ${budget.triangles.toLocaleString('en-US')})`);
  if (info.calls > budget.calls) out.push(`${info.calls} draw calls (budget ${budget.calls})`);
  return out;
}
