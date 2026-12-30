// DataSF roof records. The dining room flares over the ground floor, and the
// boat-shaped ticket sign stands above the compact box office at its west.
import {housesIn} from '../../src/sim/pack.ts';

export const RESTAURANT='201006.0003475',BOX_OFFICE='201006.0157254';
export const FRANCISCAN_SOURCES=new Set([RESTAURANT,BOX_OFFICE]);
export const local=(u,z)=>[u-1850,z-1510];
export const polygon=ring=>ring.map(([x,z])=>local(x,z));
export const dining=[
 [25.98,-5.85],[.86,-9.54],[-17.2,-8.26],[-20.68,-7.92],[-21.74,-6.38],[-22.68,-3.62],
 [-23.1,-1.26],[-22.78,1.37],[-22.02,3.9],[-21.3,5.89],[-6.13,8.88],[-.45,9.73],
 [15.36,10.15],[15.43,9.04],[23.31,9.58],[23.54,6.26],[23.8,-4.82]
];
export const patio=[[23.54,6.26],[27.51,6.24],[28.54,2.59],[28.01,-3.76],[26.39,-3.84],[26.49,-5.85],[23.8,-4.82]];
export const glassLift=[[-5.34,10.38],[-2.14,10.62],[-1.83,13.08],[-2.06,13.75],[-2.65,14.05],[-4.66,13.98],[-5.23,13.64],[-5.49,12.94]];
export const entryCanopy=[[-6.21,8.85],[-.42,9.65],[-.69,13.67],[-1.05,14.3],[-1.85,14.66],[-4.95,14.64],[-5.92,14.29],[-6.48,13.83]];
export const ticketCabin=[[-43.30,-6.48],[-38.55,-6.48],[-38.78,.65],[-43.41,.49]];
export const ticketLegs=[[-43.25,-7.56],[-38.10,-8.05],[-40.70,-12.31]];
export const ticketCenter=[-40.67,-9.47];
export const restaurantFloor=dining.map(([x,z])=>[
 x<-.5?x*.964:x,
 x<-.5?z*.939:z
]);
export function replaceFranciscanTile(tile){
 const sources=housesIn(tile,FRANCISCAN_SOURCES);
 if(!sources.length)return tile;
 const buildings=tile.buildings.flatMap(b=>{
  const part=(name,ring,topY,underY)=>({...b,id:b.id+':pier43-half:'+name,footprint:polygon(ring),topY,...(underY===undefined?{}:{underY})});
  if(b.id===RESTAURANT)return [
   part('dining-base',restaurantFloor,12.9),part('eastern-dining-deck',patio,10.65),
   part('street-sign',[[-.44,4.6],[15.38,5.08],[15.36,10.15],[-.45,9.73]],13.75),
   part('entry-core',glassLift,12.82),part('entry-overhang',entryCanopy,7.12,5.86),
   part('projected-glazing',dining,12.90,6.21)
  ];
  if(b.id===BOX_OFFICE)return [
   part('box-office',ticketCabin,5.87),
   ...ticketLegs.flatMap(([x,z],i)=>Array.from({length:4},(_,j)=>{
    const t=j/4;
    const legAt=k=>[ticketCenter[0]+(x-ticketCenter[0])*(1-.87*k),ticketCenter[1]+(z-ticketCenter[1])*(1-.87*k)];
    const [a,b]=legAt(t),[e,f]=legAt(t+.25),r=.14;
    const minX=Math.min(a,e)-r,maxX=Math.max(a,e)+r,minZ=Math.min(b,f)-r,maxZ=Math.max(b,f)+r;
    return part('sign-leg-'+i+'-'+j,[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]],1.02+12.15*(t+.25),j?1.02+12.15*t:undefined);
   })),
   part('tripod-ring',Array.from({length:16},(_,i)=>[ticketCenter[0]+3.01*Math.cos(i*Math.PI/8),ticketCenter[1]+3.01*Math.sin(i*Math.PI/8)]),7.38,6.35),
   part('boat-sign',[[-43.03,-9.52],[-38.23,-9.52],[-38.23,-9.35],[-43.03,-9.35]],15.99,13.08)
  ];
  return [b];
 });
 return {...tile,buildings,franciscanSources:sources};
}
