// The sights a rider can ask to drive past ("the scenic way"): the Playground's photo sights (kinds/photo.mjs
// SIGHT, areas/ AREA_SIGHTS) that stand by a street a cab can take. Pure data: no DOM.
//
// A sight counts as passed when the cab comes within `radius` metres of its point. The point is the middle of
// the thing (a dome, a tower, a row of houses), so a big one has a bigger radius: the distance from its point to
// the nearest drivable street in the game's roads (measured 2026-12-15, survey in the swarm notes) plus 25 m,
// and never under 60 m. Left out: sights that no street passes (Alcatraz, the bridges' middles, Baker Beach,
// Sutro Baths, Mount Davidson's cross), Sutro Tower (its road is a private drive), and the two sights that carry
// a company's name. `name` is the short name the HUD card and the rider say.
import { toLocal } from '../../src/geo/project.ts';
import { SIGHT } from '../playground/kinds/photo.mjs';
import { AREA_SIGHTS } from '../playground/areas/index.mjs';

/** id (a SIGHT id or an AREA_SIGHTS id): [short name, radius m]. */
const PASSABLE = Object.freeze({
  ferry: ['the Ferry Building', 70],
  transamerica: ['the Pyramid', 65],
  pier39: ['Pier 39', 72],
  wharfSign: ['the crab sign', 60],
  coit: ['Coit Tower', 60],
  lombard: ['the Lombard bends', 60],
  palace: ['the Palace of Fine Arts', 130],
  conservatory: ['the Conservatory', 72],
  deYoung: ['the de Young', 100],
  spreckels: ['the Temple of Music', 60],
  cityHall: ['City Hall', 95],
  ladies: ['the Painted Ladies', 60],
  grace: ['Grace Cathedral', 70],
  dragonGate: ['the Dragon Gate', 60],
  stIgnatius: ['St. Ignatius', 62],
  peacePagoda: ['the Peace Pagoda', 60],
  stMarys: ['St. Mary\'s', 105],
  loneMountain: ['Lone Mountain', 135],
  cliffHouse: ['the Cliff House', 63],
  dutchWindmill: ['the Dutch Windmill', 60],
  grantPagodas: ['the pagoda roofs', 60],
  missionDolores: ['Mission Dolores', 60],
  womensBuilding: ['the Women\'s Building murals', 60],
});

const source = new Map([...Object.entries(SIGHT).map(([id, s]) => [id, s]), ...AREA_SIGHTS.map((s) => [s.id, s])]);

/** The passable sights: [{ id, name, x, z, radius }] in the game's frame (metres). */
export const SIGHTS = Object.freeze(Object.entries(PASSABLE).flatMap(([id, [name, radius]]) => {
  const s = source.get(id);
  if (!s) return [];
  const { x, z } = toLocal(s.lat, s.lon);
  return [Object.freeze({ id, name, x, z, radius })];
}));

/** A sight by id, or null. */
export const sightById = (id) => SIGHTS.find((s) => s.id === id) ?? null;
