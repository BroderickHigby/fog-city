// Handling adapted from Slop New York controllers.js at be65d0ab61b24718b6da8886b7d7bed2d68ac178
// (MIT; full notice retained in assets/imports/slop-new-york/LICENSE.md). Fog City's fixed-tick,
// compass frame, wet streets, hill gravity and explicit handbrake remain authoritative.
//
// v24 (brake-steer and handbrake drift; v19 to v23 keep the path below exactly):
//  - Braking against travel (the brake, or throttle against the motion) cuts the tyres' LATERAL
//    grip by up to brakeSlide (to 30%) while the YAW keeps the tyres' full grip (Slop's
//    steeringGrip, controllers.js updateCar), faded out below brakeFadeSpeed. So brake + steer
//    turns the body while the tail slides; releasing the brake gives the grip back at once.
//    Throttle against travel (S while rolling forward) reproduces the original controller's own
//    trajectory (tests/golden/reference-braking-819a0ad.json).
//  - The handbrake (the brake over half, steering over 0.3, above handbrakeMinSpeed: the same
//    rule as v14-v23) locks the rear wheels: it slows the car at handbrakeDecel instead of the
//    ABS foot brake, the rear's `grip` drops as before, and as it engages (grip still whole at
//    the tick's start) the tail steps out: the yaw rate jumps toward the most yaw the tyres
//    allow on the steering side, by at most handbrakeKick (the v14-v18 kick, now capped by grip).
import { DT, type CarState, type SimInput } from "./contract.ts";
import { clamp, dcos, dsin, datan, dtan, wrapAngle } from "./dmath.ts";
import type { RaceTune } from "./race-driving.ts";

/** City-road handling profile; physical body/mass/safety limits remain CAR's shared contract. */
export const REFERENCE_DRIVE = Object.freeze({
  speed: 36, reverseSpeed: 10.5, acceleration: 4.5, powerSpeed: 14.5,
  rolling: .18, drag: .0012, coast: .6, brake: 9,
  wheelbase: 2.76, grip: 9.5, cornering: 10.5, steerLock: .6,
  handbrakeMinSpeed: 9, handbrakeDrop: 4, gripRecover: 1.3,
  /** v24: share of lateral grip that full braking against travel takes away (Slop: 0.7). */
  brakeSlide: .7,
  /** v24: braking's slide fades in over the first this many m/s (Slop: 5). */
  brakeFadeSpeed: 5,
  /** v24: the handbrake's deceleration, m/s^2 (rear wheels only; the foot brake is `brake`). */
  handbrakeDecel: 4,
  /** v24: the most the yaw rate jumps as the handbrake engages, rad/s (car.ts CAR.handbrakeKick). */
  handbrakeKick: .9,
});
/** The extra cornering of a taxi on road tyres (TireContact.roadTyres): `gain`, the steering lock it adds, whole from `full` m/s on;
 *  `hold`, the grip a turn gets on top of REFERENCE_DRIVE.grip (about 1.05 g in all, the best a road tyre holds). */
const ARCADE_CORNER = Object.freeze({ gain: .34, full: 12, hold: .1 });
/** First SIM_VERSION with brake-steer rotation and the handbrake drift. */
export const BRAKE_DRIFT_VERSION = 24;
/** The handbrake is engaging (its kick fires) while the grip at the tick's start is at least this (dodge.ts assumes it). */
/** v24: the kick fires only once grip has fully recovered, so a flickering handbrake cannot re-kick. */
const HANDBRAKE_ENGAGED = 1;
const H = DT / 2;
// 1-exp(-rate/120), recorded constants: no host-dependent transcendental in the sim.
const STEER_RESPONSE = .07995558537067671;
const YAW_RESPONSE = .040810542890861834;
const TIRE_RESPONSE = .0327838995179941;

export interface ReferenceDrivingResult {
  heading: number; speed: number; lateral: number; yawRate: number; steer: number; grip: number;
  /** Actual integrated travel over the two fixed half-ticks, before world/body contacts. */
  dx: number; dz: number;
}

/** Optional measured tire capacities, in m/s² of acceleration of the whole car.
 * Order is front left, front right, rear left, rear right. Shared replays with
 * a single road coefficient use the original handling path. */
