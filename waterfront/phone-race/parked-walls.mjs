// The rows of parked cars (looks/parked.json) as the race knows them: one smooth wall along each row, slanted at both ends.
// So a car that drives into a row slides along it and goes on; it never stops at a bumper. And the street is narrower between
// the rows, so the rivals keep their distance from them as from a curb. Pure: no three.js, no DOM.
import { buildWorld } from '../../src/sim/world.ts';

/** Metres: how far a row reaches from the curb, the length of its slanted ends, and the steps its wall follows the street in. */
export const ROW = Object.freeze({ wide: 2.25, slant: 9, step: 6, behind: .4, high: 3 });

/** The wall along one row. `route`: the race's route; `ground(x, z)`: the road's height. */
export function rowWall(row, route, ground, index = 0) {
  const { side, from, to } = row, curb = (s) => route.street(s).width / 2, at = (s, out) => { const p = route.at(s, side * out); return [p.x, p.z]; };
  const front = [], back = [], n = Math.ceil((to - from) / ROW.step), heights = [];
  front.push(at(from - ROW.slant, curb(from)));
  for (let i = 0; i <= n; i++) { const s = from + (to - from) * i / n, p = at(s, curb(s) - ROW.wide); front.push(p); back.unshift(at(s, curb(s) + ROW.behind)); heights.push(ground(...p)); }
  front.push(at(to + ROW.slant, curb(to)));
  // (as high as its highest place and more: the street climbs along a row, and nothing lands on it)
  return { id: `parked:${index}`, footprint: [...front, ...back], baseY: Math.min(...heights) - ROW.high, topY: Math.max(...heights) + ROW.high };
}

/** `world` with more buildings in it. The world itself stays as it is. */
export function withBuildings(world, buildings) {
  const more = buildWorld([{ tileId: 'more', buildings }]), cells = new Map(world.cells), cellBoxes = new Map(world.cellBoxes);
  for (const [key, list] of more.cells) {
    cells.set(key, [...(cells.get(key) ?? []), ...list]);
    cellBoxes.set(key, Float64Array.from([...(cellBoxes.get(key) ?? []), ...more.cellBoxes.get(key)]));
  }
  return { ...world, cells, cellBoxes };
}

/** The same route with less street between the rows. */
export function besideRows(route, rows) {
  const spans = rows.map((row) => [row.from - ROW.slant, row.to + ROW.slant]), less = new Map(route.streets.map((street) => [street, Object.freeze({ ...street, width: street.width - 2 * ROW.wide })]));
  return { ...route, street(s) { const street = route.street(s); return spans.some(([a, b]) => s > a && s < b) ? less.get(street) : street; } };
}
