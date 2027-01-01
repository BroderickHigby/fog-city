// The visitors on Marina Green, beside the run club (waterfront/marina-trail/green-visitors.js,
// which run-club.js makes and updates first of all, before its own runners): four groups on the
// open turf at the green's west end, two couples in the crowd's bodies who walk in to laugh, hug
// or kiss and two in the runners' clothes who dance or do push-ups, each group on its own clock
// (green-social.mjs greenVisit and greenMoment, pure, run here as they are). A visit starts when the
// camera comes within 118 m of the green and ends past 150 m; the next one is another draw of the
// same seed. What the page does with the bodies is green-poses.js: the idle and walk clips by the
// person's speed and, for an activity, the bones turned and the arms reached over them, which the
// app lays over the skinned bodies (FogCityDriveKit GreenPose.swift; tools/near-pose.mjs nearGreen
// is the same in JavaScript, held to the game's own poses by tests/green-visitors.spec-node.mjs).
// The module's own lines are mirrored here word for word under the drift guard (it loads and poses
// its bodies in the page, so the drive cannot run it as it is).
//
// What the pose decides that the core needs it takes from the game's own posed bodies
// (tools/game-near-bodies.mjs greenOutfits, the near bodies' record `green`): each body's head
// height as made, what it can do, how far its lips reach for a kiss at each height between the
// two (green-poses.js kissReach, which measures the posed skin: linear between 1 mm steps), and for
// a push-up the toes, the left shoulder, the head and the left foot in the idle clip (linear
// between the clip's sixtieths of a second), from which the push-up's roll is worked as the pose
// works it: nearby() lays its circles along the body from them as the page does from the bones.
//
// Not as the page has them: the page's visitors appear once their bodies have loaded (some frames
// after the visit starts), here as if they had loaded straight after the frame that started it (the
// groups join the visit at the end of that step, their clocks from then); a knocked visitor's tumble starts from a standing body
// (the page gives the tumble the joints as drawn, `pointsNow`); their contact shadows are the
// system's grounding shadow under every near body (NearPeople); and nobody is a robot (no uprising).
import { greenVisit, greenMoment } from '../../waterfront/marina-trail/green-social.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { RUNNERS } from '../../waterfront/promenade/runners/index.js';
import { packNearFall } from './near-falls.mjs';

const CENTRE=[-4230,-1197], ENTER=118, LEAVE=150;
const PERSON_ID=761200;
const social=CROWD_FILES.map(file=>({id:file.split('/').at(-1).replace('.glb','')}));
const sport=RUNNERS.map(({id})=>({id}));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value)), tau=Math.PI*2;

/**
 * The green's numbers: its middle and the camera's reach for a visit (in and out), the first
 * person's id, the activities green-poses.js knows (in the order GREEN_MOVE's activity counts them),
 * the kiss reach's steps (the record's `kiss` lists from `from` every `step`), and the idle samples'
 * rate (the record's `idle` a sixtieth of a second apart).
 */
export const GREEN = Object.freeze({
  centre: Object.freeze([...CENTRE]), enter: ENTER, leave: LEAVE, personId: PERSON_ID,
  /** green-poses.js `const activities=new Set(['walk','idle','dance','pushup','laugh','hug','kiss']);` */
  activities: Object.freeze(['walk', 'idle', 'dance', 'pushup', 'laugh', 'hug', 'kiss']),
  kiss: Object.freeze({ from: -0.27, step: 0.001, count: 541 }),
  idleRate: 60,
  /** The idle samples' points, in the order the record lists them. */
  idlePoints: Object.freeze(['toeL', 'toeR', 'shoulderL', 'head', 'footL']),
  social: Object.freeze(social.map((m) => m.id)), sport: Object.freeze(sport.map((m) => m.id)),
});
/**
 * A visitor posed over their clips (greenPacked), for the app's GreenPose: the person's id, the
 * activity performed (GREEN.activities), its phase and intensity, their role in the pair (0 or 1)
 * and how much higher the partner's head is (m).
 */
export const GREEN_MOVE = Object.freeze(['id', 'activity', 'phase', 'intensity', 'role', 'partnerHeightDelta']);

