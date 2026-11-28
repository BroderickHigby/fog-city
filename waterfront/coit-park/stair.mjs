import { toLocal } from '../../src/geo/project.ts';
import stair from '../../assets/imports/fog-city-landmarks/source/assets/blender/data/coit-stair.json' with { type: 'json' };

const origin = toLocal(stair.lat, stair.lon);
const angle = -stair.headingDeg * Math.PI / 180;
const cos = Math.cos(angle), sin = Math.sin(angle);

export function coitPoint(x, north) {
  return [origin.x + cos * x - sin * north, origin.z - sin * x - cos * north];
}

// LiDAR merged the north stair and the gallery into a single roof-height solid.
// The visible treads and the playable support share the Blender plan and dimensions.
export function replaceCoitStair(tile) {
  const base = tile.buildings.find(b => b.id === stair.baseId);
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
  return {...tile, buildings:tile.buildings.map(b => b === base ? gallery : b).concat(treads)};
}
