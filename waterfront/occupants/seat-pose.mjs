// Seated poses for the waterfront cab's occupants, solved on the Rocketbox skeleton
// (public/models/crowd, Bip01_* bones). Pure three.js math: no DOM, network or clock.
//
// One shared description of each seat (SEATS) is solved per character once, when it loads.
// From the character's own standing idle (so roll, proportions and scale stay its own) the spine
// and head are aimed in the cab frame and the back rests just into the seat back. The fare sits
// on the real rear cushion (buttocks CABIN.rearRight.sinkM into it), with shoes flat on the
// footwell mats and toes in the pocket under the front seat. The driver's hair is set under the
// headliner (the driver's seat below the belt is not modelled) and the arms are a two-bone IK
// onto the real steering-wheel rim. Each frame only the arms and the head move: nothing is baked
// into a new mesh, and no new asset is needed.
//
// Cab frame (cab.glb, waterfront/assets/cab/generate_cab.py, the `body` group in vehicle.js):
// metres, +Y up, -Z forward, +X right, floor at y = 0. Blender (x, y, z) is glTF (x, z, -y).
import * as T from 'three';

const deepFreeze=o=>{for(const v of Object.values(o))if(v&&typeof v==='object')deepFreeze(v);return Object.freeze(o);};

// ---------------------------------------------------------------- the cab's contract (cab.glb)
/**
 * cab.glb root `extras.cabin` (generate_cab.py seat_contract()): the numbers this pose uses, in
 * the glTF model frame. 2D points are [y, z] on the seat's centre plane; ceiling points are
 * [z, y]. occupants.spec-node.mjs fails if the GLB says otherwise.
 */
export const CABIN=deepFreeze({
  rearRight:{
    seatX:.43,
    cushion:{bight:[.356,.8831],flatTo:[.42,.52],frontEdge:[.4288,.47],angleDeg:10},
    hip:[.43,.4478,.7596],sinkM:.025,
    back:{line:[[.356,.8831],[.9618,.9921]]},
    head:{ceiling:[[.3,1.4319],[.5,1.4319],[.7,1.4319],[.9,1.4319],[.95,1.4016],[1,1.3551],[1.05,1.3086],[1.1,1.262]]},
    floor:{matTopY:.2715,matX:[.13,.67],matZ:[-.208,.465]},
    feet:{partitionZ:.25,kneeRecess:{trimZ:.222,y:[.6,.86]},toeSpace:{z:[-.02,.21],roofY:.6},
      toePocket:{x:[0,.8],z:[-.22,-.02],roofY:.43},sideTrimX:.8},
  },
  driver:{seatX:-.37,back:{line:[[.9484,.0703],[1.2007,.1332]]},headlinerY:1.4364},
});

/**
 * cab.glb node `steering_wheel` extras: the rim's pivot, its rest tilt about X, and the turn
 * vehicle.js applies (`rotation.z = radPerSteer * car.steer`).
 *
 * Sign convention, one rule for the rim and the hands:
 * - A rim angle is measured in the wheel's own plane: 0 is 3 o'clock (node local +X), PI/2 is
 *   12 o'clock (local +Y). It grows counter-clockwise as the driver sees the wheel.
 * - The node turns about its local +Z, the column, which points at the driver. A positive
 *   `rotation.z` is counter-clockwise to the driver: a left turn.
 * - `car.steer` is the front-wheel angle, + to the right. radPerSteer is -0.75, so a right turn
 *   (car.steer > 0) gives a negative `rotation.z`: the rim turns clockwise. Full lock (0.6)
 *   turns it 0.45 rad (25.8 degrees).
 * - A hand at rest angle g is at g + radPerSteer * steer after the turn (gripAngles), the same
 *   point of the rim, so the palms ride the rim with no slip.
 */
export const STEERING_WHEEL=deepFreeze({pivot:[-.37,1,-.5],restTiltX:-.607445,radPerSteer:-.75,maxSteer:.6,
  rimRadius:.18,rimTube:.014});
