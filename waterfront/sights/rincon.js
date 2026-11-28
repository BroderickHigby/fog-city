// Original in-game study of Cupid's Span (Claes Oldenburg and Coosje van Bruggen, 2002).
// The long axis and buried ends follow the NAIP image of the oval planting bed in Rincon Park.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export const CUPIDS_SPAN_CENTER = Object.freeze({x:324.1,z:440.5});
const centre=CUPIDS_SPAN_CENTER, axis=new T.Vector3(.27,0,.963).normalize();
const along=(u,y,depth=0)=>new T.Vector3(axis.x*u+axis.z*depth,y,axis.z*u-axis.x*depth);
export function createRinconArt(scene,ground){
  const pieces=[];
  function add(geometry,hex){
    const g=geometry.index?geometry.toNonIndexed():geometry;
    if(g!==geometry)geometry.dispose();
    g.deleteAttribute('uv');
    if(!g.getAttribute('normal'))g.computeVertexNormals();
    const color=new T.Color(hex), a=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<a.length;i+=3)color.toArray(a,i);
    g.setAttribute('color',new T.BufferAttribute(a,3));pieces.push(g);
  }
  function tube(a,b,r1,r2,hex){
    const delta=b.clone().sub(a),g=new T.CylinderGeometry(r2,r1,delta.length(),10);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()));
    const mid=a.clone().lerp(b,.5);g.translate(mid.x,mid.y,mid.z);add(g,hex);
  }
  // The buried middle separates the two ochre limbs. Each tapers and bends differently.
  function limb(control,width){
    const curve=new T.CatmullRomCurve3(control.map(([u,y])=>along(u,y)));
    const p=[],idx=[],rings=36;
    for(let i=0;i<=rings;i++){
      const t=i/rings, pt=curve.getPoint(t), tangent=curve.getTangent(t), side=new T.Vector3(axis.z,0,-axis.x);
      const normal=new T.Vector3().crossVectors(tangent,side).normalize();
      const radius=width*(.36+.64*Math.sin(Math.PI*(.05+.85*t))**.75);
      for(let j=0;j<12;j++){
        const ang=j*Math.PI/6;
        p.push(...pt.clone().addScaledVector(side,.64*radius*Math.cos(ang)).addScaledVector(normal,radius*Math.sin(ang)).toArray());
        if(i<rings){const a=i*12+j,b=i*12+(j+1)%12;idx.push(a,b,a+12,b,b+12,a+12);}
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(idx);g.computeVertexNormals();add(g,0xc08944);
  }
  limb([[-21.6,13.5],[-19.2,13.1],[-16.8,11.65],[-14.1,7.55],[-11.8,3.2],[-8.55,.6],[-6.2,-.4]],.84);
  limb([[2.7,-.4],[6.8,.7],[11.0,2.7],[14.85,3.87],[18.7,3.86],[22.3,2.72]],.84);
  const pin=along(-4.6,-1), nock=along(3.05,18.95);
  tube(pin,nock,.26,.22,0x889da3);
  tube(along(-21.5,13.5),nock,.055,.055,0x536577);
  tube(nock,along(22.3,2.72),.055,.055,0x536577);
  // Three fluted red vanes; an open notch separates the tips.
  const dir=nock.clone().sub(pin).normalize(), base=nock.clone().addScaledVector(dir,-6.4);
  const radial=new T.Vector3(axis.z,0,-axis.x), ortho=new T.Vector3().crossVectors(dir,radial);
  for(let i=0;i<3;i++){
    const a=i*Math.PI*2/3+.45, side=radial.clone().multiplyScalar(Math.cos(a)).addScaledVector(ortho,Math.sin(a));
    const xy=[[0,.12],[1.25,1.1],[3.5,1.5],[5.65,1.38],[6.7,1.04],[6.28,.18]];
    const face=xy.map(([s,w])=>base.clone().addScaledVector(dir,s).addScaledVector(side,w));
    const g=new T.BufferGeometry(), verts=[];
    for(let j=1;j<face.length-1;j++)verts.push(...face[0].toArray(),...face[j].toArray(),...face[j+1].toArray());
    g.setAttribute('position',new T.Float32BufferAttribute(verts,3));add(g,i===1?0x9f3032:0xb74738);
  }
  const geometry=mergeGeometries(pieces);pieces.forEach(p=>p.dispose());
  const art=new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.59,metalness:.12}));
  art.name="Cupid's Span · Rincon Park";art.position.set(centre.x,ground(centre.x,centre.z)+.08,centre.z);
  art.castShadow=true;art.receiveShadow=true;scene.add(art);
  const bases=[[-9.3,1.0],[-4.1,.45],[4.2,1.0]].map(([u,r])=>({x:centre.x+axis.x*u,z:centre.z+axis.z*u,r,person:false}));
  return {update(viewer){art.visible=Math.hypot(viewer.x-centre.x,viewer.z-centre.z)<1000;},
    nearby(p){return Math.hypot(p.x-centre.x,p.z-centre.z)<35?bases:[];}};
}
