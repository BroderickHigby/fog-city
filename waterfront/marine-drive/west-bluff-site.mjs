// Torpedo Wharf, the Warming Hut and the Marine Drive seawall. All vertices are
// traced in game metres on San Francisco's 2025 orthophoto (p2025_rgb8cm).
import { housesIn } from '../../src/sim/pack.ts';

export const HUT_ID = '201006.0015162';
const hutSources = new Set([HUT_ID]);
export const hutRing = [[-6772.6,-1432.27],[-6796.24,-1422.59],[-6792.28,-1412.94],[-6768.64,-1422.61]];

// The first and last points are the open landward end of the pier neck.
// The rounded corners belong to the offshore fishing platform.
export const wharf = [
  [-6779.2,-1447.5],[-6725.7,-1547.4],[-6724.2,-1549.1],[-6722.1,-1549.85],[-6719.7,-1549.1],
  [-6670.2,-1522.1],[-6668.5,-1520.4],[-6667.65,-1518.4],[-6668.1,-1515.6],[-6671.4,-1509.25],
  [-6673.2,-1506.85],[-6675.5,-1506.15],[-6678.2,-1506.8],[-6725.0,-1532.25],[-6773.3,-1444.3],
];
export const eastShore=[[-6713.9,-1390.0],[-6741.2,-1416.0],[-6761.15,-1433.9],wharf.at(-1)];
export const storeShore=[wharf[0],[-6797,-1454.2],[-6821,-1462.7],[-6849.5,-1471.5]];
export const driveShore=[storeShore.at(-1),[-6863.6,-1475.1],[-6892,-1480.3],[-6914.2,-1488.8],[-6968.4,-1499.9],[-6988.5,-1503.7],[-7021,-1505.8],[-7078,-1505.2],[-7146.8,-1514.6],[-7154.9,-1523.0],[-7198.2,-1534.7],[-7242.9,-1552.4],[-7249.6,-1556.2],[-7259.6,-1580.3],[-7268.4,-1602.4],[-7274.9,-1631.3],[-7276.4,-1643.7],[-7292.8,-1693.6],[-7297.3,-1700.7],[-7294.5,-1703],[-7293.5,-1707.4],[-7296.4,-1712.8],[-7301.6,-1712.8],[-7305.5,-1709.7],[-7333.8,-1719.5],[-7360.2,-1723.0],[-7390.6,-1721.7],[-7405.6,-1717.1],[-7404.0,-1700.2],[-7399.2,-1685.7]];

export function insideWharf(x,z) {
  if(x< -6781||x> -6666||z< -1551||z> -1442)return false;
  let inside=false;
  for(let i=0,j=wharf.length-1;i<wharf.length;j=i++){
    const [a,b]=wharf[i], [c,d]=wharf[j];
    if((b>z)!==(d>z) && x<(c-a)*(z-b)/(d-b)+a)inside=!inside;
  }
  return inside;
}

// Remove the obsolete detached DEM island within the fishing deck. Replace the
// old shore segment through the neck with the continuous, open-mouth deck outline.
export function westBluffBoundary(boundary) {
  if(!boundary)return boundary;
  return {...boundary,shore:boundary.shore.flatMap(line=>{
    if(line.closed&&line.points.every(([x,z])=>x>=-6726&&x<=-6660&&z>=-1547&&z<=-1498))return [];
    const first=line.points.findIndex(([x,z])=>x===-6740&&z===-1435);
    const last=line.points.findIndex(([x,z])=>x===-6810&&z===-1475);
    if(first<0||last<=first)return [line];
    return [{...line,points:[...line.points.slice(0,first+1),eastShore[2],...[...wharf].reverse(),storeShore[1],...line.points.slice(last)]}];
  })};
}

const [eastBay,westBay,,eastInland]=hutRing;
export const hutLength=Math.hypot(westBay[0]-eastBay[0],westBay[1]-eastBay[1]);
export const hutWidth=Math.hypot(eastInland[0]-eastBay[0],eastInland[1]-eastBay[1]);
export const hutU=[(westBay[0]-eastBay[0])/hutLength,(westBay[1]-eastBay[1])/hutLength];
export const hutV=[(eastInland[0]-eastBay[0])/hutWidth,(eastInland[1]-eastBay[1])/hutWidth];
export function hutPoint(u,v){
  return [eastBay[0]+u*hutU[0]+(v+hutWidth/2)*hutV[0],eastBay[1]+u*hutU[1]+(v+hutWidth/2)*hutV[1]];
}
export function hutLocal(x,z){
  const [cx,cz]=hutPoint(0,0),a=x-cx,b=z-cz;
  return [a*hutU[0]+b*hutU[1],a*hutV[0]+b*hutV[1]];
}
export const shopCounters=[[3.55,7.25,1.62,2.61],[3.8,8,-4.94,-4.23],[9.9,10.65,-3.86,3.63]];
export const hinge={u:.62,v:.67,width:1.34};
export function shopLeaf(angle,t){
  return hutPoint(hinge.u+hinge.width*t*Math.sin(angle),hinge.v-hinge.width*t*Math.cos(angle));
}

export function replaceHutTile(tile,sources){
  const [previous]=housesIn(tile,hutSources);
  if(!previous)return tile;
  sources.push(previous);
  const half=hutWidth/2,box=(name,u0,u1,v0,v1,topY=previous.topY)=>({
    id:HUT_ID+':'+name,footprint:[[u0,v0],[u1,v0],[u1,v1],[u0,v1]].map(([u,v])=>hutPoint(u,v)),
    baseY:previous.baseY,topY,
  });
  const shell=[box('bay-side',0,hutLength,-half,-half+.22),box('inland-side',0,hutLength,half-.22,half),
    box('back',hutLength-.20,hutLength,-half,half),box('front-bay',0,.20,-half,-1.58),box('front-inland',0,.20,1.58,half),
    box('reveal-bay',0,.70,-1.60,-1.48),box('reveal-inland',0,.70,1.48,1.60),
    box('fixed-bay-glass',.60,.73,-1.55,-hinge.v),box('fixed-inland-glass',.60,.73,hinge.v,1.55),
    ...shopCounters.map(([a,b,c,d],i)=>box('fixture-'+i,a,b,c,d,previous.baseY+1.22))];
  return {...tile,buildings:[...tile.buildings.filter(b=>b!==previous),...shell]};
}