/** What a body the record lists can do (green-poses.js supports(name)). */
const supported = (outfit, name) => !!outfit.supports?.[name];
/** green-poses.js kissReach(delta) as the record samples it: null where the body has no lips to measure. */
export function kissReach(outfit, delta) {
  const table = outfit.kiss;
  if (!table || !supported(outfit, 'kiss')) return null;
  const { from, step, count } = GREEN.kiss;
  // (the pose clamps the difference: `delta=clamp(partnerHeightDelta,-.27,.27)`)
  const at = (clamp(delta, from, from + step * (count - 1)) - from) / step, k = Math.min(count - 2, Math.floor(at)), u = at - k;
  const a = table[k], b = table[k + 1];
  if (a == null || b == null) return null;
  return a + (b - a) * u;
}
/** The idle clip's point `p` (GREEN.idlePoints) of a body at the clip's time `t`, in the body's own frame. */
function idlePoint(outfit, t, p) {
  const { samples } = outfit.idle, n = samples.length / 15 - 1;
  const at = Math.min(n, Math.max(0, t * GREEN.idleRate)), k = Math.min(n - 1, Math.floor(at)), u = at - k;
  const a = k * 15 + p * 3, b = a + 15;
  return [samples[a] + (samples[b] - samples[a]) * u, samples[a + 1] + (samples[b + 1] - samples[a + 1]) * u, samples[a + 2] + (samples[b + 2] - samples[a + 2]) * u];
}
/**
 * Where a push-up puts the head and the left foot (green-poses.js update's push-up: the body
 * rolled about its toes, `pivot.rotation.x=-tilt*k` and lifted so the lower toe stays just on the
 * ground), in the body's own frame.
 */
export function pushupPoints(outfit, idleTime, phase, intensity) {
  const k = clamp(intensity, 0, 1), beat = Math.sin(tau * phase);
  const toe = idlePoint(outfit, idleTime, 0), toeR = idlePoint(outfit, idleTime, 1), shoulder = idlePoint(outfit, idleTime, 2);
  const toeY = toe[1], toeZ = toe[2];
  const dy = shoulder[1] - toeY, dz = shoulder[2] - toeZ;
  const extension = (.54 - .24 * beat) * outfit.idle.arm;
  const tilt = Math.atan2(dz, dy) + Math.acos(clamp(extension / Math.hypot(dy, dz), 0, 1));
  const a = -tilt * k, c = Math.cos(a), s = Math.sin(a);
  const turn = ([x, y, z]) => [x, c * y - s * z, s * y + c * z];
  const low = turn(toe), newToeZ = low[2], lowToe = Math.min(low[1], turn(toeR)[1]);
  const lift = [0, (.022 - lowToe) * k, toeZ - newToeZ];
  const place = (p) => { const q = turn(p); return [q[0] + lift[0], q[1] + lift[1], q[2] + lift[2]]; };
  return { head: place(idlePoint(outfit, idleTime, 3)), foot: place(idlePoint(outfit, idleTime, 4)) };
}
/** three.js's AnimationAction time after a step of `delta` (a repeating clip of `duration` s). */
function advance(time, delta, duration) {
  if (delta === 0) return time;
  let t = time + delta;
  if (t >= duration || t < 0) t -= duration * Math.floor(t / duration);
  return t;
}

/**
 * The green's visitors on the drive's ground (run-club.js: `createGreenVisitors(scene,ground,socialSeed)`).
 * `seed`: the visits' seed (the page's is `marinaSeed`, else a new one each session); `outfits()`:
 * the near bodies' record's `green` (null: no bodies, and no visitors, as the page without its
 * models). `step(view, dt)` is the module's update for one tick with the cab for its camera;
 * `nearby(point)`, `people()`, `packed()`, `greenPacked()`, `fallsPacked()`, `info()`.
 */
