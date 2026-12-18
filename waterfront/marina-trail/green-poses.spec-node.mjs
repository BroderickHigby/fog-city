// node --test waterfront/marina-trail/green-poses.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {CROWD_FILES} from '../../src/render/crowd-humans.ts';
import {RUNNERS} from '../promenade/runners/index.js';
import {createGreenActor} from './green-poses.js';

const outfits=[
  ...CROWD_FILES.map(file=>[file.split('/').pop().slice(0,-4),new URL('../../public/'+file,import.meta.url)]),
  ...RUNNERS.map(r=>[r.id,new URL(r.url)]),
];
const cache=new Map();
async function load(url) {
  if(!cache.has(url.href)) {
    const bytes=await readFile(url),jsonLength=bytes.readUInt32LE(12);
    const gltf=JSON.parse(bytes.subarray(20,20+jsonLength).toString('utf8'));
    // Keep the original skins, clips, nodes, vertex weights and GLB binary chunk.
    // Materials alone trigger image decoding, which is irrelevant to these poses.
    gltf.materials=gltf.materials.map(m=>({name:m.name}));
    delete gltf.images;delete gltf.samplers;delete gltf.textures;
    const packed=Buffer.from(JSON.stringify(gltf));assert.ok(packed.length<=jsonLength);
    bytes.fill(0x20,20,20+jsonLength);packed.copy(bytes,20);
    const parsed=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
    cache.set(url.href,parsed);
  }
  return cache.get(url.href);
}
function rig(gltf) {
  const actor=createGreenActor(gltf),bones=new Map();
  actor.root.traverse(b=>{if(b.isBone)bones.set(b.name.replace(/^Bip01[ _]/,'').replaceAll(' ','_'),b);});
  return {...actor,bones};
}
const point=(actor,bone)=>actor.bones.get(bone).getWorldPosition(new T.Vector3());
const sides=['L','R'];
const custom=['dance','pushup','laugh','hug','kiss'];
const markers=['Head','MUpperLip','Spine2',...sides.flatMap(side=>['UpperArm','Forearm','Hand','Finger2','Finger22','Thigh','Calf','Foot','Toe0'].map(name=>side+'_'+name))];
function sameSkeleton(a,b,label){
  for(const [name,bone] of a.bones){
    const other=b.bones.get(name);
    assert.ok(bone.getWorldPosition(new T.Vector3()).distanceTo(other.getWorldPosition(new T.Vector3()))<.00002,label+' position '+name);
    const angle=bone.quaternion.clone().normalize().angleTo(other.quaternion.clone().normalize());
    assert.ok(angle<.00002,label+' orientation '+name+' '+angle.toFixed(7)+' rad');
  }
}

test('every social and sport outfit has the named animated joints used by Marina Green',async()=>{
  for(const [name,url] of outfits){
    const gltf=await load(url),actor=rig(gltf);
    try {
      assert.ok(actor.headHeight>1.3&&actor.headHeight<2,name+' head must be in metres');
      assert.ok(gltf.animations.some(c=>c.name==='walk')&&gltf.animations.some(c=>c.name==='idle'),name+' native movement clips');
      for(const bone of [...markers,'Spine1','MJaw','MBottomLip'])assert.ok(actor.bones.has(bone),name+' missing '+bone);
      for(const activity of ['idle','walk',...custom])assert.equal(actor.supports(activity),true,name+' '+activity);
      assert.equal(actor.supports('unknown'),false);
    } finally {actor.dispose();}
  }
});

