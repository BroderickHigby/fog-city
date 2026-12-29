// node --test waterfront/occupants/occupants.spec-node.mjs
// The cab's occupants against the real assets: the driver and every character a fare can wear,
// seated by seat-pose.mjs and checked vertex by vertex against cab.glb's own triangles and its
// exported seat contract (extras.cabin): the fare on the cushion with shoes on the footwell mats,
// under the headliner and behind the partition; nothing through the roof, glass, pillars, doors,
// dash or partition, nothing out of the back of a seat. The driver's palms stay on the real
// steering_wheel node as vehicle.js turns it. The rider list is kept in step with the
// promenade's walkers. GLB images are dropped before parsing (no DOM in Node).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {SEATS,CABIN,STEERING_WHEEL,WHEEL,GRIP,HEADROOM,seatCharacter,pose,gripAngles,rimTurn,rimPoint,palmPoint,
  passengerSeatFor,floorPanAt,cushionTopAt,ceilingAt,backZAt,REAR_BACK,FRONT_BACK,eachVertex} from './seat-pose.mjs';
import {RIDER_FILES,DRIVER_FILE,riderFileFor,createOccupants,waitedFor} from './index.js';

const root=new URL('../../',import.meta.url);
function withoutImages(buf){
  const len=buf.readUInt32LE(12),json=JSON.parse(buf.subarray(20,20+len).toString());
  delete json.images;delete json.textures;delete json.samplers;
  for(const m of json.materials??[]){delete m.pbrMetallicRoughness?.baseColorTexture;delete m.pbrMetallicRoughness?.metallicRoughnessTexture;delete m.normalTexture;delete m.occlusionTexture;delete m.emissiveTexture;}
  let text=JSON.stringify(json);while(text.length%4)text+=' ';
  const rest=buf.subarray(20+len),out=Buffer.alloc(20+text.length+rest.length);
  buf.copy(out,0,0,12);out.writeUInt32LE(text.length,12);out.writeUInt32LE(0x4E4F534A,16);out.write(text,20);rest.copy(out,20+text.length);
  out.writeUInt32LE(out.length,8);return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
}
const load=file=>new GLTFLoader().parseAsync(withoutImages(fs.readFileSync(new URL(file,root))),'');
async function seated(file,seat){
  const g=await load('public/'+file);
  const mixer=new T.AnimationMixer(g.scene);mixer.clipAction(g.animations.find(a=>a.name==='idle')).play();mixer.update(0);
  return {scene:g.scene,rig:seatCharacter(g.scene,seat)};
}

