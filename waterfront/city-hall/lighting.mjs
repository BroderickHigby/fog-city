// Pure parts of the City Hall layer (no three.js): the night lighting scheme and the far-tier
// switch. The model (assets/blender/models/city_hall.py -> public/models/city-hall.glb) floodlights
// its stone, dome and gilding through light_tower_flood.* materials and names each one's role in
// its root extras ("flood": { material name: "base" | "wall" | "trim" | "drum" | "dome" | "gold" }).
// San Francisco lights City Hall warm white on most nights and in colours for some days of the
// year; schemeFor() picks the scheme for a calendar date, and roleColor() gives the emissive colour
// (linear RGB, before the city's night level scales it) for each role. The wall and base maps mark
// every other column bay (alpha of their night map); altColor() is the colour of those bays, so the
// December scheme alternates red and green bays as the city does.

export const LANDMARK_NAME = 'landmark:city-hall';
/** The light far tier replaces the model past FAR_FROM_M and gives way again inside FAR_TO_M. */
export const FAR_FROM_M = 900;
export const FAR_TO_M = 850;

/** Relative strength of each role, as photographed at night: the dome, drum and gilding brightest, then
 * the colonnade walls (their night map holds the pool of each bay), the rusticated base darker. */
export const ROLE_LEVEL = Object.freeze({ base: 0.35, wall: 0.6, trim: 0.42, drum: 1.0, dome: 0.9, gold: 0.85 });

const WARM = [1.0, 0.86, 0.66];
/** Schemes: a colour per role (missing roles keep warm white). */
export const SCHEMES = Object.freeze({
  warm: {},
  holiday: { base: [0.55, 0.42, 0.32], wall: [1.0, 0.02, 0.02], trim: [0.62, 0.55, 0.48], drum: [0.02, 1.0, 0.12], dome: [0.02, 1.0, 0.14], gold: [1.0, 0.72, 0.82] },
  valentine: { wall: [1.0, 0.3, 0.6], trim: [1.0, 0.45, 0.7], drum: [1.0, 0.3, 0.6], dome: [1.0, 0.25, 0.55] },
  green: { wall: [0.2, 1.0, 0.35], trim: [0.3, 1.0, 0.4], drum: [0.2, 1.0, 0.35], dome: [0.15, 1.0, 0.3] },
  pride: { base: [1.0, 0.2, 0.2], wall: [1.0, 0.55, 0.1], trim: [1.0, 0.9, 0.2], drum: [0.2, 0.9, 0.35], dome: [0.55, 0.3, 1.0] },
  independence: { base: [1.0, 0.15, 0.15], wall: [0.95, 0.95, 1.0], trim: [0.95, 0.95, 1.0], drum: [0.25, 0.4, 1.0], dome: [0.2, 0.35, 1.0] },
  halloween: { wall: [1.0, 0.45, 0.05], trim: [1.0, 0.5, 0.1], drum: [0.6, 0.15, 1.0], dome: [0.55, 0.1, 1.0] },
  blue: { wall: [0.45, 0.65, 1.0], trim: [0.5, 0.7, 1.0], drum: [0.4, 0.6, 1.0], dome: [0.2, 0.45, 1.0] },
});

/** Colours of every other column bay (the alpha of the wall and base night maps); missing: as SCHEMES. */
export const ALT = Object.freeze({
  holiday: { wall: [0.02, 1.0, 0.1] },
});

/** The scheme for a date (month 1..12, day 1..31). Most nights warm white. */
export function schemeFor(month, day) {
  if (month === 12 && day >= 1) return 'holiday';
  if (month === 2 && day === 14) return 'valentine';
  if (month === 3 && day === 17) return 'green';
  if (month === 6 && day >= 24) return 'pride';
  if (month === 7 && day === 4) return 'independence';
  if (month === 10 && day === 31) return 'halloween';
  return 'warm';
}

/** Emissive colour (linear RGB) for a role under a scheme, before the night level. */
export function roleColor(scheme, role) {
  const s = SCHEMES[scheme] ?? SCHEMES.warm;
  const c = s[role] ?? WARM;
  const k = ROLE_LEVEL[role] ?? 0.4;
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Emissive colour of the marked (every other) bays for a role under a scheme. */
export function altColor(scheme, role) {
  const a = ALT[scheme]?.[role];
  if (!a) return roleColor(scheme, role);
  const k = ROLE_LEVEL[role] ?? 0.4;
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** Far-tier hysteresis: use the far model past FAR_FROM_M, back to the near one inside FAR_TO_M. */
export function useFarTier(wasFar, distance) {
  if (!Number.isFinite(distance)) return wasFar;
  return wasFar ? distance > FAR_TO_M : distance > FAR_FROM_M;
}