export interface TireContact {
  capacity: readonly [number, number, number, number];
  halfTrack: number;
  yawK2: number;
  /** Optional higher forward power in a taxi equipped with kickdown. Reverse and braking keep the normal tune. */
  kickdown?: boolean;
  /** An ordinary service brake uses all four wheels and leaves the parking brake released. */
  serviceBrake?: boolean;
  quickReverse?: boolean;
  /** Player-controlled waterfront cab tune. Ride-along drivers and shared replays keep their own calibration. */
  arcadeCab?: boolean;
  /** With arcadeCab: a turn holds what a road tyre can (ARCADE_CORNER). Absent: the older, stronger grip, bit for bit. */
  roadTyres?: boolean;
  /**
   * A very quick car (owner, 2026-12-24: 0 to 60 mph in 1.5 to 2 s). The extra pull and braking come on top of
   * the tyres' own budget, so full gas does not take the steering away. `pull`: forward acceleration on full gas, m/s^2, up to
   * `full` m/s and falling with speed above it; `top`, `kickdownTop`: where it ends, m/s; `brake`: m/s^2 more on the foot
   * brake, and `brakeRise` more again for each m/s over 12; `follow`: the rear wheels follow the front ones (rearPivot); `grip`: a multiple of the turn's grip, and
   * `gripRise` more again for each m/s over 16; `slide`: one of the sideways hold behind it, `turnIn`: one of how fast
   * the wheel and the body answer (both 1 when left out); `brakeTurn`: the brake turns the car in: the share of side grip and
   * lock that a full foot brake adds at full lock, where it used to take grip away (0 when left out). Absent: as before, bit for bit.
   */
  quick?: { pull: number; full: number; top: number; kickdownTop: number; brake: number; grip: number; gripRise?: number; slide?: number; turnIn?: number; brakeRise?: number; brakeTurn?: number; follow?: boolean };
  /** Keep the waterfront taxi in contact with the drivable surface over crests. */
  followRoad?: boolean;
  /**
   * Race Dax (race plan 2.4): a car in a race state drives with this race tune (race-driving.ts)
   * and the race wall, contact and landing rules in car.ts. Absent: today's handling, bit for bit.
   */
  race?: RaceTune;
  /**
   * The player's waterfront car slips past a corner it only catches by this much sideways, m: the step between two house
   * fronts, the edge of a stoop, a post at the end of the bumper (owner, 2026-12-24: "better like scraping"). Without it a 12 cm
   * step in a row of houses stopped a car dead from 60 mph. Absent: such a corner is a wall, bit for bit.
   */
  slip?: number;
  /**
   * The player's waterfront car goes on through a car it hits: the share of the blow it feels itself (the other car takes
   * it all, and `throws` times as much, with the share `aside` of it to the side). Absent: the two share their momentum, bit for bit.
   */
  plow?: Readonly<{ felt: number; throws: number; aside: number }>;
}
/**
 * How far behind its middle a car turns about, m: at town speeds its rear wheels follow the front ones, so it turns about its
 * rear axle and nothing slides; from `gone` m/s on it turns about its middle, as this model always did.
 */
export const REAR_AXLE = Object.freeze({ behind: 1.38, from: 9, gone: 22 });
export const rearPivot = (v: number): number => REAR_AXLE.behind * clamp((REAR_AXLE.gone - Math.abs(v)) / (REAR_AXLE.gone - REAR_AXLE.from), 0, 1);
/** One signed pedal step: opposite throttle brakes first; a tiny crawl cannot lock reverse. */
export function referenceDriveSpeed(speed: number, throttle: number, brake: number, dt: number, kickdown = false, quickReverse = false, arcadeCab = false): number {
  if (speed * throttle < 0 && Math.abs(speed) < .05) speed = 0;
  const magnitude = Math.abs(speed), opposing = speed * throttle < 0;
  const pedal = Math.max(brake, opposing ? Math.abs(throttle) : 0);
  const resistance = REFERENCE_DRIVE.rolling + (pedal > 0 ? pedal * REFERENCE_DRIVE.brake : !throttle ? REFERENCE_DRIVE.coast : 0);
  const coast = Math.max(0, magnitude - resistance * dt) / (1 + REFERENCE_DRIVE.drag * magnitude * dt);
  if (!throttle || pedal > 0) return (speed < 0 ? -1 : speed > 0 ? 1 : 0) * coast;
  const forwardPower = arcadeCab ? 1.52 : 1;
  const boostPower = arcadeCab ? 2.05 : 1.6;
  const forwardCeiling = arcadeCab ? 1.29 : 1;
  const boostCeiling = arcadeCab ? 1.50 : 1.22;
  const power = throttle < 0 ? (quickReverse ? (arcadeCab ? 2.24 : 1.35) : 1) : (kickdown ? boostPower : forwardPower);
  const limit = throttle < 0 ? REFERENCE_DRIVE.reverseSpeed * (quickReverse ? (arcadeCab ? 1.44 : 1.18) : 1)
                             : REFERENCE_DRIVE.speed * (kickdown ? boostCeiling : forwardCeiling);
  const acceleration = power * REFERENCE_DRIVE.acceleration * REFERENCE_DRIVE.powerSpeed / Math.max(REFERENCE_DRIVE.powerSpeed, magnitude);
  return (throttle < 0 ? -1 : 1) * Math.min(Math.max(limit, coast), coast + Math.abs(throttle) * acceleration * dt);
}

