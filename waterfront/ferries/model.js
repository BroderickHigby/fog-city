// Fog City metres. The bow is -Z. Dimensions from the operator's 41 m Hydrus class.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const white=0xe8edf0, navy=0x142c43, steel=0x9baeb4, roof=0xd4dddf, rubber=0x202c33;
const glass=0x213b50, blue=0x466cad, purple=0x483481, green=0x43824e;
export function ferryModel(){
  const xyz=[],colors=[],parts=[];
  const c=new T.Color();
  function tri(a,b,d,hex){
    c.setHex(hex);
    for(const point of [a,b,d]){xyz.push(...point);colors.push(c.r,c.g,c.b);}
  }
  function face(a,b,d,e,hex){tri(a,b,d,hex);tri(a,d,e,hex);}
  function piece(geometry,x,y,z,hex,rx=0,rz=0){
    const g=geometry.index?geometry.toNonIndexed():geometry;
    if(g!==geometry)geometry.dispose();
    g.rotateX(rx);g.rotateZ(rz);g.translate(x,y,z);g.deleteAttribute('uv');
    const attr=new Float32Array(g.attributes.position.count*3);
    c.setHex(hex);
    for(let i=0;i<attr.length;i+=3){attr[i]=c.r;attr[i+1]=c.g;attr[i+2]=c.b;}
    g.setAttribute('color',new T.BufferAttribute(attr,3));parts.push(g);
  }
  function box(x,y,z,w,h,d,col){piece(new T.BoxGeometry(w,h,d),x,y,z,col);}
  function post(x,y,z,r,h,col){piece(new T.CylinderGeometry(r,r,h,8),x,y,z,col);}
  // Hull stations give the twin bows a fine waterline and flare at the rubbing strake.
  function loft(rows,col,centre=0){
    const ring=([z,wl,deck,low,top])=>[[centre-wl,low,z],[centre+wl,low,z],[centre+deck,top,z],[centre-deck,top,z]];
    let prev=ring(rows[0]);face(...prev,col);
    for(const row of rows.slice(1)){
      const next=ring(row);
      for(let i=0;i<4;i++){const j=(i+1)%4;face(prev[i],next[i],next[j],prev[j],col);}
      prev=next;
    }
    face(...prev.toReversed(),col);
  }
  for(const sign of [-1,1]){
    loft([[-20.5,.12,.6,-.65,1.76],[-18,.58,1.09,-1.45,1.78],[-11,1.05,1.39,-1.68,1.78],[10,1.13,1.39,-1.68,1.65],[19.6,.87,1.15,-1.04,1.58]],navy,sign*4.31);
    loft([[-20.1,.52,.67,1.35,1.77],[-17,1,1.2,1.22,1.81],[-10,1.34,1.39,1.22,1.81],[11,1.34,1.37,1.22,1.69],[19.6,1.03,1.14,1.18,1.61]],purple,sign*4.31);
  }
  loft([[-20,4.85,4.85,1.62,1.98],[-15,5.65,5.68,1.58,2.06],[13,5.64,5.65,1.47,1.93],[20,5.15,5.12,1.49,1.91]],white);
  // A tier is a swept footprint: roof extends past its glazing at the front and sides.
  function tier(front,back,half,floor,height,setback){
    const lower=[[-half*.78,front],[-half,front+2],[-half,back-1],[-half*.86,back],[half*.86,back],[half,back-1],[half,front+2],[half*.78,front]];
    const upper=lower.map(([x,z])=>[x*.97,z<0?z+setback:z-.2]);
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      const p=(idx,t)=>[T.MathUtils.lerp(lower[idx][0],upper[idx][0],t),floor+height*t,T.MathUtils.lerp(lower[idx][1],upper[idx][1],t)];
      for(const [l,h,col] of [[0,.25,white],[.25,.77,glass],[.77,1,white]])face(p(i,l),p(j,l),p(j,h),p(i,h),col);
      const len=Math.hypot(lower[i][0]-lower[j][0],lower[i][1]-lower[j][1]);
      const panes=Math.max(1,Math.round(len/1.48));
      for(let k=1;k<panes;k++){
        const u=k/panes, mix=(t,v)=>{const a=p(i,t),b=p(j,t);return a.map((x,q)=>x+(b[q]-x)*v);};
        // Overlapping with the glass is avoided by a small outward offset.
        const dx=lower[j][0]-lower[i][0], dz=lower[j][1]-lower[i][1];
        const outset=v=>[v[0]-dz/len*.019,v[1],v[2]+dx/len*.019];
        face(...[mix(.25,u-.042/len),mix(.25,u+.042/len),mix(.77,u+.042/len),mix(.77,u-.042/len)].map(outset),steel);
      }
      const a=p(i,1),b=p(j,1);tri(a,b,[0,floor+height,(front+back)/2],roof);
    }
  }
  tier(-16.7,17.6,5.34,1.96,2.52,1.25);
  tier(-14.7,13.6,4.95,4.4,2.25,1.65);
  tier(-11.5,-2.0,4.0,6.57,1.83,.62);
  // Photograph shows a purple bow and two swept blue/green ribbons below the saloon windows.
  for(const sign of [-1,1]){
    function ribbon(y,h,z0,z1,sweep,side,color){const x=side*sign;face([x,y,z0],[x,y,z1],[x,y+h,z1+sweep],[x,y+h,z0+sweep],color);}
    ribbon(2,.56,-14,-8,-1.3,5.36,purple);ribbon(2,.56,-8,-4,-1.3,5.36,blue);ribbon(2,.56,-4,1,-1.3,5.36,green);
    ribbon(3.96,.49,-14,-11,-1.0,5.25,blue);ribbon(3.96,.49,-11,-6,-1.0,5.25,green);
    for(const z of [-18.7,-17.35,17.6,19.1])post(sign*4.65,2.53,z,.045,.95,steel);
    box(sign*4.65,2.98,-18,.065,.07,2.42,steel);
    box(sign*4.65,2.96,18.3,.065,.07,2.48,steel);
    for(const z of [-18,13.8,15.3])piece(new T.CapsuleGeometry(.3,1.05,4,8),sign*(z<0?3.7:3.1),z<0?2.46:4.8,z,white,0,Math.PI/2);
    post(sign*2.54,7.14,6.7,.41,1.65,white);post(sign*2.54,8.02,6.7,.46,.18,rubber);
    for(const z of [-13,12])box(sign*5.68,1.65,z,.16,.25,1.12,rubber);
  }
  box(0,2.95,-19.25,9.26,.075,.075,steel);
  post(0,9.24,-5.4,.11,2.15,steel);box(0,9.72,-5.42,2.35,.15,.19,white);
  post(-1.72,8.81,-3.3,.29,.5,white);post(1.7,8.83,-3.3,.21,.42,white);
  const shell=new T.BufferGeometry();shell.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  shell.setAttribute('color',new T.Float32BufferAttribute(colors,3));shell.computeVertexNormals();parts.push(shell);
  const geo=mergeGeometries(parts);for(const part of parts)part.dispose();
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.48,metalness:.12}));
  mesh.name='Bay passenger catamaran';return mesh;
}
