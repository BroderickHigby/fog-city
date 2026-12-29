import {buildSignalGraph} from '../src/sim/roads.ts';
import {buildTrafficSignals,signalAspect} from '../src/sim/traffic-signals.ts';
import {decodeJunction} from '../src/render/street-markings.ts';

// Junctions where a street bends or jogs by more than the phase grouping's 25 degrees, so that the two
// approaches of one street got two phases and a plain crossing got four: a red of up to 96 s.
//  - n34155000, Channel St / 3rd St (Mission Bay): Channel St jogs 32 degrees and 3rd St bends 27 degrees
//    here. Ride Along's driver waited 75 s at this light in every run (playthrough hotspot-east, 2026-12-14).
//  - the 8 other junctions with 4 or 5 phases (owner, 2026-12-14: "Fix the 8 worst junctions"): 3rd St / Evans
//    Ave, 3rd St / Lane St / Wallace Ave, Portola Dr / San Anselmo Ave / 14th Ave / Santa Ana Ave, Brannan St /
//    Division St / 10th St / Potrero Ave, Broadway / Robert C Levy Tunl / Powell St, Noe St / Market St / 16th St,
//    Clayton St / Twin Peaks Blvd / Carmel St, Lower Fort Mason St / Beach St / Marina Blvd / Buchanan St.
export const PHASE_BY_STREET=['n34155000','n20239000','n20485000','n22943000','n24190000','n25111000','n25804000','n26199000','n26758000'];
// Green for 14 s at every light, so a red on a plain crossing is at most 24 s (owner, 2026-12-24: "the red lights can
// probably be a little bit shorter as well"). It was 27 s of green, a red of up to 37 s; Franklin St and Bay St had 14 before.
export const GREEN_S=14;
/** The control with one phase for each street name at the junction (the order of the first approach of each). */
export function phaseByStreet(control,edges){
  const names=[],approaches=new Map();
  for(const [id,group] of [...control.approaches].sort((a,b)=>a[1]-b[1])){
    const name=edges.get(id)?.name??id;
    if(!names.includes(name))names.push(name);
    approaches.set(id,names.indexOf(name));
  }
  return {...control,groupCount:names.length,approaches};
}

// Use the same road approaches, phase groups and painted stop lines as the
// full city. The location data is surveyed; the timings are simulated.
export function makeIntersections(roads,signals,markings,furniture) {
  const lit=new Set(signals.signals.map(signal=>signal.node));
  const controls=new Map(buildTrafficSignals(buildSignalGraph(roads,lit),signals));
  for(const [node,control] of controls) controls.set(node,{...control,greenSeconds:GREEN_S});
  const edges=new Map(roads.edges.map(e=>[e.id,e]));
  for(const node of PHASE_BY_STREET){
    const control=controls.get(node);
    if(control) controls.set(node,phaseByStreet(control,edges));
  }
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

/** How far ahead a guided driver looks for its next stop place, metres. */
export const SIGHT_M=64;
/**
 * The stop places of a trip asked again on the way (main.js renewStops: the rest of the city has come in, with the painted
 * lines and the stop signs of the far streets). What the driver has in sight stays where it was: the new place can lie
 * behind a cab that waits at a red light, and drivingRule would not find it there. Beyond that, `rules` counts.
 */
export function renewRules(known,rules,metres) {
  const far=metres+SIGHT_M;
  let next=0;
  return rules.flatMap(rule=>{
    // (both lists follow the route: a crossing that it passes twice is met in the same order)
    const at=known.findIndex((r,i)=>i>=next&&r.node===rule.node&&r.edge===rule.edge),old=known[at];
    if(old)next=at+1;
    if(Math.min(rule.s,old?.s??rule.s)>far)return [rule];
    return old?[old]:[];
  });
}

export function drivingRule(rules,state,controls,metres,speed,tick) {
  // A stop is complete only after pausing at the line. Once committed on
  // amber or released on green the car can clear the junction.
  const next=rules.find(r=>r.s>=metres-2);
  if(!next||next.s-metres>SIGHT_M)return null;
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
