// Aquatic Park's promenade, steps, bleachers and sand under the tyres, as the web game's
// waterfront/aquatic-park/site.mjs shoreContact gives them (main.js tireHeight asks it after the decks).
//
// The game's answer, word for word (the drift guard pins the lines), with one difference in how it is
// found: site.mjs's shoreSurface asks stands-site.mjs standSurface, which tries the bleachers' 190 cells
// one by one wherever a point is within the stands' bounds, Beach Street's lanes by the cove among them;
// without a JIT, as on the headset, that is some 70 microseconds a point, and the drive asks some forty
// points a tick there. Here the same cells (stands-site.mjs exports them: each bank's treads, then the
// service drive, the covered skylights and the gardens, in the order standSurface tries them) are
// indexed in a 2 m grid once, and a point tries only the cells whose bounds hold its grid square, in
// the same order: the same first cell answers, so the answer is the game's to the bit
// (visionos/tests/shore.spec-node.mjs holds it to site.mjs's own every quarter metre round the cove).
import { municipalSurface } from '../../waterfront/aquatic-park/municipal-site.mjs';
import { seatingBanks, standTreads, serviceDrive, courtFloor, coveredSkylights, standGardens } from '../../waterfront/aquatic-park/stands-site.mjs';
import { clubSandSurface } from '../../waterfront/hyde-pier/clubs-shore.mjs';
import { STEPS, WEST_SAND_START, WALK_SLOPE_M, shoreAt, stairY, lowerWalkY, beachY } from '../../waterfront/aquatic-park/site.mjs';

// (stands-site.mjs: `cells` in its order: the treads bank by bank, `cells.push({ring:serviceDrive,y:courtFloor});
// cells.push(...coveredSkylights); cells.push(...standGardens.map(({ring,y})=>({ring,y,kind:'meadow'})));`)
const cells = [...seatingBanks.flatMap((bank) => standTreads.get(bank)), { ring: serviceDrive, y: courtFloor }, ...coveredSkylights,
  ...standGardens.map(({ ring, y }) => ({ ring, y, kind: 'meadow' }))].map((cell) => {
  const xs = cell.ring.map((p) => p[0]), zs = cell.ring.map((p) => p[1]);
  return { ring: cell.ring, y: cell.y, kind: cell.kind ?? 'pavement', bounds: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
});
export const STAND_CELLS = cells.length;
const minX = Math.min(...cells.map((c) => c.bounds[0])), minZ = Math.min(...cells.map((c) => c.bounds[1]));
const maxX = Math.max(...cells.map((c) => c.bounds[2])), maxZ = Math.max(...cells.map((c) => c.bounds[3]));
const GRID_M = 2, cols = Math.floor((maxX - minX) / GRID_M) + 1, rows = Math.floor((maxZ - minZ) / GRID_M) + 1;
const grid = Array.from({ length: cols * rows }, () => []);
cells.forEach((cell, k) => {
  const [x0, z0, x1, z1] = cell.bounds;
  for (let i = Math.floor((x0 - minX) / GRID_M); i <= Math.floor((x1 - minX) / GRID_M); i++)
    for (let j = Math.floor((z0 - minZ) / GRID_M); j <= Math.floor((z1 - minZ) / GRID_M); j++) grid[j * cols + i].push(k);
});

/** stands-site.mjs inside, word for word. */
function inside(x,z,ring){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
}

/** stands-site.mjs standSurface: the first cell holding (x, z), its height and kind; the cells tried through the grid. */
export function standSurface(x,z){
  if(x<minX||x>maxX||z<minZ||z>maxZ)return null;
  for(const k of grid[Math.floor((z-minZ)/GRID_M)*cols+Math.floor((x-minX)/GRID_M)]){
    const {ring,y,kind,bounds:[x0,z0,x1,z1]}=cells[k];
    if(x>=x0&&x<=x1&&z>=z0&&z<=z1&&inside(x,z,ring))return {y,kind};
  }
  return null;
}

/** site.mjs shoreSurface, word for word (the bleachers' cells found as above). */
export function shoreSurface(x, z) {
  const apron = municipalSurface(x,z);
  if (apron) return apron;
  const seating = standSurface(x,z);
  if (seating) return seating;
  const s = shoreAt(x);
  if (!s) return clubSandSurface(x,z);
  const d = z - s.z, stair = STEPS.run * STEPS.count;
  if (d >= 0 && d <= s.walk) return { y: s.y, kind: 'pavement' };
  if (d >= -stair && d < 0) return { y: stairY(x, s, d), kind: 'pavement' };
  if (s.lower > 0 && d < -stair && d >= -stair - s.lower) return { y: lowerWalkY(s), kind: 'pavement' };
  if (x >= WEST_SAND_START && d < -stair && d >= -stair - s.sand) return { y: beachY(s, d), kind: 'sand' };
  return null;
}

/** site.mjs shoreContact, word for word: the tyres' height over the ground `g` less `lift` on the promenade and its sloped inland edge ({ h, ramp }), or null. */
export function shoreContact(x, z, g, lift = 0) {
  const shore = shoreSurface(x, z);
  if (shore) return { h: shore.y - g - lift, ramp: false };
  const s = shoreAt(x);
  if (!s) return null;
  const d = z - s.z;
  if (d <= s.walk || d > s.walk + WALK_SLOPE_M) return null;
  return { h: (1 - (d - s.walk) / WALK_SLOPE_M) * (s.y - g - lift), ramp: true };
}
