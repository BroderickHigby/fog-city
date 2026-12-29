// Where the cars on the other side of The Embarcadero are at any time: the three lanes of the southbound roadway (traffic.json),
// each with its own steady speed, so nobody ever meets the car before him. Pure: no three.js, no DOM, no clock.
export const FLOW = Object.freeze({
  // `side`: metres right of the middle, seen by a driver (the lines are 4.9 m apart); 26, 29 and 32 mph
  lanes: Object.freeze([Object.freeze({ side: 4.7, speed: 11.6 }), Object.freeze({ side: 0, speed: 13 }), Object.freeze({ side: -4.7, speed: 14.4 })]),
  apart: Object.freeze([18, 130]), // metres from one car to the next in its lane
  half: 1.35,                     // metres from the middle of a car to an axle
});
const PAINTS = Object.freeze(['#d9d9d6', '#c3c6c8', '#393b3f', '#45494f', '#6b7075', '#8e9296', '#35496b', '#7a2626', '#4d6156', '#b0a48c', '#e3b12f', '#2f6f8f']);

/** `line`: traffic.json; `ground(x, z)`: the road's height; `models`: the cars that drive there. */
export function createFlow({ step, points }, ground, models, F = FLOW) {
  let state = 415; const random = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) / 16777216; };
  const n = points.length, length = (n - 1) * step;
  const lanes = F.lanes.map(({ side, speed }) => {
    const way = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [ax, az] = points[Math.max(0, i - 1)], [bx, bz] = points[Math.min(n - 1, i + 1)], long = Math.hypot(bx - ax, bz - az), x = points[i][0] - (bz - az) / long * side, z = points[i][1] + (bx - ax) / long * side;
      way.set([x, ground(x, z), z], i * 3);
    }
    return { way, speed };
  });
  const cars = lanes.flatMap((lane) => {
    const list = [];
    for (let u = random() * F.apart[1]; u < length - F.apart[0]; u += F.apart[0] + (F.apart[1] - F.apart[0]) * random() ** 1.6) list.push({ lane, from: u, model: models[Math.floor(random() * models.length)], paint: PAINTS[Math.floor(random() * PAINTS.length)] });
    return list;
  });
  const point = ({ way }, u, out, k) => {
    const v = Math.max(0, Math.min(length, u)) / step, i = Math.min(n - 2, Math.floor(v)), t = v - i;
    for (let d = 0; d < 3; d++) out[k + d] = way[i * 3 + d] + (way[i * 3 + 3 + d] - way[i * 3 + d]) * t;
  };
  return {
    cars, length,
    /** Metres that `car` has driven along the line at `t` seconds, and how often he has begun anew. */
    along: (car, t) => (car.from + car.lane.speed * t) % length,
    round: (car, t) => Math.floor((car.from + car.lane.speed * t) / length),
    /** The front and the rear axle of `car` on the road: x, y, z, x, y, z into `out`. */
    axles(car, t, out) { const u = (car.from + car.lane.speed * t) % length; point(car.lane, u + F.half, out, 0); point(car.lane, u - F.half, out, 3); return out; },
  };
}