const TILT=STEERING_WHEEL.restTiltX;
/** The rim in the cab frame: the node's pivot and its local axes at rest (+Z normal, +X right, +Y up). */
export const WHEEL=deepFreeze({
  center:[...STEERING_WHEEL.pivot],
  /** Unit normal toward the driver: the node's local +Z (the column). */
  normal:[0,-Math.sin(TILT),Math.cos(TILT)],
  /** In the rim plane: right is 3 o'clock (local +X), up is 12 o'clock (local +Y). */
  right:[1,0,0],
  up:[0,Math.cos(TILT),Math.sin(TILT)],
  radius:STEERING_WHEEL.rimRadius,tube:STEERING_WHEEL.rimTube,
});
/** Rim angle (rad, 0 = 3 o'clock, PI/2 = 12 o'clock) of each hand on a straight road: "ten past nine". */
export const GRIP=Object.freeze({left:Math.PI-0.18,right:0.18});
/** Clockwise hand travel round the rim per radian of car.steer: -STEERING_WHEEL.radPerSteer. */
export const HANDS_PER_STEER=-STEERING_WHEEL.radPerSteer;
/** The rim's turn for car.steer: the node's rotation.z (rad, + counter-clockwise to the driver). */
export function rimTurn(steer){return STEERING_WHEEL.radPerSteer*(steer||0);}
/** Rim angles of the two hands for car.steer: they turn with the rim (a right turn is clockwise). */
export function gripAngles(steer){
  const turn=rimTurn(steer);
  return {left:GRIP.left+turn,right:GRIP.right+turn};
}

const RAD=Math.PI/180;
/** A seat-back face [y, z] line as z = z0 + (y - y0) * dzdy (it leans back as it rises). */
function backLine([[y0,z0],[y1,z1]]){return Object.freeze({y0,z0,dzdy:(z1-z0)/(y1-y0)});}
export const FRONT_BACK=backLine(CABIN.driver.back.line);
export const REAR_BACK=backLine(CABIN.rearRight.back.line);
/** z of a seat-back face at height y. */
export const backZAt=(line,y)=>line.z0+(y-line.y0)*line.dzdy;
/** Height of the rear cushion's flat top at z (it rises CABIN angleDeg toward the front). */
export function cushionTopAt(z,c=CABIN.rearRight.cushion){
  return c.bight[0]+(c.bight[1]-z)*Math.tan(c.angleDeg*RAD);
}
/** Height of the first surface over the fare's seat at z: the headliner, then the backlight glass. */
export function ceilingAt(z){
  const c=CABIN.rearRight.head.ceiling;
  if(z<=c[0][0])return c[0][1];
  for(let i=1;i<c.length;i++)if(z<=c[i][0]){const [z0,y0]=c[i-1],[z1,y1]=c[i];return y0+(y1-y0)*(z-z0)/(z1-z0);}
  return c.at(-1)[1];
}
/**
 * The lower body's underside (generate_cab.py BODY sill and arch_floor): 0.23 m between the
 * axles, rising over each axle (z = -1.35, +1.35) on a 0.405 m arc centred 0.345 m up.
 */
export function floorPanAt(z){
  let y=.23;
  for(const axle of [-1.35,1.35]){const d=z-axle;if(Math.abs(d)<.405)y=Math.max(y,.345+Math.sqrt(.405*.405-d*d));}
  return y;
}

/**
 * Seats in the cab frame. x is the seat centre; back the seat-back line, with sink (how far the
 * back presses into it) measured at height backY, and optionally maxSink, the deepest anything
 * may press into it between the backRange heights; lean the backward angle of each spine
 * segment (rad); arms 'wheel' or 'lap'.
 * - driver: headTop is the height of the top of the hair (the headliner is 1.436 m); the legs
 *   reach a fixed ankle point inside the closed lower body.
 * - rearRight: sit 'cushion' puts the buttocks CABIN sinkM into the cushion (the height then
 *   follows each character's own build); feet 'mats' rests the shoes flat on the mats with the
 *   ankles at ankleZ, so the toes reach into the pocket under the front seat.
 */