// ---- the cab's triangles in a 4 cm grid, each tagged by what it is
const cab=(await load('waterfront/assets/cab/cab.glb')).scene;cab.updateMatrixWorld(true);
const cabRoot=cab.getObjectByName('cab'),wheelNode=cab.getObjectByName('steering_wheel');
const CELL=.04,grid=new Map(),tris=[],key=(i,j,k)=>i+','+j+','+k;
cab.traverse(o=>{
  if(!o.isMesh||!/^body|^door/.test(o.name)&&!/^body|^door/.test(o.parent?.name??''))return;
  const p=o.geometry.attributes.position,idx=o.geometry.index,n=idx?idx.count:p.count;
  for(let t=0;t<n;t+=3){
    const v=[0,1,2].map(k=>new T.Vector3().fromBufferAttribute(p,idx?idx.getX(t+k):t+k).applyMatrix4(o.matrixWorld));
    const normal=new T.Vector3().subVectors(v[1],v[0]).cross(new T.Vector3().subVectors(v[2],v[0])).normalize();
    let kind=o.material.name;
    // The cabin floor at the window line: below it the driver's legs are inside the closed lower body.
    if(kind==='interior'&&Math.abs(normal.y)>.9&&Math.max(v[0].y,v[1].y,v[2].y)<.98)kind='floor';
    const tri={v,kind,id:tris.length};tris.push(tri);
    const lo=v[0].clone().min(v[1]).min(v[2]),hi=v[0].clone().max(v[1]).max(v[2]);
    for(let i=Math.floor(lo.x/CELL);i<=Math.floor(hi.x/CELL);i++)for(let j=Math.floor(lo.y/CELL);j<=Math.floor(hi.y/CELL);j++)
      for(let k=Math.floor(lo.z/CELL);k<=Math.floor(hi.z/CELL);k++){const c=grid.get(key(i,j,k));if(c)c.push(tri);else grid.set(key(i,j,k),[tri]);}
  }
});
const seen=new Int32Array(tris.length);let stamp=0;
const e1=new T.Vector3(),e2=new T.Vector3(),pv=new T.Vector3(),tv=new T.Vector3(),qv=new T.Vector3(),dir=new T.Vector3(),pt=new T.Vector3();
/** Cab surfaces the segment a-b crosses, apart from the kinds in `allowed`. */
function crossings(a,b,allowed){
  stamp++;dir.subVectors(b,a);const steps=Math.ceil(dir.length()/(CELL/4)),hits=[];
  for(let s=0;s<=steps;s++){
    pt.copy(a).addScaledVector(dir,s/steps);
    for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++)for(let dk=-1;dk<=1;dk++){
      const c=grid.get(key(Math.floor(pt.x/CELL)+di,Math.floor(pt.y/CELL)+dj,Math.floor(pt.z/CELL)+dk));if(!c)continue;
      for(const tri of c){
        if(seen[tri.id]===stamp)continue;seen[tri.id]=stamp;if(allowed.has(tri.kind))continue;
        const [v0,v1,v2]=tri.v;e1.subVectors(v1,v0);e2.subVectors(v2,v0);pv.crossVectors(dir,e2);const det=e1.dot(pv);if(Math.abs(det)<1e-12)continue;
        const inv=1/det;tv.subVectors(a,v0);const u=tv.dot(pv)*inv;if(u<0||u>1)continue;qv.crossVectors(tv,e1);const w=dir.dot(qv)*inv;if(w<0||u+w>1)continue;
        const t=e2.dot(qv)*inv;if(t>1e-4&&t<1-1e-4)hits.push(tri.kind);
      }
    }
  }
  return hits;
}
// Seat backs, top roll and headrests (generate_cab.py rbox centres, sizes and X tilts, Blender frame).
const rad=d=>d*Math.PI/180;
const BACKS={driver:[[[-.37,-.16,1.06],[.5,.12,.26],14],[[-.37,-.21,1.255],[.25,.085,.135],10]],
  rearRight:[[[0,-1.04,.99],[1.42,.14,.13],10.2],[[.43,-1.11,1.13],[.25,.08,.13],10.2]]};
function behindSeat(v,seatId){
  return BACKS[seatId].some(([c,s,deg])=>{
    const bx=v.x-c[0],by=-v.z-c[1],bz=v.y-c[2],cs=Math.cos(-rad(deg)),sn=Math.sin(-rad(deg));
    const ly=(by*cs-bz*sn)/s[1]*2,lz=(by*sn+bz*cs)/s[2]*2;
    return Math.abs(bx/s[0]*2)<1&&Math.abs(lz)<1&&ly<-1&&v.y>.93;
  });
}
/** Every problem with the posed character, as short strings (empty when it sits cleanly). */
function problems(scene,seatId,allowed){
  scene.updateMatrixWorld(true);
  const anchor=scene.getObjectByName('Bip01_Spine2').getWorldPosition(new T.Vector3()),out=new Map(),v=new T.Vector3();
  const note=k=>out.set(k,(out.get(k)??0)+1);
  scene.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    for(let i=0;i<o.geometry.attributes.position.count;i++){
      o.getVertexPosition(i,v);v.applyMatrix4(o.matrixWorld);
      for(const kind of crossings(anchor,v,allowed))note('through '+kind);
      if(behindSeat(v,seatId))note('out of the seat back');
      if(v.y<floorPanAt(v.z))note('under the floor pan');
    }
  });
  return [...out].map(([k,n])=>k+' x'+n);
}
/** The rim's centre line at a hand's rest angle, carried round by the steering_wheel node as drawn. */
const nodeRim=a=>new T.Vector3(Math.cos(a)*STEERING_WHEEL.rimRadius,Math.sin(a)*STEERING_WHEEL.rimRadius,0).applyMatrix4(wheelNode.matrixWorld);
/** vehicle.js's rule for the rim (waterfront/vehicle.js update()). */
function turnWheel(steer){wheelNode.rotation.z=wheelNode.userData.radPerSteer*steer;cab.updateMatrixWorld(true);}
const near=(a,b,tol,what)=>assert(Math.abs(a-b)<=tol,`${what}: ${a} vs ${b}`);
function sameNumbers(mine,theirs,path){
  if(typeof mine==='number')return near(mine,theirs,1e-9,path);
  assert(theirs&&typeof theirs==='object',path+' is in the GLB');
  for(const k of Object.keys(mine))sameNumbers(mine[k],theirs[k],path+'.'+k);
}

