// Passenger floats and articulated gangways at Pier 41 and Pier 39 West Marina.
// Gate 1/2 timber portals: https://commons.wikimedia.org/wiki/File:Ferry_gates_at_Pier_41,_April_2019.JPG
// Gate 4 steelwork and signs: https://www.mapillary.com/app/?pKey=929825004438567
// Quayside timber and berth fenders: https://www.mapillary.com/app/?pKey=496247888239755
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {boardingHeight, FLOAT_TOP, landings} from './boarding.mjs';
import shoreRails from './gate-rails.json' with {type:'json'};

const steel=rgb(0xb2bec1), shade=rgb(0x738389), tread=rgb(0x959999), lamp=rgb(0xe4e4cd);
const timber=rgb(0x79674f), timberLight=rgb(0x9b886b), green=rgb(0x6b735a), yellow=rgb(0xdfac37);
const pontoon=rgb(0x5b5650), rubber=rgb(0x302f2e), blue=rgb(0x285878);

// Lay the grain down the long axis of each board, including vertical gateposts.
function woodPart(wood,axis,draw) {
  const begin=wood.builder.p.length;
  draw(wood.builder);
  const p=wood.builder.p;
  for(let i=begin;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2];
    wood.uv.push((x*axis[0]+y*axis[1]+z*axis[2])/2.9,(axis[1] ? x+z : y-x*axis[2]+z*axis[0])/.61);
  }
}

function gangway(kit, detail, landing) {
  const {point, start, end, halfWidth:w}=landing;
  kit.quadFacing(point(start,-w),point(start,w),point(end,w),point(end,-w),tread,[0,1,0]);
  const count=Math.ceil((end-start)/2.45);
  for(const edge of [-w,w]){
    kit.beam(...point(start,edge,-.17),...point(end,edge,-.17),.11,.2,shade);
    kit.beam(...point(start,edge,1.03),...point(end,edge,1.03),.10,.085,steel);
    detail.rod(point(start,edge,.57),point(end,edge,.57),.025,steel,5);
    for(let i=0;i<=count;i++){
      const s=start+(end-start)*i/count;
      kit.beam(...point(s-.055,edge,.02),...point(s+.055,edge,.02),.085,1.05,steel);
      if(i<count) {
        const next=start+(end-start)*(i+1)/count;
        kit.beam(...point(s,edge,i%2?.09:.97),...point(next,edge,i%2?.97:.09),.074,.10,steel);
      }
    }
  }
  // Transverse traction cleats taper out with the other close detail.
  for(let s=start+.29;s<end-.15;s+=.44)
    detail.beam(...point(s,-w+.06,.006),...point(s,w-.06,.006),.036,.012,shade);
}

