// The hills to ride: real San Francisco streets, from the top of the drop to where the street runs out flat. Each is a
// line down the middle of the street in the game's metres (corners of the street map), with plywood kicker ramps on it.
// Pure.
//
// `kickers`: metres down the course, metres right of the street's middle. They stand on the street during a run only.

const hill = (o) => Object.freeze({ ...o, kickers: Object.freeze((o.kickers ?? []).map(Object.freeze)), points: Object.freeze(o.points.map(Object.freeze)) });

export const HILLS = Object.freeze([
  // From the top of the crooked block of Lombard to the water: 270 feet down in 0.4 miles, on the cable car's street.
  hill({ id: 'hyde', name: 'Hyde Street', half: 5.2, points: [[-2282.4, -721.2], [-2298.8, -824.6], [-2331.5, -1031.3], [-2348.6, -1134.4], [-2365.6, -1237.9], [-2380.6, -1332]],
    kickers: [{ s: 172, d: 2.2 }, { s: 330, d: 2.2 }, { s: 470, d: 2.2 }] }),
  // From the top of Russian Hill to Fisherman's Wharf.
  hill({ id: 'taylor', name: 'Taylor Street', half: 5, points: [[-1765, -273], [-1798, -480], [-1831, -687], [-1846, -780]],
    kickers: [{ s: 150, d: 2.2 }, { s: 260, d: 2.2 }, { s: 400, d: 2.2 }] }),
]);
export const hillOf = (id) => HILLS.find((h) => h.id === id) ?? null;

/** A kicker ramp: length and width (m), and the height of its lip (m). */
export const KICKER = Object.freeze({ length: 3.2, width: 2.4, lip: 0.62 });

/**
 * The course of a hill: its length, `at(s, d)` a point on it ({ x, z, heading }) and `along(x, z)` where a point is on it
 * ({ s, d, heading, half }).
 */
export function makeCourse(hill) {
  const legs = [];
  let length = 0;
  for (let i = 1; i < hill.points.length; i++) {
    const [ax, az] = hill.points[i - 1], [bx, bz] = hill.points[i], l = Math.hypot(bx - ax, bz - az);
    legs.push({ ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l, s: length, heading: Math.atan2(bx - ax, az - bz) });
    length += l;
  }
  const at = (s, d = 0) => {
    const leg = legs.find((q) => s < q.s + q.l) ?? legs.at(-1), t = s - leg.s;
    return { x: leg.ax + leg.ux * t - leg.uz * d, z: leg.az + leg.uz * t + leg.ux * d, heading: leg.heading };
  };
  const along = (x, z) => {
    let best = null;
    legs.forEach((leg, i) => {
      const dx = x - leg.ax, dz = z - leg.az, t = dx * leg.ux + dz * leg.uz;
      const on = Math.max(i ? 0 : -Infinity, Math.min(i === legs.length - 1 ? Infinity : leg.l, t));
      const d = -dx * leg.uz + dz * leg.ux, far = Math.hypot(d, t - on);
      if (!best || far < best.far) best = { far, s: leg.s + on, d, heading: leg.heading, half: hill.half };
    });
    return best;
  };
  // (`up`, 0 to 1: a kicker folds flat while a car drives over it, skateboard/run.mjs)
  const kickers = hill.kickers.map((k) => ({ ...k, ...at(k.s, k.d), up: 1 }));
  /** The height of a kicker's wood over the street at a point (m), or 0. */
  const kicker = (x, z) => {
    for (const k of kickers) {
      const dx = x - k.x, dz = z - k.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
      const sx = Math.sin(k.heading), sz = -Math.cos(k.heading), t = dx * sx + dz * sz, w = -dx * sz + dz * sx;
      if (t < 0 || t > KICKER.length || Math.abs(w) > KICKER.width / 2) continue;
      const u = t / KICKER.length;
      return k.up * KICKER.lip * u * (0.45 + 0.55 * u); // (a curved face, steeper at the lip)
    }
    return 0;
  };
  return { hill, length, at, along, kickers, kicker };
}
