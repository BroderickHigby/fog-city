import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {ContactShadows} from '../../src/render/contact-shadows.ts';
import {CROWD_FILES} from '../../src/render/crowd-humans.ts';
import {compactCrowdAvatar,onlyRead} from '../../src/render/crowd-avatar-compact.ts';
import {HAIR_ALPHA_CUT} from '../../src/render/player-body.ts';
import {CITY_ASSET_ROOT} from '../asset-root.mjs';
import {RUNNERS} from '../promenade/runners/index.js';
import {greenVisit,greenMoment} from './green-social.mjs';
import {createGreenActor} from './green-poses.js';
import {createTumbleBody,readPoints} from '../promenade/tumble-body.js';

const CENTRE=[-4230,-1197], ENTER=118, LEAVE=150;
const PERSON_ID=761200;
const social=CROWD_FILES.map(file=>({id:file.split('/').at(-1).replace('.glb',''),url:CITY_ASSET_ROOT+file}));
const sport=RUNNERS.map(({id,url})=>({id,url}));
const costumes=new Map([...social,...sport].map(model=>[model.id,model.url]));

export function createGreenVisitors(scene,ground,seed){
  const session=Number.isInteger(seed)?seed>>>0:crypto.getRandomValues(new Uint32Array(1))[0];
  const group=new T.Group();group.name='Visitors on Marina Green';scene.add(group);
  const shadows=new ContactShadows(6);group.add(shadows.mesh);
  const loader=new GLTFLoader().register(onlyRead),templates=new Map();
  let visit=0,time=0,started=false,ready=[],sites=[];
  const point=new T.Vector3();

  function load(id){
    const cached=templates.get(id);
    if(cached)return cached;
    const result=loader.loadAsync(costumes.get(id)).then(async gltf=>{
      // Original PBR primitives are still usable when this outfit cannot be compacted.
      try { await compactCrowdAvatar(gltf.scene,{alphaTest:HAIR_ALPHA_CUT,side:T.FrontSide}); } catch {}
      return gltf;
    }).catch(error=>{templates.delete(id);throw error;});
    templates.set(id,result);
    return result;
  }

  function start(){
    visit++;time=0;started=true;const epoch=visit;
    sites=greenVisit(session,visit,social.map(m=>m.id),sport.map(m=>m.id));
    for(const site of sites){
      Promise.all(site.actors.map(member=>load(member.model))).then(models=>{
        if(!started||visit!==epoch)return;
        const pair=models.map((gltf,role)=>{
          const actor=createGreenActor(gltf);
          if(!actor)return null;
          actor.root.updateMatrixWorld(true);
          const bones={};
          for(const name of ['Head','MUpperLip','MBottomLip','L_Hand','R_Hand','L_Foot','R_Foot'])bones[name]=actor.root.getObjectByName('Bip01_'+name);
          const head=bones.Head;
          const headHeight=actor.headHeight??(head?actor.root.worldToLocal(head.getWorldPosition(new T.Vector3())).y:1.55);
          const anchor=new T.Group();anchor.add(actor.root);
          // What the player's car does to them is promenade/tumble.mjs: a fall, or a step aside.
          const person={id:PERSON_ID+site.actors[role].id,x:0,z:0,heading:0,v:0,type:'walker',knockable:true};
          person.pointsNow=()=>readPoints(actor.root);
          return {person,body:createTumbleBody(),stride:0,actor,role,anchor,bones,headHeight,model:site.actors[role].model};
        });
        if(pair.some(member=>!member)){for(const member of pair)member?.actor.dispose();return;}
        if(site.paired&&pair.every(member=>member.actor.supports('kiss'))){
          const heights=pair.map(({role,headHeight})=>{
            const offset=(role===0?-1:1)*.17;
            return headHeight+ground(site.x+site.ax*offset,site.z+site.az*offset);
          });
          const reaches=pair.map(({actor,role})=>actor.kissReach(heights[1-role]-heights[role],role));
          if(reaches.every(reach=>Number.isFinite(reach)&&reach>0))site.kissDistance=reaches[0]+reaches[1];
        }
        for(const member of pair)group.add(member.anchor);
        ready.push({site,pair,lost:0,supports:activity=>
          (activity!=='kiss'||site.kissDistance!=null)&&pair.every(m=>m.actor.supports(activity))});
        ready.sort((a,b)=>a.site.id-b.site.id);
      }).catch(error=>console.warn('Marina Green visitor outfit',error));
    }
  }

  function end(){
    started=false;group.visible=false;
    for(const {pair} of ready)for(const {anchor,actor} of pair){anchor.removeFromParent();actor.dispose();}
    ready=[];sites=[];
  }

  /** taken(id): that visitor is a robot now (robot-uprising/), and the robot is drawn in their place. */
  function update(dt,camera,taken=()=>false){
    const distance=Math.hypot(camera.x-CENTRE[0],camera.z-CENTRE[1]);
    if(started&&distance>LEAVE)end();
    if(!started&&distance<ENTER)start();
    group.visible=started;
    if(!started)return;
    time+=Math.max(0,dt);
    shadows.begin();
    for(const group of ready){
      const {site,pair,supports}=group;
      // A group waits for a member who was knocked over: their visit goes on where it stopped.
      if(pair.some(m=>m.person.fall))group.lost+=Math.max(0,dt);
      for(const member of pair){
        const state=greenMoment(site,time-group.lost,member.role,supports),p=member.person;
        if(p.fall){state.x=p.x;state.z=p.z;state.heading=p.heading;state.speed=p.v;state.activity=p.v>.1?'walk':'idle';state.intensity=0;member.stride+=p.v*dt/.83;state.phase=member.stride%1;}
        else{p.x=state.x;p.z=state.z;p.heading=state.heading;p.v=0;}
        const y=ground(state.x,state.z)+.045;
        p.y=y;member.state=state;member.anchor.position.set(state.x,y,state.z);
        member.anchor.rotation.y=-state.heading;
      }
      for(const member of pair){
        const other=pair[1-member.role],{state,anchor}=member;
        const partnerHeightDelta=other?other.anchor.position.y+other.headHeight-anchor.position.y-member.headHeight:0;
        const {activity,intensity}=state;
        member.body.restore();
        member.performed=member.actor.update({...state,dt,partnerHeightDelta});
        anchor.visible=!taken(member.person.id);
        if(member.body.pose(member.actor.root,member.person)||!anchor.visible)continue;
        shadows.add(state.x,anchor.position.y,state.z,state.heading,.56,activity==='pushup' ? .55+intensity*.95 : .50);
      }
    }
    shadows.end();
  }

  function nearby(p){
    if(!started||Math.hypot(p.x-CENTRE[0],p.z-CENTRE[1])>64)return [];
    const hit=[];
    for(const {pair} of ready)for(const m of pair){
      if(!m.state||!m.anchor.visible||Math.hypot(m.state.x-p.x,m.state.z-p.z)>=8)continue;
      hit.push({x:m.state.x,z:m.state.z,r:.29,person:true});
      if(m.performed==='pushup'&&m.bones.Head&&m.bones.L_Foot){
        // A horizontal body occupies more ground than the standing root.
        const head=m.bones.Head.getWorldPosition(point),hx=head.x,hz=head.z;
        const feet=m.bones.L_Foot.getWorldPosition(point);
        for(const f of [.25,.75])hit.push({x:feet.x+(hx-feet.x)*f,z:feet.z+(hz-feet.z)*f,r:.28,person:true});
      }
    }
    return hit;
  }
  /** The people themselves, for promenade/tumble.mjs. */
  const people=()=>started?ready.flatMap(({pair})=>pair.filter(m=>m.state).map(m=>m.person)):[];
  return {update,nearby,people,info:()=>({seed:session,visit,time,planned:sites.length,
    groups:ready.map(({site,pair})=>({id:site.id,center:[site.x,site.z],kissDistance:site.kissDistance,members:pair.filter(m=>m.state).map(m=>({
      model:m.model,activity:m.performed,role:m.role,phase:m.state.phase,intensity:m.state.intensity,
      x:m.state.x,y:m.anchor.position.y,z:m.state.z,heading:m.state.heading,
      joints:Object.fromEntries(Object.entries(m.bones).filter(([,bone])=>bone).map(([name,bone])=>[name,bone.getWorldPosition(point).toArray()])),
    }))}))})};
}