export const SEATS=deepFreeze({
  driver:{id:'driver',x:CABIN.driver.seatX,headTop:1.385,back:FRONT_BACK,sink:.03,backY:1.10,
    lean:[.32,.16,0],neck:-.12,head:-.16,splay:.09,ankle:{y:.37,z:-.70},toe:-.55,arms:'wheel',curl:1.1},
  rearRight:{id:'rearRight',x:CABIN.rearRight.seatX,sit:'cushion',back:REAR_BACK,sink:.012,backY:.78,
    maxSink:.03,backRange:[CABIN.rearRight.back.line[0][0],CABIN.rearRight.back.line[1][0]],
    lean:[.30,.14,.02],neck:-.08,head:-.14,splay:.12,feet:'mats',ankleZ:.07,arms:'lap',curl:.45},
});
/** Use the selected cab's curbside seat, retaining the sedan default for older models. */
export function passengerSeatFor(cabin){
  const bucket=cabin?.frontRight??cabin?.rearRight;
  if(!bucket)return SEATS.rearRight;
  return {...SEATS.rearRight,id:cabin.frontRight?'frontRight':'rearRight',x:bucket.seatX,contract:bucket,ankleZ:bucket.feet?.ankleZ??SEATS.rearRight.ankleZ,
    back:backLine(bucket.back.line),backRange:bucket.back.line.map(([height])=>height)};
}
/** The fare's hair stays at least this far under the ceiling (the cushion takes up the rest). */
export const HEADROOM=.01;
/** The seated ankle joint sits this much higher than standing, so the soles clear the mats. */
const ANKLE_LIFT=.012;

// ---------------------------------------------------------------- bone helpers
const SPINE=['Spine','Spine1','Spine2','Neck','Head'];
const LIMB=s=>[s+'_Thigh',s+'_Calf',s+'_Foot',s+'_Toe0',s+'_Clavicle',s+'_UpperArm',s+'_Forearm',s+'_Hand',
  s+'_Finger0',s+'_Finger01',s+'_Finger02',s+'_Finger2',
  ...[1,2,3,4].flatMap(f=>[s+'_Finger'+f,s+'_Finger'+f+'1',s+'_Finger'+f+'2'])];
const NAMES=['Pelvis',...SPINE,...LIMB('L'),...LIMB('R')];

/** The Rocketbox bones under `root`, keyed without the Bip01_ prefix; throws on a different rig. */
export function rocketboxBones(root){
  const out={};
  for(const n of NAMES){
    const bone=root.getObjectByName('Bip01_'+n);
    if(!bone)throw Error('Not a Rocketbox skeleton: missing Bip01_'+n);
    out[n]=bone;
  }
  return out;
}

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
/** Turn a bone about the world +Y axis by `yaw` (rad, + turns left), keeping the rest of its pose. */
function yawBone(bone,yaw){
  if(!yaw)return;
  _q.setFromAxisAngle(_d.set(0,1,0),yaw);
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false,true);
}
function curlFingers(b,s,curl){
  for(const f of [1,2,3,4]){
    const k=curl*(1+.08*(f-1));
    b[s+'_Finger'+f].rotateZ(k*.85);b[s+'_Finger'+f+'1'].rotateZ(k*1.1);b[s+'_Finger'+f+'2'].rotateZ(k*.8);
  }
  b[s+'_Finger01'].rotateZ(curl*.35);b[s+'_Finger02'].rotateZ(curl*.3);
  b[s+'_Hand'].updateWorldMatrix(false,true);
}

/**
 * Two-bone IK: shoulder `upper`, elbow `fore`, wrist `hand` reach `target`; the elbow bends
 * toward `pole` (a world direction from the shoulder). Out of reach, the arm points at it.
 */
const _s=new T.Vector3(),_to=new T.Vector3(),_pv=new T.Vector3(),_elbow=new T.Vector3();
function reach(upper,fore,hand,target,pole){
  pos(upper,_s);const la=pos(fore,_d).distanceTo(_s),lb=pos(hand,_e).distanceTo(_d);
  _to.subVectors(target,_s);
  const d=Math.min(Math.max(_to.length(),Math.abs(la-lb)+1e-3),la+lb-1e-3);
  _to.normalize();_pv.copy(pole).addScaledVector(_to,-_to.dot(pole)).normalize();
  const cosA=(la*la+d*d-lb*lb)/(2*la*d),sinA=Math.sqrt(Math.max(0,1-cosA*cosA));
  _elbow.copy(_to).multiplyScalar(la*cosA).addScaledVector(_pv,la*sinA);
  aim(upper,fore,_elbow);
  aim(fore,hand,_e.copy(target).sub(pos(fore,_d)));
}

