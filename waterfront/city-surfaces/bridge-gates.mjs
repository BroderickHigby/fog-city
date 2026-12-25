// Game boundaries at the SF ends of the two scenic bridge routes. Locate the stop
// past the shared intersection, leaving all through lanes and the lower shore roads open.
import {makePath,pathPoint} from '../../src/sim/roads.ts';

const bridgeMouths = [
  ['Golden Gate',['c19196000','c19241000'],['c19184000','c19227000']],
  ['Bay Bridge',['c19359000','c19360000','c19361000','c19362000','c19363000'],['c19355000','c19357000','c19358000','c19374000','c19375002']],
];
function clearOfStreet(points, streets) {
  return streets.every(edge=>edge.points.slice(1).every(([bx,bz],i)=>{
    const [ax,az]=edge.points[i], dx=bx-ax,dz=bz-az;
    return points.every(([x,z])=>{
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
      return Math.hypot(x-ax-t*dx,z-az-t*dz)>edge.widthM/2+1.5;
    });
  }));
}
const SURFACE=new Set(['arterial','collector','residential','alley']);
// Does the box of one of the line's segments touch the square of `reach` metres around (x0, z0)?
// (asked for every street of the city at each of the 15 gates, before the first picture)
function passesNear(points,x0,z0,reach){
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(Math.min(b[0],a[0])<x0+reach && Math.max(b[0],a[0])>x0-reach && Math.min(b[1],a[1])<z0+reach && Math.max(b[1],a[1])>z0-reach)return true;
  }
  return false;
}
export function bridgeGates(roads,height) {
  const gates=[];
  function add(bridge,id,reverse,start) {
    const e=roads.edges.find(edge=>edge.id===id);
    if (!e) return;
    const line=reverse?e.points.slice().reverse():e.points;
    const path=makePath(line.map(p=>p[0]),line.map(p=>p[1]));
    const [x0,z0]=line[0];
    const nearby=roads.edges.filter(street=>SURFACE.has(street.kind) && passesNear(street.points,x0,z0,120));
    for(let s=start;s<Math.min(path.len-3,start+80);s+=2){
      const p=pathPoint(path,s), before=pathPoint(path,s-1),after=pathPoint(path,s+1);
      const dx=after.x-before.x,dz=after.z-before.z,len=Math.hypot(dx,dz);
      if(!len)continue;
      const rx=dz/len,rz=-dx/len, half=e.widthM/2+.65;
      const at=(u,v)=>[p.x+rx*u+dx/len*v,p.z+rz*u+dz/len*v];
      const ends=[at(-half,0),at(half,0)];
      if(!clearOfStreet([ends[0],at(-half/2,0),at(0,0),at(half/2,0),ends[1]],nearby))continue;
      const ground=u=>height(...at(u,0))+.19;
      const footprint=[at(-half,-.36),at(half,-.36),at(half,.36),at(-half,.36)];
      const low=Math.min(ground(-half),ground(0),ground(half));
      const high=Math.max(ground(-half),ground(0),ground(half));
      const collider={id:'game-gate-'+id,footprint,baseY:low-.22,underY:low-.22,topY:high+.94};
      gates.push({id,bridge,half,x:p.x,z:p.z,rx,rz,at,ground,collider});
      break;
    }
  }
  for(const [bridge,enter,exit] of bridgeMouths){
    enter.forEach(id=>add(bridge,id,false,14));
    exit.forEach(id=>add(bridge,id,true,14));
  }
  // Players can also arrive along the main highway. The toll approach is south
  // of Marine Drive; the Bay approach here is inland, before the raised decks.
  add('Golden Gate','c19205000',false,52);
  add('Golden Gate','c19256000',true,52);
  add('Bay Bridge','c19369000',false,18);
  return gates;
}
export const addGateColliders=(tiles,gates)=>addColliders(tiles,gates.map(gate=>gate.collider));
/** The tiles with these solids too, each in the tile that holds its first corner. */
export function addColliders(tiles,colliders) {
  const additions=new Map();
  for(const collider of colliders){
    const [x,z]=collider.footprint[0], id='t'+Math.floor(x/500)+'_'+Math.floor(z/500);
    if(!additions.has(id)) additions.set(id,[]);
    additions.get(id).push(collider);
  }
  return tiles.map(tile=>additions.has(tile.tileId)?{...tile,buildings:[...tile.buildings,...additions.get(tile.tileId)]}:tile);
}