function floatEdges(kit,detail,landing){
  const {ring,board}=landing;
  const cx=ring.reduce((a,p)=>a+p[0],0)/ring.length,cz=ring.reduce((a,p)=>a+p[1],0)/ring.length;
  // Three outboard weatherproof housings carry pale rectangular roofs in the 2025 orthophoto.
  // Roof lengths measure approximately 2.7–3.3 m. Wall heights are estimated.
  if(landing.equipmentRoof){
    const [x,z]=landing.equipmentRoof, head=landing.heading, length=landing.gate===2?3.17:2.72;
    kit.box(x,FLOAT_TOP,z,length,2.52,1.61,head,shade);
    kit.box(x,FLOAT_TOP+1.61,z,length+.14,2.66,.12,head,steel,{top:lamp});
    const ux=Math.sin(head),uz=-Math.cos(head);
    for(let j=-2;j<=2;j++){
      const q=j*.14;
      detail.box(x+ux*(length/2+.014)-uz*q,FLOAT_TOP+.68,z+uz*(length/2+.014)+ux*q,.027,.061,.48,head,rubber);
    }
  }
  for(let i=0;i<ring.length;i++){
    const [x,z]=ring[i], [bx,bz]=ring[(i+1)%ring.length];
    const dx=bx-x,dz=bz-z,len=Math.hypot(dx,dz);
    // The survey mesh already draws the deck and its .24 m edge. Carry the float's sides into the water.
    kit.panel([x,-.28,z],[bx,-.28,bz],[bx,FLOAT_TOP-.24,bz],[x,FLOAT_TOP-.24,z],pontoon);
    if(len<8) continue;
    const inSign= ((-dz)*(cx-x)+dx*(cz-z))>0?1:-1;
    const nx=-dz/len*inSign,nz=dx/len*inSign;
    const p=(t,inside,y)=>[x+t*dx+inside*nx,y,z+t*dz+inside*nz];
    const along=Math.atan2(dx,-dz);
    for(const t of [.10,.34,.68,.90]){
      const q=p(t,.18,FLOAT_TOP);
      if(board.some(([ex,ez])=>Math.hypot(ex-q[0],ez-q[2])<1.55))continue;
      // Black rubbing timbers and inboard raking braces; both plank boarding breaks remain clear.
      kit.box(q[0],-.10,q[2],.39,.30,2.12,along,rubber);
      detail.rod(p(t,.20,1.91),p(t,.82,FLOAT_TOP+.06),.085,pontoon,5);
    }
    // Two white-capped dark guide piles as visible beside the operational outer slips.
    if(landing.gate<=2){
      const [px,,pz]=p(.21,.73,0);
      kit.cylinder(px,-.30,pz,.24,3.76,pontoon,9);
      detail.cylinder(px,3.46,pz,.26,.11,lamp,9);
      for(let k=0;k<9;k++){
        const a=2*Math.PI*k/9,b=2*Math.PI*(k+1)/9;
        detail.triFacing([px+.26*Math.cos(a),3.57,pz+.26*Math.sin(a)],[px+.26*Math.cos(b),3.57,pz+.26*Math.sin(b)],
          [px,3.94,pz],lamp,[Math.cos((a+b)/2),.6,Math.sin((a+b)/2)]);
      }
    }
  }
}

function gate(kit,detail,wood,signs,landing) {
  const {gate,point,heading}=landing, historic=gate<=2;
  // Use a fixed level on the paved approach. The gangway itself slopes to the water.
  const P=(s,w,y)=>{const p=point(s,w);p[1]=1.25+y;return p;};
  for(const edge of [-1.27,1.27]){
    const [x,y,z]=P(-.48,edge,0);
    if(historic){
      for(const along of [-.89,-.23]){
        const b=P(along,edge,0);
        woodPart(wood,[0,1,0],w=>w.box(b[0],b[1],b[2],.27,.27,2.85,heading,green));
      }
      woodPart(wood,[Math.sin(heading),0,-Math.cos(heading)],w=>w.box(x,y+2.45,z,1.45,.33,.25,heading,green));
      woodPart(wood,[0,1,0],w=>w.box(x,y+2.65,z,.36,.32,.63,heading,green));
      detail.cylinder(x,y+3.27,z,.094,.23,shade,8);
      detail.cylinder(x,y+3.48,z,.137,.23,lamp,8);
      detail.cylinder(x,y+3.71,z,.23,.045,shade,10);
    } else {
      kit.box(x,y,z,.105,.105,2.91,heading,steel);
      // A hinged yellow gate folds along the side of the opening when passengers board.
      const side=Math.sign(edge)*.09;
      for(const lift of [.12,1.73])detail.beam(...P(-.48,edge+side,lift),...P(1.14,edge+side,lift),.075,.055,yellow);
      detail.rod(P(1.14,edge+side,.13),P(1.14,edge+side,1.77),.035,yellow,5);
      for(let j=1;j<=7;j++){
        const s=-.49+j*.20;
        detail.rod(P(s,edge+side,.19),P(s,edge+side,1.73),.013,shade,4);
      }
    }
  }
  kit.beam(...P(-.46,-1.28,2.74),...P(-.46,1.28,2.74),.10,.09,historic?green:steel);
  const width=historic?.92:1.05;
  const pts=[P(-.53,-width,2.33),P(-.53,width,2.33),P(-.53,width,2.94),P(-.53,-width,2.94)];
  const uv=[[0,1-gate/4],[1,1-gate/4],[1,1-(gate-1)/4],[0,1-(gate-1)/4]];
  for(const index of [0,1,2,0,2,3]){
    signs.positions.push(...pts[index]);signs.uv.push(...uv[index]);
  }
}