// ---------------------------------------------------------------- the wheel
const V=a=>new T.Vector3(...a);
const WC=V(WHEEL.center),WN=V(WHEEL.normal),WR=V(WHEEL.right),WU=V(WHEEL.up);
/** The rim's centre-line point at angle `a` (into `out`), in the cab frame. */
export function rimPoint(a,out=new T.Vector3()){
  return out.copy(WC).addScaledVector(WR,Math.cos(a)*WHEEL.radius).addScaledVector(WU,Math.sin(a)*WHEEL.radius);
}

const _grip=new T.Vector3(),_x=new T.Vector3(),_y=new T.Vector3(),_w=new T.Vector3(),_pole=new T.Vector3(),_r=new T.Vector3();
/** The palm point is this far along the hand (x) and toward the palm (y) from the wrist joint. */
export const PALM=Object.freeze({along:.085,in:.03});
/**
 * A hand on the rim at angle `ang`: x along the hand (wrist to knuckles: forward through the
 * rim plane, a little toward the hub), y the palm normal (toward the hub), w the wrist joint.
 */
function gripFrame(ang,x,y,w){
  rimPoint(ang,_grip);
  _r.subVectors(_grip,WC).normalize();
  x.copy(WN).negate().multiplyScalar(.75).addScaledVector(_r,-.66).normalize();
  y.copy(_r).negate();y.addScaledVector(x,-x.dot(y)).normalize();
  w.copy(_grip).addScaledVector(x,-PALM.along).addScaledVector(y,-PALM.in);
}
/** The palm point of a posed hand bone (world frame), the point that grips the rim. */
export function palmPoint(hand,out=new T.Vector3()){
  const e=hand.matrixWorld.elements;
  return hand.getWorldPosition(out).addScaledVector(_a.set(e[0],e[1],e[2]).normalize(),PALM.along)
    .addScaledVector(_b.set(e[4],e[5],e[6]).normalize(),PALM.in);
}

// ---------------------------------------------------------------- skinned extents
const _v=new T.Vector3();
/** Each skinned vertex's lead bone (the one with the largest weight), cached per geometry. */
const LEADS=new WeakMap();
function leads(o){
  let l=LEADS.get(o.geometry);
  if(!l){
    const si=o.geometry.getAttribute('skinIndex'),sw=o.geometry.getAttribute('skinWeight');
    l=new Uint16Array(si.count);
    for(let i=0;i<si.count;i++){let lead=0,w=-1;for(let k=0;k<4;k++){const wk=sw.getComponent(i,k);if(wk>w){w=wk;lead=si.getComponent(i,k);}}l[i]=lead;}
    LEADS.set(o.geometry,l);
  }
  return l;
}
/** Every posed vertex in the parent (cab) frame, with the name of its lead bone (Bip01_...). */
export function eachVertex(root,fn){
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    const n=o.geometry.getAttribute('position').count,lead=leads(o),bones=o.skeleton.bones;
    for(let i=0;i<n;i++){o.getVertexPosition(i,_v);_v.applyMatrix4(o.matrixWorld);fn(_v,bones[lead[i]].name);}
  });
}
const ARM=/Clavicle|UpperArm|Forearm|Hand|Finger/;
const LOWER_LIMB=/Calf|Foot|Toe|Forearm|Hand|Finger/;
const SEAT_BONE=/Pelvis$|Thigh$|_Spine$/;
const SOLE=/L_Foot|L_Toe/;

