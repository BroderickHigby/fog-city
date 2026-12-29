import { makeCar } from '../../src/sim/car.ts';
import { streetVehicles } from '../street-vehicles.mjs';
import { parkedPick } from '../sports-cars.mjs';

// Row centers traced in the USDA NAIP orthophoto. The gaps leave the two
// passenger shelters and their approaches clear. Occupancy is illustrative.
const rows = [
  [[-130.56,-272.88],[-22.44,-352.25]],
  [[-130.88,-257.25],[-90.88,-285.69]],
  [[-30.88,-331.31],[-9.94,-346.31]],
  [[-148.38,-272.56],[-112.44,-298.50]],
  [[-63.69,-338.50],[-18.69,-371.31]],
];
const paint = [.71,.69,.63];

function forEachBay(visit) {
  rows.forEach(([[ax,az],[bx,bz]],row) => {
    const dx = bx-ax, dz = bz-az;
    const bays = Math.floor(Math.hypot(dx,dz)/2.75);
    const heading = Math.atan2(dx,-dz);
    for (let i=0; i<bays; i++) {
      const t = (i+.5)/bays;
      visit({x:ax+t*dx,z:az+t*dz,heading,row,i,stepX:dx/bays,stepZ:dz/bays,bays});
    }
  });
}

export function addLandingStripes(builder,y) {
  forEachBay(({x,z,heading,i,stepX,stepZ,bays}) => {
    // Flat paint is visible from above, with no vertical geometry per stripe.
    const stripe=(cx,cz) => {
      const rightX=Math.cos(heading)*2.4, rightZ=Math.sin(heading)*2.4;
      const sx=Math.sin(heading)*.075, sz=-Math.cos(heading)*.075;
      builder.quad([cx-rightX-sx,y,cz-rightZ-sz],[cx+rightX-sx,y,cz+rightZ-sz],
        [cx+rightX+sx,y,cz+rightZ+sz],[cx-rightX+sx,y,cz-rightZ+sz],paint);
    };
    stripe(x-stepX/2,z-stepZ/2);
    if (i===bays-1) stripe(x+stepX/2,z+stepZ/2);
  });
}

export function landingParkedCars(deckHeight) {
  const cars=[];
  const rideSurface=(base,x,z) => {
    const height=deckHeight(x,z);
    return height!==null && height>base.h ? {h:height,slopeF:0,slopeR:0} : base;
  };
  forEachBay(({x,z,heading,row,i}) => {
    const seed = Math.imul((row+1)*64+i,2654435761) >>> 0;
    if (seed%7 > 3) return;
    const y=deckHeight(x,z);
    if (y===null) return;
    const model=parkedPick(streetVehicles,seed>>>13,seed>>>7);
    const orientation=heading+(seed%3 ? 1 : -1)*Math.PI/2;
    const state=makeCar(x,z,orientation,y);
    cars.push({id:'pier3-parked:'+row+':'+i,model,mass:model.mass,seed,state,home:state,
      drawRange:330,rideSurface,awake:false});
  });
  return cars;
}
