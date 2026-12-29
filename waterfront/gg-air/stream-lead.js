// gg-air: stream the tiles the camera looks at when it is high in the air.
//
// The city streams its 10 m tiles within TILE_RADIUS_M (700 m) of a focus point that leads the
// car by at most 70 m. From 800 m in the air the frame's nearest ground is some 800 m ahead of
// the eye, so almost all of what the camera sees was the far layer's 100 m lattice: the Fort
// Point shore drew as a pale, jagged polygon out in the water. Above LOW_M the focus moves ahead
// along the view, to the ground under 70 % of the way to the view centre's ground point (at most
// MAX_LEAD_M). The tile count and the radius stay the same; only where they are changes.
// High is not the same as in the air: on Twin Peaks a car stands 254 m above the sea, and the streets round it
// have to stand there first, not those half a mile ahead (issue 492: that made the first jump to Twin Peaks slow, and
// every turn of the camera up there fetched other tiles). So a camera within FOOT_M of the ground under it has no
// lead, and from LOW_M above the ground it has all of it. What the ground takes from it is hillLead: the city below
// that somebody on a hill looks at, a second place of tiles after the streets round them (hill-view.mjs).
// Off with ?airLead=0.
const LOW_M = 120, FULL_M = 400, MAX_LEAD_M = 1500, SHARE = 0.7, FOOT_M = 40;
const ease = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
const v = { x: 0, y: 0, z: 0 };
let enabled = null;

function on() {
  if (enabled === null) {
    try { enabled = new URLSearchParams(globalThis.location?.search ?? '').get('airLead') !== '0'; } catch { enabled = true; }
  }
  return enabled;
}

/** How much of a camera's height is height above the ground: 0 for somebody who stands on a hill, 1 in the air. */
function inTheAir(p, ground) {
  const floor = typeof ground === 'function' ? ground(p.x, p.z) : 0;
  return Number.isFinite(floor) ? ease((p.y - floor - FOOT_M) / (LOW_M - FOOT_M)) : 1;
}

/** `share` of the way ahead that a camera at this height above the sea looks. */
function ahead(camera, share, out) {
  const y = camera.position.y;
  const e = camera.matrixWorld.elements; // forward is -z of the camera
  v.x = -e[8]; v.y = -e[9]; v.z = -e[10];
  const flat = Math.hypot(v.x, v.z);
  if (share === 0 || flat < 1e-3) return out;
  const down = Math.max(-v.y / flat, 0.12);        // tan of the depression angle, floored near the horizon
  const lead = Math.min(MAX_LEAD_M, SHARE * y / down);
  const k = lead * ease((y - LOW_M) / (FULL_M - LOW_M)) * share / flat;
  out.x = v.x * k; out.z = v.z * k;
  return out;
}

/**
 * Metres to add to the streaming focus (x, z) for this camera; {x: 0, z: 0} near the ground.
 * ground(x, z) is the height of the ground there; it is asked only for a camera higher than LOW_M above the sea.
 */
export function airStreamLead(camera, ground = null, out = { x: 0, z: 0 }) {
  out.x = 0; out.z = 0;
  if (!on() || !(camera?.position?.y > LOW_M)) return out;
  return ahead(camera, inTheAir(camera.position, ground), out);
}

/** Metres from somebody on a hill to the city below that they look at; {x: 0, z: 0} in low streets and in the air. */
export function hillLead(camera, ground, out = { x: 0, z: 0 }) {
  out.x = 0; out.z = 0;
  if (!on() || !(camera?.position?.y > LOW_M)) return out;
  return ahead(camera, 1 - inTheAir(camera.position, ground), out);
}
