import {pierOutline,pierFloor} from '../harbor-grade/scott-pier.mjs';
import {rgb,triangulate} from './geometry.js';
import {rectFrame,hipRoof,sash,wallRect} from './parts.js';

export function buildScottPier(kit,near){
  const timber=rgb(0x685445), wet=rgb(0x4a4940), edge=rgb(0xb9afa0), deck=rgb(0x99948a);
  const height=x=>1.94+Math.max(0,Math.min(1,(x+4315)/20))*.91;
  const top=(p,dy=0)=>[p[0],height(p[0])+dy,p[1]];
  // The walking surface goes to the deck material (weathered timber boards across the pier).
  for(const triangle of triangulate(pierOutline))(kit.b.deck??kit.matte).tri(...triangle.map(p=>top(p)),deck);
  for(let i=0;i<pierOutline.length;i++){
    const a=pierOutline[i],b=pierOutline[(i+1)%pierOutline.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    kit.matte.quadFacing(top(a),top(b),top(b,-.36),top(a,-.36),edge,[-dz,0,dx]);
    kit.matte.rod(top(a,-.47),top(b,-.47),.17,timber,6);
    const stations=Math.ceil(len/4.1);
    for(let j=0;j<stations;j++){
      const t=j/stations,x=a[0]+t*dx,z=a[1]+t*dz;
      kit.matte.cylinder(x,-.65,z,.20,height(x)+.85,wet,8);
      if(j%3===1)near.metal.box(x,height(x),z,.45,.18,.12,Math.atan2(dx,-dz),rgb(0x444a48));
    }
  }
  // The long narrow roof in the imagery occupies the DataSF footprint.
  const site=rectFrame({nw:[-4329.4,-1235.9],ne:[-4303.4,-1239.85],sw:[-4328.7,-1231.5],se:[-4302.7,-1235.45]});
  const floor=pierFloor(-4316,-1235)??1.94,eave=floor+2.85;
  const ring=[site.at(0,0),site.at(site.W,0),site.at(site.W,site.L),site.at(0,site.L)];
  kit.matte.prism(ring,floor-.07,eave,rgb(0xd4c5ab));
  hipRoof(kit.matte,{at:(a,b)=>site.at(b,a)},{a0:0,a1:site.L,b0:0,b1:site.W,eave,ridge:eave+.78,col:rgb(0xb7674a),over:.38});
  for(const side of [site.sides.south,site.sides.north]){
    wallRect(kit.matte,side,0,side.length,eave-.10,eave+.02,timber,.065);
    for(let s=1;s<side.length-2;s+=3.6)
      sash(kit,side,s,s+1.43,floor+1,eave-.38,edge,{cols:2,rows:1});
  }
  return {deck: pierOutline, floor};
}
