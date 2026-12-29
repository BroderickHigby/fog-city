const lane = 0.84,
  turn = Math.PI * lane,
  tau = Math.PI * 2;
/** A complete circuit, with semicircular turns within the two shared-path edges. */
export function ridePoint(trail, travel) {
  const run = trail.length - 4,
    lap = 2 * run + 2 * turn,
    t = ((travel % lap) + lap) % lap;
  let s, offset, angle;
  if (t < run) {
    s = t + 2;
    offset = lane;
    angle = 0;
  } else if (t < run + turn) {
    const a = (t - run) / lane;
    s = trail.length - 2 + lane * Math.sin(a);
    offset = lane * Math.cos(a);
    angle = -a;
  } else if (t < 2 * run + turn) {
    s = trail.length - 2 - (t - run - turn);
    offset = -lane;
    angle = Math.PI;
  } else {
    const a = (t - 2 * run - turn) / lane;
    s = 2 - lane * Math.sin(a);
    offset = -lane * Math.cos(a);
    angle = Math.PI - a;
  }
  const p = trail.at(s, offset);
  return { ...p, heading: p.heading + angle, station: s, offset };
}

export function advanceRider(trail, rider, dt) {
  const distance = rider.speed * dt;
  rider.travel += distance;
  // The frame points down local −Z. Both the crank and wheels turn around −X.
  rider.phase -= distance * (rider.id % 2 ? 1.13 : 0.99);
  rider.roll -= distance / 0.345;
  Object.assign(rider, ridePoint(trail, rider.travel));
}

/** `reach`: how near (m, sideways) a walker may stand before the rider slows; `cab` null: nothing on the path but bikes. */
export function riderSpeed(rider, cab, walkers, bikes, reach = 1.25) {
  const sin = Math.sin(rider.heading),
    cos = Math.cos(rider.heading);
  let safe = rider.cruise;
  function yieldTo(p, radius, following) {
    const dx = p.x - rider.x,
      dz = p.z - rider.z;
    if (Math.abs(dx) > 14 || Math.abs(dz) > 14) return;
    const forward = dx * sin - dz * cos,
      side = dx * cos + dz * sin;
    if (forward <= 0 || forward >= 14 || Math.abs(side) > radius) return;
    const moving = following ? Math.max(0, (p.speed ?? p.v ?? 0) * Math.cos((p.heading ?? 0) - rider.heading)) : 0;
    safe = Math.min(safe, Math.sqrt(moving * moving + 2 * 2 * Math.max(0, forward - radius - 1.5)));
  }
  if (cab) yieldTo(cab, 2.75, false);
  for (const w of walkers) if (!w.onFare) yieldTo(w, reach, true);
  for (const b of bikes) if (b !== rider) yieldTo(b, b.reach ?? 0.72, true);
  return safe;
}
export function createRiderStates(trail) {
  return Array.from({ length: 26 }, (_, i) => {
    const travel =
        55 + (i * trail.length * 2) / 26 + (i >= 13 ? (trail.length * 0.8) / 26 : 0) + (((i * 7) % 6) - 3) * 11,
      speed = 3.9 + ((i * 7) % 11) * 0.26;
    return {
      id: i,
      travel,
      cruise: speed,
      speed,
      phase: tau * ((i * 0.47) % 1),
      roll: 0,
      ...ridePoint(trail, travel),
    };
  });
}
