// The waterfront cab's occupants: a driver behind the wheel, and the fare's rider in the curbside
// passenger seat while the fare is aboard. Render-only; owns only waterfront/occupants/.
//
//   import {createOccupants} from './occupants/index.js';
//   const occupants=createOccupants({assetRoot:CITY_ASSET_ROOT,renderer});
//   body.add(occupants.group);        // vehicle.js's `body` group (moves with the suspension)
//   // each frame, AFTER promenade.update(...), so the walker and the seated rider never overlap:
//   const rider=promenade?.passenger();
//   occupants.update(dt,{steer:car.steer,riderId:rider?.id,riderSeated:rider?.state==='boarded'});
//
// The group sits at the identity of the cab.glb frame (metres, +Y up, -Z forward, +X right,
// floor at y = 0); every occupant is placed in that frame (seat-pose.mjs SEATS), on the seat
// contract cab.glb exports (extras.cabin), and the driver's hands turn with its steering_wheel
// node by the same rule vehicle.js uses (rotation.z = radPerSteer * car.steer).
// Bodies: Microsoft Rocketbox (public/models/crowd, MIT), compacted exactly as the promenade's
// near walkers (src/render/crowd-avatar-compact.ts), so the seated rider is the same person who
// walked to the door. No new mesh, texture or runtime dependency: the rider's GLB is one the
// promenade already fetches, and the driver adds one 1.82 MB GLB from the same folder.
import * as T from 'three';
import {createGltfLoader} from '../../src/render/gltf-loader.ts';
import {DRIVER_FILE, RIDER_FILES} from './roster.mjs';
export {DRIVER_FILE, RIDER_FILES, DAX_FILE} from './roster.mjs';
// (the crowd's maps are 512 px; Dax and the driver have 1024 px colour maps)
const CLOSE_UP_MAP_SIDE=1024;
import {characterFor} from '../../src/render/crowd-humans.ts';
import {compactCrowdAvatar} from '../../src/render/crowd-avatar-compact.ts';
import {HAIR_ALPHA_CUT} from '../../src/render/player-body.ts';
import {SEATS,GRIP,STEERING_WHEEL,passengerSeatFor,seatCharacter,pose,palmPoint} from './seat-pose.mjs';
import {snapshotPose,boneList,applyPose} from '../boarding/pose.mjs';

export {SEATS,CABIN,STEERING_WHEEL,WHEEL,GRIP,HANDS_PER_STEER,rimTurn,gripAngles,rimPoint} from './seat-pose.mjs';

/** The rider's character file for a passenger id (crowd.mjs state.passenger.id). */
export function riderFileFor(id){return RIDER_FILES[characterFor(id,RIDER_FILES.length)];}

/**
 * GLTFLoader plugin: this body's pictures are decoded before the city's (air-perf/texture-gate.js reads fcUrgent, the
 * browser ignores it). The rider waits at the cab's door until the body is built; behind the pictures of a district
 * that streams in, that took a minute at 2 frames a second.
 */
export const waitedFor=parser=>({name:'FC_waited_for',beforeRoot(){const l=parser.textureLoader;if(l?.isImageBitmapLoader)l.setOptions({...l.options,fcUrgent:true});}});

/** Load and seat one character. Resolves to {root, mesh, rig, file, cost, ms}. */
async function loadSeated(bytes,file,seat,renderer,compact){
  const t0=performance.now();
  const data=await bytes(file);
  const fetched=performance.now();
  const gltf=await createGltfLoader().register(waitedFor).parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  const root=gltf.scene;
  const mesh=await compact(root);
  // The character's own standing idle (frame 0) is the start of the seated solve.
  const idle=gltf.animations.find(a=>a.name==='idle');
  // Both poses, for waterfront/boarding: it walks this body from the curb into the seat and back.
  // The standing one is the idle's first frame, taken before the mixer stops (stopping an action
  // puts the bones back in their bind pose, which is what the seated solve starts from).
  let stand=null;
  if(idle){const mixer=new T.AnimationMixer(root);mixer.clipAction(idle).play();mixer.update(0);stand=snapshotPose(root);mixer.stopAllAction();}
  stand??=snapshotPose(root);
  const rig=seatCharacter(root,seat);
  const poses={stand,seated:snapshotPose(root)};
  root.name='occupant:'+seat.id;
  mesh.castShadow=false;mesh.receiveShadow=true;
  // Culled as one sphere round the seated pose, with room for the arms' steering travel.
  mesh.computeBoundingSphere();mesh.boundingSphere.radius+=.25;mesh.frustumCulled=true;
  const material=mesh.material;
  if(renderer)for(const t of [material.map,material.normalMap,material.roughnessMap])if(t)renderer.initTexture(t);
  const triangles=(mesh.geometry.index?mesh.geometry.index.count:mesh.geometry.getAttribute('position').count)/3;
  // ms: wall time to fetch, then main-thread time to parse, compact and seat (not the fetch).
  return {root,mesh,rig,file,poses,clips:gltf.animations,cost:{drawCalls:1,triangles},ms:{fetch:fetched-t0,build:performance.now()-fetched}};
}
function disposeSeated(c){
  if(!c)return;
  c.root.removeFromParent();
  const m=c.mesh.material;
  for(const t of [m.map,m.normalMap,m.roughnessMap])t?.dispose();
  m.dispose();c.mesh.geometry.dispose();c.mesh.skeleton.dispose();
}

