// Coit Tower's far tier (public/models/coit-telegraph-hill_far.glb, about 1,200 triangles, drawn by
// assets/blender/models/coit_tower.py): it stands in for the 25k-triangle model past FAR_FROM_M from
// the eye and gives way again inside FAR_TO_M (the gap stops a flicker at the edge).
export const LANDMARK_NAME = 'landmark:coit-tower';
export const FAR_URL = 'models/coit-telegraph-hill_far.glb';
export const FAR_FROM_M = 700;
export const FAR_TO_M = 650;

/** Whether the far tier is wanted at distance d, given whether it was wanted last frame. */
export function wantFar(wasFar, d) {
  return wasFar ? d > FAR_TO_M : d > FAR_FROM_M;
}
