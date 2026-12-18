// Original Muni Metro LRV study. Two independent body sections follow the track at their bogies.
import * as T from 'three';
import {Mesh} from '../streetcar/model.js';
const color=h=>new T.Color(h).toArray();
const silver=color('#c5c9c7'), red=color('#ba242c'), rubber=color('#232b30'),
  windows=color('#374c58'), frames=color('#162027'), trim=color('#89939b'), light=color('#fff2c4');

function carHalf() {
  const b=new Mesh();
  // A gently tapered end, raked windshield and shoulder at eaves height.
  const profile=[[-1.19,.48],[-1.32,.82],[-1.32,2.72],[-1.16,3.46],[-.94,3.58],[.94,3.58],[1.16,3.46],[1.32,2.72],[1.32,.82],[1.19,.48]];
  const rings=[[-6.64,.84],[-6.25,.96],[-5.45,1],[6.35,1]].map(([z,k])=>profile.map(([x,y])=>[x*k,y,z+(z<-6?.32*Math.max(0,y-1.1):0)]));
  for(let j=1;j<rings.length;j++) for(let i=0;i<profile.length;i++){
    const next=(i+1)%profile.length;
    b.quad(rings[j-1][i],rings[j-1][next],rings[j][next],rings[j][i],silver);
  }
  for(let i=1;i<profile.length-1;i++){
    for(const [ring,normal] of [[rings[0],[0,0,-1]],[rings.at(-1),[0,0,1]]]){
      for(const v of [ring[0],ring[i],ring[i+1]]) b.vertex(v,normal,silver);
    }
  }
  for(const side of [-1,1]){
    b.box(1.323*side,1.01,.43,.025,.29,11.8,red);
    b.box(1.302*side,2.8,.43,.028,.17,11.8,frames);
    for(const z of [-4.75,-2.07,-.64,1.90,3.34,5.15]){
      b.box(1.323*side,2.06,z,.036,1.19,1.32,frames);
      b.box(1.342*side,2.06,z,.017,1.05,1.19,windows);
    }
    for(const z of [-3.45,.62]){
      b.box(1.34*side,1.60,z,.035,2.16,1.27,trim);
      for(const dz of [-.30,.30]){
        b.box(1.36*side,2.02,z+dz,.028,1.15,.52,windows);
        b.box(1.36*side,1.09,z+dz,.022,.09,.55,red);
      }
      b.box(1.365*side,1.57,z,.024,2.08,.055,frames);
    }
    for(const z of [-4.65,-3.45,3.45,4.65]) b.cylinder([side*.80,.46,z],[side*1.10,.46,z],.45,16,rubber);
  }
  b.quad([-.99,1.62,-6.51],[.99,1.62,-6.51],[.82,2.81,-6.14],[-.82,2.81,-6.14],windows);
  b.box(0,.92,-6.66,2.1,.37,.11,red);
  for(const x of [-.83,.83]) b.box(x,1.24,-6.63,.22,.12,.07,light);
  b.box(0,3.69,1.15,1.68,.32,4.9,trim);
  for(const x of [-.39,.39]){
    b.cylinder([x,3.91,.85],[x,4.78,2.15],.058,8,frames);
    b.cylinder([x,4.78,2.15],[x,5.65,.20],.058,8,frames);
  }
  b.cylinder([-1.01,5.65,.20],[1.01,5.65,.20],.058,8,frames);
  return b.geometry();
}

function destination(text){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=64;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#161c20';ctx.fillRect(0,0,384,64);
  ctx.fillStyle='#ffd06d';ctx.textAlign='center';ctx.font='bold 44px sans-serif';ctx.fillText(text,192,47);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  return new T.MeshBasicMaterial({map:texture,side:T.DoubleSide});
}
export function metroModels(scene, trains){
  const geo=carHalf(),mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.54,metalness:.34});
  const signs=[destination('N  JUDAH'),destination('N  CALTRAIN')];
  const signGeo=new T.PlaneGeometry(1.68,.32);
  const joint=new Mesh();
  for(let j=-5;j<=5;j++) joint.box(0,1.88,j*.16,2.44-(j%2===0?.09:0),2.71,.16,j%2===0?rubber:frames);
  const jointGeo=joint.geometry();
  return trains.map(()=>{
    const group=new T.Group();scene.add(group);
    const halves=[-1,1].map(()=>{
      const mesh=new T.Mesh(geo,mat);mesh.castShadow=true;group.add(mesh);
      const sign=new T.Mesh(signGeo,signs[1]);sign.position.set(0,3.02,-6.08);sign.rotation.y=Math.PI;mesh.add(sign);
      return {mesh,sign};
    });
    const bellows=new T.Mesh(jointGeo,mat);group.add(bellows);
    return {group,halves,bellows,signs};
  });
}
