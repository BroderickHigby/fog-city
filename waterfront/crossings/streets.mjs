import { meshGroundHeight, pointInPolygon } from '../../src/sim/world.ts';
import {pierFloor} from '../harbor-grade/scott-pier.mjs';
import { wharfHeight } from '../fishermans-wharf/sites.mjs';
import { makeRoute } from '../route.mjs';
import { FOURTH_HEIGHT, fourthApproachGrade, fourthSolids, onFourthDeck } from './fourth-street.mjs';

export const ODOUL_EDGES = ['c182000', 'c183000'];
export const ODOUL_HEIGHT = 3.73;
export const ODOUL_HALF_WIDTH = 11.65;

// DataSF Third Street centreline from the north abutment to the south approach.
// Offsets are mitered, so all four lanes, both walks and the collider meet at the bends.
const alignment = [[275.96, 2040.37], [288.16, 2052.47], [306.98, 2084.06], [321.61, 2108.88], [323.67, 2131.04], [324.34, 2140.3]];
const directions = alignment.slice(1).map(([x, z], i) => {
  const dx = x - alignment[i][0], dz = z - alignment[i][1], length = Math.hypot(dx, dz);
  return { nx: -dz / length, nz: dx / length, length };
});
export const deckStations = [0];
for (const { length } of directions) deckStations.push(deckStations.at(-1) + length);
const normals = alignment.map((_, i) => {
  const a = directions[Math.max(0, i - 1)], b = directions[Math.min(i, directions.length - 1)];
  const den = 1 + a.nx * b.nx + a.nz * b.nz;
  return [(a.nx + b.nx) / den, (a.nz + b.nz) / den];
});
export function deckXZ(station, across = 0) {
  const i = Math.max(0, Math.min(directions.length - 1, deckStations.findLastIndex(s => s <= station)));
  const t = Math.min(1, Math.max(0, (station - deckStations[i]) / directions[i].length));
  const at = (j, axis) => alignment[j][axis] + across * normals[j][axis];
  return [at(i, 0) + (at(i + 1, 0) - at(i, 0)) * t, at(i, 1) + (at(i + 1, 1) - at(i, 1)) * t];
}
const footprint = [...deckStations.map(s => deckXZ(s, -ODOUL_HALF_WIDTH)), ...deckStations.toReversed().map(s => deckXZ(s, ODOUL_HALF_WIDTH))];
export const odoulDeck = { id: 'lefty-odoul-deck', footprint, baseY: ODOUL_HEIGHT - .70, underY: ODOUL_HEIGHT - .70, topY: ODOUL_HEIGHT };

// The rehab survey identifies two single-storey keeper houses on the east side.
// The two surveyed solids on the south bank otherwise appear as apartment blocks in the creek.
const keeperSources = new Set(['201006.0155172', '201006.0166375']);
export const keeperHouses = [
  { id:'odoul-operator', s:19, length:6.70, width:3.65 },
  { id:'odoul-watchman', s:75, length:4.88, width:3.05 },
];
export function keeperRing(s,length,inner,outer) {
  return [deckXZ(s-length/2,inner),deckXZ(s-length/2,outer),deckXZ(s+length/2,outer),deckXZ(s+length/2,inner)];
}
function keeperSolids({id,s,length,width}) {
  const platform = keeperRing(s,length+1.5,-11.42,-16.95);
  const walls = keeperRing(s,length,-13.7+width/2,-13.7-width/2);
  return [{id:id+'-platform',footprint:platform,baseY:3.13,underY:3.13,topY:ODOUL_HEIGHT+.13},
          {id,footprint:walls,baseY:ODOUL_HEIGHT+.13,underY:ODOUL_HEIGHT+.13,topY:ODOUL_HEIGHT+3.44}];
}
export function onOdoulDeck(x, z) {
  return x >= 264 && x <= 339 && z >= 2030 && z <= 2143 && pointInPolygon(x, z, footprint);
}
export function roadGround(world, x, z) {
  const terrain = meshGroundHeight(world, x, z);
  const ground = Math.max(terrain,pierFloor(x,z) ?? terrain,wharfHeight(x,z) ?? terrain);
  if (ground < ODOUL_HEIGHT && onOdoulDeck(x, z)) return ODOUL_HEIGHT;
  return ground < FOURTH_HEIGHT && onFourthDeck(x, z) ? FOURTH_HEIGHT : ground;
}

