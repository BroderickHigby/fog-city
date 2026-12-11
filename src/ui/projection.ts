import { loadoutProjection } from "./loadout.ts";
import { hostileMarkers } from "../presentation/hostile-robots.ts";
import { canStartActivity,activityUnlocked,missionEngaged } from "../sim/activities/system.ts";
import { gameTime } from "../sim/clock/calendar.ts";
import { MISSIONS, SAFEHOUSES } from "../content/catalog.ts";
import { CITY_DIRECTOR_CARDS } from "../content/cityLife.ts";
import { uiText } from "../content/ui.ts";
import { VENDOR } from "../content/vendor.ts";
import { toLocal } from "../geo/project.ts";
import type { SimState } from "../sim/contract.ts";
import { playerPose } from "../sim/ride.ts";
import { isCivilianTraffic } from "../sim/civilian-traffic.ts";
import { gameplaySnapshot, playerView, combatLoadout } from "../sim/player/adapter.ts";
import { capacity } from "../sim/combat/shared.ts";
import { canInteractAtSite } from "../sim/player/sites.ts";
import { DEFAULT_CATALOG } from "../sim/player/catalog.ts";
import { agentsRuntimeOf } from "../sim/agents/runtime.ts";
import { missionActorBindings } from "../sim/agents/systems.ts";
import { nearestTurntable } from "../sim/missions/mechanics/bell.ts";
import { streetNameAt } from "./street-name.ts";
import { runwayView } from "./runway.ts";
import type { RoadGraph } from "../render/types.ts";
import type { InteractionView, MapBlip, MapEdge, MapGeography, MapPoint, UiView } from "./types.ts";
const graphEdges=new WeakMap<RoadGraph,readonly MapEdge[]>();
const EMPTY_EDGES:readonly MapEdge[]=[];

