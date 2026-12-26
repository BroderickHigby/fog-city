// The first route every 5 m: the opening race from the Ferry Building, then the fare to Fort Point.
import { loadRaceCity } from '../../../../waterfront/race/field-table.mjs';
import { createCityDispatch } from '../../../../waterfront/city-dispatch.mjs';
import { PRESIDIO_DROP } from '../../../../waterfront/marina-fare.mjs';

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
