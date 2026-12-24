// Seated and standing poses of a Rocketbox crowd character (public/models/crowd, Bip01_* rig)
// for the streetcar cabin, and a CPU bake of the posed skinned mesh into a static geometry.
// Pure three.js math: no DOM, network or clock.
//
// Seat frame (layout.mjs SEAT): floor at y = 0, the sitter faces -z, x = 0 the place's centre
// line, z = 0 the cushion's front edge, cushion top cushionTopAt(z), back face seatBackZ(y).
// Every character is solved from its own standing idle at its own scale (nobody is scaled):
// the spine reclines on the seat back, the buttocks sink just into the cushion, the soles stand
// flat on the floor with the knees near a right angle, the hands rest on the thighs.
//
// The bone helpers aim(), orient() and reach() and the solve order are adapted from
// waterfront/occupants/seat-pose.mjs (the cab's seated fare), which this file does not change.
import * as T from 'three';
import {rocketboxBones,eachVertex} from '../../occupants/seat-pose.mjs';
import {SEAT,cushionTopAt,seatBackZ} from './layout.mjs';
import { runSteps } from '../../air-perf/steps.mjs';

export {eachVertex};

/** How the sitter meets the seat (metres). */
export const SIT=Object.freeze({
  /** Buttocks this far into the cushion. */
  sink:.015,
  /** The back this far into the seat back's face at backY (lumbar height). */
  backSink:.012,backY:SEAT.cushionY+.30,
  /** Nothing goes deeper than this into the seat back between the cushion and the back's top. */
  maxBackSink:.028,
  /** Ankle points: this far forward of the cushion's front edge (z < 0), each foot this far out. */
  ankleZ:-.075,ankleX:.11,
  /** Nothing below the window line goes in front of this (the row ahead's seat back). */
  kneeFront:-.297,
  /** The upper body's lean back from the hips (rad, pelvis joint to head joint), the head's nod
   * from its idle bearing (rad, + looks up) and the knees' splay. */
  recline:.12,nod:-.04,splay:.08,
});
/** The seated ankle joint sits this much over its standing height, so the soles clear the floor. */
const ANKLE_LIFT=.004;

const _a=new T.Vector3(),_b=new T.Vector3(),_c=new T.Vector3(),_d=new T.Vector3(),_e=new T.Vector3();
const _q=new T.Quaternion(),_q2=new T.Quaternion(),_m=new T.Matrix4();
const pos=(o,v)=>v.setFromMatrixPosition(o.matrixWorld);

/** Rotate `bone` (world-space swing, its roll kept) so the line to `child` points along `dir`. */
function aim(bone,child,dir){
  pos(child,_a).sub(pos(bone,_b));
  if(_a.lengthSq()<1e-12)return;
  _q.setFromUnitVectors(_a.normalize(),_c.copy(dir).normalize());
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false,true);
}
/** Set a bone's world rotation from its local X (along the bone) and local Y in world space. */
function orient(bone,x,y){
  _a.copy(x).normalize();_b.copy(y).addScaledVector(_a,-_a.dot(y)).normalize();_c.crossVectors(_a,_b);
  _m.makeBasis(_a,_b,_c);_q2.setFromRotationMatrix(_m);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false,true);
}
/** Two-bone IK: `upper`, `fore`, `hand` reach `target`; the middle joint bends toward `pole`. */
const _s=new T.Vector3(),_to=new T.Vector3(),_pv=new T.Vector3(),_mid=new T.Vector3();
function reach(upper,fore,hand,target,pole){
  pos(upper,_s);const la=pos(fore,_d).distanceTo(_s),lb=pos(hand,_e).distanceTo(_d);
  _to.subVectors(target,_s);
  const d=Math.min(Math.max(_to.length(),Math.abs(la-lb)+1e-3),la+lb-1e-3);
  _to.normalize();_pv.copy(pole).addScaledVector(_to,-_to.dot(pole)).normalize();
  const cosA=(la*la+d*d-lb*lb)/(2*la*d),sinA=Math.sqrt(Math.max(0,1-cosA*cosA));
  _mid.copy(_to).multiplyScalar(la*cosA).addScaledVector(_pv,la*sinA);
  aim(upper,fore,_mid);
  aim(fore,hand,_e.copy(target).sub(pos(fore,_d)));
}
/** Turn `bone` about the world +X axis by `angle` (rad, + leans its children back toward +z). */
function tilt(bone,angle){
  _q.setFromAxisAngle(_d.set(1,0,0),angle);
  bone.getWorldQuaternion(_q2).premultiply(_q);
  setWorldQuaternion(bone,_q2);
}
function setWorldQuaternion(bone,q){
  const inv=bone.parent.getWorldQuaternion(new T.Quaternion()).invert();
  bone.quaternion.copy(inv.multiply(q));
  bone.updateWorldMatrix(false,true);
}
function curlFingers(b,s,curl){
  for(const f of [1,2,3,4]){
    const k=curl*(1+.08*(f-1));
    b[s+'_Finger'+f].rotateZ(k*.85);b[s+'_Finger'+f+'1'].rotateZ(k*1.1);b[s+'_Finger'+f+'2'].rotateZ(k*.8);
  }
  b[s+'_Hand'].updateWorldMatrix(false,true);
}
/** Solving reads world transforms: detach the root so "world" is its parent's frame. */
function detach(root){const parent=root.parent;parent?.remove(root);return parent;}