export function createGreenVisitors(ground, { seed = 1, outfits = () => null } = {}) {
  const session = seed >>> 0;
  let visit=0,time=0,started=false,ready=[],sites=[],loaded=[];
  function start(){
    visit++;time=0;started=true;loaded=[];
    sites=greenVisit(session,visit,social.map(m=>m.id),sport.map(m=>m.id));
    const record = outfits();
    if (!record) return;
    const byId = new Map([...record.social, ...record.sport].map((o) => [o.id, o]));
    for(const site of sites){
      const pair = site.actors.map((member, role) => {
        const outfit = byId.get(member.model);
        if (!outfit) return null;
        // What the player's car does to them is promenade/tumble.mjs: a fall, or a step aside.
        const person={id:PERSON_ID+site.actors[role].id,x:0,z:0,heading:0,v:0,type:'walker',knockable:true};
        return { person, stride: 0, role, model: site.actors[role].model, outfit, headHeight: outfit.headHeight,
          // (green-poses.js's mixer: the idle and walk clips' times; the contact's rest pose stands still at the idle's start)
          idle: 0, walk: 0, plays: [], state: null, performed: null, y: 0, partnerHeightDelta: 0 };
      });
      if(pair.some(member=>!member))continue;
      if(site.paired&&pair.every(member=>supported(member.outfit,'kiss'))){
        const heights=pair.map(({role,headHeight})=>{
          const offset=(role===0?-1:1)*.17;
          return headHeight+ground(site.x+site.ax*offset,site.z+site.az*offset);
        });
        const reaches=pair.map(({outfit,role})=>kissReach(outfit,heights[1-role]-heights[role]));
        if(reaches.every(reach=>Number.isFinite(reach)&&reach>0))site.kissDistance=reaches[0]+reaches[1];
      }
      // (the page's bodies load after the frame: the group joins at the end of this step, green-visitors.js
      // `ready.push(...);ready.sort((a,b)=>a.site.id-b.site.id);` once its outfits are in)
      loaded.push({site,pair,lost:0,supports:activity=>
        (activity!=='kiss'||site.kissDistance!=null)&&pair.every(m=>supported(m.outfit,activity))});
    }
  }
  function end(){
    started=false;
    ready=[];sites=[];loaded=[];
  }
  /**
   * green-poses.js update's mixer for one step: the activity it performs (what the body cannot do
   * is done standing), the idle, walk and contact clips' weights and the clips' times after the step.
   */
  function perform(member, { activity = 'idle', intensity = 1, speed = 0, dt = 0 }) {
    const { outfit } = member;
    if (!supported(outfit, activity)) activity = 'idle';
    const gait=activity==='walk'?clamp(speed/1.05,0,1):0;
    const contact=activity==='kiss'&&outfit.mouth?clamp(intensity,0,1):0;
    const walkScale = clamp(speed/1.2,.45,1.5), step = Math.max(0, dt);
    member.idle = advance(member.idle, step, outfit.clips.idle[1]);
    member.walk = advance(member.walk, walkScale * step, outfit.clips.walk[1]);
    // (in the mixer's order: the idle, the walk, then the contact's rest pose, made the first time it
    // weighs; a clip of no weight moves nothing)
    member.plays = [];
    if (1 - gait - contact > 0) member.plays.push(outfit.clips.idle[0], member.idle, 1 - gait - contact);
    if (gait > 0) member.plays.push(outfit.clips.walk[0], member.walk, gait);
    if (contact > 0) member.plays.push(outfit.clips.idle[0], 0, contact);
    return activity;
  }
  return {
    /** green-visitors.js update(dt,camera) for one tick (the view's camera: the cab). */
    step(view, dt) {
      const distance=Math.hypot(view.x-CENTRE[0],view.z-CENTRE[1]);
      if(started&&distance>LEAVE)end();
      if(!started&&distance<ENTER)start();
      if(!started)return;
      time+=Math.max(0,dt);
      for(const group of ready){
        const {site,pair,supports}=group;
        // A group waits for a member who was knocked over: their visit goes on where it stopped.
        if(pair.some(m=>m.person.fall))group.lost+=Math.max(0,dt);
        for(const member of pair){
          const state=greenMoment(site,time-group.lost,member.role,supports),p=member.person;
          if(p.fall){state.x=p.x;state.z=p.z;state.heading=p.heading;state.speed=p.v;state.activity=p.v>.1?'walk':'idle';state.intensity=0;member.stride+=p.v*dt/.83;state.phase=member.stride%1;}
          else{p.x=state.x;p.z=state.z;p.heading=state.heading;p.v=0;}
          const y=ground(state.x,state.z)+.045;
          p.y=y;member.state=state;member.y=y;
        }
        for(const member of pair){
          const other=pair[1-member.role],{state}=member;
          const partnerHeightDelta=other?other.y+other.headHeight-member.y-member.headHeight:0;
          member.partnerHeightDelta=partnerHeightDelta;
          member.performed=perform(member,{...state,dt,partnerHeightDelta});
        }
      }
      if(loaded.length){for(const group of loaded){ready.push(group);ready.sort((a,b)=>a.site.id-b.site.id);}loaded=[];}
    },
    nearby(p){
      if(!started||Math.hypot(p.x-CENTRE[0],p.z-CENTRE[1])>64)return [];
      const hit=[];
      for(const {pair} of ready)for(const m of pair){
        if(!m.state||Math.hypot(m.state.x-p.x,m.state.z-p.z)>=8)continue;
        hit.push({x:m.state.x,z:m.state.z,r:.29,person:true});
        if(m.performed==='pushup'&&m.outfit.idle){
          // A horizontal body occupies more ground than the standing root.
          const {head:h,foot:f}=pushupPoints(m.outfit,m.idle,m.state.phase,m.state.intensity);
          const c=Math.cos(-m.state.heading),s=Math.sin(-m.state.heading),wx=(q)=>m.state.x+q[0]*c+q[2]*s,wz=(q)=>m.state.z-q[0]*s+q[2]*c;
          const hx=wx(h),hz=wz(h),feet={x:wx(f),z:wz(f)};
          for(const f of [.25,.75])hit.push({x:feet.x+(hx-feet.x)*f,z:feet.z+(hz-feet.z)*f,r:.28,person:true});
        }
      }
      return hit;
    },
    /** The people themselves, for promenade/tumble.mjs. */
    people: () => started ? ready.flatMap(({ pair }) => pair.filter((m) => m.state).map((m) => m.person)) : [],
    /**
     * The visitors drawn, as the near bodies' rows (core/near-bodies.mjs NEAR_ROW, then NEAR_PLAY
     * each): each in their body (the record's), where the page stands its anchor
     * (`member.anchor.position.set(state.x,y,state.z);member.anchor.rotation.y=-state.heading;`),
     * with no shoe lift (the page's visitors have no HumanFeet), playing the clips their mixer plays.
     */
    packed() {
      if (!started) return [];
      const out = [];
      for (const { pair } of ready) for (const m of pair) {
        if (!m.state) continue;
        out.push(m.person.id, m.outfit.body, m.state.x, m.y, m.state.z, m.state.heading, m.y - 1000, 0, m.plays.length / 3, ...m.plays);
      }
      return out;
    },
    /** The activities laid over those rows' clips (GREEN_MOVE), in their order: none for one only walking or idling. */
    greenPacked() {
      if (!started) return [];
      const out = [];
      for (const { pair } of ready) for (const m of pair) {
        if (!m.state) continue;
        // (green-poses.js: `previousCustom=activity!=='walk'&&activity!=='idle'&&intensity>0; if(!previousCustom)return activity;`)
        if (m.performed === 'walk' || m.performed === 'idle' || !(m.state.intensity > 0)) continue;
        out.push(m.person.id, GREEN.activities.indexOf(m.performed), m.state.phase, m.state.intensity, m.role, m.partnerHeightDelta);
      }
      return out;
    },
    /**
     * The visitors who are down (green-visitors.js: `if(member.body.pose(member.actor.root,member.person)...)`,
     * after the pose), as the near bodies' falls (NEAR_FALL), in the order of packed()'s rows.
     */
    fallsPacked() {
      if (!started) return [];
      const out = [];
      for (const { pair } of ready) for (const m of pair) if (m.state && m.person.fall?.points) packNearFall(out, m.person);
      return out;
    },
    /** green-visitors.js info(): the seed, the visit, its clock and the groups with their members. */
    info: () => ({ seed: session, visit, time, planned: sites.length,
      groups: ready.map(({ site, pair }) => ({ id: site.id, center: [site.x, site.z], kissDistance: site.kissDistance, members: pair.filter((m) => m.state).map((m) => ({
        id: m.person.id, model: m.model, activity: m.performed, role: m.role, phase: m.state.phase, intensity: m.state.intensity,
        x: m.state.x, y: m.y, z: m.state.z, heading: m.state.heading, idle: m.idle, walk: m.walk,
      })) })) }),
  };
}
