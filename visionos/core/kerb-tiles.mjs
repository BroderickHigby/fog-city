// Which of the neighbourhood's kerb cars stand now: the game's streets planned round the cab as its
// streamer brings them in, less the cars a held fare clearway leaves out of them.
//
// The web game plans a street's kerb cars a 500 m tile at a time, once the tile has streamed in
// (waterfront/street-life/index.js: `prepare` as a tile's buildings arrive, `plan` in the next
// frames; waterfront/city.js: the streamer wants the tiles within TILE_RADIUS_M of its focus, which
// leads the car by up to LEAD_MAX_M, and drops one TILE_HYSTERESIS_M further out,
// src/render/tile-select.ts selectTiles, re-chosen once the focus has moved RESELECT_M). A tile's
// plan leaves out the cars that reach into a booked fare's held clearway, where they are beyond
// CLEARWAY_VIEW_M of the camera (index.js plan, fare-kerb.mjs inClearway): the fare pulls in to a
// clear kerb and no car is seen to go. A tile dropped and planned again is planned anew.
//
// The scenery's record (scenery.json kerbCars) is every car as the game planned it with no fare
// booked, so a tile's plan here is its record's cars less those the clearway held at that moment
// leaves out. The app is told which cars leave the street and which come back ("kerbOut").
//
// Two things are the core's own: a tile is planned as soon as the streamer would want it (the game
// fetches and builds it first, a second or a few later, and plans one tile a frame), and the
// camera is the cab (the game's follows a few metres behind it). Both move a car's distance from
// the eye by tens of metres where the clearway's test is at 400 m, and a tile is wanted from 700 m.
//
// Pure and deterministic: no three.js, no DOM, no clock.
import { inClearway, clearwayBox, CLEARWAY_VIEW_M } from '../../waterfront/fare-kerb.mjs';
import { selectTiles } from '../../src/render/tile-select.ts';

export const KERB_TILES = Object.freeze({
  // (street-life/index.js tileBox: `[ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500]`; plannedOver's `pad = 3`)
  tileM: 500, padM: 3,
  // (city.js TILE_RADIUS_M, TILE_HYSTERESIS_M, LEAD_MAX_M and its lead, `Math.min(leadMax, Math.abs(speed) * 2.2)`;
  // tile-streamer.ts RESELECT_M: the tiles are chosen again once the focus has moved this far on either axis)
  radiusM: 700, hysteresisM: 180, leadMaxM: 70, leadS: 2.2, reselectM: 20,
});

const tileKey = (ix, iz) => `t${ix}_${iz}`;

/**
 * `homes`: the record's kerb cars where each was planned ({ x, z, angle, half, r }), in its order;
 * `tiles`: the slice's tiles ({ tileId, ix, iz }), the streets the drive can stream in. Cars are
 * named by their place in `homes`.
 *   update(car)        the cab where it is now ({ x, z, heading, speed }): the streamer's choice made
 *                      again where its focus has moved far enough, each tile it drops forgotten and
 *                      each it wants planned; { out, back } (places, ascending) when cars left the
 *                      street or came back, else null
 *   clearway(zone)     street-life's clearway(): the circles held from now on ([] for none)
 *   planned(i)         car i's tile is planned (whether or not the car was left out of it)
 *   isOut(i)           car i was left out of its tile's plan
 *   plannedOver(box)   street-life's plannedOver: every tile under the box, with the pad, is planned
 */
export function createKerbTiles(homes, tiles) {
  const { tileM, padM, radiusM, hysteresisM, leadMaxM, leadS, reselectM } = KERB_TILES;
  const bounds = tiles.map((t) => ({ id: tileKey(t.ix, t.iz), minX: t.ix * tileM, minZ: t.iz * tileM, maxX: (t.ix + 1) * tileM, maxZ: (t.iz + 1) * tileM, exact: true }));
  // (the tile a car was planned in: the one its place lies in)
  const tileOf = homes.map((c) => tileKey(Math.floor(c.x / tileM), Math.floor(c.z / tileM)));
  const byTile = new Map();
  tileOf.forEach((id, i) => { if (!byTile.has(id)) byTile.set(id, []); byTile.get(id).push(i); });
  const present = new Set(), out = new Set();
  let zone = [], box = null, lastX = Infinity, lastZ = Infinity;
  let leftOut = 0, keptInView = 0, plans = 0;

  /** index.js plan: the tile's cars, less those reaching into the clearway beyond CLEARWAY_VIEW_M of the eye. */
  function plan(id, eye, changes) {
    present.add(id);
    plans++;
    for (const i of byTile.get(id) ?? []) {
      const c = homes[i];
      let leave = false;
      if (box !== null && inClearway(c, zone, box)) {
        if (Math.hypot(c.x - eye.x, c.z - eye.z) < CLEARWAY_VIEW_M) keptInView++;
        else leave = true;
      }
      if (leave) leftOut++;
      if (leave && !out.has(i)) { out.add(i); changes.out.push(i); }
      else if (!leave && out.has(i)) { out.delete(i); changes.back.push(i); }
    }
  }
  /** index.js unload: the tile's cars are planned no more, and none is left out of a plan it does not have. */
  function drop(id, changes) {
    present.delete(id);
    for (const i of byTile.get(id) ?? []) if (out.delete(i)) changes.back.push(i);
  }

  return {
    update(car) {
      // (city.js: the focus leads the car along its heading, behind it when it reverses)
      const speed = Number.isFinite(car.speed) ? car.speed : 0;
      const lead = Math.min(leadMaxM, Math.abs(speed) * leadS) * (speed < 0 ? -1 : 1);
      const x = car.x + Math.sin(car.heading) * lead, z = car.z - Math.cos(car.heading) * lead;
      if (Math.abs(x - lastX) < reselectM && Math.abs(z - lastZ) < reselectM) return null;
      lastX = x; lastZ = z;
      const sel = selectTiles(bounds, x, z, present, { radius: radiusM, hysteresis: hysteresisM });
      const changes = { out: [], back: [] };
      for (const id of sel.unload) drop(id, changes);
      for (const id of sel.load) plan(id, car, changes);
      if (!changes.out.length && !changes.back.length) return null;
      changes.out.sort((a, b) => a - b);
      changes.back.sort((a, b) => a - b);
      return changes;
    },
    clearway(circles = []) {
      zone = circles.map(({ x, z, r }) => ({ x, z, r }));
      box = clearwayBox(zone);
      return zone.length;
    },
    planned: (i) => present.has(tileOf[i]),
    isOut: (i) => out.has(i),
    plannedOver(b) {
      if (!b) return false;
      for (let i = Math.floor((b[0] - padM) / tileM); i <= Math.floor((b[2] + padM) / tileM); i++) {
        for (let j = Math.floor((b[1] - padM) / tileM); j <= Math.floor((b[3] + padM) / tileM); j++) if (!present.has(tileKey(i, j))) return false;
      }
      return true;
    },
    /** The places of the cars left out now, ascending. */
    outPlaces: () => [...out].sort((a, b) => a - b),
    info: () => ({ tiles: present.size, plans, out: out.size, held: zone.length, leftOut, keptInView }),
  };
}
