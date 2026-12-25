import * as T from 'three';
import {Mesh} from '../streetcar/model.js';
import {metroRoute, initialService, trainPose, advanceTrain, vehicleClearance, railPoint} from './route.mjs';
import {metroModels} from './model.js';

const rgb=h=>new T.Color(h).toArray();
const rail=rgb('#abb1b3'),slot=rgb('#282c2c'), concrete=rgb('#777771'), steel=rgb('#394247'), wire=rgb('#2a2929'), edge=rgb('#d4b65c');
export function trackGeometry(route,ground){
  const mesh=new Mesh(), p=route.path;
  function point(s,dir,offset,lift){
    const v=railPoint(p,s,dir,offset);
    return [v.x,ground(v.x,v.z)+lift,v.z];
  }
  const sections=Math.ceil(p.len/3);
  for(const direction of [-1,1]){
    function strip(lo,hi,lift,color,poured=false){
      let a=point(0,direction,lo,lift), b=point(0,direction,hi,lift);
      for(let i=1;i<=sections;i++){
        const s=p.len*i/sections,c=point(s,direction,lo,lift),d=point(s,direction,hi,lift);
        // (poured concrete: every slab has its own gray)
        const tone=poured?.84+.2*((i*(direction+3)*.618034)%1):1;
        mesh.quad(a,b,d,c,poured?color.map(v=>v*tone):color,[0,1,0],[0,1,0],[0,1,0],[0,1,0]);a=c;b=d;
      }
    }
    // Above the paint of a crossing (.218, src/render/street-markings.ts); staggered where the two tracks come together.
    strip(-1.44,1.44,.225+direction*.001,concrete,true);
    for(const side of [-1,1]){
      strip(side*.716-.102,side*.716+.102,.238+direction*.001,slot);
      strip(side*.716-.036,side*.716+.036,.250+direction*.001,rail);
    }
    for(const stop of route.stops.slice(1)){
      const ds=stop.s,side=direction;
      for(let j=-13;j<13;j++){
        const lo=side*1.51,hi=side*2.46;
        const a=point(ds+j,direction,lo,.42),b=point(ds+j+1,direction,lo,.42),c=point(ds+j+1,direction,hi,.42),d=point(ds+j,direction,hi,.42);
        mesh.quad(a,b,c,d,concrete);
        mesh.quad(a,b,[b[0],b[1]-.23,b[2]],[a[0],a[1]-.23,a[2]],edge);
      }
    }
    let prev=point(0,direction,0,5.88);
    for(let s=31;s<p.len+31;s+=31){
      const next=point(Math.min(s,p.len),direction,0,5.88);
      mesh.cylinder(prev,next,.021,4,wire,false);prev=next;
    }
  }
  for(let s=15;s<p.len-15;s+=62){
    const base=point(s,1,-1.85,.2),top=[base[0],base[1]+6.55,base[2]];
    mesh.cylinder(base,top,.10,8,steel);
    for(const d of [-1,1]){
      const end=point(s,d,0,6.13);
      mesh.cylinder([base[0],base[1]+6.15,base[2]],end,.052,6,steel);
      mesh.cylinder(end,point(s,d,0,5.88),.036,4,steel);
    }
  }
  return mesh.geometry();
}
export function createEmbarcaderoMetro(scene,muni,ground) {
  const route=metroRoute(muni);
  if (!route) return {reset(){}, step(){}, view(){}, nearby:()=>[], info:()=>({active:false})};
  const trains=initialService(route), models=metroModels(scene,trains);
  const track=new T.Mesh(trackGeometry(route,ground),new T.MeshStandardMaterial({
    vertexColors:true, side:T.DoubleSide, roughness:.82,metalness:.15
  }));
  track.name='N Judah surface tracks';track.receiveShadow=true;scene.add(track);
  const warningDistance=[Infinity,Infinity];
  let senseIn=0;
  function reset(){
    initialService(route).forEach((t,i)=>Object.assign(trains[i],t));
    senseIn=0;warningDistance.fill(Infinity);
  }
  function step(dt,cab,vehicles){
    senseIn-=dt;
    if(senseIn<=0){
      senseIn=.1;
      for(const train of trains) {
        const other=trains[1-train.id];
        const gap=(other.s-train.s)*train.direction;
        const commonTrack=train.direction===other.direction || Math.min(other.s,route.path.len-other.s)<47;
        const trainClearance=commonTrack && gap>0 ? Math.max(0,gap-30) : Infinity;
        warningDistance[train.id]=Math.min(trainClearance,vehicleClearance(train,route,cab,vehicles));
      }
    }
    for(const train of trains){
      const previous=train.s;
      advanceTrain(train,route,dt,warningDistance[train.id]);
      warningDistance[train.id]=Math.max(0,warningDistance[train.id]-Math.abs(train.s-previous));
    }
  }
  function place(mesh,p){mesh.position.set(p.x,p.y,p.z);mesh.rotation.order='YXZ';mesh.rotation.set(p.pitch,-p.heading,0);}
  function view(eye){
    track.visible=eye.x>-900 && eye.x<1700 && eye.z>-400 && eye.z<3000;
    trains.forEach((train,i)=>{
      const model=models[i], middle=trainPose(route,train.s,train.direction,ground);
      model.group.visible=Math.hypot(eye.x-middle.x,eye.z-middle.z)<700;
      if(!model.group.visible) return;
      place(model.bellows,middle);
      model.halves.forEach(({mesh,sign},j)=>{
        const end=j===0?1:-1;
        const pose=trainPose(route,train.s+end*train.direction*7,train.direction,ground);
        if(end<0){pose.heading+=Math.PI;pose.pitch*=-1;}
        place(mesh,pose);
        sign.material=model.signs[train.direction>0?1:0];
      });
    });
  }
  function nearby(cab){
    const obstacles=[];
    for(const train of trains){
      const middle=trainPose(route,train.s,train.direction,ground);
      if(Math.hypot(cab.x-middle.x,cab.z-middle.z)>38) continue;
      for(const end of [-1,1]){
        const p=trainPose(route,train.s+7*train.direction*end,train.direction,ground);
        const body={key:'metro-'+train.id+'-'+end,mass:32000,x:p.x,z:p.z,vx:p.tx*train.speed,vz:p.tz*train.speed,box:{heading:p.heading,hl:6.7,hw:1.32}};
        for(let k=-5;k<=5;k+=2) obstacles.push({x:p.x+k*p.tx,z:p.z+k*p.tz,r:1.32,person:false,body});
      }
    }
    return obstacles;
  }
  function info(){return {active:true,metres:route.path.len,stops:route.stops.map(s=>s.name),trains:trains.map(t=>({...t,...railPoint(route.path,t.s,t.direction)}))};}
  return {reset,step,nearby,view,info};
}
