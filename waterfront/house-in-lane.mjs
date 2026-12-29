// node waterfront/house-in-lane.mjs [--write]
// Finds the streets where a car that keeps to its lane meets a house (issue 681): the street data gives nearly every alley a width of
// 11 m, so its lane lies up to 3 m from the middle, and in a narrow alley that is inside the houses. In a few streets the line itself
// runs through a building. Today's shift keeps out of them (city-dispatch.mjs isDispatchStreet, house-in-lane.json), and whoever stands
// in one and finds no rider there gets one from the street beside it. --write renews that list: run it when the streets (roads.json)
// or the buildings (world.colliders.bin) change.
import fs from 'node:fs';
import { boxBlocked } from '../src/sim/collide.ts';
import { CAR } from '../src/sim/car.ts';
import { isSurfaceStreet } from './city-dispatch.mjs';
import { roadGround } from './crossings/streets.mjs';
import { makeRoute } from './route.mjs';

/** So far along its lane (m) a house may reach into the car's way: a corner that a driver steers round. The ends of a street are its crossings. */
export const LANE = Object.freeze({ cornerM: 3, endM: 4 });

/** The longest stretch (m) of `route`, between its metres `from` and `to`, in which a car in its lane meets a wall. */
export function wallOnWay(route, world, from, to) {
  let worst = 0, run = 0;
  for (let s = from; s < to; s++) {
    const p = route.at(s, route.lane(s)), y = roadGround(world, p.x, p.z);
    const free = !boxBlocked(world, { x: p.x, z: p.z, heading: p.heading, hl: CAR.halfLength, hw: CAR.halfWidth }, y + .22, [], y + CAR.bodyHeight);
    run = free ? 0 : run + 1;
    worst = Math.max(worst, run);
  }
  return worst;
}
/** The same for one street: along the line of the street data, or against it (`back`). */
export function wallInLane(edge, world, back = false) {
  const route = makeRoute({ edges: [{ ...edge, points: back ? [...edge.points].reverse() : edge.points, width: edge.widthM }], districts: [] });
  return wallOnWay(route, world, LANE.endM, route.length - LANE.endM);
}
/** The streets of the city with a house in the lane, one way or the other: their ids, in the order of the street data. */
export const housesInLanes = (roads, world) => roads.edges.filter((e) => isSurfaceStreet(e)
  && (wallInLane(e, world) >= LANE.cornerM || (!e.oneway && wallInLane(e, world, true) >= LANE.cornerM))).map((e) => e.id);

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const { prepareWorld } = await import('./world.mjs');
  const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
  const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
  const ids = housesInLanes(roads, world);
  console.log(ids.length + ' of ' + roads.edges.filter(isSurfaceStreet).length + ' streets have a house in the lane');
  if (process.argv.includes('--write')) fs.writeFileSync(new URL('./house-in-lane.json', import.meta.url), JSON.stringify(ids) + '\n');
}
