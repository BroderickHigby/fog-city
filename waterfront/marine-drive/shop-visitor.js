import {hinge,hutLocal,hutPoint,shopLeaf} from './west-bluff-site.mjs';

// One continuous visit, out and back along the same clear aisle. Distances are
// in the store's longitudinal/transverse frame, shared with the opening and fixtures.
const waypoints=[[-6.2,7.4],[-6.35,4.65],[-5.30,2.17],[-3.2,.55],[-1.25,-.16],
  [.12,-.17],[2.15,-.17],[3.15,-.22],[5.2,.47],[6.95,.53]];
const route=waypoints.map(([u,v])=>hutPoint(u,v));
const closed=0, fullyOpen=Math.PI*.492;
export function shopVisitor(ground,doorView) {
  const visitor={id:760210,type:'walker',x:route[0][0],z:route[0][1],v:0,heading:0,tote:true,knockable:true};
  let index=1,direction=1,pause=1.5,angle=closed,hold=0,visits=0,phase='approaching',active=false;
  const latch=shopLeaf(0,.5);
  function nearLeaf(point,r){return point&&Math.hypot(point.x-latch[0],point.z-latch[1])<r;}
  function step(view,car,player,dt){
    active=Math.abs(view.x-latch[0])<175&&Math.abs(view.z-latch[1])<175;
    if(!active)return [];
    const [u,v]=hutLocal(visitor.x,visitor.z), near=nearLeaf(visitor,2.95)||nearLeaf(player,2.95);
    hold=near?1.25:Math.max(0,hold-dt);
    angle=hold?Math.min(fullyOpen,angle+dt*1.9):Math.max(closed,angle-dt*1.05);doorView(angle);
    visitor.v=0;
    const finish=()=>{
      if(direction===1&&index===route.length-1){direction=-1;index--;pause=4.2;phase='browsing';}
      else if(direction===-1&&index===0){direction=1;index=1;pause=3.6;phase='outside';visits++;}
      else index+=direction;
    };
    if(visitor.fall)return [visitor]; // (promenade/tumble.mjs brings them back)
    if(pause>0)pause=Math.max(0,pause-dt);
    else {
      const [tx,tz]=route[index],dx=tx-visitor.x,dz=tz-visitor.z,dist=Math.hypot(dx,dz);
      if(dist<.006)finish();
      else{
        visitor.heading=Math.atan2(dx,-dz);
        // Stop before the leaf's sweep, and yield to anyone in the same aisle.
        const waiting=direction>0?u>-.67&&u<.55:u<2.2&&u>.55;
        const inFront=(body,r)=>{
          if(!body)return false;
          const a=body.x-visitor.x,b=body.z-visitor.z,along=(a*dx+b*dz)/dist;
          return along>-.08 && along<r+.58 && Math.abs(a*dz-b*dx)/dist<r;
        };
        if(!(waiting&&Math.abs(v)<.80&&angle<fullyOpen*.96)&&!inFront(player,.48)&&!inFront(car,1.28)){
          const move=Math.min(dist,dt*(u<-.8?1.18:.86));
          visitor.x+=dx*move/dist;visitor.z+=dz*move/dist;visitor.v=move/dt;
          phase=direction>0?(u<.63?'approaching':'entering'):(u>.63?'leaving':'outside');
          if(move===dist)finish();
        }
      }
    }
    visitor.y=ground(visitor.x,visitor.z);
    return [visitor];
  }
  function nearby(point){
    if(!nearLeaf(point,13))return [];
    const objects=[];
    if(active&&Math.hypot(point.x-visitor.x,point.z-visitor.z)<4)objects.push({x:visitor.x,z:visitor.z,r:.31,person:true});
    if(nearLeaf(point,4.5)){
      const steps=Math.ceil(hinge.width/.18);
      for(let i=0;i<=steps;i++){
        const [x,z]=shopLeaf(angle,i/steps);objects.push({x,z,r:.094});
      }
    }
    return objects;
  }
  return {step,nearby,info:()=>({phase,angle,visits,x:visitor.x,z:visitor.z})};
}
