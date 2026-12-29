import { toLocal } from '../../src/geo/project.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { housesIn } from '../../src/sim/pack.ts';
import stair from '../../assets/imports/fog-city-landmarks/source/assets/blender/data/coit-stair.json' with { type: 'json' };

const origin = toLocal(stair.lat, stair.lon);
const angle = -stair.headingDeg * Math.PI / 180;
const cos = Math.cos(angle), sin = Math.sin(angle);

export function coitPoint(x, north) {
  return [origin.x + cos * x - sin * north, origin.z - sin * x - cos * north];
}

// The bronze Columbus statue in the parking court below the north stair (drawn by plaza.js): on the
// stair axis (coitPoint(0.8, 33.5)), facing out over North Beach and the bay.
export const STATUE = {x: -1078.17, z: -801.55, heading: 344.36};
/** Its collider: the granite plinth's 2.7 m square (the 3.4 m bottom step is a kerb-high 0.25 m), up to the figure's head. */
export const STATUE_COLLIDER = {side: 2.7, height: 6.7};

/** The statue as a solid: a square rotated to its heading, from below the ground to the figure's head. */
export function statueCollider(groundY, id = stair.baseId + ':columbus') {
  const h = STATUE.heading * Math.PI / 180, c = Math.cos(h), sn = Math.sin(h), r = STATUE_COLLIDER.side / 2;
  const footprint = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => [STATUE.x + a * c - b * sn, STATUE.z + a * sn + b * c]);
  return { id, baseY: groundY - 1.5, topY: groundY + STATUE_COLLIDER.height, footprint };
}

const towerBase = new Set([stair.baseId]);
// LiDAR merged the north stair and the gallery into a single roof-height solid.
// The visible treads and the playable support share the Blender plan and dimensions.
export function replaceCoitStair(tile) {
  const [base] = housesIn(tile, towerBase);
  if (!base) return tile;
  const ground = base.topY - stair.galleryRoof;
  const left = stair.center - stair.width / 2, right = stair.center + stair.width / 2;
  const treads = Array.from({length:stair.count}, (_, i) => {
    const far = stair.outerEnd - stair.run * i;
    const near = i + 1 === stair.count ? stair.galleryFront : far - stair.run;
    return {
      id: stair.baseId + ':tread-' + i, baseY: ground - 4.6,
      topY: ground + stair.firstTop + i * stair.rise,
      footprint: [coitPoint(left,far), coitPoint(right,far), coitPoint(right,near), coitPoint(left,near)],
    };
  });
  const gallery = {...base, footprint:stair.galleryFootprint.map(([x,z]) => coitPoint(x,-z))};
  const statue = tile.ground ? [statueCollider(heightOnField(tile.ground, STATUE.x, STATUE.z))] : [];
  return {...tile, buildings:tile.buildings.map(b => b === base ? gallery : b).concat(treads, statue)};
}