test('the pose uses the seat and steering contract cab.glb exports',()=>{
  sameNumbers(CABIN,cabRoot.userData.cabin,'extras.cabin');
  sameNumbers(STEERING_WHEEL,wheelNode.userData,'steering_wheel.extras');
  assert.deepEqual(cab.getObjectByName('door_RR').userData.seatPoint,[...CABIN.rearRight.hip],'the door seats the fare at the contract hip');
  // The seat-back lines the solver rests the backs on are the exported faces (they recline).
  for(const [line,{back}] of [[FRONT_BACK,cabRoot.userData.cabin.driver],[REAR_BACK,cabRoot.userData.cabin.rearRight]]){
    for(const [y,z] of back.line)near(backZAt(line,y),z,1e-9,'seat-back face at y '+y);
    assert(line.dzdy>0,'the seat back reclines (its face moves rearward as it rises)');
  }
  // The node: its origin on the pivot, a pure X tilt, and its local axes the ones the hands use.
  turnWheel(0);
  const e=wheelNode.matrixWorld.elements,origin=new T.Vector3().setFromMatrixPosition(wheelNode.matrixWorld);
  for(let i=0;i<3;i++){
    near(origin.getComponent(i),WHEEL.center[i],1e-6,'pivot '+i);
    near(e[i],WHEEL.right[i],1e-6,'local +X '+i);near(e[4+i],WHEEL.up[i],1e-6,'local +Y '+i);near(e[8+i],WHEEL.normal[i],1e-6,'local +Z '+i);
  }
  assert(WHEEL.normal[2]>.8&&WHEEL.normal[1]>.5,'the column points up and back at the driver');
});

test('the rider list is the promenade near tier, and the driver is never one of them',()=>{
  const crowd=JSON.parse(fs.readFileSync(new URL('../../assets/imports/rocketbox-crowd/crowd.json',import.meta.url),'utf8')).characters.map(c=>'models/crowd/'+c.name+'.glb');
  // The high-resolution driver and his original crowd mesh represent one person.
  const original = 'models/crowd/Male_Adult_10.glb';
  assert.deepEqual([...RIDER_FILES].sort(),crowd.filter(file=>file!==original).sort());
  assert.equal(DRIVER_FILE, 'models/crowd/driver.glb');
  const model = file => {
    const data = fs.readFileSync(new URL('../../public/' + file, import.meta.url));
    const end = 20 + data.readUInt32LE(12);
    const doc = JSON.parse(data.subarray(20, end));
    return doc.bufferViews.map(({byteOffset = 0, byteLength}) =>
      data.subarray(end + 8 + byteOffset, end + 8 + byteOffset + byteLength));
  };
  const base = model(original), driver = model(DRIVER_FILE);
  assert.equal(base.length, driver.length);
  assert.equal(base.filter((bytes, i) => !bytes.equals(driver[i])).length, 2, 'only head and body colours change');
  assert(!RIDER_FILES.includes(DRIVER_FILE),'the driver is not a promenade character');
  for(const id of [1000000,1000672,1000996,5])assert(RIDER_FILES.includes(riderFileFor(id)));
  assert.ok(crowd.length>=12);
});

