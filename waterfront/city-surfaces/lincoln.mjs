import samples from './lincoln-deltas.json' with {type:'json'};
import {heightOnField} from '../../src/sim/world.ts';

// Both owners of a tile border need its correction, including the finer grid
// already used for Marine Drive below the bluff.
const fields = new Map();
function owners(value) {
  const tile = Math.floor(value/500);
  return value % 500 === 0 ? [tile-1,tile] : [tile];
}
for (const [x,z,cm] of samples) {
  for (const tx of owners(x)) for (const tz of owners(z)) {
    const id = 't'+tx+'_'+tz;
    if (!fields.has(id)) fields.set(id, {
      x0:tx*500,z0:tz*500,nx:51,nz:51,cellSizeM:10,heights:new Float32Array(51*51)
    });
    const field = fields.get(id);
    field.heights[(z-field.z0)/10*51 + (x-field.x0)/10] = cm/100;
  }
}

export function lincolnRoadGrade(x,z,height) {
  const field = fields.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500));
  return field ? height+heightOnField(field,x,z) : height;
}

export function gradeLincolnTile(tile) {
  const delta = fields.get(tile.tileId), ground = tile.ground;
  if (!delta || !ground) return tile;
  const heights = ground.heights.slice();
  for (let row=0;row<ground.nz;row++) for (let col=0;col<ground.nx;col++) {
    heights[row*ground.nx+col] += heightOnField(delta,ground.x0+col*ground.cellSizeM,ground.z0+row*ground.cellSizeM);
  }
  return {...tile,ground:{...ground,heights}};
}
