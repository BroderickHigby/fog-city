// Pure parts of the Oracle Park layer (no three.js): the far-tier switch and the night level of the far
// tier's lights.
//
// The park is drawn in two places. waterfront/ballpark/ builds the stadium in code (field, bowl, brick
// halls, towers, arcade, scoreboard body). The landmark model (content/landmarks.json "oracle-park",
// assets/blender/models/oracle_park.py -> public/models/oracle-park.glb) adds the statue, the signs, the
// banners, the bottle's label, the flags, the kayaks and the palm lights. From far away one light model
// (public/models/oracle-park_far.glb, under 3,000 triangles) stands in for both.

export const LANDMARK_NAME = 'landmark:oracle-park';
/** The far tier replaces both near parts past FAR_FROM_M and gives way again inside FAR_TO_M. */
export const FAR_FROM_M = 2200;
export const FAR_TO_M = 2000;

/** Hysteresis: go far past FAR_FROM_M, come back inside FAR_TO_M. */
export function useFarTier(wasFar, distance) {
  if (!Number.isFinite(distance)) return Boolean(wasFar);
  return wasFar ? distance > FAR_TO_M : distance > FAR_FROM_M;
}

/**
 * emissiveIntensity of a far-tier light material at `night` (0 day .. 1 night). The city's NightLights
 * does not track the far tier, so the layer follows the same table (src/render/lights.ts).
 */
export function farNightLevel(table, baseName, night, fallback = 1.5) {
  const k = table?.[baseName] ?? fallback;
  const n = Math.min(1, Math.max(0, Number.isFinite(night) ? night : 0));
  return k * n;
}

/** y of the landmark root that puts the model's field datum (root extras "fieldY") on the drawn field. */
export function alignedY(currentY, fieldY, modelFieldY, scale = 1) {
  if (!Number.isFinite(fieldY) || !Number.isFinite(modelFieldY)) return currentY;
  return fieldY - modelFieldY * scale;
}