test('the grip turns with the rim node: a right turn is clockwise, radPerSteer per radian',()=>{
  for(const steer of [-.6,-.3,0,.3,.6]){
    turnWheel(steer);
    near(rimTurn(steer),wheelNode.rotation.z,1e-12,'the hands and the rim turn alike at '+steer);
    const a=gripAngles(steer);
    for(const [side,rest] of [['left',GRIP.left],['right',GRIP.right]])
      // within 1 um: the node's float32 quaternion rounds the tilt by 6e-7 rad
      assert(rimPoint(a[side]).distanceTo(nodeRim(rest))<1e-6,`${side} grip at steer ${steer} is the same point of the rim`);
  }
  // A right turn (car.steer > 0): rotation.z < 0, the rim's 12 o'clock moves to the driver's right (+X).
  turnWheel(.6);
  assert(wheelNode.rotation.z<0);
  assert(nodeRim(Math.PI/2).x>WHEEL.center[0]+.05,'12 o\'clock moves right in a right turn');
  const straight=gripAngles(0),right=gripAngles(.6),left=gripAngles(-.6);
  assert(right.left<straight.left&&right.right<straight.right,'right turn: rim angles fall (clockwise)');
  assert(left.left>straight.left&&left.right>straight.right);
  near(straight.right-right.right,.45,1e-12,'full lock turns the grip 25.8 degrees');
  turnWheel(0);
});

test('the driver sits behind the wheel, palms on the turning rim, clear of the cab at any steering angle',async()=>{
  const {scene,rig}=await seated(DRIVER_FILE,SEATS.driver);
  assert.deepEqual(scene.scale.toArray(),[1,1,1],'the driver keeps the model\'s own scale');
  for(const steer of [-.6,-.3,0,.3,.6]){
    pose(rig,steer,0);turnWheel(steer);scene.updateMatrixWorld(true);
    assert.deepEqual(problems(scene,'driver',new Set(['floor','upholstery'])),[],'steer '+steer);
    for(const [s,rest] of [['L',GRIP.left],['R',GRIP.right]]){
      const gap=palmPoint(scene.getObjectByName('Bip01_'+s+'_Hand')).distanceTo(nodeRim(rest));
      assert(gap<.005,`${s} palm on the rim node at steer ${steer}: ${gap} m`);
    }
  }
  turnWheel(0);pose(rig,0,0);
  let backSink=0,headroom=Infinity;
  eachVertex(scene,(v,bone)=>{
    if(v.y>.95&&v.y<1.2&&Math.abs(v.x-CABIN.driver.seatX)<.25&&!/Clavicle|UpperArm|Forearm|Hand|Finger/.test(bone))backSink=Math.max(backSink,v.z-backZAt(FRONT_BACK,v.y));
    headroom=Math.min(headroom,CABIN.driver.headlinerY-v.y);
  });
  assert(backSink<.05,'the back rests in the driver\'s seat back, not through it: '+backSink);
  assert(headroom>.03,'the hair is under the headliner: '+headroom);
  const head=scene.getObjectByName('Bip01_Head').getWorldPosition(new T.Vector3());
  assert(Math.abs(head.x-WHEEL.center[0])<.03,'centred on the wheel');
  assert(head.z>WHEEL.center[2]+.35,'behind the wheel');
});

