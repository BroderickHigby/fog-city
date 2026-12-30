import {pierCut,pierWater} from '../harbor-grade/scott-pier.mjs';
import {clubShoreGrade} from '../hyde-pier/clubs-shore.mjs';
import { municipalGround } from '../aquatic-park/municipal-site.mjs';
import { aquaticGrade } from '../aquatic-park/site.mjs';
import { buildingAChannel, fuelDockInlet, lowerFortGrade } from './fort-mason/lower-grade.mjs';
import { SLIP_TILE, openSlipTile, slipGrade } from '../embarcadero/pier-fifteen-slip.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export function northWaterfrontGrade(x, z, height) {
  height=slipGrade(x,z,height); // the water between Piers 15 and 17
  if(x<=-4316 && pierCut(x,z))return Math.min(height,-2.2);
  return municipalGround(x,z,clubShoreGrade(x,z,aquaticGrade(x, z, lowerFortGrade(x, z, height))));
}

/** The city and physics use the exact same changes at the heightfield vertices. */
export const gradeNorthWaterfrontTiles = (tiles) => tiles.map(tile => runSteps(northWaterfrontTile(tile)));
/** One tile: the new one, the steps in which it is made (air-perf/steps.mjs), or the tile itself. */
export function northWaterfrontTile(tile) {
  const field = tile.ground;
  if (tile.tileId===SLIP_TILE) return openSlipTile(tile);
  if (field && tile.tileId==='t-9_-3'){
    // Harbor grading owns the adjacent street and promenade contact elevations.
    return {...tile,ground:{...field,surveyedWater:(x,z)=>pierWater(x,z)??field.surveyedWater?.(x,z)??null}};
  }
  if (!field || field.z0 > -1100 || field.z0 + field.cellSizeM * (field.nz - 1) < -1730 ||
      field.x0 > -2392 || field.x0 + field.cellSizeM * (field.nx - 1) < -3424) return tile;
  return gradeSteps(tile);
}
function* gradeSteps(tile) {
  yield; // (each tile is a step of its own)
  return graded(tile);
}
function graded(tile) {
  const field = tile.ground, heights = field.heights.slice();
  let water = field.water;
  for (let j = 0; j < field.nz; j++) for (let i = 0; i < field.nx; i++) {
    const k = j * field.nx + i;
    const x=field.x0+i*field.cellSizeM,z=field.z0+j*field.cellSizeM;
    heights[k] = northWaterfrontGrade(x,z,heights[k]);
    if(water && heights[k]<0 && (Math.max(fuelDockInlet(x,z),buildingAChannel(x,z))>.65 || municipalGround(x,z,0)<-.75) && !water[k]){
      if(water===field.water)water=water.slice();
      water[k]=1;
    }
  }
  return { ...tile, ground: { ...field, heights, water } };
}
