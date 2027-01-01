// The game's whole city with its own traffic, for the tests that hold the slice's traffic and the
// assisted drive among it to the game's (traffic.spec-node.mjs, guided-drive.spec-node.mjs).
import { readFileSync } from 'node:fs';
import { SLICE_FILE, gameParked } from '../tools/export-slice.mjs';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { createTraffic } from '../../waterfront/traffic.mjs';
import { TRAFFIC_OPTIONS } from '../core/slice-traffic.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameSouthDeck } from './game-tyre.mjs';
import { gamePublicArt } from '../tools/game-public-art.mjs';

export const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
export const slice = JSON.parse(sliceText);
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
/** The game's city as waterfront/main.js loads it. */
export const city = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));

/** The game's whole city as a drive core's context, with the game's own traffic on it (and its own parked fleet, and side-street kerbs). A new traffic each call. */
export async function wholeCity() {
  const loaded = await city;
  const { world, roads, route, lawns, intersections } = loaded;
  const game = await gameParked(loaded);
  return { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, parked: game.fleet, traffic: createTraffic(world, route, roads, intersections, TRAFFIC_OPTIONS), intersections, sideCurbs: await gameSideCurbs(loaded), southDeck: await gameSouthDeck(loaded), publicArt: (await gamePublicArt(loaded)).art };
}

/** A traffic car as the game's record has it now: all of a car that is being stepped, and where any other stands. */
export const snap = (v) => (v.active
  ? [v.id, v.state, v.s, v.wait, v.path.streets.map((s) => s.id), v.braking, v.rock ?? null, v.hitTime, v.gone]
  : [v.id, v.gone, v.gone ? null : [v.state.x, v.state.z, v.state.heading, v.state.speed]]);