test('every fare character sits on the real cushion, shoes on the mats, clear of roof, glass, doors and partition',async()=>{
  const R=CABIN.rearRight,F=R.feet,mat=R.floor.matTopY;
  for(const file of RIDER_FILES){
    const {scene,rig}=await seated(file,SEATS.rearRight);
    assert.deepEqual(scene.scale.toArray(),[1,1,1],file+' keeps its own scale');
    for(const t of [0,4,9]){
      pose(rig,0,t?t-rig.time:0);
      assert.deepEqual(problems(scene,'rearRight',new Set(['upholstery'])),[],file+' at '+t+' s');
      let room=Infinity;eachVertex(scene,v=>{room=Math.min(room,ceilingAt(v.z)-v.y);});
      assert(room>HEADROOM-.001,`${file} hair under the headliner at ${t} s: ${room}`);
    }
    let cushion=-Infinity,back=-Infinity,shoe=Infinity,lowest=Infinity,toe=Infinity,knee=Infinity,maxX=-Infinity,pocket=0;
    eachVertex(scene,(v,bone)=>{
      lowest=Math.min(lowest,v.y);maxX=Math.max(maxX,v.x);
      if(v.z>R.cushion.flatTo[1]&&v.z<R.cushion.bight[1]&&Math.abs(v.x-R.seatX)<.3)cushion=Math.max(cushion,cushionTopAt(v.z)-v.y);
      if(v.y>SEATS.rearRight.backRange[0]&&v.y<SEATS.rearRight.backRange[1]&&!/Hand|Finger|Forearm/.test(bone))back=Math.max(back,v.z-backZAt(REAR_BACK,v.y));
      if(/Foot|Toe/.test(bone)){shoe=Math.min(shoe,v.y);toe=Math.min(toe,v.z);}
      if(v.z<F.toePocket.z[1]&&v.y>F.toePocket.roofY)pocket++;
      if(v.z<.6&&v.y>F.toeSpace.roofY)knee=Math.min(knee,v.z-(v.y<F.kneeRecess.y[1]?F.kneeRecess.trimZ:F.partitionZ));
    });
    assert(cushion>.015&&cushion<.035,`${file} buttocks press into the cushion: ${cushion}`);
    assert(back<.035,`${file} rests in the 45 mm seat back, not through it: ${back}`);
    assert(shoe>mat-.002&&shoe<mat+.025,`${file} shoes rest on the mats: ${shoe}`);
    assert(lowest>mat-.002,`${file} nothing under the mats: ${lowest}`);
    assert(toe<F.toePocket.z[1]&&pocket===0,`${file} toes in the pocket under the front seat: ${toe}, ${pocket} over its roof`);
    assert(knee>.015,`${file} knees clear the partition: ${knee}`);
    assert(maxX<F.sideTrimX-.05,`${file} inside the door card: ${maxX}`);
    const head=scene.getObjectByName('Bip01_Head').getWorldPosition(new T.Vector3());
    assert(head.x>.3&&head.z>.6,file+' is in the rear right seat');
  }
});

test('the seated pose is deterministic',async()=>{
  for(const [file,seat] of [[DRIVER_FILE,SEATS.driver],[RIDER_FILES[5],SEATS.rearRight]]){
    const a=await seated(file,seat),b=await seated(file,seat);
    pose(a.rig,.25,0);pose(b.rig,.25,0);
    for(const n of ['Head','L_Hand','R_Hand','L_Foot'])assert.deepEqual(a.rig.bones[n].quaternion.toArray(),b.rig.bones[n].quaternion.toArray(),n);
    assert.deepEqual(a.scene.position.toArray(),b.scene.position.toArray());
  }
});

test('a body loads with its pictures marked as waited for, whatever else its loader asks',()=>{
  const textureLoader={isImageBitmapLoader:true,options:{premultiplyAlpha:'none'},setOptions(o){this.options=o;}};
  waitedFor({textureLoader}).beforeRoot();
  assert.deepEqual(textureLoader.options,{premultiplyAlpha:'none',fcUrgent:true});
  waitedFor({textureLoader:{}}).beforeRoot(); // (a browser that loads pictures as <img>: nothing to mark)
});

test('createOccupants: the hands follow car.steer on the rim node, and the rider shows only when seated',async()=>{
  // vehicle.js's tree: the cab model and the occupants group side by side under the sprung body.
  // No DOM in Node, so the promenade's texture compaction is replaced by the body's first skin.
  const occupants=createOccupants({
    bytes:async p=>new Uint8Array(withoutImages(fs.readFileSync(new URL('public/'+p,root)))),
    compact:async scene=>{let skin=null;scene.traverse(o=>{if(!skin&&o.isSkinnedMesh)skin=o;});return skin;},
  });
  const body=new T.Group();body.add(cab,occupants.group);
  try{
    assert.equal(await occupants.ready,true);
    for(const steer of [.6,-.3,0,.45]){
      turnWheel(steer);occupants.update(1/60,{steer});
      const {grip}=occupants.info().driver;
      near(grip.steer,steer,1e-12,'the driver is posed at car.steer');
      near(grip.rimTurn,rimTurn(steer),1e-12,'the rim node turned by the same rule');
      assert(grip.palmGapM.every(g=>g<.005),`palms on the drawn rim at steer ${steer}: ${grip.palmGapM}`);
    }
    const id=1000006,shownRoots=()=>occupants.group.children.filter(o=>o.visible).map(o=>o.name).sort();
    occupants.update(1/60,{riderId:id,riderSeated:false});
    assert.equal(await occupants.prepare(id),true);
    occupants.update(1/60,{riderId:id,riderSeated:false});
    let info=occupants.info();
    assert.equal(info.rider.file,riderFileFor(id),'the walker\'s own character');
    assert(info.rider.loaded&&!info.rider.visible,'loaded at the curb, hidden while the walker shows');
    assert.deepEqual(shownRoots(),['occupant:driver']);
    occupants.update(1/60,{riderId:id,riderSeated:true});
    info=occupants.info();
    assert(info.rider.visible&&info.drawCalls===2,'seated: one body each, two draw calls');
    assert.deepEqual(shownRoots(),['occupant:driver','occupant:rearRight']);
    occupants.update(1/60,{riderId:id,riderSeated:false});
    assert.deepEqual(shownRoots(),['occupant:driver'],'hidden on the frame the walker gets out');
  }finally{
    occupants.dispose();body.remove(cab);turnWheel(0);
  }
});

