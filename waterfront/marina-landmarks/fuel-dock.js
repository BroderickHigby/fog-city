// Gashouse Cove fuel dock beside Building A. The float uses the city survey. The hinge and
// gangway centreline follow the shore/dock junction on the project's georeferenced NAIP image.
import { SURVEY } from './survey.mjs';
import { offset, rgb } from './geometry.js';

export const FUEL_FLOAT = SURVEY.areas.find(area => area.id === 'rpd:8153').polygons[0][0];
export const FLOAT_LANDING = [-3405.05,-1177.92];
export const SHORE_HINGE = [-3406.15,-1156.3];
const office = [-3407.1,-1185.3];
const heading = Math.atan2(-.268, 1);
const concrete=rgb(0xa6a49b), timber=rgb(0x83735f), aluminium=rgb(0xbfc5c6);
const rubber=rgb(0x393a36), siding=rgb(0xc6c8bf), trim=rgb(0xf1ede4), glass=rgb(0x4b646b);
const red=rgb(0x9e3931), roof=rgb(0xa2a79f);

export function buildFuelDock(kit, detail, ground, waterY) {
  const top=waterY+.72;
  kit.matte.prism(FUEL_FLOAT,waterY-.38,top,concrete,{top:rgb(0xb4b1a6)});
  const [ax,az]=SHORE_HINGE, [bx,bz]=FLOAT_LANDING;
  const length=Math.hypot(bx-ax,bz-az), sideX=-(bz-az)/length, sideZ=(bx-ax)/length;
  const shoreTop=ground(ax,az)+.08, dockTop=top+.035;
  const point=(t,side,lift=0)=>[ax+t*(bx-ax)+side*sideX,shoreTop+(dockTop-shoreTop)*t+lift,az+t*(bz-az)+side*sideZ];
  const halfWidth=.84;
  kit.matte.quadFacing(point(0,-halfWidth),point(0,halfWidth),point(1,halfWidth),point(1,-halfWidth),timber,[0,1,0]);
  for(const side of [-halfWidth,halfWidth]){
    kit.metal.beam(...point(0,side,-.12),...point(1,side,-.12),.16,.27,aluminium);
    kit.metal.rod(point(0,side,1.1),point(1,side,1.1),.047,aluminium,6);
    kit.metal.rod(point(0,side,.59),point(1,side,.59),.028,aluminium,5);
    const bays=Math.ceil(length/2.6);
    for(let i=0;i<=bays;i++){
      kit.metal.rod(point(i/bays,side,0),point(i/bays,side,1.08),.046,aluminium,5);
      if(i<bays)kit.metal.rod(point(i/bays,side,i%2?1.08:.06),point((i+1)/bays,side,i%2?.06:1.08),.035,aluminium,5);
    }
  }
  // Transverse wearing strips show the traffic direction on the sloping bridge deck.
  for(let i=1;i<length/.45;i++){
    const t=i*.45/length;
    detail.matte.beam(...point(t,-halfWidth+.09,.012),...point(t,halfWidth-.09,.012),.044,.025,aluminium);
  }
  const P=(along,across,height)=>{const [x,z]=offset(...office,heading,along,across);return [x,top+height,z];};
  kit.matte.box(office[0],top,office[1],8.5,5.25,2.65,heading,siding);
  for(const side of [-1,1]){
    kit.metal.quadFacing(P(-4.54,side*2.85,2.67),P(4.54,side*2.85,2.67),P(4.54,0,3.66),P(-4.54,0,3.66),roof,[0,1,0]);
    const outward=[side*Math.cos(heading),0,side*Math.sin(heading)];
    for(const along of [-2.55,0,2.55]){
      const window=(pad,height,col)=>detail.glass.quadFacing(P(along-1+pad,side*(2.634+pad*.08),.94+pad),P(along+1-pad,side*(2.634+pad*.08),.94+pad),P(along+1-pad,side*(2.634+pad*.08),height-pad),P(along-1+pad,side*(2.634+pad*.08),height-pad),col,outward);
      window(0,2.18,trim);window(.12,2.18,glass);
    }
  }
  for(const end of [-1,1])kit.matte.triFacing(P(end*4.25,-2.63,2.65),P(end*4.25,2.63,2.65),P(end*4.25,0,3.64),siding,[end*Math.sin(heading),0,-end*Math.cos(heading)]);
  const front=(x0,x1,y0,y1,col,proud=.02)=>detail.matte.quadFacing(
    P(-4.25-proud,x0,y0),P(-4.25-proud,x1,y0),P(-4.25-proud,x1,y1),P(-4.25-proud,x0,y1),
    col,[-Math.sin(heading),0,Math.cos(heading)]);
  // Entrance facing the boarding ramp. Wider reveals also read from the parking apron.
  front(-1.83,-.49,.04,2.28,trim);
  front(-1.75,-.57,.07,2.20,rgb(0x677c7a),.032);
  front(-1.61,-.71,1.08,1.99,glass,.046);
  front(.31,1.87,.91,2.18,trim);
  front(.40,1.78,1.01,2.09,glass,.032);
  front(1.06,1.11,1.01,2.09,trim,.048);
  for(let i=1;i<18;i++){
    const left=-2.6, right=2.6, y=.14*i;
    if(y<.90 || y>2.29) front(left,right,y,y+.014,rgb(0x9da69e),.008);
    else {front(left,-1.85,y,y+.014,rgb(0x9da69e),.008);front(-.47,.29,y,y+.014,rgb(0x9da69e),.008);front(1.89,right,y,y+.014,rgb(0x9da69e),.008);}
  }
  for(const [along,side] of [[7,1],[13,-1],[19,1]]){
    const [x,,z]=P(along,side*1.6,0);
    kit.matte.box(x,top,z,1.07,.57,1.35,heading,trim);
    detail.matte.box(x,top+.42,z,1.09,.6,.23,heading,red);
    const hose=[[0,.12,1.13],[.54,.15,.89],[.56,.15,.27],[.33,.15,.19],[.22,.15,.49]].map(([a,x,h])=>P(along+a,side*1.6+x,h));
    for(let i=1;i<hose.length;i++)detail.matte.rod(hose[i-1],hose[i],.035,rubber,5);
  }
  for(let i=0;i<FUEL_FLOAT.length;i++){
    const p=FUEL_FLOAT[i],next=FUEL_FLOAT[(i+1)%FUEL_FLOAT.length],l=Math.hypot(next[0]-p[0],next[1]-p[1]);
    if(l<5)continue;
    const spacing=Math.ceil(l/6.5);
    for(let j=0;j<spacing;j++){
      const t=(j+.48)/spacing, x=p[0]+(next[0]-p[0])*t, z=p[1]+(next[1]-p[1])*t;
      detail.matte.rod([x,waterY+.01,z],[x,top-.12,z],.23,rubber,7);
    }
  }
  return {gangwayLength:length,shoreTop,dockTop,footprint:FUEL_FLOAT,shore:SHORE_HINGE,float:FLOAT_LANDING};
}
