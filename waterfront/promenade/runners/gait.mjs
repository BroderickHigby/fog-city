// How a promenade jogger moves: the sim side of waterfront/promenade/runners/. Pure and
// deterministic (no three.js, DOM, clock or Math.random), stepped at the game's DT from
// crowd.mjs steer() for every jogger walking its strip.
//
// What a runner on a 1.6 m sidewalk does, and the old shared walker steering did not:
//  - looks well ahead (to 16 m, not the 3 to 6 m a walker's grid search reaches) and picks a
//    passing line early, by time to close on whoever is in it, so it rarely has to brake;
//  - commits to a line (hysteresis), and only gives it up when it is clearly worse or about to
//    be blocked, so it does not weave between two lines;
//  - moves sideways with a limited lateral speed and acceleration that scale with its pace, so its
//    heading (taken from its motion) swings smoothly and never points sideways at low speed;
//  - changes pace with limited acceleration and jerk, follows a slower person at a time gap when
//    it cannot pass, and never stops dead from running pace except to avoid contact;
//  - eases down before a street crossing to a checking pace, runs straight through a short curb
//    gap (crowd.mjs crosses it at once when the same crossing check is clear), and slows to a
//    stop before a dead end, then turns round in place in about a second.
import {DT} from '../../../src/sim/contract.ts';

export const JOG={
  /** Pace changes (m/s²) and their rate of change (m/s³). */
  accel:1.25,decel:2.2,hardDecel:6,jerk:7,
  /** Braking planned ahead for a kerb, a dead end or someone standing (m/s²): gentler than the limit, so the eased pace keeps to it. */
  planDecel:1.2,
  /** Sideways: m/s² and the m/s cap (base + per m/s of pace, at most max). */
  latAccel:1.2,latBase:.12,latPerMps:.24,latMax:.85,
  /** Width two people need to pass (centre to centre, m); a dog walker needs more. */
  lane:.64,dogLane:1.05,
  /** How far ahead a runner plans (m), and how often (ticks) it reconsiders its line. */
  look:16,replan:6,
  /** Someone this many seconds of closing ahead in a line starts to make it costly. */
  horizon:4.5,
  /** A new line must be this much better (cost units) to be taken. */
  margin:.15,
  /** After a change of line, hold it this long (s) unless the new line is about to close. */
  hold:1.3,
  /** Following a slower person: time gap (s) and the closest it comes (m). */
  headway:.55,minGap:1.15,
  /** Pace at the kerb of a street crossing (m/s): look, then go. */
  checkPace:1.3,
  /** A gap in the strip this short (m) is a driveway: no slowing. */
  shortGap:4,
  /** Turning round at a dead end (s). */
  turnMin:.95,turnMax:1.3,
  /** Held up this long (s) at a standstill: turn back. */
  stuck:2.5,
};

function hash01(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return ((h^(h>>>16))>>>0)/4294967296;}

/** The people of one track, in their own order: sorted once a tick, for all joggers of the route together. */
function onTrack(state,track){
  const c=state.byTrack??={tick:-1,lists:[]};
  if(c.tick!==state.tick){
    c.tick=state.tick;
    for(const l of c.lists)if(l)l.length=0;
    for(const o of state.people)if(o.track>=0)(c.lists[o.track]??=[]).push(o);
  }
  return c.lists[track]??[];
}

/** The people around a jogger on its own track, as {along, u, vo, dog} (along its direction; vo its closing pace). */
export function jogNeighbours(state,w,track,out=[]){
  out.length=0;
  const lo=w.s-(w.dir>0?2:JOG.look),hi=w.s+(w.dir>0?JOG.look:2);
  for(const o of onTrack(state,w.track)){
    if(o===w||o.track!==w.track||o.onFare||o.s<lo||o.s>hi)continue;
    if(o.mode==='cross'||o.dodge)continue; // off the strip's line: the short-range check (blocked) sees them
    const along=(o.s-w.s)*w.dir;
    const moving=o.mode==='walk'&&o.v>.05;
    out.push({along,u:o.u,vo:moving?o.v*(o.dir===w.dir?1:-1):0,dog:!!o.dog,jog:!!o.jog,id:o.id});
  }
  return out;
}