/**
 * Options: assetRoot ('/' in dev, '/city-assets/' standalone, as CITY_ASSET_ROOT); renderer
 * (optional: textures are uploaded when a body loads, not on the frame it first shows);
 * headTop (the height of the driver's hair in the cab frame, m: higher in a car with no roof);
 * driver (a Rocketbox crowd file, default DRIVER_FILE); bytes (optional loader, path ->
 * Promise<Uint8Array>, default fetch from assetRoot); compact (optional, for tests without a
 * DOM: root -> Promise<the one SkinnedMesh to draw>, default the promenade's compaction).
 */
export function createOccupants({assetRoot='/',renderer=null,driver=DRIVER_FILE,bytes=null,cabin=null,headTop=SEATS.driver.headTop,
  compact=root=>compactCrowdAvatar(root,{alphaTest:HAIR_ALPHA_CUT,maxImageSide:CLOSE_UP_MAP_SIDE})}={}){
  const load=bytes??(async p=>{const r=await fetch(assetRoot+p);if(!r.ok)throw Error(p+' '+r.status);return new Uint8Array(await r.arrayBuffer());});
  const group=new T.Group();group.name='cab:occupants';
  // seatCharacter() leaves the driver posed at steer 0; update() re-poses the arms whenever
  // car.steer moves away from the last posed value.
  let disposed=false,driverBody=null,lastSteer=0;
  // Riders by file: the one being prepared or aboard, and the one still shown (normally the same).
  const riders=new Map();
  let riderId=null,riderFile=null,seated=false,shown=null,failedFile=null;
  // The rider body waterfront/boarding is posing (getting in or out), with what it changed.
  let claimed=null,claimedWas=null;
  // The driver's body while waterfront/driver-door is posing it (getting out or in), with what it changed.
  let driverClaim=null;
  const driverFrame=cabin?.driverOffset ? new T.Group() : group;
  if(cabin?.driverOffset){driverFrame.position.fromArray(cabin.driverOffset);group.add(driverFrame);}
  // (the driver lifted in his seat in big air: cablecar-jump/air-lift.mjs, set by setDriverLift; 0 at rest)
  let driverLift=0;
  // The driver's body lent to another car (lend), the eyes in the body's own frame, and the head put away for the view from them.
  let lentTo=null,eyes=null,headAway=false;
  const passengerSeat=passengerSeatFor(cabin);
  const ready=loadSeated(load,driver,{...SEATS.driver,headTop},renderer,compact).then(c=>{
    if(disposed){disposeSeated(c);return false;}
    driverBody=c;driverFrame.add(c.root);return true;
  }).catch(error=>{console.warn('Cab driver unavailable',error);return false;});

  function prepareFile(file){
    let entry=riders.get(file);
    if(!entry){
      if(failedFile===file)failedFile=null;
      entry={file,body:null,promise:null};
      entry.promise=loadSeated(load,file,passengerSeat,renderer,compact).then(c=>{
        if(disposed||riders.get(file)!==entry){disposeSeated(c);return false;}
        entry.body=c;c.root.visible=false;group.add(c.root);return true;
      }).catch(error=>{console.warn('Cab rider unavailable',error);if(riders.get(file)===entry){failedFile=file;riders.delete(file);}return false;});
      riders.set(file,entry);
      // One rider body at a time: any other goes, unless it is the one in the seat right now.
      for(const [f,e] of riders)if(f!==file&&(!e.body||e.body!==shown)){riders.delete(f);disposeSeated(e.body);}
    }
    return entry.promise;
  }
  // Diagnostics only: the palms against the rim of the cab's steering_wheel node as it is drawn
  // (the node is a sibling under the same sprung `body` group).
  let wheelNode=null;
  const _palm=new T.Vector3(),_rim=new T.Vector3();
  function gripCheck(){
    if(!driverBody)return null;
    if(!wheelNode?.parent)wheelNode=group.parent?.getObjectByName('steering_wheel')??null;
    if(!wheelNode)return null;
    wheelNode.updateWorldMatrix(true,false);driverBody.root.updateWorldMatrix(true,true);
    const gap=[['L',GRIP.left],['R',GRIP.right]].map(([s,a])=>{
      // a point of the rim at its rest angle, carried round by the node's own rotation
      _rim.set(Math.cos(a)*STEERING_WHEEL.rimRadius,Math.sin(a)*STEERING_WHEEL.rimRadius,0).applyMatrix4(wheelNode.matrixWorld);
      return palmPoint(driverBody.rig.bones[s+'_Hand'],_palm).distanceTo(_rim);
    });
    return {steer:driverBody.rig.steer,rimTurn:wheelNode.rotation.z,palmGapM:gap};
  }
  return {
    group,
    /** Resolves true once the driver is seated (false if the model could not load). */
    ready,
    /** The seated driver's lift (m) over his seat: cablecar-jump/air-lift.mjs. */
    setDriverLift(y){
      if(!driverBody||driverClaim){driverLift=0;return;}
      driverLift=y;driverBody.root.position.y=driverBody.poses.seated.rootPos.y+y;
    },
    get driverLift(){return driverLift;},
    /**
     * Seat this driver in another car while the player drives it (any-car/cockpit.js `seat`: a frame whose steering wheel
     * is where this car's is), or take them back (null). The hands follow `steer` there, and update() shows the body
     * there whatever driverSeated says. Cheap to call each frame.
     */
    lend(frame){
      if(!driverBody||driverClaim)return false;
      if(frame!==lentTo){lentTo=frame;(frame??driverFrame).add(driverBody.root);}
      return true;
    },
    /** Where the seated driver's eyes are (world), into `out`; null before the body is there or while it is out of the seat. */
    driverEyes(out){
      if(!driverBody||driverClaim)return null;
      const root=driverBody.root;
      root.updateWorldMatrix(true,true);
      if(!eyes){
        // (from the head's joint: the eyes are 7.5 cm over it and 9 cm ahead)
        eyes=root.parent.worldToLocal(driverBody.rig.bones.Head.getWorldPosition(new T.Vector3())).add(new T.Vector3(0,.075,-.09));
        root.worldToLocal(root.parent.localToWorld(eyes));
      }
      return root.localToWorld(out.copy(eyes));
    },
    /** The driver's own view: the head is not drawn, so the camera at the eyes does not look at its inside. */
    hideHead(hidden){
      if(!driverBody||hidden===headAway)return;
      headAway=hidden;driverBody.rig.bones.Head.scale.setScalar(hidden?.001:1);
    },
    /** Load the rider for passenger `id` ahead of boarding; resolves true when it can be shown. */
    prepare(id){return disposed||id==null?Promise.resolve(false):prepareFile(riderFileFor(id));},
    /** True once passenger `id`'s rider body is loaded (waterfront/boarding gates the boarding on it). */
    riderReady(id){return !disposed&&id!=null&&!!riders.get(riderFileFor(id))?.body;},
    riderFailed(id){return id!=null && failedFile===riderFileFor(id);},
    /**
     * For waterfront/boarding: take passenger `id`'s rider body to pose it outside the seat
     * (getting in or out). Returns {root, mesh, poses:{stand, seated}} or null while it loads.
     * The body shows from now on; update() neither poses nor hides it until releaseRider().
     */
    claimRider(id){
      if(disposed||id==null)return null;
      const file=riderFileFor(id);
      if(claimed&&claimed.file!==file)this.releaseRider();
      if(!claimed){
        const body=riders.get(file)?.body;
        if(!body){prepareFile(file);return null;}
        riderId=id;riderFile=file;claimed=body;
        // Out at the curb the body moves well clear of its seated culling sphere, and throws a shadow like the walker.
        claimedWas={culled:body.mesh.frustumCulled,cast:body.mesh.castShadow};
        body.mesh.frustumCulled=false;body.mesh.castShadow=true;
        if(shown&&shown!==body)shown.root.visible=false;
        shown=body;body.root.visible=true;
      }
      return {root:claimed.root,mesh:claimed.mesh,poses:claimed.poses,file:claimed.file};
    },
    /** For waterfront/driver-door: the driver's body once it has loaded ({root, mesh, poses:{stand, seated}, clips}), else null. `clips`: the character's own idle, walk and run (waterfront/driver-takeover). */
    driverBody(){return disposed||!driverBody?null:{root:driverBody.root,mesh:driverBody.mesh,poses:driverBody.poses,file:driverBody.file,clips:driverBody.clips};},
    /**
     * For waterfront/driver-door: take the driver's body to pose it out of the seat (getting out
     * or in). The body shows from now on; update() neither poses nor hides it until releaseDriver().
     */
    claimDriver(){
      if(disposed||!driverBody)return null;
      if(!driverClaim){
        this.lend(null);this.hideHead(false);
        // Beside the car the body is well clear of its seated culling sphere, and throws a shadow like the walker.
        driverClaim={culled:driverBody.mesh.frustumCulled,cast:driverBody.mesh.castShadow};
        driverBody.mesh.frustumCulled=false;driverBody.mesh.castShadow=true;
      }
      driverBody.root.visible=true;
      return this.driverBody();
    },
    /** Give the driver's body back in its exact seated pose, the hands on the rim at `steer`. */
    releaseDriver(steer=0){
      if(!driverClaim||!driverBody)return;
      const c=driverBody;
      c.boneList??=boneList(c.root,c.poses.seated);
      applyPose(c.boneList,c.poses.seated);
      c.root.position.copy(c.poses.seated.rootPos);c.root.quaternion.copy(c.poses.seated.rootQuat);
      pose(c.rig,steer,0);lastSteer=steer;
      c.mesh.frustumCulled=driverClaim.culled;c.mesh.castShadow=driverClaim.cast;driverClaim=null;
    },
    /** Give the rider body back, in its exact seated pose; update() shows it only while seated. */
    releaseRider(){
      if(!claimed)return;
      const c=claimed;claimed=null;
      c.boneList??=boneList(c.root,c.poses.seated);
      applyPose(c.boneList,c.poses.seated);
      c.root.position.copy(c.poses.seated.rootPos);c.root.quaternion.copy(c.poses.seated.rootQuat);
      c.rig.time=0;pose(c.rig,0,0);
      c.mesh.frustumCulled=claimedWas.culled;c.mesh.castShadow=claimedWas.cast;claimedWas=null;
    },
    /**
     * Each frame. steer: car.steer (front-wheel angle, +right). riderId: the fare passenger's id
     * (promenade.passenger().id), known from the moment they wait at the curb, so their body
     * loads during the approach. riderSeated: true only while they are aboard ('boarded'); the
     * rider shows only then, never beside the walker.
     */
    update(dt,{steer=0,riderId:id=null,riderSeated=false,driverSeated=true}={}){
      if(disposed)return;
      if(driverBody&&!driverClaim)driverBody.root.visible=driverSeated||lentTo!==null;
      if(id!==riderId&&!claimed){riderId=id;riderFile=id==null?null:riderFileFor(id);if(riderFile)prepareFile(riderFile);}
      seated=!!riderSeated&&riderFile!==null;
      // While waterfront/boarding has the rider (getting in or out), it shows and poses the body.
      const body=claimed??(seated?riders.get(riderFile)?.body??null:null);
      if(shown&&shown!==body)shown.root.visible=false;
      if(body){
        if(shown!==body&&!claimed)body.rig.time=0;
        body.root.visible=true;if(!claimed)pose(body.rig,0,dt);
      }
      shown=body;
      if(driverBody&&!driverClaim&&Math.abs(steer-lastSteer)>1e-4){lastSteer=steer;pose(driverBody.rig,steer,dt);}
    },
    /**
     * Read-only state for tests and the perf overlay. `grip` measures the driver's palms against
     * the cab's own steering_wheel node, as drawn (found through the parent group; null without it).
     */
    info(){
      const rider=riderFile?riders.get(riderFile):null;
      const drawn=[driverBody,shown].filter(body=>body?.root.visible);
      let visibleMeshes=0;
      group.traverseVisible(o=>{if(o.isMesh)visibleMeshes++;});
      return {driver:{file:driver,loaded:!!driverBody,visible:!!driverBody?.root.visible,claimed:!!driverClaim,ms:driverBody?.ms??null,grip:gripCheck()},
        rider:{id:riderId,file:riderFile,loaded:!!rider?.body,seated,visible:!!shown,claimed:!!claimed,ms:rider?.body?.ms??null},
        loadedRiders:[...riders.values()].filter(e=>e.body).map(e=>e.file),
        visibleMeshes:group.visible?visibleMeshes:0,
        drawCalls:drawn.reduce((n,c)=>n+c.cost.drawCalls,0),triangles:drawn.reduce((n,c)=>n+c.cost.triangles,0)};
    },
    dispose(){
      if(disposed)return;disposed=true;
      disposeSeated(driverBody);driverBody=null;
      for(const e of riders.values())disposeSeated(e.body);riders.clear();shown=null;
      group.removeFromParent();
    },
  };
}
