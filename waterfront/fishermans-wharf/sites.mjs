import {seawalkHeight} from '../pier45/little-embarcadero-site.mjs';
import {trimClubQuayside} from '../hyde-pier/clubs-shore.mjs';
import hydeFloats from '../hyde-pier/floats.json' with {type:'json'};
import {hydeRampHeight} from '../hyde-pier/pier-site.mjs';
// Port deck outlines and natural=coastline, OpenStreetMap contributors (ODbL).
import oldWharves from './decks.json' with {type:'json'};
import {pointInPolygon} from '../../src/sim/world.ts';
import pier39 from '../pier39/decks.json' with {type:'json'};
import pier35 from './pier35.json' with {type:'json'};
import {boardingHeight, westFerryFloat} from '../pier41/boarding.mjs';
export const decks = [...oldWharves.map(trimClubQuayside),...pier39,pier35,westFerryFloat,...hydeFloats];
const indexed=decks.map(deck=>{
  const xs=deck.ring.map(p=>p[0]),zs=deck.ring.map(p=>p[1]);
  return {...deck,bounds:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]};
});
const west=Math.min(...indexed.map(d=>d.bounds[0])), north=Math.min(...indexed.map(d=>d.bounds[1]));
const east=Math.max(...indexed.map(d=>d.bounds[2])), south=Math.max(...indexed.map(d=>d.bounds[3]));
// Restrict exact ring and hole checks to the decks touching this 50 m grid cell.
const bins = new Map();
const stride = 64;
const cell = x => Math.floor(x / 50);
const key = (i,j) => i + j * stride;
for(const deck of indexed){
  const [left,top,right,bottom]=deck.bounds;
  for(let i=cell(left);i<=cell(right);i++)for(let j=cell(top);j<=cell(bottom);j++){
    const k=key(i,j);
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(deck);
  }
}
export function wharfHeight(x,z) {
  if(x < west || x > east || z < north || z > south)return null;
  const boarding = boardingHeight(x,z) ?? hydeRampHeight(x,z) ?? seawalkHeight(x,z);
  if(boarding !== null)return boarding;
  const nearby = bins.get(key(cell(x),cell(z)));
  if(!nearby)return null;
  let surface = null;
  for(const deck of nearby){
    if(surface !== null && surface >= deck.top)continue;
    const [left,top,right,bottom]=deck.bounds;
    if(x>=left&&x<=right&&z>=top&&z<=bottom&&pointInPolygon(x,z,deck.ring)&&!deck.holes.some(h=>pointInPolygon(x,z,h)))surface=deck.top;
  }
  return surface;
}
export function dryWharfDecks(tiles){
  return tiles.map(tile=>{
    const g=tile.ground;
    if(!g || g.x0 > east || g.x0+(g.nx-1)*g.cellSizeM < west || g.z0 > south || g.z0+(g.nz-1)*g.cellSizeM < north || !g.water)return tile; // (water last: level streets work it out when it is first read)
    let water=g.water;
    for(let j=0;j<g.nz;j++)for(let i=0;i<g.nx;i++){
      const k=j*g.nx+i;
      if(water[k] && wharfHeight(g.x0+i*g.cellSizeM,g.z0+j*g.cellSizeM)!=null){
        if(water===g.water)water=water.slice();
        water[k]=0;
      }
    }
    return water===g.water?tile:{...tile,ground:{...g,water}};
  });
}