const ARM=/Clavicle|UpperArm|Forearm|Hand|Finger/;
const SEAT_BONE=/Pelvis$|Thigh$|_Spine$/;
const SOLE=/[LR]_Foot|[LR]_Toe/;

/** Extents of every posed vertex of `root` (in its parent's frame). */
export function measureRoot(root){
  const m={minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity};
  eachVertex(root,v=>{
    if(v.x<m.minX)m.minX=v.x;if(v.x>m.maxX)m.maxX=v.x;if(v.y<m.minY)m.minY=v.y;if(v.y>m.maxY)m.maxY=v.y;
    if(v.z<m.minZ)m.minZ=v.z;if(v.z>m.maxZ)m.maxZ=v.z;
  });
  return {...m,soleY:m.minY,headTop:m.maxY};
}
/** Extents of a baked geometry (its position attribute). */
export function measure(geometry){
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox;
  return {minX:min.x,maxX:max.x,minY:min.y,maxY:max.y,minZ:min.z,maxZ:max.z,soleY:min.y,headTop:max.y};
}

/** The standing idle's ankle height over its lowest shoe vertex, and the sole's pitch (rad). */
function standingFeet(root,b){
  root.updateMatrixWorld(true);
  const ankle=pos(b.L_Foot,new T.Vector3()),toe=pos(b.L_Toe0,new T.Vector3());
  let low=Infinity;eachVertex(root,(v,bone)=>{if(/L_Foot|L_Toe/.test(bone)&&v.y<low)low=v.y;});
  return {ankle:ankle.y-low,pitch:Math.atan2(toe.y-ankle.y,Math.hypot(toe.x-ankle.x,toe.z-ankle.z))};
}
function feetOnFloor(b,feet,ankleZ){
  const y=feet.ankle+ANKLE_LIFT;
  for(const [s,side] of [['L',-1],['R',1]]){
    reach(b[s+'_Thigh'],b[s+'_Calf'],b[s+'_Foot'],new T.Vector3(side*SIT.ankleX,y,ankleZ),new T.Vector3(side*.10,1,-.45).normalize());
    aim(b[s+'_Foot'],b[s+'_Toe0'],new T.Vector3(side*.05,Math.sin(feet.pitch),-Math.cos(feet.pitch)));
  }
}
/** Fore-aft: the back just SIT.backSink into the seat back at backY, nothing deeper than maxBackSink. */
function placeBack(root){
  let back=-Infinity,deep=-Infinity;
  eachVertex(root,(v,bone)=>{
    if(ARM.test(bone))return;
    if(Math.abs(v.y-SIT.backY)<.05&&Math.abs(v.x)<.16&&v.z>back)back=v.z;
    if(v.y>SEAT.cushionY-.03&&v.y<SEAT.backTop&&Math.abs(v.x)<.3){const d=v.z-seatBackZ(v.y);if(d>deep)deep=d;}
  });
  if(back===-Infinity)return;
  let shift=seatBackZ(SIT.backY)+SIT.backSink-back;
  if(deep+shift>SIT.maxBackSink)shift=SIT.maxBackSink-deep;
  root.position.z+=shift;root.updateMatrixWorld(true);
}
function centrePelvis(root,b){
  root.position.x-=pos(b.Pelvis,_a).x;root.updateMatrixWorld(true);
}
/** Hands rest on the thighs, a little short of the knees. */
function layLap(b){
  for(const [s,side] of [['L',-1],['R',1]]){
    const hip=pos(b[s+'_Thigh'],new T.Vector3()),knee=pos(b[s+'_Calf'],new T.Vector3());
    const target=hip.lerp(knee,.6).add(new T.Vector3(-side*.025,.09,0));
    reach(b[s+'_UpperArm'],b[s+'_Forearm'],b[s+'_Hand'],target,new T.Vector3(side*.45,-.35,.8).normalize());
    const along=new T.Vector3().subVectors(knee,pos(b[s+'_Hand'],new T.Vector3())).setY(-.25);
    orient(b[s+'_Hand'],along,new T.Vector3(0,-1,0));
  }
}
/** Frontmost z of anything below the window line (the knees, the toes). */
function frontBelow(root,y=1.0){let f=Infinity;eachVertex(root,v=>{if(v.y<y&&v.z<f)f=v.z;});return f;}

