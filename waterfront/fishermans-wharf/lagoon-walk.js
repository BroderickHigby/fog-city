import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

// The public Jefferson Street overlook between Jones and Taylor, and the east edge
// of the Al Scoma Way approach to Pier 47. Traced against the NAIP tile and the
// shipped dry-land mask. End the runs at the building returns and dock landings.
export const lagoonRails = [
  [[-2083.0,-1403.1],[-2045.0,-1409.1],[-2009.0,-1414.8]],
  [[-2125.6,-1460.4],[-2131.2,-1488.0]],
];
const LANE = .42;
const TURN = Math.PI * LANE;
const routes = [
  { line: [[-2081,-1399.8],[-2046,-1405.2],[-2011,-1410.9]], count: 7 },
  { line: [[-2127.1,-1460.4],[-2132.6,-1487.6]], count: 3 },
];

function linePath(points) {
  const segments = [];
  let length = 0;
  for (let i=1; i<points.length; i++) {
    const [x,z]=points[i-1], [bx,bz]=points[i];
    const dx=bx-x, dz=bz-z, span=Math.hypot(dx,dz);
    segments.push({ x,z,dx:dx/span,dz:dz/span, start:length, end:length+span });
    length+=span;
  }
  function at(distance,offset=0) {
    const s=segments.find(item=>distance<=item.end)??segments.at(-1);
    return { x:s.x+s.dx*(distance-s.start)-s.dz*offset, z:s.z+s.dz*(distance-s.start)+s.dx*offset,
      heading:Math.atan2(s.dx,-s.dz) };
  }
  return {length,at};
}

export function addLagoonWalk(scene,height) {
  const rail=new Builder(),railColor=rgb('#44585a'),cap=rgb('#71827f'),concrete=rgb('#938b78');
  const envelope=[], people=[];
  for(const row of lagoonRails) {
    const path=linePath(row), bays=Math.ceil(path.length/1.82);
    let previous;
    for(let i=0;i<=bays;i++) {
      const p=path.at(path.length*i/bays), y=height(p.x,p.z);
      const top=[p.x,y+1.10,p.z];
      rail.box(p.x,y-.025,p.z,.19,.19,.075,p.heading,concrete);
      rail.rod([p.x,y+.02,p.z],top,.045,railColor,8);
      if(previous) {
        for(const [rise,radius,color] of [[1.10,.042,cap],[.77,.023,railColor],[.46,.023,railColor],[.19,.023,railColor]]) {
          rail.rod([previous.x,previous.y+rise,previous.z],[p.x,y+rise,p.z],radius,color,7);
        }
      }
      previous={...p,y};
    }
    // Overlapping collision circles form one continuous barrier for a pedestrian
    // and for the same swept taxi body used for street fixtures.
    const pieces=Math.ceil(path.length/.40);
    for(let i=0;i<=pieces;i++){const p=path.at(path.length*i/pieces);envelope.push({x:p.x,z:p.z,r:.21});}
  }
  const metal=new T.MeshStandardMaterial({vertexColors:true,roughness:.66,metalness:.31});
  const mesh=new T.Mesh(rail.geometry(),metal);
  mesh.name='Fisherman’s Wharf · Inner Lagoon public guardrails';mesh.receiveShadow=true;mesh.castShadow=true;
  scene.add(mesh);

  for(const row of routes) {
    const path=linePath(row.line);
    for(let i=0;i<row.count;i++){
      const forward=i%2===0, station=(i+.5)*path.length/row.count;
      people.push({id:760100+people.length,path,travel:forward ? station : 2*path.length+TURN-station,
        cruise:.86+(i%3)*.15,v:0,type:'walker',tote:i%4===1,knockable:true});
    }
  }
  function place(p) {
    const length=p.path.length,lap=2*(length+TURN),travel=p.travel%lap;
    let station,offset,yaw;
    if(travel<=length){
      station=travel;offset=-LANE;yaw=0;
    }else if(travel<length+TURN){
      yaw=(travel-length)/LANE;station=length+LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);
    }else if(travel<=2*length+TURN){
      station=2*length+TURN-travel;offset=LANE;yaw=Math.PI;
    }else{
      yaw=Math.PI+(travel-2*length-TURN)/LANE;station=LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);
    }
    const at=p.path.at(station,offset);
    p.x=at.x;p.z=at.z;p.y=height(at.x,at.z);p.heading=at.heading+yaw;
  }
  for(const p of people)place(p);
  const inArea=({x,z})=>x>=-2152&&x<=-1984&&z>=-1515&&z<=-1377;
  function nearby(point) {
    if(!inArea(point))return [];
    const close=p=>Math.abs(p.x-point.x)<6 && Math.abs(p.z-point.z)<6;
    return envelope.filter(close).concat(people.filter(close).map(p=>({x:p.x,z:p.z,r:.32,person:true})));
  }
  function tick(view,car,player,dt) {
    if(Math.abs(view.x+2070)>260 || Math.abs(view.z+1440)>260)return [];
    for(const p of people){
      if(p.fall)continue; // (stepping aside, or knocked over: promenade/tumble.mjs brings them back)
      const fx=Math.sin(p.heading),fz=-Math.cos(p.heading);
      const ahead=(other,radius)=>{
        if(!other || other===p) return false;
        const dx=other.x-p.x,dz=other.z-p.z;
        const along=dx*fx+dz*fz;
        return along>=-.15 && along<radius+.65 && Math.abs(dx*fz-dz*fx)<radius;
      };
      const blocked=ahead(car,1.55)||ahead(player,.57)||people.some(other=>ahead(other,.53));
      p.v=blocked ? 0 : p.cruise;
      p.travel+=p.v*dt;
      place(p);
    }
    return people;
  }
  return {mesh,people,tick,nearby};
}
