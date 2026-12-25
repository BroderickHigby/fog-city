// The first route every 5 m: the opening race from the Ferry Building, then the fare to Fort Point.
import { loadRaceCity } from '../../../../waterfront/race/field-table.mjs';
import { createCityDispatch } from '../../../../waterfront/city-dispatch.mjs';
import { PRESIDIO_DROP } from '../../../../waterfront/marina-fare.mjs';

import { loadCity } from './city-lanes.mjs';

export const STEP_M = 5;

/** {city, route: [{leg, s, x, z, h (heading), name, w (carriageway width)}]} */
export async function firstRoute() {
  const city = await loadRaceCity(), north = city.courses.find((c) => c.id === 'north'), route = [];
  const add = (leg, line, from, to) => {
    for (let s = from; s <= Math.min(line.length, to); s += STEP_M) {
      const p = line.at(s, 0), e = line.street(s);
      route.push({ leg, s: Math.round(s), x: p.x, z: p.z, h: p.heading, name: e.name, w: e.width });
    }
  };
  add('race', city.route, 0, north.finish + 150);
  const end = north.finish + 60, at = city.route.at(end, city.route.lane(end));
  const fare = createCityDispatch(city.roads, city.world, [], undefined).routeTo({ x: at.x, z: at.z, heading: at.heading, speed: 0 }, PRESIDIO_DROP);
  add('fare', fare.route, fare.start, fare.stop.s + 30);
  return { city, route };
}

/** {route} over streets that join end to end: along them, then back. */
export function streetsRoute(ids) {
  const { roads } = loadCity(), there = [];
  for (const id of ids) {
    const e = roads.edges.find((r) => r.id === id);
    if (!e) throw new Error(`no street ${id} in roads.json`);
    const last = there.at(-1), far = ([x, z]) => (last ? Math.hypot(x - last.x, z - last.z) : 0), points = far(e.points[0]) > far(e.points.at(-1)) ? [...e.points].reverse() : e.points;
    points.slice(1).forEach(([x, z], i) => {
      const [ax, az] = points[i], d = Math.hypot(x - ax, z - az);
      for (let s = 0; s < d; s += STEP_M) there.push({ x: ax + ((x - ax) * s) / d, z: az + ((z - az) * s) / d, h: Math.atan2(x - ax, az - z), name: e.name, w: e.widthM });
    });
  }
  const back = there.toReversed().map((p) => ({ ...p, h: p.h + Math.PI }));
  return { route: [...there.map((p, i) => ({ ...p, leg: 'there', s: i * STEP_M })), ...back.map((p, i) => ({ ...p, leg: 'back', s: i * STEP_M }))] };
}