/**
 * Pure planar control, independent of rendering and world geometry; gravity is a world vector.
 * `version`: the SIM_VERSION whose handling to use (19 to 23: the v19 port; 24 on: brake-steer).
 */
export function stepReferenceDriving(c: Readonly<CarState>, input: Readonly<SimInput>, traction = 1, gravityX = 0, gravityZ = 0, version = 19, contact?: TireContact): ReferenceDrivingResult {
  let heading=c.heading,speed=c.speed,lateral=c.lateral,yawRate=c.yawRate,steer=c.steer,grip=c.grip,dx=0,dz=0;
  const mu=clamp(traction,0,1),drift=version>=BRAKE_DRIFT_VERSION;
  const arcade = contact?.arcadeCab === true, roadTyres = arcade && contact?.roadTyres === true;
  const quick = contact?.quick, turnIn = quick?.turnIn ?? 1;
  const front = contact ? contact.capacity[0] + contact.capacity[1] : 0;
  const rear = contact ? contact.capacity[2] + contact.capacity[3] : 0;
  const tireLimit = contact ? Math.min(REFERENCE_DRIVE.grip * mu, front + rear) : REFERENCE_DRIVE.grip * mu;
  for(let i=0;i<2;i++) {
    const fx=dsin(heading),fz=-dcos(heading),rx=-fz,rz=fx;
    const handbrake=!contact?.serviceBrake&&input.brake>.5&&Math.abs(input.steer)>.3&&Math.abs(speed)>(arcade ? 12 : REFERENCE_DRIVE.handbrakeMinSpeed);
    // v24: the handbrake engages this tick (once per pull: grip must be fully back before it can kick again).
    const kick=drift&&i===0&&handbrake&&c.grip>=HANDBRAKE_ENGAGED;
    grip=handbrake?Math.max(0,grip-REFERENCE_DRIVE.handbrakeDrop*H):Math.min(1,grip+(arcade ? 3.2 : REFERENCE_DRIVE.gripRecover)*H);
    const forward=speed,sideways=lateral;
    // v24: the handbrake brakes the rear wheels only (handbrakeDecel), not at the foot brake's rate.
    const pedal=drift&&handbrake?input.brake*REFERENCE_DRIVE.handbrakeDecel/REFERENCE_DRIVE.brake:input.brake;
    let next=referenceDriveSpeed(forward,input.throttle,pedal,H,contact?.kickdown,contact?.quickReverse,contact?.arcadeCab);
    // Only tire force spends cornering grip. Aero and slope gravity are external forces.
    let tireAcceleration=(next-forward)/H+REFERENCE_DRIVE.drag*forward*Math.abs(forward);
    // On measured tyres, lateral slip and residual yaw demand some of the
    // friction circle even at full throttle. Allocate it before applying the
    // longitudinal impulse so regaining grip never invents extra tyre force.
    const reverseSteer = forward < -.5 && input.throttle < 0 ? Math.abs(input.steer) : 0;
    const slipDemand = Math.min(.82, Math.abs(sideways)/3 + Math.abs(yawRate)*.35 + .20*Math.abs(input.steer));
    const recovery = arcade && !handbrake ? Math.max(slipDemand, .87*reverseSteer) : 0;
    const longitudinalLimit = recovery > 0 ? tireLimit * Math.sqrt(1 - recovery * recovery) : tireLimit;
    if(Math.abs(tireAcceleration)>longitudinalLimit) {
      tireAcceleration=clamp(tireAcceleration,-longitudinalLimit,longitudinalLimit);
      next=forward+(tireAcceleration-REFERENCE_DRIVE.drag*forward*Math.abs(forward))*H;
    }
    if (contact && (pedal > 0 || forward * input.throttle < 0) && forward * tireAcceleration < 0) {
      // The foot brake asks both axles for force. The handbrake pulls the rear pair.
      // ABS can shed braking torque at a light or slippery tire without releasing
      // its opposite. Their different longitudinal impulses also turn the body.
      // Leave cornering force available when the driver steers on the service
      // brake. The front tyres still have to guide the cab through the turn.
      const demand = arcade && contact.serviceBrake
        ? Math.min(Math.abs(tireAcceleration), tireLimit * (1 - .26 * Math.abs(input.steer)))
        : Math.abs(tireAcceleration);
      const frontDemand = handbrake ? 0 : demand * .28;
      const rearDemand = handbrake ? demand * .5 : demand * .22;
      const left = Math.min(frontDemand, contact.capacity[0]) + Math.min(rearDemand, contact.capacity[2]);
      const right = Math.min(frontDemand, contact.capacity[1]) + Math.min(rearDemand, contact.capacity[3]);
      tireAcceleration = -Math.sign(forward) * (left + right);
      yawRate += Math.sign(forward) * (right - left) * contact.halfTrack / contact.yawK2 * H;
      next = forward + (tireAcceleration - REFERENCE_DRIVE.drag * forward * Math.abs(forward)) * H;
    }
    if (quick && !handbrake) {
      const load = Math.min(mu, (front + rear) / REFERENCE_DRIVE.grip), v = Math.abs(forward);
      // (the S key brakes with the throttle against the travel: that is the foot brake too)
      const foot = Math.max(pedal, forward * input.throttle < 0 ? Math.abs(input.throttle) : 0);
      if (input.throttle > 0 && pedal === 0 && forward > -.05) {
        // (full lock keeps half of the pull, so the nose still comes round)
        const top = contact!.kickdown ? quick.kickdownTop : quick.top;
        const pull = quick.pull * load * Math.min(1, quick.full / Math.max(quick.full, v)) * input.throttle * (1 - .5 * Math.abs(input.steer));
        const drag = REFERENCE_DRIVE.rolling + REFERENCE_DRIVE.drag * v * v;
        next = Math.max(next, Math.min(top, v + (pull - drag) * H));
      } else if (next > 0 && foot > 0) {
        // (the drift button on a straight road is a brake as strong as the pedal; it used to be the old one, half as strong)
        next = Math.max(0, next - (quick.brake + (quick.brakeRise ?? 0) * Math.max(0, v - 12)) * load * foot * Math.min(1, v / 3) * (1 - .4 * Math.abs(input.steer)) * H);
      }
    }
    // The arcade brake turn: brake and steer together turn the car in harder than steering alone.
    const footBrake = quick?.brakeTurn && !handbrake && forward > 0 ? Math.min(1, Math.max(pedal, forward * input.throttle < 0 ? Math.abs(input.throttle) : 0)) : 0;
    const turnsIn = footBrake * Math.abs(input.steer);
    const available=Math.max(turnsIn > 0 ? tireLimit * turnsIn : 0, Math.sqrt(Math.max(0,tireLimit*tireLimit-tireAcceleration*tireAcceleration)));
    let lateralGrip=available*(.55+.45*grip),steeringGrip=lateralGrip;
    if(drift && !(contact?.serviceBrake && input.brake>0) && (!arcade || handbrake)) {
      // v24 (Slop's handbrake/steeringGrip): braking against travel, faded in from a crawl, slides
      // the tyres sideways while the steering keeps all of the tyres' grip.
      const against=Math.max(input.brake,forward*input.throttle<0?Math.abs(input.throttle):0)*Math.min(1,Math.abs(forward)/REFERENCE_DRIVE.brakeFadeSpeed);
      steeringGrip=available+(tireLimit-available)*against;
      lateralGrip*=1-REFERENCE_DRIVE.brakeSlide*against;
    }
    if (contact) {
      // Front tires provide steering torque, and rear tires arrest tail slip.
      // At rest each axle carries half the car. Airborne front wheels cannot
      // turn the car while the rear pair is still rolling on the pavement.
      steeringGrip = Math.min(steeringGrip, 2 * front);
      lateralGrip = Math.min(lateralGrip, .4 * steeringGrip + 1.2 * rear);
    }
    // An arcade tyre has greater cornering capacity at road speed. Apply it to
    // lateral force as well as yaw: rotating only the chassis produces understeer
    // followed by a long sideways slide. Reserve force to catch existing sideslip.
    // On road tyres the turn itself gets less of it (ARCADE_CORNER): with all of it the cab held 1.27 g at
    // 40 mph. The rest still catches a slide.
    const turnGrip = ((quick?.grip ?? 1) + (quick?.gripRise ?? 0) * Math.max(0, Math.abs(next) - 16)) * (1 + (quick?.brakeTurn ?? 0) * turnsIn);
    const roadSpeed = Math.min(1, Math.abs(next)/24), turnSpeed = Math.min(1, Math.abs(next)/ARCADE_CORNER.full);
    // At parking-to-street speeds reverse steering can swing the nose briskly.
    const reverseTurn = arcade && next < 0 ? Math.min(1, -next/4) : 0;
    const slideGain = arcade ? 1 + .90*roadSpeed + .72*reverseTurn : 1;
    const cornerGain = roadTyres ? (1 + ARCADE_CORNER.gain*turnSpeed)*turnGrip + .72*reverseTurn : slideGain;
    if (arcade) lateralGrip *= slideGain * (quick?.slide ?? 1) * (1 + (quick?.brakeTurn ?? 0) * turnsIn);
    const turn=REFERENCE_DRIVE.wheelbase*REFERENCE_DRIVE.cornering*cornerGain;
    const lock=datan(turn/Math.max(next*next,turn/dtan(REFERENCE_DRIVE.steerLock)));
    steer+=(input.steer*(lock + .13*reverseTurn)-steer)*STEER_RESPONSE*(arcade ? 1.85*turnIn : 1);
    // Following a slide, spend more of the contact patch on capturing the
    // existing sideways momentum before demanding another full-rate turn.
    const slipRatio = Math.min(1, Math.abs(sideways) / Math.max(2, Math.abs(forward) * .18));
    const cornerCapacity = arcade && !handbrake
      ? Math.min(steeringGrip*(roadTyres ? (1 + ARCADE_CORNER.hold)*turnGrip + .72*reverseTurn : cornerGain), lateralGrip*(.94 - .40*slipRatio)) : steeringGrip*(arcade ? 1.38 : 1);
    const yawLimit=cornerCapacity/Math.max(2,Math.abs(next));
    const targetYaw=clamp(next*dtan(steer)/REFERENCE_DRIVE.wheelbase,-yawLimit,yawLimit);
    if(kick) {
      // v24: the tail steps out toward the steering, to the most yaw the tyres allow (never past it).
      // In reverse the yaw for a steer is the other way round, so the kick follows the yaw, not the stick.
      const side=(input.steer<0?-1:1)*(next<0?-1:1),gap=side*yawLimit-yawRate;
      if(gap*side>0)yawRate+=side*Math.min(gap*side,REFERENCE_DRIVE.handbrakeKick);
    }
    const yawStep=steeringGrip*.65*turnIn*H;
    yawRate+=clamp((targetYaw-yawRate)*YAW_RESPONSE*(arcade ? 2.05*turnIn : 1),-yawStep,yawStep);
    heading=wrapAngle(heading+yawRate*H);
    const nfx=dsin(heading),nfz=-dcos(heading),nrx=-nfz,nrz=nfx;
    const worldX=fx*next+rx*sideways,worldZ=fz*next+rz*sideways;
    speed=worldX*nfx+worldZ*nfz;
    const slip=worldX*nrx+worldZ*nrz;
    const response = arcade && !handbrake ? TIRE_RESPONSE*3.2*turnIn : TIRE_RESPONSE;
    const correction=clamp(-slip*response,-lateralGrip*H,lateralGrip*H);
    lateral=slip+correction;
    const vx=nfx*speed+nrx*lateral+gravityX*H,vz=nfz*speed+nrz*lateral+gravityZ*H;
    speed=vx*nfx+vz*nfz;lateral=vx*nrx+vz*nrz;
    // Parked vehicles stay held on SF hills; neutral input does not cause endless creep.
    if(Math.abs(input.throttle)<.05&&Math.abs(speed)<.3&&Math.abs(lateral)<.3) {speed=0;lateral=0;yawRate=0;}
    dx+=(nfx*speed+nrx*lateral)*H;dz+=(nfz*speed+nrz*lateral)*H;
    if(quick?.follow && !handbrake) { const back=rearPivot(speed);dx+=back*(nfx-fx);dz+=back*(nfz-fz); }
  }
  return {heading,speed:speed+0,lateral:lateral+0,yawRate:yawRate+0,steer:steer+0,grip,dx,dz};
}
