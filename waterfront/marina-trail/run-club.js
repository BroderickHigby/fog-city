import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RUNNERS } from '../promenade/runners/index.js';
import { createGreenVisitors } from './green-visitors.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createPieceView } from '../knockables/piece-view.js';
import { footprint, weightOf } from '../knockables/weights.mjs';

const bench = [-4263,-1183], truck = [-4278.93,-1183.05];
// What a car moves here (knockables/knocks.mjs): the truck and the two A-frame boards. The truck's own
// board is part of its file; its middle in the file is TRUCK_BOARD.
const TRUCK_YAW = -Math.PI/2, TRUCK_BOARD = [2.05,-1.315];
const loose = {
  truck:{ key:'run-club:truck', kind:'coffee-truck', x:truck[0], z:truck[1], yaw:TRUCK_YAW, lift:.02 },
  truckBoard:{ key:'run-club:truck-board', kind:'sandwich-board', x:truck[0]-TRUCK_BOARD[1], z:truck[1]+TRUCK_BOARD[0], yaw:TRUCK_YAW, lift:.02, size:[.62,.92,.43] },
  clubBoard:{ key:'run-club:board', kind:'sandwich-board', x:bench[0]+1, z:bench[1]+4.15, yaw:0, lift:.045, size:[.82,.91,.4] },
};
const positions = [{ x:bench[0], z:bench[1], leading:true, outfit:'tee-teal' }];
for (const [count,radius] of [[7,3.25],[9,5.25]]) {
  for (let i=0;i<count;i++) {
    const t = (i/(count-1)-.5)*Math.PI*.94 + (count===7?.018:-.02);
    positions.push({ x:bench[0]+radius*Math.cos(t), z:bench[1]+radius*Math.sin(t),
      outfit:RUNNERS[(positions.length*3+1)%RUNNERS.length].id });
  }
}

function buildProps(group, ground, pieces, items) {
  let boxes = []; const mat = new T.MeshStandardMaterial({vertexColors:true,roughness:.71});
  function part(geometry,color,x,y,z,rx=0,ry=0,rz=0) {
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
    const tint = new T.Color(color), rgb = new Float32Array(geometry.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3) tint.toArray(rgb,i);
    geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
    geometry.deleteAttribute('uv'); boxes.push(geometry.toNonIndexed());geometry.dispose();
  }
  function box(x,y,z,width,height,depth,color,rx=0) {
    part(new T.BoxGeometry(width,height,depth),color,x,y,z,rx);
  }
  const [bx,bz]=bench, by=ground(bx,bz)+.05;
  // The bench itself is the textured promenade bench of the street furniture kit
  // (street-furniture-kit/placements.mjs, site 'run-club-bench'), seat top 0.47 m.

  // A chalkboard at the edge of the warm-up circle faces the boulevard. It is its own mesh, built around
  // its base: a car knocks it over.
  const club=boxes, signX=0, signY=0, signZ=0;
  boxes=[];
  for(const side of [-1,1]){
    for(const offset of [-1,1])
      box(signX+side*.39,signY+.45,signZ+offset*.15,.045,.91,.045,offset*.27);
  }
  box(signX,signY+.47,signZ+.15,.82,.70,.038,0x284d49,.27);
  const boardGeometry=mergeGeometries(boxes);boxes.forEach(g=>g.dispose());boxes=club;
  const boardMesh=new T.Mesh(boardGeometry,mat);boardMesh.castShadow=boardMesh.receiveShadow=true;
  // The lead runner's towel and refill bottles sit at the end of the bench.
  box(bx+.025,by+.471,bz+.76,.35,.027,.31,0xe7a860);
  box(bx+.20,by+.395,bz+.76,.024,.16,.31,0xe7a860);
  for(const [dz,tint,h] of [[.96,0x448a87,.24],[1.12,0xc89654,.21]]){
    part(new T.CylinderGeometry(.044,.048,h,12),tint,bx+.15,by+h/2,bz+dz);
    part(new T.CylinderGeometry(.029,.041,.042,12),0x394441,bx+.15,by+h+.021,bz+dz);
  }
  // A generic step-van coffee truck (public/models/props/coffee-truck.glb, no brand): its front (-Z in
  // the file) turns to +X and its service window (+X in the file) faces the footway at +Z.
  createGltfLoader().loadAsync(CITY_ASSET_ROOT+'models/props/coffee-truck.glb').then(({scene:van})=>{
    van.traverse(o=>{if(o.isMesh){o.castShadow=o.name!=='coffee_truck_glass';o.receiveShadow=true;}});
    const sign=van.getObjectByName('chalkboard_sign');
    if(sign){
      sign.removeFromParent();sign.position.set(-TRUCK_BOARD[0],0,-TRUCK_BOARD[1]);
      pieces.add(items.truckBoard.key,[sign],items.truckBoard);
    }
    pieces.add(items.truck.key,[van],items.truck);
  }).catch(err=>console.warn('Marina Run Club coffee truck',err));
  const geom = mergeGeometries(boxes);boxes.forEach(g=>g.dispose());
  const mesh=new T.Mesh(geom,mat);mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  function label(text,width,height,px,py,pz,angle=0,background='#493627',font='bold italic 78px Georgia') {
    const canvas=document.createElement('canvas'); canvas.width=512;canvas.height=128;
    const c=canvas.getContext('2d');c.fillStyle=background;c.fillRect(0,0,512,128);
    c.fillStyle='#fff0cf';c.textAlign='center';c.textBaseline='middle';c.font=font;c.fillText(text,256,66,495);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    const sign=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshStandardMaterial({map,roughness:.78}));
    sign.position.set(px,py,pz);sign.rotation.y=angle;return sign;
  }
  const board=label('MARINA RUN CLUB',.74,.24,signX,signY+.50,signZ+.187,0,'#284d49','bold 59px sans-serif');
  board.rotation.x=.27;
  pieces.add(items.clubBoard.key,[boardMesh,board],items.clubBoard);
}

