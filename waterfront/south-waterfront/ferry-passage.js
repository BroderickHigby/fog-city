// The tower's historic gallery, market crossing and doors onto the back plaza.
// Port of San Francisco ground-floor drawing, https://www.sfport.com/media/9505/download#page=23
// The trim and fixtures are interpretations. Both entrances share the foot plan.
import { door, floor, lobby, crossAisle, frontLobby, backLobby, backDoor, doorHalf, rampEnd, near, far, center } from './ferry-hall-plan.mjs';

const trim = [.82,.713,.551], wall = [.646,.508,.356], bronze = [.067,.061,.049];
const stone = [.28,.24,.201], brass = [.54,.343,.131], glass = [.102,.163,.185];
const slab = [.207,.193,.183], opal = [2.1,1.83,1.42];

export function passage(b) {
  const box = (x,y,z,w,h,d,c) => b.box(x,y,z,w,h,d,0,c);
  function span(half, a, d, bays) {
    const depth=d-a, mid=(a+d)/2;
    box(0,5.05,mid,2*half+.18,.21,depth,trim);
    for (const s of [-1,1]) {
      box(s*(half+.09),floor,mid,.18,4.87,depth,wall);
      box(s*(half-.016),floor,mid,.036,.62,depth,stone);
      box(s*(half-.027),.8,mid,.06,.057,depth,trim);
      box(s*(half-.06),4.72,mid,.13,.33,depth,trim);
      box(s*(half-.09),4.71,mid,.19,.052,depth,stone);
      for (let i=0; i<bays; i++) {
        const step=depth/bays, z=a+(i+.5)*step;
        // Recessed wall panels between shallow stone pilasters.
        for (const side of [-1,1]) box(s*(half-.023),.86,z+side*(step/2-.27),.05,3.29,.055,trim);
        for (const y of [.89,4.12]) box(s*(half-.019),y,z,.045,.056,step-.52,trim);
        if (!i) continue;
        const station=a+i*step;
        box(s*(half-.048),floor,station,.10,4.62,.29,wall);
        box(s*(half-.082),4.35,station,.18,.29,.43,trim);
        box(s*(half-.09),floor,station,.19,.63,.41,stone);
      }
    }
  }
  span(lobby,3.03,frontLobby,2);
  span(crossAisle,frontLobby,near,4);
  span(crossAisle,far,backLobby,3);
  span(lobby,backLobby,backDoor,3);
  // Keep the entire floor under the shoppers even before the shops are built.
  // The nave slab extends 1.5 m into each arch.
  box(0,0,center,200,floor,11,slab);
  box(0,0,(door+frontLobby)/2,2*lobby,floor,frontLobby-door,slab);
  box(0,0,(frontLobby+near-1.5)/2,2*crossAisle,floor,near-1.5-frontLobby,slab);
  box(0,0,(far+1.5+backLobby)/2,2*crossAisle,floor,backLobby-far-1.5,slab);
  box(0,0,(backLobby+backDoor)/2,2*lobby,floor,backDoor-backLobby,slab);
  box(0,5.05,(door+3.03)/2,2*lobby,.21,3.03-door,trim);
  for (const s of [-1,1]) {
    // The original flanking door leaves and the two reveals inside the lobby.
    box(s*2.30,floor,1.575,1.45,2.93,.03,glass);
    box(s*2.30,floor,1.55,1.45,.29,.08,bronze);
    for (const y of [1.11,2.62]) box(s*2.30,y,1.55,1.45,.06,.08,brass);
    box(s*(lobby+3)/2,floor,3.09,lobby-3,4.87,.12,wall);
    // Leave the centre open to the lifts' and stairs' separate portico bays.
    for (const z of [frontLobby,backLobby]) {
      box(s*(lobby+crossAisle)/2,floor,z,lobby-crossAisle,4.87,.24,wall);
      box(s*(crossAisle+.115),floor,z,.23,4.14,.46,trim);
      box(s*(crossAisle+.166),3.94,z,.39,.16,.55,stone);
    }
    // Close the recess between the narrower passage and each market arch.
    for (const z of [near-.23,far+.23]) {
      box(s*(3.48+crossAisle)/2,floor,z,3.48-crossAisle,4.85,.26,wall);
      box(s*(3.48+crossAisle)/2,floor,z,3.48-crossAisle,.62,.3,stone);
    }
    // New jambs replace the rear pier and the two lowest window panels.
    box(s*(5.975+doorHalf)/2,0,backDoor-.085,5.975-doorHalf,.91,.17,wall);
    box(s*(5.975+lobby)/2,.91,backDoor-.085,5.975-lobby,3.19,.17,wall);
    box(s*(lobby+doorHalf)/2,.9,backDoor-.14,lobby-doorHalf,3.21,.12,glass);
    // Keep the original radial muntins and glaze the half-round above the lintel.
    box(s*2.988,4.1,backDoor-.45,3.1,1.55,.06,glass);
    for(const x of [1.59,3.04,4.52]) box(s*x,floor,backDoor-.13,.12,3.98,.34,bronze);
    for(const y of [.87,2.86,3.8]) box(s*3.04,y,backDoor-.13,2.94,.096,.32,bronze);
    box(s*3.03,4.08,backDoor-.27,3.04,1.02,.12,trim);
  }
  for (const z of [frontLobby,backLobby]) {
    box(0,4.12,z,2*crossAisle,.93,.35,trim);
    box(0,4.09,z,2*crossAisle,.063,.47,stone);
  }
  box(0,3.095,backDoor-.13,3.18,1.05,.36,bronze);
  box(0,4.1,backDoor-.26,3.12,1,.14,trim);
  b.quad([-doorHalf,floor,backDoor],[-doorHalf,.002,rampEnd],[doorHalf,.002,rampEnd],[doorHalf,floor,backDoor],slab);
  // Paired bronze pendants with frosted globes in the transverse hall.
  for(const z of [4,8,12,16,20,34,38,42,46,50]) {
    const half=z<frontLobby||z>=backLobby?lobby:crossAisle;
    box(0,4.82,z,half*2,.23,.29,trim);
    box(0,4.81,z,half*2,.036,.31,stone);
    for (const x of [-1.43,1.43]) {
      b.column(x,z,4.76,4.82,.124,.155,12,bronze);
      b.column(x,z,3.85,4.78,.014,.014,8,brass);
      b.column(x,z,3.79,3.93,.123,.052,14,bronze);
      for(let j=0;j<8;j++) {
        const a=j*Math.PI/8, c=(j+1)*Math.PI/8;
        b.column(x,z,3.65-.206*Math.cos(a),3.65-.206*Math.cos(c),.206*Math.sin(a),.206*Math.sin(c),16,opal,false);
      }
    }
  }
}