/** Cost of running on line u (lower is better), and the time to close on whoever is in it (s). */
export function lineCost(w,u,others,blockedAt,env){
  // Closing at the pace it wants to run, not the pace it has slowed to: a runner held up behind
  // someone still looks for the way past (otherwise following becomes a stable trap).
  const v=Math.max(w.v,w.pref,1.6);
  // Keep right (uPref); a small fixed price for changing line, and the sideways distance to get there.
  let cost=Math.abs(u-w.uPref)*1.5+(Math.abs(u-(w.jogLine??w.u))>.05?.4:0)+Math.abs(u-w.u)*.3,closeIn=Infinity;
  for(const o of others){
    const lane=o.dog?JOG.dogLane:JOG.lane;
    if(Math.abs(o.u-u)>=lane)continue;
    if(o.along>.3){
      const closing=v-o.vo;
      if(closing<=.05)continue;
      const t=Math.max(0,o.along-.9)/closing;
      closeIn=Math.min(closeIn,t);
      if(t<JOG.horizon)cost+=(JOG.horizon-t)*1.6;
    }else if(o.along>-1.4&&Math.abs(u-w.u)>.15){
      // Someone beside or just behind on that line: never step across them.
      cost+=3;
    }
  }
  const reach=Math.min(env.look??JOG.look,3.6+v*1.4);
  const free=blockedAt(u,reach);
  if(free<reach)cost+=(reach-free)*1.6;
  return {cost,closeIn,free};
}

/** Where the jogger's run of strip ends ahead, and what is beyond it: 'gap' (driveway), 'crossing' or 'end'. */
export function runAhead(w,track,maxCrossing){
  const r=track.runs[w.run];
  if(!r)return {dist:Infinity,kind:'gap'};
  const edge=w.dir>0?r[1]-.3:r[0]+.3,dist=(edge-w.s)*w.dir;
  const nextRun=track.runs[w.run+w.dir];
  const gap=nextRun?(w.dir>0?nextRun[0]-r[1]:r[0]-nextRun[1]):Infinity;
  const kind=track.kind!=='strip'?'end':gap<=JOG.shortGap?'gap':gap<=maxCrossing?'crossing':'end';
  return {dist,kind,gap};
}

/**
 * One tick of a jogger on its strip. env: {a, b} the band (lateral bounds, m), blocked(u, ahead)
 * the shared short-range check (props, people, the strip's end, the cab), maxCrossing (m).
 * Updates w.u, w.v, w.s and the jogger's own plan (jogLine, jogLat, jogAcc, jogDir, jogCarry);
 * may set w.mode='turn' at a dead end.
 */
