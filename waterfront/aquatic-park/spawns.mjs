import { makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';

const STARTS = {
  'van-ness-terminal': [-2839.2,-1261.8,-0.677],
  'van-ness-sidewalk': [-2853.1,-1281.3,0.77],
};
export function aquaticParkStart(view, world) {
  if (!Object.hasOwn(STARTS, view)) return null;
  const [x,z,heading] = STARTS[view];
  return makeCar(x,z,heading,meshGroundHeight(world,x,z));
}