test('the still driver sits where the real one will sit, and goes when that one is in',async()=>{
  const read=file=>fs.readFileSync(new URL('waterfront/assets/cab/'+file,root)),car=read('foschia-spider.glb');
  const {cabin}=JSON.parse(car.subarray(20,20+car.readUInt32LE(12))).nodes.find(node=>node.name==='cab').extras;
  const headTop=Number(/'foschia-spider': \{[^]*?headTop: ([\d.]+)/.exec(fs.readFileSync(new URL('waterfront/vehicle.js',root),'utf8'))[1]);
  const still=(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(withoutImages(read('foschia-driver.glb')),'')).scene;
  still.updateMatrixWorld(true);
  const seatBox=new T.Box3().setFromObject(still,true);
  const occupants=createOccupants({
    cabin,headTop,still,
    bytes:async p=>new Uint8Array(withoutImages(fs.readFileSync(new URL('public/'+p,root)))),
    compact:async scene=>{let skin;scene.traverse(o=>{if(!skin&&o.isSkinnedMesh)skin=o;});return skin;},
  });
  const names=()=>occupants.group.children.filter(o=>o.visible&&/^occupant/.test(o.name)).map(o=>o.name);
  try{
    assert.deepEqual(names(),['occupant:still']);
    occupants.update(1/60,{driverSeated:false});assert.deepEqual(names(),[],'he is out of the car');
    occupants.update(1/60);assert.deepEqual(names(),['occupant:still']);
    assert.equal(await occupants.ready,true);
    assert.equal(still.parent,null);
    occupants.group.updateMatrixWorld(true);
    const box=new T.Box3();eachVertex(occupants.driverBody().root,v=>box.expandByPoint(v));
    // (the still one has no lower legs: the cabin hides them)
    for(const [side,axis] of [['min','x'],['max','x'],['max','y'],['max','z']])
      near(seatBox[side][axis],box[side][axis],.03,`${side} ${axis}: bake him again (assets/cab/foschia/phone-driver.mjs)`);
  }finally{occupants.dispose();}
});

test('the two-seat roadster carries the fare alongside the driver on the actual open asset', async()=>{
  const model=(await load('waterfront/assets/cab/cab-open.glb')).scene;
  const cabin=model.getObjectByName('cab').userData.cabin;
  const wheel=model.getObjectByName('steering_wheel');
  const occupants=createOccupants({
    cabin,
    bytes:async p=>new Uint8Array(withoutImages(fs.readFileSync(new URL('public/'+p,root)))),
    compact:async scene=>{let skin;scene.traverse(o=>{if(!skin&&o.isSkinnedMesh)skin=o;});return skin;},
  });
  const body=new T.Group();body.add(model,occupants.group);
  try{
    assert.equal(await occupants.ready,true);
    const riderId=1000006;
    assert.equal(await occupants.prepare(riderId),true);
    for(const steer of [0,.5,-.5]){
      wheel.rotation.z=wheel.userData.radPerSteer*steer;
      occupants.update(1/60,{steer,riderId,riderSeated:true});
      assert(occupants.info().driver.grip.palmGapM.every(gap=>gap<.005),'grip on the roadster rim');
    }
    body.updateMatrixWorld(true);
    const hipOf=id=>{
      const seat=occupants.group.getObjectByName('occupant:'+id);
      const left=seat.getObjectByName('Bip01_L_Thigh').getWorldPosition(new T.Vector3());
      return left.lerp(seat.getObjectByName('Bip01_R_Thigh').getWorldPosition(new T.Vector3()),.5);
    };
    const driver=hipOf('driver'),passenger=hipOf('frontRight');
    near(driver.x,cabin.driver.seatX,.03,'driver bucket');
    near(passenger.x,cabin.frontRight.hip[0],.03,'passenger bucket');
    assert(Math.abs(driver.z-passenger.z)<.20,'the hips are in one row');
    assert(!occupants.group.getObjectByName('occupant:rearRight'));
    assert.deepEqual(model.getObjectByName('door_FR').userData.seatPoint,cabin.frontRight.hip);
    occupants.update(1/60,{riderId,riderSeated:false});
    assert.equal(occupants.info().rider.visible,false,'rider clears the front bucket when exiting');
  }finally{occupants.dispose();}
});

test('the four-seat convertible carries its scanner over the windshield and the fare on the rear bucket',async()=>{
  const model=(await load('waterfront/assets/cab/cab-cross-open.glb')).scene;
  model.updateMatrixWorld(true);
  const cabin=model.getObjectByName('cab').userData.cabin;
  assert.equal(cabin.seatCount,4);
  for(const suffix of ['FL','FR','RL','RR']){
    for(const part of ['seat','wheel','door'])assert.ok(model.getObjectByName(part+'_'+suffix));
  }
  const door=model.getObjectByName('door_'+cabin.boardingDoor);
  assert.deepEqual(door.userData.seatPoint,cabin.rearRight.hip);
  assert(door.position.x>0&&door.position.z>0&&door.userData.openAngle>1);
  const lidar=model.getObjectByName('lidar_windshield');
  assert.ok(lidar, 'playable crossover includes its windshield lidar');
  assert.equal(lidar.userData.mount, 'front windshield header');
  const box=new T.Box3().setFromObject(lidar);
  const mount=new T.Vector3().fromArray(lidar.userData.mountPoint);
  near(mount.x,0,.001,'scanner is centered');
  assert(mount.z<-.3&&mount.y>1.4&&box.max.z<0&&box.max.y>mount.y&&box.max.y>mount.y+.14&&box.max.y<mount.y+.24);
  near(box.min.y,mount.y,.045,'scanner base grows out of the header');
  for(const [part,material] of [[lidar,'paint'],[model.getObjectByName('body'),'glass']]){
    let gap=Infinity;
    const vertex=new T.Vector3();
    part.traverse(mesh=>{
      if(!mesh.isMesh || mesh.material.name!==material)return;
      const positions=mesh.geometry.getAttribute('position');
      for(let i=0;i<positions.count;i++){
        vertex.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
        gap=Math.min(gap,vertex.distanceTo(mount));
      }
    });
    assert.ok(gap<.015, part.name+' '+material+' geometry meets the windshield mounting point');
  }
  const seat=passengerSeatFor(cabin),rear=cabin.rearRight;
  assert.equal(seat.id,'rearRight');assert.equal(seat.contract.head.open,true);
  const ray=new T.Raycaster(new T.Vector3(seat.x,.70,.70),new T.Vector3(0,-1,0));
  const contact=ray.intersectObject(model.getObjectByName('seat_RR'),true)[0];
  assert(contact);near(contact.point.y,cushionTopAt(.70,rear.cushion),.004,'pose uses the exported cushion surface');
  for(const file of RIDER_FILES){
    const {scene}=await seated(file,seat);
    const head=scene.getObjectByName('Bip01_Head').getWorldPosition(new T.Vector3());
    assert(head.z>.6&&head.z<1.1&&head.x>.3&&head.x<.56,file+' sits behind the front passenger');
    let sole=Infinity,sink=-Infinity;
    eachVertex(scene,(v,bone)=>{
      if(/Foot|Toe/.test(bone))sole=Math.min(sole,v.y);
      if(v.z>rear.cushion.flatTo[1]&&v.z<rear.cushion.bight[1]&&Math.abs(v.x-seat.x)<.22)sink=Math.max(sink,cushionTopAt(v.z,rear.cushion)-v.y);
    });
    near(sole,rear.floor.matTopY,.025,file+' soles in the footwell');
    near(sink,rear.sinkM,.012,file+' sitting on the upholstery');
  }
});