function quayRail(wood,points){
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[bx,bz]=points[i],length=Math.hypot(bx-x,bz-z);
    const bays=Math.ceil(length/2.85),head=Math.atan2(bx-x,z-bz);
    for(const h of [.22,.51,.80,1.05])woodPart(wood,[(bx-x)/length,0,(bz-z)/length],
      w=>w.beam(x,1.20+h,z,bx,1.20+h,bz,.125,.15,h>1?timberLight:timber));
    for(let j=0;j<=bays;j++){
      if(i>1&&j===0)continue;
      const t=j/bays;
      woodPart(wood,[0,1,0],w=>w.box(x+(bx-x)*t,1.19,z+(bz-z)*t,.145,.145,1.26,head,timber));
    }
  }
}

// Neutral approximations for timber weathering, rail thickness and pile elevations. Pontoon outlines and boarding breaks follow OSM.
// Actual gangway extents and equipment roofs follow the 2025 San Francisco 8 cm orthophoto.
export function addPier41Landings(scene,world){
  const kit=new Builder(),detail=new Builder(),wood={builder:new Builder(),uv:[]},signs={positions:[],uv:[]};
  for(const landing of landings){
    gangway(kit,detail,landing);floatEdges(kit,detail,landing);gate(kit,detail,wood,signs,landing);
  }
  for(const rail of shoreRails)quayRail(wood,rail);
  // Two acorn light standards beside the West Marina passenger rail. Centres estimated from the footpath photographs.
  for(const [x,z] of [[-1530.9,-1481.8],[-1507.4,-1477.5]]){
    kit.cylinder(x,1.20,z,.17,.32,blue,8);kit.cylinder(x,1.52,z,.101,.59,blue,8);
    kit.cylinder(x,2.11,z,.059,2.35,blue,8);detail.cylinder(x,4.46,z,.15,.08,blue,8);
    detail.ball(x,4.73,z,.185,lamp,1.43,1);detail.cylinder(x,4.94,z,.105,.045,blue,8);
  }
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.8});
  const structure=new T.Mesh(kit.geometry(),mat),fittings=new T.Mesh(detail.geometry(),mat);
  structure.name='Pier 41 gangways, boarding gates and float supports';fittings.name='Pier 41 boarding fittings';
  for(const mesh of [structure,fittings]){mesh.receiveShadow=true;scene.add(mesh);}
  const geom=new T.BufferGeometry();
  geom.setAttribute('position',new T.Float32BufferAttribute(signs.positions,3));
  geom.setAttribute('uv',new T.Float32BufferAttribute(signs.uv,2));geom.computeVertexNormals();
  const signMat=new T.MeshStandardMaterial({color:0x255686,side:T.DoubleSide,roughness:.73});
  if(typeof document!=='undefined')
    new T.TextureLoader().load(new URL('./gate-signs.webp',import.meta.url).href,tex=>{
      tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('sign',4);signMat.color.set(0xffffff);signMat.map=tex;signMat.needsUpdate=true;
    });
  const labels=new T.Mesh(geom,signMat);labels.name='Pier 41 numbered boarding signs';scene.add(labels);
  const woodGeometry=wood.builder.geometry();
  woodGeometry.setAttribute('uv',new T.Float32BufferAttribute(wood.uv,2));
  const woodMat=mat.clone();
  if(typeof document!=='undefined')
    new T.TextureLoader().load(new URL('./weathered-grain.webp',import.meta.url).href,tex=>{
      tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=roleAnisotropy('ground',4);woodMat.map=tex;woodMat.needsUpdate=true;
    });
  const rails=new T.Mesh(woodGeometry,woodMat);rails.name='Pier 41 weathered timber gate portals and quay rails';rails.receiveShadow=true;scene.add(rails);
  return {deckHeight:boardingHeight,update(eye){
    const x=eye.x+1580,z=eye.z+1520,d2=x*x+z*z+eye.y*eye.y;
    fittings.visible=d2<275*275;labels.visible=d2<360*360;rails.visible=structure.visible=d2<1450*1450;
  }};
}
