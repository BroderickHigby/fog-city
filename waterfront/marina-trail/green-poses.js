// Pose the same adult skeletons used by the walking crowd. Targets are in metres
// in each person's space, looking down -Z, independent of their place on the lawn.
import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

const clamp=T.MathUtils.clamp, tau=Math.PI*2;
const up=new T.Vector3(0,1,0), sideways=new T.Vector3(1,0,0), forward=new T.Vector3(0,0,1);
const activities=new Set(['walk','idle','dance','pushup','laugh','hug','kiss']);

export function createGreenActor(gltf) {
  const root=new T.Group(), pivot=new T.Group(), body=clone(gltf.scene);
  root.add(pivot);pivot.add(body);
  const mixer=new T.AnimationMixer(body);
  const action=name=>{
    const clip=gltf.animations.find(clip=>clip.name===name);
    return clip?mixer.clipAction(clip).setEffectiveWeight(0).play():null;
  };
  const idle=action('idle'), walk=action('walk');
  // Cross-fade into the measured idle frame during contact. The live idle
  // clock continues underneath, so entry and release need no time jump.
  let contactIdle;
  function contactWeight(weight){
    if(weight>0&&idle&&!contactIdle){
      const clip=idle.getClip();
      contactIdle=mixer.clipAction(new T.AnimationClip('kiss-rest',clip.duration,clip.tracks)).play();
      contactIdle.paused=true;
    }
    contactIdle?.setEffectiveWeight(weight);
  }
  idle?.setEffectiveWeight(1);mixer.update(0);
  const bones=new Map();
  body.traverse(bone=>{
    if(bone.isBone)bones.set(bone.name.replace(/^Bip01[ _]/,'').replaceAll(' ','_'),bone);
  });
  const base=new Map(), rot=new T.Quaternion(), parentQ=new T.Quaternion(), anchorQ=new T.Quaternion();
  const anchorInv=new T.Matrix4(), axis=new T.Vector3(), from=new T.Vector3(), to=new T.Vector3();
  const origin=new T.Vector3(), target=new T.Vector3(), elbow=new T.Vector3(), bend=new T.Vector3();
  const upper=new T.Vector3(), lower=new T.Vector3(), offset=new T.Vector3(), scratch=new T.Vector3();
  const point=(name,out)=>{
    const b=bones.get(name);
    b.updateWorldMatrix(true,false);
    return out.setFromMatrixPosition(b.matrixWorld).applyMatrix4(anchorInv);
  };
  function turn(name,direction,radians){
    const b=bones.get(name);
    if(!b)return;
    b.parent.getWorldQuaternion(parentQ).invert();
    axis.copy(direction).applyQuaternion(anchorQ).applyQuaternion(parentQ);
    b.quaternion.premultiply(rot.setFromAxisAngle(axis,radians)).normalize();
  }
  function aim(name,child,goal){
    const b=bones.get(name);
    point(name,from);point(child,to);
    to.sub(from).normalize();from.subVectors(goal,from).normalize();
    b.parent.getWorldQuaternion(parentQ).invert().multiply(anchorQ);
    to.applyQuaternion(parentQ);from.applyQuaternion(parentQ);
    b.quaternion.premultiply(rot.setFromUnitVectors(to,from)).normalize();
  }
  // Solve both arm segments to put the wrist on the lawn or around a partner.
  function reach(side,x,y,z,poleX,poleY,poleZ){
    const a=side+'_UpperArm', f=side+'_Forearm', h=side+'_Hand';
    point(a,origin);point(f,upper);point(h,lower);
    const l1=upper.distanceTo(origin),l2=lower.distanceTo(upper);
    target.set(x,y,z);offset.subVectors(target,origin);
    const d=clamp(offset.length(),Math.abs(l1-l2)+.001,l1+l2-.001);
    offset.normalize();
    bend.set(poleX,poleY,poleZ);bend.addScaledVector(offset,-bend.dot(offset)).normalize();
    const along=(l1*l1-l2*l2+d*d)/(2*d);
    elbow.copy(origin).addScaledVector(offset,along).addScaledVector(bend,Math.sqrt(Math.max(0,l1*l1-along*along)));
    target.copy(origin).addScaledVector(offset,d);
    aim(a,f,elbow);aim(f,h,target);
  }
  const sides=['L','R'], tracked=['Spine1','Spine2','Head','MJaw',
    ...sides.flatMap(s=>['UpperArm','Forearm','Hand','Thigh','Calf','Foot'].map(n=>s+'_'+n))];
  for(const name of tracked)if(bones.has(name))base.set(name,bones.get(name).quaternion.clone());
  const limbs=sides.every(s=>['UpperArm','Forearm','Hand','Foot'].every(n=>bones.has(s+'_'+n)));
  root.updateMatrixWorld(true);
  const headHeight=bones.has('Head')?point('Head',scratch).y:1.55;
  const leftSign=limbs?Math.sign(point('L_UpperArm',scratch).x)||1:1;
  const toeName=s=>bones.has(s+'_Toe0')?s+'_Toe0':s+'_Foot';
  const upperLip='MUpperLip',lowerLip='MBottomLip';
  const hasMouth=bones.has(upperLip)&&bones.has(lowerLip);
  const torso=bones.get('Spine1'),torsoRest=new T.Vector3(),torsoParentInv=new T.Matrix4();
  let adjustedTorso=false;
  function mouthCenter(){
    return point(upperLip,upper).lerp(point(lowerLip,lower),.5);
  }
  const planted=new Map();
  if(limbs){
    // Fix each palm over a patch of grass throughout the repetition. Choose
    // its position from the rig's proportions, including the athletic outfits.
    for(const side of sides){
      const toe=point(toeName(side),new T.Vector3());
      const shoulder=point(side+'_UpperArm',new T.Vector3());
      const elbow=point(side+'_Forearm',new T.Vector3());
      const arm=shoulder.distanceTo(elbow)+point(side+'_Hand',scratch).distanceTo(elbow);
      const length=Math.hypot(shoulder.y-toe.y,shoulder.z-toe.z);
      planted.set(side,{x:shoulder.x+(Math.sign(shoulder.x)||1)*.042,
        z:toe.z-Math.sqrt(Math.max(0,length*length-(arm*.51)**2)),arm});
    }
  }
  function supports(name){return activities.has(name)&&(name==='walk'?!!walk:name==='idle'||(limbs&&bones.has('Head')));}
  let previousCustom=false;
  function update({activity='idle',phase=0,intensity=1,role=0,speed=0,dt=0,partnerHeightDelta=0}={}){
    if(!supports(activity))activity='idle';
    if(previousCustom)for(const [name,q] of base)bones.get(name).quaternion.copy(q);
    if(adjustedTorso){torso.position.copy(torsoRest);adjustedTorso=false;}
    pivot.rotation.set(0,0,0);pivot.position.set(0,0,0);
    const gait=activity==='walk'?clamp(speed/1.05,0,1):0;
    const contact=activity==='kiss'&&hasMouth?clamp(intensity,0,1):0;
    contactWeight(contact);
    idle?.setEffectiveWeight(1-gait-contact);walk?.setEffectiveWeight(gait);
    if(walk)walk.timeScale=clamp(speed/1.2,.45,1.5);
    mixer.update(Math.max(0,dt));
    previousCustom=activity!=='walk'&&activity!=='idle'&&intensity>0;
    if(!previousCustom)return activity;
    root.updateWorldMatrix(true,false);anchorInv.copy(root.matrixWorld).invert();
    root.getWorldQuaternion(anchorQ);
    const k=clamp(intensity,0,1), beat=Math.sin(tau*phase),accent=Math.cos(tau*phase);
    const chuckle=activity==='laugh' ? .5+.32*beat+.18*Math.sin(2*tau*phase+.35) : 0;
    for(const [name,q] of base)q.copy(bones.get(name).quaternion);
    if(activity==='pushup'){
      // Roll around the toes while lowering the chest. The wrists follow the
      // shoulder on the way down, then stay on the ground through each rep.
      const toe=toeName('L');
      point(toe,scratch);const toeY=scratch.y,toeZ=scratch.z;
      point('L_UpperArm',scratch);
      const dy=scratch.y-toeY,dz=scratch.z-toeZ;
      const extension=(.54-.24*beat)*planted.get('L').arm;
      const tilt=Math.atan2(dz,dy)+Math.acos(clamp(extension/Math.hypot(dy,dz),0,1));
      pivot.rotation.x=-tilt*k;
      point(toe,scratch);const newToeZ=scratch.z;
      const lowToe=Math.min(scratch.y,point(toeName('R'),upper).y);
      pivot.position.set(0,(.022-lowToe)*k,toeZ-newToeZ);
      turn('Head',sideways,.25*k);
    }else if(activity==='dance'){
      turn('Spine1',up,.22*beat*k);turn('Spine2',forward,.12*accent*k);
      pivot.position.y=-.028*(1-accent*accent)*k;
    }else if(activity==='laugh'){
      // A double chuckle runs through the ribcage; the feet stay planted.
      turn('Spine1',sideways,-(.10+.27*chuckle)*k);
      turn('Spine2',forward,(role?1:-1)*(.025+.075*chuckle)*k);
      turn('Head',sideways,(.04+.15*accent)*k);
      turn('MJaw',sideways,-(.09+.20*chuckle)*k);
    }else{
      const isKiss=activity==='kiss',delta=clamp(partnerHeightDelta,-.27,.27);
      turn('Spine1',sideways,-(isKiss?.16:.19)*k);
      turn('Head',forward,(isKiss?.50:.11)*k);
      if(isKiss)turn('Head',up,-.10*k);
      turn('Head',sideways,(-delta*.7+.05)*k);
      if(isKiss&&hasMouth&&torso){
        // Both partners meet at the average head height. A small sideways
        // stagger and reciprocal head tilt clear their noses. Move only the
        // upper body so the support feet stay where the walk left them.
        const mouth=mouthCenter();
        const dx=(-.003-mouth.x)*k,dy=clamp(headHeight+delta*.5-.004-mouth.y,-.085,.085)*k;
        torsoRest.copy(torso.position);adjustedTorso=true;
        torso.parent.updateWorldMatrix(true,false);
        torsoParentInv.copy(torso.parent.matrixWorld).invert().multiply(root.matrixWorld);
        origin.set(0,0,0).applyMatrix4(torsoParentInv);
        offset.set(dx,dy,0).applyMatrix4(torsoParentInv).sub(origin);
        torso.position.add(offset);
      }else{
        pivot.position.y=(delta<0?delta*.46:Math.min(.035,delta*.3))*k;
        pivot.position.x=.065*k;
      }
    }
    for(const side of sides){
      const sign=side==='L'?leftSign:-leftSign;
      const hand=side+'_Hand';point(hand,scratch);
      const hx=scratch.x,hy=scratch.y,hz=scratch.z;
      point(side+'_UpperArm',scratch);
      const sy=scratch.y;
      if(activity==='pushup'){
        const support=clamp((k-.42)/.58,0,1);
        const palm=planted.get(side);
        reach(side,T.MathUtils.lerp(hx,palm.x,k),T.MathUtils.lerp(hy,.042,support),
          T.MathUtils.lerp(hz,palm.z,k),sign*.65,.1,1);
        const finger=side+'_Finger22';
        if(bones.has(finger)){
          point(hand,origin);point(finger,upper);
          target.copy(origin).addScaledVector(offset.subVectors(upper,origin),1-k);
          target.y-=.023*k;target.z-=.16*k;
          aim(hand,finger,target);
        }
      }else if(activity==='hug'||activity==='kiss'){
        const hug=activity==='hug';
        const targetY=sy-(hug?.085:.16)+(role===0?.035:-.035)+clamp(partnerHeightDelta,-.24,.24)*.45;
        reach(side,T.MathUtils.lerp(hx,sign*(hug?.15:.20),k),T.MathUtils.lerp(hy,targetY,k),
          T.MathUtils.lerp(hz,hug?-.53:-.33,k),sign,0,-.12);
      }else{
        const wave=beat*sign;
        if(activity==='dance'){
          turn(side+'_Thigh',sideways,-(.13+.12*wave)*k);
          turn(side+'_Calf',sideways,(.24+.22*wave)*k);
          reach(side,T.MathUtils.lerp(hx,sign*(.40+.07*accent),k),T.MathUtils.lerp(hy,sy-.16+.25*wave,k),
            T.MathUtils.lerp(hz,-.20-.13*accent*sign,k),sign,-.3,.2);
        }else{
          // One adult stifles a laugh, the other laughs openly toward the first.
          // Both rest the spare hand across the belly instead of mirroring fists.
          const gesturing=side===(role?'R':'L');
          const mouth=gesturing&&role===0;
          const landmark=mouth&&bones.has('MUpperLip')?'MUpperLip':mouth?'Head':'Spine1';
          point(landmark,scratch);
          const lx=scratch.x,ly=scratch.y,lz=scratch.z;
          let x=lx+sign*.10,y=ly-.025,z=lz-.18;
          if(mouth){x=lx+sign*.095;y=ly-.10;z=lz-.065;}
          else if(gesturing){x=sign*(.28+.09*chuckle);y=sy-.27+.17*chuckle;z=-.28-.09*chuckle;}
          reach(side,T.MathUtils.lerp(hx,x,k),T.MathUtils.lerp(hy,y,k),T.MathUtils.lerp(hz,z,k),sign,-.65,.20);
          const finger=side+'_Finger22';
          if(bones.has(finger)&&(!gesturing||mouth)){
            point(finger,target);
            upper.set(mouth?lx+sign*.018:lx-sign*.045,mouth?ly+.005:ly-.035,lz-(mouth?.028:.19));
            target.lerp(upper,k);aim(hand,finger,target);
          }
        }
      }
    }
    return activity;
  }
  function kissReach(partnerHeightDelta,role){
    if(!supports('kiss')||!hasMouth||!torso)return null;
    update({activity:'kiss',role,partnerHeightDelta});
    const reach=-mouthCenter().z;
    // The production outfits share a skeleton but have different lip meshes.
    // Measure the posed skin once when the pair is placed, outside the frame loop.
    root.updateMatrixWorld(true);
    let surface=-Infinity;
    body.traverse(mesh=>{
      if(!mesh.isSkinnedMesh)return;
      const {skinIndex,skinWeight}=mesh.geometry.attributes;
      const lips=mesh.skeleton.bones.map(b=>/lip/i.test(b.name));
      if(!lips.some(Boolean))return;
      for(let i=0;i<skinIndex.count;i++){
        let weight=0;
        for(let j=0;j<4;j++)if(lips[skinIndex.getComponent(i,j)])weight+=skinWeight.getComponent(i,j);
        if(weight<.29)continue;
        mesh.getVertexPosition(i,scratch).applyMatrix4(mesh.matrixWorld).applyMatrix4(anchorInv);
        surface=Math.max(surface,-scratch.z);
      }
    });
    update({activity:'idle'});
    return Number.isFinite(surface)?(reach+surface)*.5:reach;
  }
  return {root,headHeight,supports,update,kissReach,dispose(){mixer.stopAllAction();mixer.uncacheRoot(body);
    const skeletons=new Set();body.traverse(o=>{if(o.isSkinnedMesh)skeletons.add(o.skeleton);});
    for(const skeleton of skeletons)skeleton.dispose();
  }};
}
