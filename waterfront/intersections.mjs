import {buildRoadGraph} from '../src/sim/roads.ts';
import {buildTrafficSignals,signalAspect} from '../src/sim/traffic-signals.ts';
import {decodeJunction} from '../src/render/street-markings.ts';

// Use the same road approaches, phase groups and painted stop lines as the
// full city. The location data is surveyed; the timings are simulated.
export function makeIntersections(roads,signals,markings,furniture) {
  const controls=new Map(buildTrafficSignals(buildRoadGraph(roads),signals));
  const franklinBay=controls.get('n26723000');
  if(franklinBay) controls.set(franklinBay.node,{...franklinBay,greenSeconds:14});
  const edges=new Map(roads.edges.map(e=>[e.id,e]));
  const junctions=new Map(markings.junctions.map(raw=>[raw.id,raw]));
  const stops=new Set(furniture.stopSigns.map(sign=>sign.id));
  function forRoute(route) {
    const rules=[];
    route.streets.forEach((street,i)=>{
      const edge=edges.get(street.id);
      if(!edge || i===route.streets.length-1)return;
      const end=route.streets[i+1].s,p=route.at(end),last=edge.points.at(-1);
      const node=Math.hypot(p.x-last[0],p.z-last[1])<1?edge.b:edge.a;
      const control=controls.get(node);
      const signal=control?.approaches.has(edge.id);
      if(!signal&&!stops.has('stop:'+node+':'+edge.id))return;
      const raw=junctions.get(node),j=raw&&decodeJunction(raw),leg=j?.legs.find(l=>l.edge===edge.id);
      let line=end-9;
      if(leg?.stopAt>0){
        const x=j.x+leg.ox+leg.ux*leg.stopAt,z=j.z+leg.oz+leg.uz*leg.stopAt;
        const at=route.nearest(x,z).s;
        if(Math.abs(at-end)<45)line=at;
      }
      const s=Math.max(street.s+1,line-2.65);
      rules.push({...route.at(s,route.lane(s)),kind:signal?'signal':'stop',node,edge:edge.id});
    });
    return rules;
  }
  return {controls,forRoute};
}

export function drivingRule(rules,state,controls,metres,speed,tick) {
  // A stop is complete only after pausing at the line. Once committed on
  // amber or released on green the car can clear the junction.
  const next=rules.find(r=>r.s>=metres-2);
  if(!next||next.s-metres>64)return null;
  const id=next.node+'/'+next.edge;
  if(state.id!==id){state.id=id;state.cleared=false;state.hold=0;}
  if(state.cleared)return null;
  const remaining=next.s-metres;
  if(next.kind==='stop'){
    if(Math.abs(speed)<.6&&remaining<3)state.hold++;
    else state.hold=0;
    if(state.hold>=52){state.cleared=true;return null;}
    return next;
  }
  const aspect=signalAspect(controls,next.node,next.edge,tick);
  if(aspect==='green'){
    if(remaining<2)state.cleared=true;
    return null;
  }
  if((aspect==='yellow' && remaining<Math.max(3,speed*.35+speed*speed/9))||remaining < -1.35){
    state.cleared=true;return null;
  }
  return next;
}
