// The game's street furniture kit as main.js stands it (waterfront/street-furniture-kit/index.js
// createStreetFurniture), on the game's loaded city, with the kerbs, decks and knockables main.js
// gives it. visionos/tools/export-slice.mjs keeps the things of it within reach of the drive's ways
// (the slice's `kit`) and checks the core's view of them (visionos/core/street-kit.mjs) against this.
import { followed, gameCrowd, withoutPage } from './game-crowd.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';

/** The lines of waterfront/main.js that gameKit follows (white space aside). */
export const KIT_MAIN_LINES = [
  'const ground = (x, z) => roadGround(world, x, z);',
  "const markings = await streetJson('street-markings.json');",
  'const knocks = createKnocks({ floor: streetFloor, blocked: (x, z, r) => circleBlocked(world, x, z, r),',
  "const furniture = params.get('furniture') === '0' ? null : createStreetFurnitureLayer(scene, { knocks,",
  'const streetFurniture = createStreetFurniture(scene,{knocks,ground,surface:(x,z)=>curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? southWaterfront.deckHeight(x,z),segments:routeCurbs.segments,sites:[...benchSites(southWaterfront.plan.benches),...pier17BenchSites,...pier19Racks],junctions:markings.junctions,shadows:!low,leave:furniture?LAYER_KINDS:[]});',
];
/** The lines of index.js whose answers the slice's record carries: where a thing's height comes from. */
export const KIT_SURFACE_LINES = [
  'const surfaceY = (p, final) => { if (p.y != null) return p.y; if (p.ground === \'grass\') return ground(p.x, p.z) + 0.05; const top = surface ? surface(p.x, p.z) : null; return top != null ? top : final ? ground(p.x, p.z) : null; };',
  'out.push({ key: it.knock, kind: it.kind, x: it.x, z: it.z, y: it.y ?? surfaceY(it, true), yaw: -it.heading });',
  'const y = surfaceY(it, d < 90);',
];

/**
 * The game's kit on its loaded city (world.mjs loadWorld's result), made as main.js makes it, the
 * furniture layer on (so the kit leaves the layer's kinds to it: placements.mjs LAYER_KINDS).
 * Returns { kit: the module's own record (placements, nearby, ...), knocks: the knockables it
 * joined, heightOf(p): the height index.js gives a thing it places when the cab comes near
 * (its surfaceY, final; the side streets' kerbs streamed in round the thing first) }.
 */
export async function gameKit(loaded, { crowd = null } = {}) {
  followed('waterfront/main.js', KIT_MAIN_LINES);
  followed('waterfront/street-furniture-kit/index.js', KIT_SURFACE_LINES);
  const { world } = loaded;
  const game = crowd ?? await gameCrowd(loaded);
  const markings = await loaded.streetJson('street-markings.json');
  const ground = (x, z) => roadGround(world, x, z);
  const { curbTop, curbs, southWaterfront, routeCurbs } = game;
  const surface = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z) ?? southWaterfront.deckHeight(x, z);
  // (main.js gives its knocks the street's floor, the walls and the people round a loose thing: they move a thing once it is
  // knocked loose, and the kit's record is of things standing; which are knocked is all the capture asks of them)
  const knocks = createKnocks();
  // (the kit's source of knockables, as index.js gives it to knocks.add: the kit is this knocks' only one)
  const sources = [], add = knocks.add;
  knocks.add = (source) => { sources.push(source); return add(source); };
  const kit = await withoutPage(async () => {
    const T = await import('three');
    const { createStreetFurniture } = await import('../../waterfront/street-furniture-kit/index.js');
    const { benchSites, LAYER_KINDS } = await import('../../waterfront/street-furniture-kit/placements.mjs');
    const { pier17BenchSites } = await import('../../waterfront/embarcadero/pier-seventeen-site.mjs');
    const { pier19Racks } = await import('../../waterfront/embarcadero/pier-nineteen-south-site.mjs');
    return createStreetFurniture(new T.Scene(), { knocks, ground, surface, segments: routeCurbs.segments,
      sites: [...benchSites(southWaterfront.plan.benches), ...pier17BenchSites, ...pier19Racks], junctions: markings?.junctions ?? [], shadows: false, leave: LAYER_KINDS });
  });
  // (index.js surfaceY, final: a thing's own height, the grass's, else the walking surface's, else the
  // drawn ground; the side streets' kerbs are streamed round the thing first, as they are round a cab
  // that comes near enough to draw it)
  const heightOf = (p) => {
    if (p.y != null) return p.y;
    if (p.ground === 'grass') return ground(p.x, p.z) + 0.05;
    curbs.stream.prime({ x: p.x, z: p.z, heading: 0, speed: 0, lateral: 0 });
    const top = surface(p.x, p.z);
    return top != null ? top : ground(p.x, p.z);
  };
  knocks.add = add;
  if (sources.length !== 1) throw Error(`street furniture kit: index.js gave its knocks ${sources.length} sources, not one: follow it in visionos/tools/game-kit.mjs`);
  return { kit, knocks, source: sources[0], heightOf };
}

/** Knocks every knockable a car standing at `point` would reach (knocks.step at a walking pace, one tick). */
export function knockAt(knocks, point, dt) {
  knocks.step({ x: point.x, z: point.z, heading: 0, speed: 1, lateral: 0 }, dt);
}