for(const clock of [{name:'frozen idle clip',dt:0},{name:'advancing native clip',dt:1/15}]){
test('a full push-up keeps hands and toes planted with '+clock.name,async()=>{
  for(const [name,url] of outfits){
    const actor=rig(await load(url));
    try {
      if(clock.dt)actor.update({activity:'walk',speed:1.35,dt:.67});
      const samples=[];
      for(let i=0;i<=24;i++){
        actor.update({activity:'pushup',phase:i/24,intensity:1,dt:clock.dt});
        samples.push({
          chest:point(actor,'Spine2'),
          sides:sides.map(side=>({
            toe:point(actor,side+'_Toe0'),wrist:point(actor,side+'_Hand'),
            palm:point(actor,side+'_Finger2'),tip:point(actor,side+'_Finger22'),
            elbow:point(actor,side+'_Forearm'),shoulder:point(actor,side+'_UpperArm')
          }))
        });
      }
      const chest=samples.map(p=>p.chest.y);
      assert.ok(Math.max(...chest)-Math.min(...chest)>.17,name+' torso barely moves');
      if(!clock.dt)assert.ok(samples[0].chest.distanceTo(samples.at(-1).chest)<.002,name+' repeat does not close');
      for(let side=0;side<sides.length;side++){
        const limbs=samples.map(s=>s.sides[side]);
        const ground=samples.map(s=>Math.min(...s.sides.map(v=>v.toe.y)));
        let maxDrift=0,maxClearance=-Infinity,minFinger=Infinity,maxFinger=-Infinity;
        let maxToeTravel=0;const elbowAngles=[];
        for(let i=0;i<limbs.length;i++){
          const {wrist,tip,palm,toe,elbow,shoulder}=limbs[i];
          maxDrift=Math.max(maxDrift,Math.hypot(wrist.x-limbs[0].wrist.x,wrist.z-limbs[0].wrist.z));
          maxToeTravel=Math.max(maxToeTravel,toe.distanceTo(limbs[0].toe));
          maxClearance=Math.max(maxClearance,wrist.y-ground[i]);
          minFinger=Math.min(minFinger,palm.y-ground[i],tip.y-ground[i]);
          maxFinger=Math.max(maxFinger,palm.y-ground[i],tip.y-ground[i]);
          elbowAngles.push(shoulder.clone().sub(elbow).angleTo(wrist.clone().sub(elbow)));
        }
        const label=name+' '+sides[side];
        assert.ok(maxToeTravel<.02,label+' supporting toe travel '+maxToeTravel.toFixed(3)+' m');
        assert.ok(maxClearance<.055,label+' wrist above the lowest toe '+maxClearance.toFixed(3)+' m');
        assert.ok(maxDrift<.012,label+' hand slides '+maxDrift.toFixed(3)+' m through the repetition');
        assert.ok(minFinger>-.016&&maxFinger<.045,label+' palm/finger range relative to supporting toe '+minFinger.toFixed(3)+' to '+maxFinger.toFixed(3)+' m');
        assert.ok(Math.max(...elbowAngles)-Math.min(...elbowAngles)>.65,label+' repetition lacks elbow extension');
      }
    } finally {actor.dispose();}
  }
});

}

test('mixed-height partners bring their lips or arms into reciprocal contact from both roles',async()=>{
  const short=await load(outfits.find(([id])=>id==='Female_Adult_03')[1]);
  const tall=await load(outfits.find(([id])=>id==='Male_Adult_10')[1]);
  for(const order of [[short,tall],[tall,short]]){
    for(const activity of ['hug','kiss']){
      const pair=order.map(rig),group=new T.Group();
      group.position.set(-4251,4.2,-1190);group.rotation.y=.91;
      const grade=.055,delta=pair[1].headHeight+grade-pair[0].headHeight;
      const gap=activity==='kiss'?pair[0].kissReach(delta,0)+pair[1].kissReach(-delta,1):.47;
      for(const [role,a] of pair.entries()){
        group.add(a.root);
        a.root.position.set(0,role*grade,(role===0?1:-1)*gap/2);
        a.root.rotation.y=role*Math.PI;
      }
      try {
        for(const [role,a] of pair.entries()){
          const b=pair[1-role];const delta=b.headHeight+b.root.position.y-a.headHeight-a.root.position.y;
          a.update({activity,intensity:1,role,partnerHeightDelta:delta});
        }
        const heads=pair.map(a=>point(a,'Head'));
        const headGap=heads[0].distanceTo(heads[1]);
        assert.ok(headGap>.14&&headGap<.44,activity+' head origin separation '+headGap.toFixed(3));
        if(activity==='kiss'){
          const lips=pair.map(a=>point(a,'MUpperLip').lerp(point(a,'MBottomLip'),.5));
          assert.ok(lips[0].distanceTo(lips[1])<.026,'mixed-height kiss has a mouth gap of '+lips[0].distanceTo(lips[1]).toFixed(3)+' m');
        }
        for(const [role,a] of pair.entries()){
          const other=pair[1-role],partnerChest=point(other,'Spine2');
          for(const side of sides){
            const hand=point(a,side+'_Hand');
            assert.ok(hand.distanceTo(partnerChest)<.36,activity+' hand misses the other torso');
            assert.ok(hand.distanceTo(partnerChest)<hand.distanceTo(point(a,'Spine2')),activity+' hand stays on wearer');
          }
        }
      } finally {pair.forEach(a=>a.dispose());}
    }
  }
});