// The ten-metre DEM incorrectly labels the Howard–Folsom transit median as water.
// Restore its surveyed neighbouring street elevation, feathering into the dry grades.
export function rinconGrade(x, z, height) {
  const weight = Math.min(1, (x - 224) / 12, (288 - x) / 10, (z - 367) / 15, (468 - z) / 18);
  if (weight <= 0) return height;
  const grade = 3.06 + .0014 * (z - 390);
  return height + Math.max(grade - height, 0) * weight * weight * (3 - 2 * weight);
}

// The southern apron changes from a level deck to the mapped road grade. The
// terrain lattice carries that short transition, giving all four tyres a continuous height.
function southApproachGrade(x, z, height) {
  if (z < 2120 || z > 2175 || height < 2.6) return height;
  const lateral = Math.abs(x - (323.67 + .073*(z-2131.04)));
  const w = Math.max(0,Math.min(1,(22-lateral)/8,(z-2120)/10,(2175-z)/30));
  return height + Math.max(ODOUL_HEIGHT-height,0)*w*w*(3-2*w);
}
export function streetTerrainGrade(x,z,height) {
  return z > 2100 ? southApproachGrade(x,z,height) : rinconGrade(x,z,height);
}
export function deckLift(x,z,terrainHeight) {
  if (onFourthDeck(x,z)) return Math.max(0,FOURTH_HEIGHT - terrainHeight(x,z));
  if (!onOdoulDeck(x,z)) return 0;
  return Math.max(0,ODOUL_HEIGHT - terrainHeight(x,z));
}

export function correctStreetTiles(tiles, replacedSources = []) {
  return tiles.map(tile => {
    const bridge = tile.tileId === 't0_4';
    if ((!bridge && tile.tileId !== 't0_0') || !tile.ground) return tile;
    const field = tile.ground, heights = field.heights.slice(), water = field.water?.slice();
    for (let j = 0; j < field.nz; j++) for (let i = 0; i < field.nx; i++) {
      const x = field.x0 + i * field.cellSizeM, z = field.z0 + j * field.cellSizeM, k = j * field.nx + i;
      heights[k] = streetTerrainGrade(x, z, heights[k]);
      // (the Fourth Street Bridge's abutments: dry samples only, the creek stays open: fourth-street.mjs)
      if (bridge && !field.water?.[k]) heights[k] = fourthApproachGrade(x, z, heights[k]);
      if (water && x >= 245 && x <= 265 && z >= 385 && z <= 425) water[k] = 0;
    }
    let buildings = tile.buildings;
    if (bridge) {
      replacedSources.push(...buildings.filter(b => keeperSources.has(b.id)));
      buildings = [...buildings.filter(b => !keeperSources.has(b.id)), odoulDeck, ...keeperHouses.flatMap(keeperSolids), ...fourthSolids];
    }
    return { ...tile, buildings, ground: { ...field, heights, water } };
  });
}

export function correctStreetBoundary(boundary) {
  if (!boundary) return boundary;
  const shore = boundary.shore.filter(line => !(line.closed && line.points.length === 7 && line.points.every(([x, z]) => x >= 245 && x <= 265 && z >= 385 && z <= 425)));
  return shore.length === boundary.shore.length ? boundary : { ...boundary, shore };
}

export function crossingStart(roads, id) {
  const bridge = id === 'third-street-north' || id === 'third-street-south';
  if (!bridge && id !== 'rincon-road-north' && id !== 'rincon-road-south') return null;
  const north = id.endsWith('north');
  const ids = bridge ? [...ODOUL_EDGES, 'c184002'] : [north ? 'c12551202' : 'c12551102'];
  const records = ids.map(id => roads.edges.find(e => e.id === id));
  if (records.some(e => !e)) return null;
  if (bridge && north) records.reverse();
  const edges = records.map(e => ({ ...e, width: e.widthM, points: bridge && north ? e.points.toReversed() : e.points }));
  const name = bridge ? "Third Street · Lefty O’Doul Bridge" : 'The Embarcadero · Rincon Park';
  const route = makeRoute({ edges, districts: [{s:0,name:bridge ? "Lefty O’Doul Bridge" : 'Rincon Park'}] });
  const s = bridge ? (north ? 91 : 55) : (north ? 55 : 24);
  return { route, s, name };
}