export function jogSteer(state,w,track,env){
  const {a,b,blocked}=env;
  if(w.jogDir!==w.dir){w.jogDir=w.dir;w.jogLine=Math.min(b,Math.max(a,w.uPref??w.u));w.jogLat=0;}
  if(w.jogLine===undefined)w.jogLine=w.u;
  w.jogLat??=0;w.jogAcc??=0;
  const others=jogNeighbours(state,w,track,w.jogSeen??(w.jogSeen=[]));
  // ---- the line: reconsidered every few ticks (staggered), or at once if it is about to close
  const here=lineCost(w,w.jogLine,others,blocked,env);
  w.jogHold=Math.max(0,(w.jogHold??0)-DT);
  const urgent=here.closeIn<1.1||here.free<1.4;
  if(urgent||!w.jogHold&&((state.tick+w.id)%(w.far?JOG.replan*3:JOG.replan)===0||here.free<1.4+w.v*.5)){
    let best=w.jogLine,bestCost=here.cost;
    for(let u=a;u<=b+1e-6;u+=.08){
      const c=lineCost(w,u,others,blocked,env).cost;
      if(c<bestCost-1e-9){bestCost=c;best=u;}
    }
    if(best!==w.jogLine&&(bestCost<here.cost-JOG.margin||urgent)){w.jogLine=best;w.jogHold=JOG.hold;}
  }
  w.jogLine=Math.min(b,Math.max(a,w.jogLine));
  // ---- sideways: a speed cap that grows with pace, eased in and out
  const latCap=Math.min(JOG.latMax,JOG.latBase+JOG.latPerMps*w.v);
  const e=w.jogLine-w.u;
  const want=Math.sign(e)*Math.min(latCap,Math.sqrt(2*JOG.latAccel*Math.abs(e)));
  w.jogLat+=Math.max(-JOG.latAccel*1.5*DT,Math.min(JOG.latAccel*1.5*DT,want-w.jogLat));
  if(Math.abs(e)<.004&&Math.abs(w.jogLat)<.02){w.u=w.jogLine;w.jogLat=0;}
  else w.u+=w.jogLat*DT;
  if(w.u<a-.05||w.u>b+.05){w.u=Math.min(b+.05,Math.max(a-.05,w.u));w.jogLat=0;}
  // ---- pace: own pace, or follow whoever is in the line, or ease down for what is ahead
  let target=w.pref,emergency=false;
  for(const o of others){
    if(o.along<=.3||Math.abs(o.u-w.u)>=(o.dog?JOG.dogLane:JOG.lane)*.92)continue;
    const gap=o.along-.6;
    if(o.vo>.2){
      // Same way, slower: follow at a time gap (smoothly; no stop-and-go behind them).
      const keep=JOG.minGap+JOG.headway*o.vo;
      target=Math.min(target,Math.max(0,o.vo+(gap-keep)*.9));
    }else{
      // Coming this way or standing: be able to stop short of where we would meet.
      const meet=o.vo<0?gap*w.v/Math.max(.1,w.v-o.vo):gap;
      target=Math.min(target,Math.sqrt(Math.max(0,2*JOG.planDecel*(meet-JOG.minGap))));
    }
  }
  const near=blocked(w.u,Math.max(2,w.v*1.6));
  if(near<Infinity)target=Math.min(target,Math.sqrt(Math.max(0,2*JOG.decel*(near-.55))));
  if(near<.7)emergency=true;
  const end=runAhead(w,track,env.maxCrossing??24);
  if(end.kind==='crossing')target=Math.min(target,Math.sqrt(JOG.checkPace**2+2*JOG.planDecel*Math.max(0,end.dist-.3)));
  else if(end.kind==='end')target=Math.min(target,Math.sqrt(2*JOG.planDecel*Math.max(0,end.dist-.1)));
  // Off the band ahead (a corner): a shuffle while stepping back onto it.
  if(w.u>b+.08||w.u<a-.08)target=Math.min(target,.35);
  const lim=emergency?JOG.hardDecel:JOG.decel;
  // The last metre before a dead end: the deceleration that stops exactly at it (the eased
  // controller lags a square-root profile, and would arrive still moving).
  const accWant=Math.max(-lim,Math.min(JOG.accel,(target-w.v)/.3));
  if(emergency)w.jogAcc=accWant;
  else w.jogAcc+=Math.max(-JOG.jerk*DT,Math.min(JOG.jerk*DT,accWant-w.jogAcc));
  if(end.kind==='end'&&end.dist<1.2&&w.v>0){
    const need=w.v*w.v/(2*Math.max(.03,end.dist-.08));
    if(need>.2)w.jogAcc=Math.min(w.jogAcc,-Math.min(lim,need));
  }
  w.v=Math.max(0,w.v+w.jogAcc*DT);
  if(w.v>target&&w.jogAcc>0)w.jogAcc=0;
  if(w.v===0&&w.jogAcc<0)w.jogAcc=0;
  w.s+=w.dir*w.v*DT;
  w.jogCarry=w.v;
  // ---- a dead end: stopped at it, turn round (about a second, the turn's own pace)
  if(end.kind==='end'&&(end.dist<.35&&w.v<.2||end.dist<.03)){
    w.mode='turn';w.v=0;w.jogAcc=0;w.jogLat=0;
    w.timer=JOG.turnMin+(JOG.turnMax-JOG.turnMin)*hash01(w.id*7919+state.tick);
    return;
  }
  // ---- held up for good (nose to nose on a narrow strip): turn back
  w.stuck=w.v<.08?(w.stuck??0)+DT:0;
  if(w.stuck>JOG.stuck){w.stuck=0;w.mode='turn';w.v=0;w.jogAcc=0;w.timer=JOG.turnMin;}
}

/** For crowd.mjs 'wait': the pace a jogger carries into a crossing that is clear now. */
export function jogCarry(w){return w.jogCarry??0;}