/**
 * Seat `root` (a Rocketbox glTF scene at its idle frame 0, facing -z, feet at its origin) on the
 * seat in its parent's frame, which is the seat frame. Returns {rig, measures}.
 */
export function* seatSteps(root){
  const b=rocketboxBones(root);
  const parent=detach(root);
  root.position.set(0,0,0);root.quaternion.identity();root.updateMatrixWorld(true);
  const feet=standingFeet(root,b);
  yield;
  const rest=new Map(Object.values(b).map(o=>[o,o.quaternion.clone()]));
  // A tall sitter slouches a little more (at most 1.8 x the recline) toward HEAD_MAX; the tallest
  // builds (1.82 to 1.87 m standing) still sit a few centimetres over it, well under HEAD_LIMIT.
  let out=null;
  for(const slouch of [1,1.4,1.8]){
    for(const [o,q] of rest)o.quaternion.copy(q);
    root.position.set(0,0,0);root.quaternion.identity();root.updateMatrixWorld(true);
    out=yield* solveSeat(root,b,feet,slouch);
    yield;
    if(out.measures.headTop<=HEAD_MAX)break;
  }
  parent?.add(root);
  return out;
}
/** seatRocketbox, all its steps at once. */
export function seatRocketbox(...args) { return runSteps(seatSteps(...args)); }
/** The hair's top the slouch aims under (the window head is 1.39 m over the floor). */
export const HEAD_MAX=1.40;
/** The hard limit for the hair's top over the floor: the ceiling (car frame 2.48, the floor 0.85) less 10 cm. */
export const HEAD_LIMIT=1.53;
function* solveSeat(root,b,feet,slouch){
  // Spine reclined like the seat back, neck and head upright; thighs forward; arms down.
  // The idle's own spine curve is kept (aiming each segment straight would stretch it): the
  // whole upper body turns back about the hips to SIT.recline, the head keeps its idle bearing.
  const head=b.Head.getWorldQuaternion(new T.Quaternion());
  const up=pos(b.Head,new T.Vector3()).sub(pos(b.Spine,_a));
  tilt(b.Spine,SIT.recline*slouch-Math.atan2(up.z,up.y));
  setWorldQuaternion(b.Head,head.premultiply(_q.setFromAxisAngle(_d.set(1,0,0),SIT.nod)));
  for(const [s,side] of [['L',-1],['R',1]]){
    aim(b[s+'_Thigh'],b[s+'_Calf'],new T.Vector3(side*SIT.splay,.05,-1));
    aim(b[s+'_UpperArm'],b[s+'_Forearm'],new T.Vector3(side*.12,-1,.05));
  }
  root.updateMatrixWorld(true);
  // A first height: the hip joints a hand above the cushion, a first depth on the back.
  const hip=pos(b.L_Thigh,new T.Vector3()).add(pos(b.R_Thigh,_a)).multiplyScalar(.5);
  root.position.y+=SEAT.cushionY+.09-hip.y;
  root.position.z+=SEAT.depth*.55-hip.z;
  root.updateMatrixWorld(true);
  centrePelvis(root,b);placeBack(root);
  yield;
  let ankleZ=SIT.ankleZ;
  for(let pass=0;pass<6;pass++){
    for(let i=0;i<6;i++){
      feetOnFloor(b,feet,ankleZ);
      let gap=Infinity;
      eachVertex(root,(v,bone)=>{
        if(SEAT_BONE.test(bone)&&v.z>.04&&v.z<SEAT.depth&&Math.abs(v.x)<.22){const d=v.y-cushionTopAt(v.z);if(d<gap)gap=d;}
      });
      const dy=gap===Infinity?0:-SIT.sink-gap;
      root.position.y+=dy;root.updateMatrixWorld(true);
      placeBack(root);centrePelvis(root,b);
      yield;
      if(Math.abs(dy)<.0007)break;
    }
    feetOnFloor(b,feet,ankleZ);root.updateMatrixWorld(true);
    // Long thighs: tuck the feet back (the knees drop) until nothing reaches the row ahead.
    if(frontBelow(root)>=SIT.kneeFront||ankleZ>=.06)break;
    ankleZ+=.025;
  }
  yield;
  layLap(b);
  for(const s of ['L','R'])curlFingers(b,s,.45);
  root.updateMatrixWorld(true);
  const rig={root,bones:b,ankleZ,slouch};
  return {rig,measures:measureRoot(root)};
}

