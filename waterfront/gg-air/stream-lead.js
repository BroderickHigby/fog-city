// gg-air: stream the tiles the camera looks at when it is high in the air.
//
// The city streams its 10 m tiles within TILE_RADIUS_M (700 m) of a focus point that leads the
// car by at most 70 m. From 800 m in the air the frame's nearest ground is some 800 m ahead of
// the eye, so almost all of what the camera sees was the far layer's 100 m lattice: the Fort
// Point shore drew as a pale, jagged polygon out in the water. Above LOW_M the focus moves ahead
// along the view, to the ground under 70 % of the way to the view centre's ground point (at most
// MAX_LEAD_M). The tile count and the radius stay the same; only where they are changes.
// Off with ?airLead=0.
const LOW_M = 120, FULL_M = 400, MAX_LEAD_M = 1500, SHARE = 0.7;
const v = { x: 0, y: 0, z: 0 };
let enabled = null;

function on() {
  if (enabled === null) {
    try { enabled = new URLSearchParams(globalThis.location?.search ?? '').get('airLead') !== '0'; } catch { enabled = true; }
  }
  return enabled;
}

/** Metres to add to the streaming focus (x, z) for this camera; {x: 0, z: 0} near the ground. */
export function airStreamLead(camera, out = { x: 0, z: 0 }) {
  out.x = 0; out.z = 0;
  const y = camera?.position?.y;
  if (!on() || !(y > LOW_M)) return out;
  const e = camera.matrixWorld.elements; // forward is -z of the camera
  v.x = -e[8]; v.y = -e[9]; v.z = -e[10];
  const flat = Math.hypot(v.x, v.z);
  if (flat < 1e-3) return out;
  const down = Math.max(-v.y / flat, 0.12);        // tan of the depression angle, floored near the horizon
  const lead = Math.min(MAX_LEAD_M, SHARE * y / down);
  const t = Math.min(1, (y - LOW_M) / (FULL_M - LOW_M));
  const k = lead * t * t * (3 - 2 * t) / flat;
  out.x = v.x * k; out.z = v.z * k;
  return out;
}