// Skinned, lip-weighted vertices provide an independent witness at the visible
// mouth. Identical joint poses can produce different silhouettes on these GLBs.
function lipVertices(actor) {
  const result=[];
  actor.root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh)return;
    const {skinIndex,skinWeight}=mesh.geometry.attributes;
    const lipBones=mesh.skeleton.bones.map(b=>/lip/i.test(b.name));
    for(let vertex=0;vertex<skinIndex.count;vertex++) {
      let weight=0;
      for(let influence=0;influence<4;influence++) {
        if(lipBones[skinIndex.getComponent(vertex,influence)])weight+=skinWeight.getComponent(vertex,influence);
      }
      if(weight>=.29)result.push({mesh,vertex});
    }
  });
  assert.ok(result.length>20,'fixture has too few visible lip vertices');
  return result;
}

function lipPositions(actor,vertices,frame) {
  actor.root.updateMatrixWorld(true);
  return vertices.map(({mesh,vertex})=>
    mesh.getVertexPosition(vertex,new T.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(frame));
}

test('actual mouth surfaces stay in contact on a sloping lawn while native clips advance',async()=>{
  const cases=[
    ['Male_Adult_10','Female_Adult_09',.0011,.91], // Marina seed 117
    ['Female_Adult_09','Male_Adult_10',-.03,-.44],
    ['Male_Adult_04','Male_Adult_06',.03,2.26],
    ['Female_Adult_01','Female_Adult_03',-.03,-1.6],
  ];
  for(const [first,second,grade,heading] of cases){
    const pair=await Promise.all([first,second].map(async key=>rig(await load(outfits.find(([id])=>id===key)[1]))));
    const vertices=pair.map(lipVertices),group=new T.Group();
    group.position.set(-4261,5.23,-1085);group.rotation.y=heading;
    const delta=pair[1].headHeight+grade-pair[0].headHeight;
    try{
      const reaches=pair.map((actor,role)=>actor.kissReach(role===0?delta:-delta,role));
      assert.ok(reaches.every(r=>r>.11&&r<.26),'contact reach must reflect this rig');
      const gap=reaches[0]+reaches[1],referenceFeet=[];
      pair.forEach((actor,role)=>{
        group.add(actor.root);
        actor.root.rotation.y=role*Math.PI;
        actor.root.position.set(0,role*grade,(role===0?1:-1)*gap/2);
        referenceFeet.push(sides.map(side=>point(actor,side+'_Toe0')));
        actor.update({activity:'walk',speed:1.3,dt:.3+role*.7});
      });
      group.updateMatrixWorld(true);
      const groupInverse=group.matrixWorld.clone().invert();
      let heldMouths;
      for(const intensity of [.2,.65,1,1,1,1,.65,.2]){
        pair.forEach((actor,role)=>actor.update({activity:'kiss',intensity,role,dt:.31,partnerHeightDelta:role===0?delta:-delta}));
        if(intensity!==1)continue;
        const mouths=pair.map((actor,i)=>lipPositions(actor,vertices[i],groupInverse));
        let nearest=Infinity,frontmost=Infinity;
        for(const a of mouths[0])for(const b of mouths[1]){
          nearest=Math.min(nearest,a.distanceTo(b));
          // Facing along the group's Z axis, adjacent X/Y samples bound the
          // overlap at contact without mistaking the sideways nose offset for it.
          if(Math.hypot(a.x-b.x,a.y-b.y)<.006)frontmost=Math.min(frontmost,a.z-b.z);
        }
        const label=first+' / '+second;
        assert.ok(nearest<.012,label+' nearest lip vertex distance '+nearest.toFixed(4)+' m');
        assert.ok(Number.isFinite(frontmost)&&frontmost>-.009,label+' lip skin signed depth '+frontmost.toFixed(4)+' m');
        for(let i=0;i<pair.length;i++) {
          if(heldMouths)for(let j=0;j<mouths[i].length;j++){
            assert.ok(mouths[i][j].distanceTo(heldMouths[i][j])<.0001,label+' sways away while contact is held');
          }
          for(const [j,side] of sides.entries())assert.ok(point(pair[i],side+'_Toe0').distanceTo(referenceFeet[i][j])<.001,label+' supporting foot moved');
        }
        heldMouths=mouths;
      }
    }finally{pair.forEach(actor=>actor.dispose());}
  }
});

test('uncalibrated outfits do not give the pair planner an invented contact distance',()=>{
  const scene=new T.Group();
  for(const name of ['Head','Spine1',...sides.flatMap(side=>['UpperArm','Forearm','Hand','Foot'].map(j=>side+'_'+j))]){
    const bone=new T.Bone();bone.name=name;scene.add(bone);
  }
  const actor=createGreenActor({scene,animations:[]});
  try {
    assert.equal(actor.supports('hug'),true);
    assert.equal(actor.kissReach(.04,0),null);
  }
  finally {actor.dispose();}
});

test('holding a procedural pose and resuming the native walk or idle leave no residual transforms',async()=>{
  for(const [name,url] of outfits){
    const gltf=await load(url),actor=rig(gltf),control=rig(gltf);
    try {
      for(const activity of custom){
        const request={activity,phase:.37,intensity:.83,partnerHeightDelta:.075};
        actor.update(request);
        const held=markers.map(n=>point(actor,n));
        for(let i=0;i<48;i++)actor.update(request);
        for(const [i,bone] of markers.entries())assert.ok(point(actor,bone).distanceTo(held[i])<.00002,name+' accumulated '+activity+' '+bone);
        for(const gait of ['walk','idle']){
          const next={activity:gait,dt:1/30,speed:gait==='walk'?1.35:0};
          actor.update(next);control.update(next);
          sameSkeleton(actor,control,name+' '+activity+' to '+gait);
          actor.update(request);
        }
      }
    } finally {actor.dispose();control.dispose();}
  }
});

test('one friend covers their mouth while the other laughs openly and both brace their belly',async()=>{
  const model=await load(outfits.find(([id])=>id==='Male_Adult_04')[1]);
  for(const role of [0,1]){
    const actor=rig(model),belly=role?'L':'R',gesture=role?'R':'L';
    try{
      const hands=[],mouths=[];
      for(let i=0;i<16;i++){
        actor.update({activity:'laugh',role,phase:i/16,intensity:1,dt:1/30});
        const lip=point(actor,'MUpperLip'),tip=point(actor,gesture+'_Finger22');
        if(role===0)assert.ok(tip.distanceTo(lip)<.11,'fingertips reach the corner of the mouth');
        assert.ok(point(actor,belly+'_Hand').distanceTo(point(actor,'Spine1'))<.25,'spare hand rests over belly');
        hands.push(point(actor,gesture+'_Hand'));mouths.push(lip);
      }
      const range=points=>Math.max(...points.flatMap(a=>points.map(b=>a.distanceTo(b))));
      assert.ok(range(mouths)>.06,'chuckle rocks the upper body');
      if(role===1)assert.ok(range(hands)>.12,'open-handed listener gestures while laughing');
    }finally{actor.dispose();}
  }
});
