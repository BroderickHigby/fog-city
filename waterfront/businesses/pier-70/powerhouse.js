import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {host,center,heading,width,depth,height,streetBays} from './powerhouse-site.mjs';

// Geometry is measured in the building's frame: x runs along 20th, +z faces
// the street. The wall dimensions are from the Port; the city ring is its eave.
const eave=12.10,spring=8.33,sill=3.12,radius=1.85,landing=2.13;
const material=(color,roughness=.8,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide});
function arch(x,y,r,bottom){
  const shape=new T.Shape();
  shape.moveTo(x-r,bottom);shape.lineTo(x+r,bottom);shape.lineTo(x+r,y);
  shape.absarc(x,y,r,0,Math.PI,false);shape.closePath();
  return shape;
}
function stucco(){
  const mat=material(0xd2cabb),size=64,bytes=new Uint8Array(size*size*4);
  let rng=611;
  for(let i=0;i<size*size;i++){rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    const value=243+(rng>>>29);bytes.set([value,value,value,255],4*i);}
  const texture=new T.DataTexture(bytes,size,size);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(.55,.55);
  texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;
  mat.map=texture;return mat;
}
// Raised metal numerals sit below the left sconce on the restored street entrance.
function streetNumber(){
  const five=new T.Shape();
  five.moveTo(.61,1);five.lineTo(.09,1);five.lineTo(.05,.46);
  five.bezierCurveTo(.27,.57,.57,.53,.55,.30);
  five.bezierCurveTo(.54,.08,.23,.035,.08,.23);five.lineTo(0,.14);
  five.bezierCurveTo(.19,-.13,.64,-.05,.67,.28);
  five.bezierCurveTo(.70,.59,.45,.72,.18,.62);
  five.lineTo(.20,.875);five.lineTo(.61,.875);five.closePath();
  function hole(x,y,rx,ry){
    const path=new T.Path();path.absellipse(x,y,rx,ry,0,Math.PI*2,true);return path;
  }
  const eight=new T.Shape();
  eight.moveTo(1.10,1);eight.bezierCurveTo(1.43,1,1.50,.65,1.29,.53);
  eight.bezierCurveTo(1.54,.39,1.47,0,1.10,0);
  eight.bezierCurveTo(.73,0,.66,.39,.91,.53);
  eight.bezierCurveTo(.70,.65,.77,1,1.10,1);
  eight.holes.push(hole(1.10,.75,.17,.14),hole(1.10,.28,.205,.17));
  const zero=new T.Shape();
  zero.absellipse(1.91,.5,.34,.5,0,Math.PI*2,false);
  zero.holes.push(hole(1.91,.5,.205,.37));
  return new T.ExtrudeGeometry([five,eight,zero],{depth:.11,curveSegments:8,bevelEnabled:false});
}
export function buildPowerhouse(){
  const root=new T.Group();root.name='580 20th Street · 1912 Powerhouse';
  root.position.set(center[0],host.baseY,center[1]);root.rotation.y=heading;
  const buckets=new Map(),wall=stucco(),stone=material(0xd9cfbb),trim=material(0xc4bca9);
  const roofMat=material(0x655948),tileRib=material(0x71634e),copper=material(0x544c3f,.56,.26);
  const frame=material(0x304238,.48,.22),iron=material(0x464842,.52,.35);
  const recess=material(0x505852),beam=material(0x685f51),concrete=material(0xb0a794);
  const innerStone=material(0x998a71),innerSteel=material(0x584b3f,.57,.18);
  const green=material(0x34543b,.42,.15),edge=material(0x4a6650,.43,.19);
  const bronze=material(0x333630,.52,.30);
  concrete.name='fc:ground';
  const glass=material(0x8b9f9f,.26,.27);glass.transparent=true;glass.opacity=.28;glass.depthWrite=false;
  const lamp=material(0xded6b9,.4);lamp.emissive.setHex(0x504a36);lamp.emissiveIntensity=.38;
  // The site has a single batch per finish, including the fine cast ornament.
  let faceTransform=new T.Matrix4();
  function part(geometry,mat){
    const geo=geometry.index?geometry.toNonIndexed():geometry;
    if(geo!==geometry)geometry.dispose();geo.applyMatrix4(faceTransform);
    const list=buckets.get(mat)??[];list.push(geo);buckets.set(mat,list);
  }
  function box(x,y,z,w,h,d,mat){part(new T.BoxGeometry(w,h,d).translate(x,y,z),mat);}
  function face(shape,z,mat){part(new T.ShapeGeometry(shape,18).translate(0,0,z),mat);}
  function line(a,b,r,mat,segments=5){
    const v=new T.Vector3(...a),q=new T.Vector3(...b),dir=q.clone().sub(v);
    const g=new T.CylinderGeometry(r,r,dir.length(),segments,1);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()));
    part(g.translate(...v.lerp(q,.5).toArray()),mat);
  }
  function band(x,y,inner,outer,z,mat){
    const s=new T.Shape();s.absarc(x,y,outer,0,Math.PI,false);s.absarc(x,y,inner,Math.PI,0,true);s.closePath();
    face(s,z,mat);
  }
  function facade(span,bays,isSouth,isNorth){
    const wallShape=new T.Shape([[ -span/2,-2.2],[span/2,-2.2],[span/2,eave],[-span/2,eave]].map(([x,y])=>new T.Vector2(x,y)));
    for(const x of bays)wallShape.holes.push(arch(x,spring,radius,isSouth&&x===0?landing:sill));
    const slab=new T.ExtrudeGeometry(wallShape,{depth:.28,bevelEnabled:false,curveSegments:18});
    part(slab.translate(0,0,-.28),wall);
    // Stucco plinth, the string course at the spring line and the shadow below the copper.
    box(0,.68,-.06,span,1.32,.21,trim);
    const shellBase=isSouth?10.86:11.39;
    const courses=isSouth?[[10.73,.09,.11],[10.84,.08,.15],[11.26,.08,.12],[11.51,.08,.15],[11.91,.14,.22]]:
      [[11.37,.10,.12],[11.64,.10,.14],[11.82,.13,.16],[12.00,.12,.28]];
    for(const [y,h,z] of courses){
      box(0,y,z*.5,span+.20,h,z,stone);
    }
    const repeat=Math.round(span/.67),step=span/repeat;
    for(let i=0;i<repeat;i++){
      const x=(i+.5)*step-span/2;
      box(x,isSouth?11.75:11.91,.18,.14,isSouth?.29:.16,.18,trim);
      // On the restored front, shell ribs rise out of a recessed fan below the dentils.
      if(isSouth){
        box(x,11.40,.061,step-.055,.12,.12,trim);
        face(arch(x,shellBase,.288,shellBase-.008),.038,trim);
        band(x,shellBase,.262,.314,.092,stone);
        box(x+step/2,shellBase-.09,.078,.11,.16,.15,stone);
        for(let j=1;j<8;j++){
          const t=Math.PI*j/8;
          line([x+.05*Math.cos(t),shellBase+.05*Math.sin(t),.094],
            [x+.254*Math.cos(t),shellBase+.254*Math.sin(t),.063],.017,stone,4);
        }
      }else{
        band(x,shellBase,.17,.237,.045,trim);
        for(let j=1;j<6;j++){
          const t=Math.PI*j/6;
          line([x,11.403,.043],[x+.16*Math.cos(t),11.403+.16*Math.sin(t),.044],.008,stone,3);
        }
      }
    }
    box(0,12.01,.23,span+.56,.13,.52,copper);
    if(isSouth){
      const portalEdge=radius+.12;
      for(const sign of [-1,1])
        box(sign*(span/2+portalEdge)/2,2.43,.008,span/2-portalEdge,.065,.072,stone);
      let left=-span/2;
      for(const right of [...bays.map(x=>x-radius-.12),span/2]){
        const mid=(left+right)/2,w=right-left;
        for(const [y,h] of [[sill+.04,.09],[spring-.21,.055],[spring-.065,.085]])
          box(mid,y,.022,w,h,.088,stone);
        left=right+2*(radius+.12);
      }
    }
    for(const x of bays){
      const door=isSouth&&Math.abs(x)<.01,base=door?landing:sill;
      face(arch(x,spring,radius,base),-1.10,recess);face(arch(x,spring,radius-.05,base+.035),-.21,glass);
      // Establish depth behind the mullions, including the exposed steel roof and mezzanine.
      if(!door){
        // The restored shop-hall windows show the mezzanine, warm interior wall
        // and steel roof structure through their green frames.
        box(x,base+(spring-base)*.35,-1.01,radius*1.94,(spring-base)*.67,.055,innerStone);
        box(x,base+(spring-base)*.70,-.93,radius*1.98,.11,.11,innerSteel);
        line([x-radius*.82,spring+.22,-.72],[x+radius*.65,spring+1.04,-.77],.048,innerSteel);
        box(x-.50,spring-.60,-.70,.60,.038,.056,lamp);
      }
      for(const t of [-.6,.55])box(x+t*radius,(base+spring)*.5,-.59,.053,spring-base,.045,beam);
      for(const y of [base+.73,spring-.97])box(x,y,-.58,radius*1.81,.075,.055,beam);
      line([x-radius*.87,base+.3,-.56],[x+radius*.75,spring-.12,-.56],.042,beam);
      band(x,spring,radius-.035,radius+.16,.045,stone);band(x,spring,radius-.12,radius-.028,-.09,frame);
      for(const s of [-1,1]){
        box(x+s*(radius+.065),(base+spring)/2,.018,.125,spring-base,.14,stone);
        box(x+s*(radius-.075),(base+spring)/2,-.10,.105,spring-base,.10,frame);
      }
      box(x,base+.04,-.035,radius*2+.19,.15,.38,stone);
      box(x,spring-.035,-.085,radius*2,.12,.15,frame);
      for(const n of [-2,-1,0,1,2]){
        const u=n*radius/3,h=Math.sqrt(Math.max(0,(radius-.09)**2-u*u));
        box(x+u,spring+h/2,-.125,.042,h,.055,frame);
      }
      box(x,spring+.63,-.12,2*Math.sqrt(radius*radius-.63*.63)-.11,.043,.065,frame);
      if(door){
        const portalWidth=radius*1.69,head=7.72;
        const leaf=portalWidth/2,glassWidth=leaf*.50,low=landing+1.24,high=head-.43;
        // Recessed warm wall and overhead strip lights are visible through the two glazed leaves.
        box(x,landing+2.8,-1.04,portalWidth,5.6,.06,innerSteel);
        for(let i=0;i<3;i++)box(x-leaf*.45,landing+3.0+i*.18,-.79-i*.075,.28+i*.12,.035,.036,lamp);
        box(x,head+.58,-.86,portalWidth*.94,.16,.08,innerSteel);
        for(const side of [-1,1]){
          const cx=x+side*leaf/2,stile=(leaf-glassWidth)/2;
          for(const j of [-1,1]){
            box(cx+j*(leaf-stile)/2,(landing+head)/2,-.10,stile-.014,head-landing,.17,green);
            box(cx+j*(glassWidth+.045)/2,(low+high)/2,-.002,.045,high-low+.08,.06,edge);
          }
          box(cx,(high+head)/2,-.10,glassWidth+.03,head-high,.17,green);
          box(cx,(landing+low)/2,-.10,glassWidth+.03,low-landing,.17,green);
          box(cx,(low+high)/2,-.080,glassWidth,high-low,.015,glass);
          for(let i=0;i<=4;i++)box(cx,low+(high-low)*i/4,-.005,glassWidth+.04,i===0||i===4?.05:.035,.058,edge);
          // Beveled rails around a sunken kick panel near the bottom of each leaf.
          box(cx,landing+.67,-.002,leaf*.63,.55,.045,frame);
          for(const j of [-1,1]){
            box(cx+j*leaf*.31,landing+.67,.028,.045,.56,.055,edge);
            box(cx,landing+.67+j*.265,.028,leaf*.63,.048,.055,j<0?edge:green);
          }
          const pull=x+side*.125;
          line([pull,landing+.94,.012],[pull,landing+1.04,.11],.024,bronze,8);
          line([pull,landing+1.04,.11],[pull,landing+1.56,.11],.024,bronze,8);
          line([pull,landing+1.56,.11],[pull,landing+1.68,.012],.024,bronze,8);
          box(x+side*(portalWidth*.50+.115),(landing+head)/2,.095,.19,head-landing+.20,.27,stone);
          box(x+side*(portalWidth*.50+.24),(landing+head)/2,.08,.075,head-landing+.22,.20,trim);
          const sconce=x+side*3.35;
          box(sconce,landing+4.16,.057,.115,.19,.12,iron);
          line([sconce,landing+4.12,.10],[sconce,landing+4.18,.31],.035,iron);
          box(sconce,landing+4.27,.30,.20,.27,.15,iron);
          box(sconce,landing+4.30,.385,.13,.16,.04,lamp);
        }
        const digits=streetNumber().scale(.34,.34,.34).translate(x-3.73,landing+3.28,.046);
        part(digits,bronze);
        box(x,head+.09,.13,portalWidth+.63,.21,.33,stone);
        box(x,head+.30,.16,portalWidth+.86,.14,.36,trim);
      }else{
        for(const t of [-.59,-.20,.20,.59])box(x+t*radius,(base+spring)/2,-.10,.046,spring-base,.077,frame);
        for(let n=1;n<=4;n++)box(x,base+(spring-base)*n/5,-.105,2*radius-.12,.053,.069,frame);
      }
      // A cast keystone on each bay; the street entrance carries a larger oval cartouche.
      box(x,spring+radius+.14,.12,door?.45:.30,.27,.26,trim);
      if(door){
        const oval=new T.SphereGeometry(1,22,12);oval.scale(.43,.64,.17);part(oval.translate(x,10.93,.13),trim);
        const bead=new T.TorusGeometry(1,.10,6,24);bead.scale(.32,.51,.12);
        part(bead.translate(x,10.93,.29),stone);
      }
      if(isNorth&&x!==0){
        box(x,1.43,.025,1.50,1.42,.10,recess);
        for(const v of [-.48,0,.48])box(x+v,1.44,.09,.057,1.34,.065,frame);
        box(x,1.42,.10,1.44,.06,.065,frame);
        box(x,.71,.105,1.74,.12,.23,stone);
      }
    }
  }
  const side=(angle,z,x=0)=>{faceTransform=new T.Matrix4().makeRotationY(angle).setPosition(x,0,z);};
  side(0,depth/2);facade(width,streetBays,true,false);
  side(Math.PI,-depth/2);facade(width,streetBays,false,true);
  side(Math.PI/2,0,width/2);facade(depth,[0],false,false);
  side(-Math.PI/2,0,-width/2);facade(depth,[0],false,false);
  faceTransform=new T.Matrix4();
  const frontage=depth/2;
  for(let i=0;i<7;i++){
    const y=landing-(6-i)*.16,run=i===6?.72:.32;
    const z=i===6?frontage+.36:frontage+.72+(5.5-i)*.32;
    box(0,y-.13,z,4.22,.26,run,concrete);
  }
  for(const s of [-1,1])line([s*2.02,landing+.85,frontage+.65],[s*2.02,landing-.10,frontage+2.60],.027,iron);
  const corners=[[-width/2-.57,eave,frontage+.62],[width/2+.57,eave,frontage+.62],[width/2+.57,eave,-frontage-.62],[-width/2-.57,eave,-frontage-.62]];
  const west=[-width/2+4.7,height,0],east=[width/2-4.7,height,0];
  function roof(points){
    const geo=new T.BufferGeometry();const indices=points.length===4?[0,1,2,0,2,3]:[0,1,2];
    geo.setAttribute('position',new T.Float32BufferAttribute(indices.flatMap(i=>points[i]),3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(indices.flatMap(i=>[points[i][0],points[i][2]]),2));geo.computeVertexNormals();part(geo,roofMat);
  }
  roof([corners[0],corners[1],east,west]);roof([corners[1],corners[2],east]);
  roof([corners[2],corners[3],west,east]);roof([corners[3],corners[0],west]);
  for(const [i,c] of corners.entries())line(c,(i===0||i===3)?west:east,.085,tileRib,8);line(west,east,.085,tileRib,8);
  for(let i=1;i<21;i++){const t=i/21,extent=(1-t)*(width/2+.57)+t*(width/2-4.7),y=eave+(height-eave)*t;
    for(const s of [-1,1])line([-extent,y,s*(frontage+.62)*(1-t)],[extent,y,s*(frontage+.62)*(1-t)],.025,tileRib,4);}
  for(const [mat,list] of buckets){const merged=mergeGeometries(list);list.forEach(g=>g.dispose());const mesh=new T.Mesh(merged,mat);if(mat===concrete)mesh.name='580 entrance stair treads';mesh.castShadow=mat!==glass;mesh.receiveShadow=true;root.add(mesh);}
  return root;
}