// ---------------------------------------------------------------- the solver
/** The standing idle's ankle height over its lowest shoe vertex, and the sole's pitch (rad). */
function standingFeet(root,b){
  root.updateMatrixWorld(true);
  const ankle=pos(b.L_Foot,new T.Vector3()),toe=pos(b.L_Toe0,new T.Vector3());
  let low=Infinity;eachVertex(root,(v,bone)=>{if(SOLE.test(bone)&&v.y<low)low=v.y;});
  return {ankle:ankle.y-low,pitch:Math.atan2(toe.y-ankle.y,Math.hypot(toe.x-ankle.x,toe.z-ankle.z))};
}
/** Spine, head and provisional limbs from the idle, then a first height for the seat. */
function seatTorso(root,b,seat){
  root.position.set(0,0,0);root.quaternion.identity();root.updateMatrixWorld(true);
  const dir=(lean)=>new T.Vector3(0,Math.cos(lean),Math.sin(lean));
  // Spine: three segments leaning back by seat.lean, then the neck and the head held upright.
  aim(b.Spine,b.Spine1,dir(seat.lean[0]));
  aim(b.Spine1,b.Spine2,dir(seat.lean[1]));
  aim(b.Spine2,b.Neck,dir(seat.lean[2]));
  aim(b.Neck,b.Head,dir(seat.neck));
  // The head's own axis (local X) points up through the crown.
  orient(b.Head,dir(seat.head),new T.Vector3(0,-Math.sin(seat.head),Math.cos(seat.head)).negate());
  // Thighs forward and a little apart for now (the legs are solved last); arms along the body.
  for(const [s,side] of [['L',-1],['R',1]]){
    aim(b[s+'_Thigh'],b[s+'_Calf'],new T.Vector3(side*seat.splay,.3,-1));
    aim(b[s+'_UpperArm'],b[s+'_Forearm'],new T.Vector3(side*.12,-1,.05));
  }
  root.updateMatrixWorld(true);
  if(seat.headTop!=null){
    // The hair's top at seat.headTop (a seat-height adjustment for every build).
    let top=-Infinity;eachVertex(root,v=>{if(v.y>top)top=v.y;});
    root.position.y+=seat.headTop-top;
  }else{
    // A first guess: the hip joints at the contract's hip height (sitOnCushion refines it).
    const hip=pos(b.L_Thigh,new T.Vector3()).add(pos(b.R_Thigh,_a)).multiplyScalar(.5);
    root.position.y+=(seat.contract??CABIN.rearRight).hip[1]-hip.y;
  }
  root.position.x=seat.x;
  root.updateMatrixWorld(true);
}
/**
 * Fore-aft: the back (not the arms) just `seat.sink` into the seat back at height backY. With
 * seat.maxSink, nothing (buttocks in the bight, long hair) goes deeper than that into the face
 * between seat.backRange heights: the rear squab is only 45 mm thick.
 */
function placeBack(root,seat){
  let back=-Infinity,deep=-Infinity;
  const [lo,hi]=seat.backRange??[0,0],check=seat.maxSink!=null;
  eachVertex(root,(v,bone)=>{
    if(ARM.test(bone))return;
    if(Math.abs(v.y-seat.backY)<.05&&Math.abs(v.x-seat.x)<.16&&v.z>back)back=v.z;
    if(check&&v.y>lo&&v.y<hi&&Math.abs(v.x-seat.x)<.3){const d=v.z-backZAt(seat.back,v.y);if(d>deep)deep=d;}
  });
  if(back===-Infinity)return;
  let shift=backZAt(seat.back,seat.backY)+seat.sink-back;
  if(check&&deep+shift>seat.maxSink)shift=seat.maxSink-deep;
  root.position.z+=shift;
  root.updateMatrixWorld(true);
}
/** Nothing under the floor pan: over a rear arch slide forward, over a front arch back. */
function clearFloorPan(root){
  for(const dir of [-1,1]){
    let shift=0;
    for(;shift<.16;shift+=.005){
      let clear=true;
      eachVertex(root,(v,bone)=>{if(clear&&v.y<.75&&Math.sign(v.z)===-dir&&!LOWER_LIMB.test(bone)&&v.y<floorPanAt(v.z+dir*shift)+.01)clear=false;});
      if(clear)break;
    }
    root.position.z+=dir*shift;root.updateMatrixWorld(true);
  }
}
/** Shoes flat on the mats: each ankle at ankleZ, its own height over the mats, the sole at its own pitch. */
function feetOnMats(b,seat,feet,ankleZ=seat.ankleZ){
  const y=(seat.contract??CABIN.rearRight).floor.matTopY+feet.ankle+ANKLE_LIFT;
  for(const [s,side] of [['L',-1],['R',1]]){
    reach(b[s+'_Thigh'],b[s+'_Calf'],b[s+'_Foot'],new T.Vector3(seat.x+side*.11,y,ankleZ),new T.Vector3(side*.12,1,-.35).normalize());
    aim(b[s+'_Foot'],b[s+'_Toe0'],new T.Vector3(side*.05,Math.sin(feet.pitch),-Math.cos(feet.pitch)));
  }
}
/**
 * The fare on the real cushion: buttocks CABIN sinkM into it and the back on the seat back, then
 * the hair kept HEADROOM under the ceiling (the buttocks go deeper rather than the head through).
 */