const forward = new T.Vector3(1,0,0), across = new T.Vector3(0,0,1);
function warmup(gltf,leader) {
  const body=clone(gltf.scene);
  const idle=gltf.animations.find(c=>c.name==='idle');
  const mixer=new T.AnimationMixer(body);
  if(idle){mixer.clipAction(idle).play();mixer.update(0);}
  const bones = new Map();
  for(const side of ['L','R'])for(const name of ['UpperArm','Forearm','Thigh','Calf','Foot']){
    const bone=body.getObjectByName('Bip01_'+side+'_'+name);
    if(bone)bones.set(side+name,{bone,rest:bone.quaternion.clone()});
  }
  body.updateMatrixWorld(true);
  const q=new T.Quaternion(),axis=new T.Vector3(), footPoint=new T.Vector3();
  const baseY=body.position.y;
  const ankleHeight=()=>Math.min(...['LFoot','RFoot'].map(n=>bones.get(n).bone.getWorldPosition(footPoint).y));
  const sole=ankleHeight();
  function rotate(name,worldAxis,angle) {
    const b=bones.get(name); if(!b)return;
    b.bone.parent.getWorldQuaternion(q).invert();
    axis.copy(worldAxis).applyQuaternion(q);
    b.bone.quaternion.copy(b.rest).premultiply(q.setFromAxisAngle(axis,angle));
  }
  // Bake once per outfit. Each attendee can sample the same skeleton clip at a different phase.
  const times=[], positions=[], values=new Map([...bones.keys()].map(k=>[k,[]]));
  for(let i=0;i<=32;i++){
    const phase=i/32, lift=Math.max(0,Math.sin(phase*Math.PI*2)), bend=Math.max(0,-Math.sin(phase*Math.PI*2));
    body.position.y=baseY;
    for(const [side,sign] of [['L',1],['R',-1]]){
      rotate(side+'Thigh',forward,-.49*bend-.075*lift);
      rotate(side+'Calf',forward,1.02*bend+.16*lift);
      rotate(side+'Foot',forward,-.53*bend-.085*lift);
      rotate(side+'UpperArm',across,sign*(leader?.24+lift*.97:.14+lift*1.10));
      rotate(side+'Forearm',forward,-.32-.40*lift);
    }
    body.updateMatrixWorld(true);
    positions.push(body.position.x,baseY+sole-ankleHeight()+(leader?0:.27*lift),body.position.z);
    for(const [k,rec] of bones)values.get(k).push(...rec.bone.quaternion.toArray());
    times.push(phase);
  }
  const tracks=[new T.VectorKeyframeTrack('.position',times,positions)];
  for(const [k,rec] of bones)tracks.push(new T.QuaternionKeyframeTrack(rec.bone.name+'.quaternion',times,values.get(k)));
  return {body, clip:new T.AnimationClip('warmup',1,tracks)};
}
export function createRunClub(scene,ground,socialSeed,knocks=null) {
  const social=createGreenVisitors(scene,ground,socialSeed);
  const group=new T.Group();group.name='Marina Run Club';scene.add(group);
  const actors=[], models=new Map(), loader=createGltfLoader();
  const obstacles=positions.map(p=>({x:p.x,z:p.z,r:.33,person:true}));
  for(const dz of [-.7,0,.7])obstacles.push({x:bench[0],z:bench[1]+dz,r:.35});
  const items=Object.fromEntries(Object.entries(loose).map(([name,it])=>[name,{...it,y:ground(it.x,it.z)+it.lift}]));
  const movable=Object.values(items), pieces=createPieceView(group,'Marina Run Club loose things');
  knocks?.add({near:(p,reach)=>movable.filter(it=>Math.abs(it.x-p.x)<reach+4&&Math.abs(it.z-p.z)<reach+4)});
  // (walkers go around the truck where it stands now; a board that was hit is no longer in the way)
  const contacts=()=>movable.flatMap(it=>{
    const pose=knocks?.pose(it.key);
    if(pose&&it!==items.truck)return [];
    const [qx,qy,qz,qw]=pose?.q??[0,Math.sin(it.yaw/2),0,Math.cos(it.yaw/2)];
    const yaw=Math.atan2(2*(qx*qz+qw*qy),1-2*(qx*qx+qy*qy));
    return footprint(pose?.x??it.x,pose?.z??it.z,yaw,it.size??weightOf(it.kind).size).map(c=>({...c,...(knocks?{knock:it.key}:{})}));
  });
  let loaded=false,attempt=0,clock=0,props=false;
  return {
    update(dt,camera,taken=()=>false) {
      social.update(dt,camera,taken);
      clock+=dt;
      group.visible=Math.hypot(camera.x-bench[0],camera.z-bench[1])<265;
      if(!group.visible)return;
      if(!props){buildProps(group,ground,pieces,items);props=true;}
      pieces.update(knocks??{pose:()=>null});
      if(!loaded && clock>=attempt){
        loaded=true;attempt=clock+15;
        Promise.all([...new Set(positions.map(p=>p.outfit))].map(async id=>{
          if(!models.has(id))models.set(id,await loader.loadAsync(RUNNERS.find(r=>r.id===id).url));
        })).then(()=>{
          const templates=new Map();
          for(const [i,p] of positions.entries()){
            const k=p.outfit+(p.leading?' leader':'');
            if(!templates.has(k))templates.set(k,warmup(models.get(p.outfit),p.leading));
            const {body,clip}=templates.get(k),model=clone(body), anchor=new T.Group();anchor.add(model);
            anchor.position.set(p.x,ground(p.x,p.z)+.05+(p.leading?.461:0),p.z);
            anchor.rotation.y=p.leading?-Math.PI/2:Math.atan2(p.x-bench[0],p.z-bench[1]);
            const mixer=new T.AnimationMixer(model);
            mixer.clipAction(clip).play();mixer.setTime(i*.137);mixer.timeScale=.87+(i%5)*.029;
            group.add(anchor);actors.push(mixer);
          }
        }).catch(err=>{loaded=false;console.warn('Marina Run Club',err);});
      }
      for(const a of actors){
        // (one who is a robot now, robot-uprising/, is drawn there)
        const w=a.person,down=!!w.fall?.points;a.anchor.visible=!taken(w.id);
        a.body.restore();
        // On their own way (aside, or back to their place) they jog; the rest of the time they jump.
        if(w.v>.1!==a.run.isRunning()){const go=w.v>.1;a.jack.setEffectiveWeight(go?0:1);if(go)a.run.reset().play();else a.run.stop();}
        a.mixer.update(dt);
        // (the leader comes down off the bench)
        const off=Math.min(1,Math.hypot(w.x-(a.homeX??=w.x),w.z-(a.homeZ??=w.z))/.4);
        a.anchor.position.set(w.x,ground(w.x,w.z)+.05+(gone?0:a.stage)*(1-off),w.z);a.anchor.rotation.y=-w.heading;
        if(down)a.body.pose(a.model,w);
      }
    },
    nearby:p=>Math.hypot(p.x-bench[0],p.z-bench[1])<34?[...obstacles,...contacts(),...social.nearby(p)]:social.nearby(p),
    info:()=>({runners:actors.length?actors.length-1:0, leader:actors.length>0,visible:group.visible,social:social.info()})
  };
}