/** The standing idle: origin between the feet, soles on y = 0, facing -z. Returns the measures. */
export function standRocketbox(root){
  const b=rocketboxBones(root);
  const parent=detach(root);
  root.position.set(0,0,0);root.quaternion.identity();root.updateMatrixWorld(true);
  let low=Infinity;eachVertex(root,(v,bone)=>{if(SOLE.test(bone)&&v.y<low)low=v.y;});
  const mid=pos(b.L_Foot,new T.Vector3()).add(pos(b.R_Foot,_a)).multiplyScalar(.5);
  root.position.set(-mid.x,-low,-mid.z);root.updateMatrixWorld(true);
  const measures=measureRoot(root);
  parent?.add(root);
  return measures;
}

const _bm=new T.Matrix4(),_mw=new T.Matrix4(),_v=new T.Vector3(),_n=new T.Vector3(),_nm=new T.Matrix3();
/**
 * CPU-skin `mesh` (a SkinnedMesh) at its current pose into a static BufferGeometry with
 * position, normal and uv (and the index), in the frame of the parent of its topmost ancestor
 * (the scene root's parent: the seat frame for a root posed by seatRocketbox).
 */
export function bakeSkinned(mesh){
  let top=mesh;while(top.parent)top=top.parent;
  top.updateMatrixWorld(true);
  mesh.skeleton.update();
  const bones=mesh.skeleton.boneMatrices,pa=mesh.geometry.getAttribute('position'),na=mesh.geometry.getAttribute('normal');
  const si=mesh.geometry.getAttribute('skinIndex'),sw=mesh.geometry.getAttribute('skinWeight'),n=pa.count;
  // world = matrixWorld * bindMatrixInverse * sum(w * boneMatrix) * bindMatrix * p
  const A=new T.Matrix4().multiplyMatrices(mesh.matrixWorld,mesh.bindMatrixInverse),Bm=mesh.bindMatrix;
  const outP=new Float32Array(n*3),outN=na?new Float32Array(n*3):null,e=new Float32Array(16),blend=_bm.elements;
  for(let i=0;i<n;i++){
    e.fill(0);
    for(let k=0;k<4;k++){
      const w=sw.getComponent(i,k);if(!w)continue;
      const o=si.getComponent(i,k)*16;
      for(let j=0;j<16;j++)e[j]+=w*bones[o+j];
    }
    for(let j=0;j<16;j++)blend[j]=e[j];
    _mw.multiplyMatrices(A,_bm).multiply(Bm);
    _v.fromBufferAttribute(pa,i).applyMatrix4(_mw);
    outP[i*3]=_v.x;outP[i*3+1]=_v.y;outP[i*3+2]=_v.z;
    if(na){_nm.getNormalMatrix(_mw);_n.fromBufferAttribute(na,i).applyMatrix3(_nm).normalize();outN[i*3]=_n.x;outN[i*3+1]=_n.y;outN[i*3+2]=_n.z;}
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(outP,3));
  if(outN)g.setAttribute('normal',new T.BufferAttribute(outN,3));else g.computeVertexNormals();
  const uv=mesh.geometry.getAttribute('uv');if(uv)g.setAttribute('uv',uv.clone());
  if(mesh.geometry.index)g.setIndex(mesh.geometry.index.clone());
  for(const grp of mesh.geometry.groups)g.addGroup(grp.start,grp.count,grp.materialIndex);
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}