function sitOnCushion(root,b,seat,feet){
  const contract=seat.contract??CABIN.rearRight;
  const {sinkM,cushion}=contract,front=cushion.flatTo[1],rear=cushion.bight[1];
  for(let i=0;i<6;i++){
    feetOnMats(b,seat,feet);
    let gap=Infinity;
    eachVertex(root,(v,bone)=>{if(SEAT_BONE.test(bone)&&v.z>front&&v.z<rear&&Math.abs(v.x-seat.x)<.22){const d=v.y-cushionTopAt(v.z,cushion);if(d<gap)gap=d;}});
    const dy=-sinkM-gap;
    root.position.y+=dy;root.updateMatrixWorld(true);
    placeBack(root,seat);
    if(Math.abs(dy)<.001)break;
  }
  if(!contract.head.open){
    let room=Infinity;eachVertex(root,v=>{room=Math.min(room,ceilingAt(v.z)-v.y);});
    if(room<HEADROOM){root.position.y-=Math.min(.02,HEADROOM-room);root.updateMatrixWorld(true);}
  }
  feetOnMats(b,seat,feet);
  // Tuck the feet of longer-legged riders just enough to clear the sedan's divider.
  if(!contract.head.open && contract.feet){
    root.updateMatrixWorld(true);
    const {kneeRecess,toeSpace,partitionZ}=contract.feet;
    let clearance=Infinity;
    eachVertex(root,(v,bone)=>{
      if(v.z<.6&&v.y>toeSpace.roofY&&/Thigh|Calf/.test(bone)){
        clearance=Math.min(clearance,v.z-(v.y<kneeRecess.y[1]?kneeRecess.trimZ:partitionZ));
      }
    });
    if(clearance<.016)feetOnMats(b,seat,feet,seat.ankleZ+.012);
  }
}
/**
 * Seat the character `root` (a Rocketbox glTF scene, facing -Z, feet at its origin, already
 * in its standing idle) in `seat`. Moves `root` within its parent's frame, which must be the
 * cab frame. The character keeps its own scale. Returns the rig that `pose()` drives each frame.
 */
export function seatCharacter(root,seat){
  const b=rocketboxBones(root);
  const parent=detach(root);
  root.position.set(0,0,0);root.quaternion.identity();root.updateMatrixWorld(true);
  const feet=seat.feet==='mats'?standingFeet(root,b):null;
  seatTorso(root,b,seat);
  placeBack(root,seat);
  if(seat.sit==='cushion')sitOnCushion(root,b,seat,feet);
  else clearFloorPan(root);
  if(seat.arms==='wheel')reachWheel(b,root);
  if(!feet){
    // Legs to a fixed ankle point (inside the closed lower body, behind the front arches), the
    // knees rising as they must.
    for(const [s,side] of [['L',-1],['R',1]]){
      const ankle=new T.Vector3(seat.x+side*.11,seat.ankle.y,seat.ankle.z);
      reach(b[s+'_Thigh'],b[s+'_Calf'],b[s+'_Foot'],ankle,new T.Vector3(side*.12,1,-.35).normalize());
      aim(b[s+'_Foot'],b[s+'_Toe0'],new T.Vector3(side*.05,Math.sin(seat.toe),-Math.cos(seat.toe)));
    }
  }
  root.updateMatrixWorld(true);
  const rig={seat,root,bones:b,rest:new Map(),time:0,steer:0};
  const moving=['Head','L_UpperArm','L_Forearm','L_Hand','R_UpperArm','R_Forearm','R_Hand'];
  if(seat.arms==='lap')layLap(rig);
  for(const n of moving)rig.rest.set(n,b[n].quaternion.clone());
  for(const s of ['L','R'])curlFingers(b,s,seat.curl);
  pose(rig,0,0);
  parent?.add(root);
  return rig;
}
/**
 * The driver brings the shoulders forward a little, then the seat slides forward (at most
 * MAX_SLIDE) until both hands reach the rim at full lock with the arms not quite straight.
 */
