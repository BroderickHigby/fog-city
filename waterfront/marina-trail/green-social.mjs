// Open turf on the west end of Marina Green, inside the game's orthophoto meadow.
// Each group uses its own six-metre circle for approach, contact and departure.
export const LAWN_SPOTS = Object.freeze([
  [-4241, -1198], [-4222, -1207], [-4221, -1188], [-4205, -1198], [-4253, -1208],
]);
const SOLO = ['dance', 'pushup'];
const PAIRED = ['laugh', 'hug', 'kiss'];
const CONTACT_DISTANCE = { laugh: 1.20, hug: .47, kiss: .34 };
const CONTACT_SECONDS = { laugh: 4.3, hug: 2.5, kiss: 1.4 };
const TAU = Math.PI * 2;

function generator(seed) {
  let state=seed>>>0;
  return () => {
    state=(state+0x6d2b79f5)>>>0;
    let value=Math.imul(state^state>>>15,1|state);
    value=(value+Math.imul(value^value>>>7,61|value))^value;
    return ((value^value>>>14)>>>0)/4294967296;
  };
}
function shuffled(values,random) {
  const items=[...values];
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
const ease=t=>t*t*(3-2*t);
const clamp=t=>Math.max(0,Math.min(1,t));
const bearing=(dx,dz)=>Math.atan2(dx,-dz);

export function greenVisit(seed, visit, socialModels, sportModels) {
  if(socialModels.length<4||sportModels.length<2)throw new Error('Marina Green needs four social and two sport outfits');
  const random=generator((seed>>>0)^Math.imul(visit+1,0x9e3779b1));
  const spots=shuffled(LAWN_SPOTS,random),social=shuffled(socialModels,random),sport=shuffled(sportModels,random);
  const pairOrder=shuffled(PAIRED,random),soloOrder=shuffled(SOLO,random);
  let next=0;
  return Array.from({length:4},(_,i)=>{
    const paired=i%2===0,order=paired?pairOrder:soloOrder,offset=Math.floor(i/2);
    const activities=order.map((_,j)=>order[(offset+j)%order.length]);
    const [x,z]=spots[i],direction=random()*TAU,models=paired?social:sport;
    return {id:i,x,z,ax:Math.cos(direction),az:Math.sin(direction),paired,activities,
      actors:Array.from({length:paired?2:1},()=>({id:next++,model:models.pop()})),
      pace:1.05+.3*random(), outer:4.6+.65*random(), start:random()*23,
      tempo:.78+.26*random(), hold:2+2*random()};
  });
}

// A visit's four independent clocks run alongside the permanent run club. Groups
// always walk back to the same outer mark before beginning a different activity.
export function greenMoment(group,elapsed,role,supports) {
  const {ax,az,outer,pace,paired}=group, sign=role===0?-1:1;
  const turnTime=1.25;
  const period=2*(outer/pace+.5)+(paired?7:10)+2*turnTime+group.hold;
  const total=Math.max(0,elapsed)+group.start,cycle=Math.floor(total/period);
  const t=total%period;const event=group.activities[cycle%group.activities.length];
  const supported=!supports||supports(event);
  const gap=event==='kiss' ? group.kissDistance??CONTACT_DISTANCE.kiss : CONTACT_DISTANCE[event];
  const resting=paired ? (supported ? gap/2 : .66) : 0;
  const distance=outer-resting,walkTime=distance/pace+.5;
  const socialTime=paired ? CONTACT_SECONDS[event]+1.5 : 10;
  const toward=bearing(-sign*ax,-sign*az);
  let radius=outer,heading=toward, activity='idle',intensity=0,speed=0,phase=0;
  const walk=(time,outward)=>{
    // A trapezoidal velocity profile gives a half-second to start and stop.
    const ramp=.5,at=Math.min(time,walkTime);
    const metres=at<ramp ? .5*pace*at*at/ramp :
      at>walkTime-ramp ? distance-.5*pace*(walkTime-at)**2/ramp : pace*(at-.5*ramp);
    speed=pace*clamp(Math.min(at,walkTime-at)/ramp);
    radius=outward ? resting+metres : outer-metres;
    heading=outward?toward+Math.PI:toward;
    activity=speed>.06?'walk':'idle';
    phase=metres/.83%1;
  };
  if(t<walkTime)walk(t,false);
  else if(t<walkTime+socialTime && supported) {
    const at=t-walkTime;radius=resting;
    if(paired){
      // Walk all the way to the meeting mark. Plant the feet while their arms
      // close and release, then turn and use the walk clip to leave.
      intensity=ease(clamp(Math.min(at/.75,(socialTime-at)/.75)));
      phase=(at*group.tempo+(event==='laugh'?role*.18:0))%1;
    }else{
      intensity=ease(clamp(Math.min(at/.85,(socialTime-at)/.85)));
      phase=(at*group.tempo*(event==='pushup' ? .64 : 1.05))%1;
    }
    activity=intensity>.001?event:'idle';
  }else if(t<walkTime+socialTime){
    radius=resting; // Wait at ordinary talking distance if either rig lacks the pose.
  }else if(t<walkTime+socialTime+turnTime){
    radius=resting;heading=toward+Math.PI*ease((t-walkTime-socialTime)/turnTime);
  }else if(t<2*walkTime+socialTime+turnTime){
    walk(t-walkTime-socialTime-turnTime,true);
  }else{
    const at=t-(2*walkTime+socialTime+turnTime);
    heading=toward+Math.PI*(1-ease(clamp((at-group.hold)/turnTime)));
  }
  return {activity,role,phase,intensity,speed,heading,
    x:group.x+sign*ax*radius,z:group.z+sign*az*radius};
}