export function uiProjection(state:SimState,playerId:string,roads:RoadGraph|null,waypoint?:MapPoint,wave=2,missionDestination?:MapPoint,geography?:MapGeography):UiView {
  const snapshot=gameplaySnapshot({state}),own=playerView(snapshot,playerId),player=state.players[playerId];
  const body=player?playerPose(player):undefined;
  const combat=state.ext.combat?.players[playerId],progression=snapshot.progression.players[playerId],progress=snapshot.missions.players[playerId];
  const loadout=player&&body?combatLoadout(snapshot,{id:playerId,mode:player.mode,x:body.x,y:body.y,z:body.z,speed:body.speed},body.heading,state.version,"freeRoam",wave):undefined;
  const mission=MISSIONS.find(m=>m.id===progress?.missionId),step=mission?.steps.find(s=>s.id===progress?.stepId);
  let interaction:InteractionView|undefined;
  const lines=step&&"lines"in step?step.lines?.map(line=>`${line.speaker}: ${line.text}`).join("\n"):"";
  const duelStep=step?.type==="objective"&&step.objective.kind==="event"&&(step.objective.event==="bell.duelStarted"||step.objective.event==="bell.duelWon");
  const duel=duelStep?state.ext.missions?.bell?.duels[playerId]:undefined;
  const bell=duel?{round:duel.round,wins:duel.wins,losses:duel.losses,count:duel.cues.length}:undefined;
  const duelText=duel&&bell?duel.phase==="demonstration"?uiText("ui.bell.listen",{...bell,heard:duel.cues.filter(cue=>cue<=state.tick).length}):duel.phase==="response"?uiText("ui.bell.turn",{...bell,rung:duel.ringIndex}):uiText("ui.bell.pause",bell):undefined;
  const detail=duelText||(step&&"hint"in step?step.hint:undefined)||lines||step?.note||mission?.summary||"";
  if(mission&&progress&&step&&progress.status==="active"){
    const id=`${mission.id}:${step.id}:${progress.questionIndex}`;
    if(step.type==="form")interaction={id,title:mission.title,detail,startup:true,choices:[]};
    if(step.type==="trigger"&&step.event.kind==="phoneCall")interaction={id,title:mission.title,detail,choices:[{id:"ack",label:uiText("ui.common.continue")}]};
    if(step.type==="dialogue"){
      const question=step.questions[progress.questionIndex];if(question)interaction={id,title:step.speaker,detail:question.prompt,choices:question.answers.map(answer=>({id:answer.id,label:answer.text}))};
    }
    if(step.type==="objective"&&step.objective.kind==="event"&&step.objective.event==="botCheck.falsePositiveSeen"){
      const courier=missionActorBindings(state,mission.id,playerId).courier??`mission:${mission.id}:courier`;
      if(progress.observed?.falsePositives.includes(courier))interaction={id,title:mission.title,detail,choices:[{id:"ack",label:uiText("ui.common.continue")}]};
    }
  }
  if(mission&&progress?.status==="retry"&&state.tick>=progress.deadlineTick)interaction={id:`${mission.id}:retry:${progress.visits}`,title:mission.title,detail,choices:[{id:"retry",label:uiText("ui.common.retry")}]};
  let edges=roads?graphEdges.get(roads):EMPTY_EDGES;if(!edges){const all:MapEdge[]=[];for(const edge of roads?.edges??[]){const points=edge.points;let length=0;for(let i=1;i<(points?.length??0);i++)length+=Math.hypot(points[i]![0]-points[i-1]![0],points[i]![1]-points[i-1]![1]);
    const shape={id:edge.id,name:edge.name,widthM:edge.widthM??(Number.isFinite(edge.lanes)?Math.max(3,edge.lanes*3.25):7),kind:edge.kind,...(points?.length>=2?{points,length}:{})};
    all.push({from:edge.a,to:edge.b,...shape});if(!edge.oneway)all.push({from:edge.b,to:edge.a,...shape,reversed:true});}edges=all;if(roads)graphEdges.set(roads,edges);}
  const blips:MapBlip[]=SAFEHOUSES.map(site=>({id:site.id,kind:"safehouse" as const,label:site.label,...toLocal(site.lat,site.lon)}));
  if(geography?.landmarks)blips.push(...geography.landmarks);
  const objectiveActor=step?.type==="objective"?(step.objective.actor??(step.objective.event==="botCheck.falsePositiveSeen"?"courier":undefined)):undefined;
  const targetId=mission&&objectiveActor?missionActorBindings(state,mission.id,playerId)[objectiveActor]:undefined;
  const actorTarget=targetId?agentsRuntimeOf(state)?.actors[targetId]:undefined;
  const turntable=duelStep&&body?nearestTurntable(body.x,body.z):undefined;
  // While the mission's pusher is mid-update, the objective timer counts down to the update landing.
  const updateLands=step?.type==="objective"&&step.objective.kind==="interruptUpdate"&&targetId?(state.ext.combat?.attacks??[]).find(attack=>attack.kind==="forced-update"&&attack.attackerId===targetId&&!attack.active)?.resolveTick:undefined;
  const target=missionDestination??(turntable?{x:turntable.x,z:turntable.z}:step?.type==="goto"?toLocal(step.target.lat,step.target.lon):step?.type==="trigger"?toLocal(step.event.place.lat,step.event.place.lon):actorTarget?{x:actorTarget.x,z:actorTarget.z}:undefined);
  if(target)blips.push({id:"mission-target",kind:"safehouse",label:mission?.title??uiText("ui.hud.objective"),...target});
  // Street incidents the director staged for this player (src/sim/agents/incidents.ts): a bounty
  // blip on each bad robot still on its feet, and a card in BotBounty.
  const runtime=agentsRuntimeOf(state),shown=new Set<string>(),bounties:{id:string;title:string;detail:string;multiplier:number;confirmed:boolean}[]=[];
  for(const id of Object.keys(runtime?.incidents??{}).sort()){
    const incident=runtime!.incidents![id]!;if(incident.playerId!==playerId)continue;
    const card=CITY_DIRECTOR_CARDS.find(c=>c.id===incident.cardId);
    const live=incident.targetIds.map(t=>runtime!.actors[t]).filter(a=>a&&!a.retired&&a.firmware==="bad"&&!a.protected&&!a.child&&!a.mobilityAid&&(state.ext.combat?.targets[a.id]?.phase??"active")==="active");
    if(!live.length)continue;
    for(const actor of live)shown.add(actor!.id);
    for(const actor of live)blips.push({id:`${id}:${actor!.id}`,kind:"bounty",label:card?.title??id,x:actor!.x,z:actor!.z});
    bounties.push({id,title:card?.title??id,detail:card?.blurb??"",multiplier:card?.payoff.kind==="catchInTheAct"?1.5:1,confirmed:true});
  }
  // Confirmed current hostility uses the same bounded authority as world warning diamonds.
  // Scanner guesses remain on Bot Check; an uncertain mark never paints a benign map target.
  for(const marker of hostileMarkers(state,playerId)){
    if(shown.has(marker.targetId))continue;
    shown.add(marker.targetId);blips.push(marker.mapCue);
  }
  // Runway Run: while a run is on, the minimap route and dot lead to the investor or the demo.
  const runway=runwayView(state,playerId);
  if(runway.target)blips.push({id:"runway-target",kind:"mission",label:runway.investor?.name??uiText("ui.runway.title"),x:runway.target.x,z:runway.target.z});
  const owned=new Set(own.ownedItemIds);
  const vendorSite=body?DEFAULT_CATALOG.sites.filter(site=>site.kind==="vendor"&&site.wave<=wave&&canInteractAtSite(body,site)).sort((a,b)=>Math.hypot(a.x-body.x,a.z-body.z)-Math.hypot(b.x-body.x,b.z-body.z))[0]:undefined;
  const streetName=body?streetNameAt(roads,body.x,body.z):undefined;
  // Combat owns the popup lifetime and identity; the existing close-ad UI sends
  // this exact attack ID back through the recorded gameplay-command boundary.
  const popups=(state.ext.combat?.attacks??[]).filter(attack=>player&&attack.kind==="ad-blast"&&attack.active&&
    attack.targetId===playerId&&attack.resolveTick<=state.tick&&attack.endTick>state.tick)
    .sort((a,b)=>a.resolveTick-b.resolveTick||(a.id<b.id?-1:a.id>b.id?1:0))
    .map(attack=>({id:attack.id,title:uiText("ui.ad.label"),detail:uiText("ui.ad.disclaimer")}));
  const officeDoor=DEFAULT_CATALOG.activities.find(activity=>activity.id==="office-hours"),activity=snapshot.activities.players[playerId],day=gameTime(state).dayIndex;
  const remaining=Math.max(0,2-(activity?.officeHoursBookings?.day===day?activity.officeHoursBookings.count:0));
  const unlocked=activityUnlocked("office-hours",progress?.completedIds??[]);
  const nearOffice=!!body&&!!officeDoor&&(body.x-officeDoor.x)**2+(body.z-officeDoor.z)**2<=officeDoor.radius**2;
  const officeAvailable=!!body&&!!player&&!!activity&&!!officeDoor&&!activity.activeActivityId&&!missionEngaged(progress,DEFAULT_CATALOG)&&canStartActivity(officeDoor,activity,{...body,mode:player.mode},state.tick,wave,progress?.completedIds??[],day);
  const officeDetail=!unlocked?"Complete Demo’d Correctly to unlock Office Hours.":activity?.activeActivityId?"Finish the current activity before booking another interview.":missionEngaged(progress,DEFAULT_CATALOG)?"Finish the current mission step before booking.":!remaining?"Both interviews are booked for today. Come back next game day.":(activity?.cooldowns?.["office-hours"]??0)>state.tick?`The next interview opens in ${Math.ceil((activity!.cooldowns!["office-hours"]!-state.tick)/60)} seconds.`:!nearOffice?"Travel to the Ramen entrance at Pier 70, then book your interview here.":player?.mode!=="foot"||Math.abs(body?.speed??0)>=.3?"Step out of the car and stop at the Ramen entrance to book.":"Book the partners’ questions and a live three-robot demo. Your campaign will wait.";
  return {tick:state.tick,playerId,x:body?.x??0,z:body?.z??0,heading:body?.heading??0,speedMps:body?.speed??0,...own,
    ...(player?{travelMode:player.mode}:{}),...(streetName?{streetName}:{}),
    // A stolen civilian car (src/sim/steal-car.ts) is driven like the own car: no robotaxi label.
    ...(player?.ride&&!stolenCar(state,player.ride.agentId)?{vehicleControl:player.ride.manual?"robotaxi-driver" as const:"robotaxi-passenger" as const}:{}),
    waterLitres:combat?.water??(loadout?capacity(loadout):8),capacityLitres:loadout?capacity(loadout):8,salt:combat?.salt??false,
    ...(mission&&step?{objective:{id:`${mission.id}:${step.id}`,title:mission.title,detail,remainingTicks:updateLands!==undefined?Math.max(0,updateLands-state.tick):progress?.deadlineTick?Math.max(0,progress.deadlineTick-state.tick):undefined}}:{}),
    ...(interaction?{interaction}:{}),...(combat?.scan?{scan:combat.scan}:{}),
    map:{nodes:roads?.nodes??[],edges,blips,waypoint:waypoint??target??runway.target,radius:170,...(geography?{geography}:{})},
    vendorSiteId:vendorSite?.id,
    vendor:DEFAULT_CATALOG.items.filter(item=>item.wave<=wave).map(item=>({id:item.id,title:VENDOR.items.find(row=>row.id===item.id)?.name??item.id.replaceAll("-"," "),description:VENDOR.items.find(row=>row.id===item.id)?.blurb??uiText("ui.loadout.rankRequired",{rank:item.rank??1}),priceCents:item.priceCents,owned:owned.has(item.id),available:(progression?.rank??1)>=(item.rank??1)&&!!vendorSite?.vendorItems?.includes(item.id)&&(!item.requires||owned.has(item.requires)),reason:item.requires&&!owned.has(item.requires)?uiText("ui.vendor.requires",{item:item.requires}):undefined})),
    loadout:loadoutProjection(state,playerId,wave,uiText),
    phoneApps:[...(wave>=4?["loadout" as const]:[]),"map","botBounty","botCheck","bank","settings",...(wave>=3?["officeHours" as const]:[])],
    ...(wave>=3&&officeDoor?{officeHours:{available:officeAvailable,detail:officeDetail,remaining,destination:{x:officeDoor.x,z:officeDoor.z}}}:{}),
    runway,
    popups,
    ...(bounties.length?{bounties}:{}),
  };
}

/** Is the ridden agent a civilian car the player stole (not a robotaxi)? */
function stolenCar(state:Readonly<SimState>,agentId:number):boolean {
  const agent=state.ext.agents?.list.find(a=>a.id===agentId);
  return agent!==undefined&&isCivilianTraffic(agent);
}