const MAX_SLIDE=.10;
function reachWheel(b,root){
  for(const s of ['L','R']){
    const c=b[s+'_Clavicle'],d=pos(b[s+'_UpperArm'],new T.Vector3()).sub(pos(c,_d)).normalize();
    aim(c,b[s+'_UpperArm'],d.add(new T.Vector3(0,.02,-.24)));
  }
  root.updateMatrixWorld(true);
  let need=0;
  const lock=STEERING_WHEEL.maxSteer;
  for(const steer of [-lock,0,lock]){
    const a=gripAngles(steer);
    for(const [s,ang] of [['L',a.left],['R',a.right]]){
      const sh=pos(b[s+'_UpperArm'],new T.Vector3()),arm=sh.distanceTo(pos(b[s+'_Forearm'],_d))+_d.distanceTo(pos(b[s+'_Hand'],_e));
      gripFrame(ang,_x,_y,_w);
      need=Math.max(need,sh.distanceTo(_w)-.985*arm);
    }
  }
  root.position.z-=Math.min(MAX_SLIDE,need);root.updateMatrixWorld(true);
}
/** Solving reads world transforms: detach the root so "world" is its parent's (the cab) frame. */
function detach(root){const parent=root.parent;parent?.remove(root);return parent;}

/** Rider's hands rest on the thighs, near the knees. */
function layLap(rig){
  const b=rig.bones;
  for(const [s,side] of [['L',-1],['R',1]]){
    const hip=pos(b[s+'_Thigh'],new T.Vector3()),knee=pos(b[s+'_Calf'],new T.Vector3());
    const target=hip.lerp(knee,.62).add(new T.Vector3(-side*.02,.09,0));
    reach(b[s+'_UpperArm'],b[s+'_Forearm'],b[s+'_Hand'],target,new T.Vector3(side*.5,-.3,.8).normalize());
    const along=new T.Vector3().subVectors(knee,pos(b[s+'_Hand'],new T.Vector3())).setY(-.25);
    orient(b[s+'_Hand'],along,new T.Vector3(0,-1,0));
  }
}

/**
 * Pose the moving bones for this frame: the driver's hands on the rim at `steer` (car.steer, the
 * same value vehicle.js turns the rim with) and a glance into the turn; the rider's slow look
 * about. `dt` only advances the rider's look.
 */
export function pose(rig,steer,dt){
  const {bones:b,seat}=rig;
  const parent=detach(rig.root);
  for(const [n,q] of rig.rest)b[n].quaternion.copy(q);
  rig.root.updateMatrixWorld(true);
  rig.time+=Math.max(0,dt||0);
  if(seat.arms==='wheel'){
    rig.steer=steer||0;
    const a=gripAngles(rig.steer);
    for(const [s,side,ang] of [['L',-1,a.left],['R',1,a.right]]){
      gripFrame(ang,_x,_y,_w);
      _pole.set(side*0.79,-0.79,.35).normalize();
      reach(b[s+'_UpperArm'],b[s+'_Forearm'],b[s+'_Hand'],_w,_pole);
      orient(b[s+'_Hand'],_x,_y);
    }
    // The driver glances into a turn (a right turn looks right).
    const look=-Math.max(-.5,Math.min(.5,rig.steer*.55));
    yawBone(b.Head,look);
  }else{
    const t=rig.time;
    const look=.28*Math.sin(t*.21)+.14*Math.sin(t*.57+1.3)-.18;
    yawBone(b.Head,look);
  }
  parent?.add(rig.root);
}
