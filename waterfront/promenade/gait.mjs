// Companions spawn with consecutive IDs and walk at the same speed. Give
// them separate parts of the cycle with some jitter, even at identical heights.
// Whole seconds vary the longer idle clips and the preferred walking gait.
export function crowdPhase(id, roll) {
  return Math.floor(roll * 4) + (id & 1) * .5 + .06 + (roll * 4 % 1) * .38;
}

// Hysteresis keeps a walker from restarting a different clip on every little
// speed change. Stay inside the gait bank's supported playback rates.
export function walkingGait(look, speed) {
  const relaxed = look.phase < 2;
  const strollAt = relaxed ? .92 : .75;
  const briskAt = relaxed ? 1.69 : 1.31;
  const previous = look.gait;
  if (speed < strollAt + (previous === 'stroll' ? .06 : 0)) return look.gait = 'stroll';
  if (speed < 1.10 + (previous === 'slow' ? .08 : 0)) return look.gait = 'slow';
  if (speed > briskAt - (previous === 'brisk' ? .11 : 0)) return look.gait = 'brisk';
  return look.gait = 'casual';
}

// The VAT shader samples (time - startTime) * rate. Changing rate with a
// fixed startTime resamples the entire session at the new speed, making feet
// jump as soon as a person accelerates. Integrate just this frame's stride.
export function stepStride(look, speed, dt, walkMps, duration) {
  const rate = Math.min(2.2, speed / (walkMps * look.height));
  look.stride = ((look.stride ?? look.phase) + dt * rate) % duration;
  return look.stride;
}

// How fast a person really goes over the ground (m/s), from where they are drawn frame to frame: the speed
// their walk should play at. A path's own speed (`fallback`) can differ from it: far walkers move only in some
// ticks, a nudge or a lane change moves them without a speed, and a jogger runs faster than his walk says.
// Feet that play a slower walk than the body moves slide over the street ("roller skating").
// Smoothed over about a third of a second so ticks without a move do not stop the legs; a jump (a respawn,
// a teleport home) restarts it from the fallback.
export function groundSpeed(look, x, z, time, fallback) {
  const at = look.at;
  look.at = { x, z, time };
  const elapsed = at ? time - at.time : 0;
  // First seen, or not drawn this way for a while (a detailed body in between): start from the path's speed.
  if (!at || !(elapsed > 0) || elapsed > .25) return look.ground = fallback;
  const moved = Math.hypot(x - at.x, z - at.z);
  if (moved > 3) return look.ground = fallback;
  const now = moved / elapsed, k = 1 - Math.exp(-elapsed / .3);
  return look.ground = (look.ground ?? fallback) + (now - (look.ground ?? fallback)) * k;
}

// The height a standing walker is drawn at. A person who carries their own height (`y`) and is found a little
// under the walking surface there is put back on it: feet never in the asphalt. Far under it (a lower level,
// a tunnel) is left as it is; so is anyone above it (a deck, a stair).
export function standingY(y, ground) {
  if (!Number.isFinite(y) || !Number.isFinite(ground)) return Number.isFinite(y) ? y : ground;
  return y < ground - .02 && y > ground - 1.2 ? ground : y;
}
