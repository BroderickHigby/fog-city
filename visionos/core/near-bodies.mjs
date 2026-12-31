// The people nearest the cab as the web game draws those nearest its camera: not the humanoid
// figure but a real skinned body (src/render/crowd-humans.ts CrowdHumans, RIDER_FILES) whose
// clips its PlayerBodies (src/render/player-body.ts) plays: idle, walk and run by the person's
// speed, the dodge clips while they get out of a car's way, and the activities its view asks for
// (crowd-activities.ts: a hail's wave, waiting, looking about, chatting, the gaits), each blended
// into the next as three.js's mixer blends them; the head turned to a passing cab (glances.mjs).
//
// The game's own CrowdHumans and PlayerBodies run here, on stand-in bodies that have the clips'
// names and lengths but no bones or keyframes (tools/game-near-bodies.mjs nearCore): each tick
// they decide, as in the game, which clips play, at what time in each and how heavily, and how the
// body faces. The app poses the bones from that and the clips' keyframes (FogCityDriveKit
// NearBodies.swift: three.js's mixing, which this core cannot afford to run without a JIT).
//
// Which people get a body is the view's choice (waterfront/promenade/view.js render, a page file:
// its lines are mirrored here under a drift guard): the nearest first, the fare's rider ahead of
// all, while fewer than NEAR_VIEW.cap have one, within nearM of the eye, or keepM for one who had
// a body the frame before, or keepM + fareM for the fare's rider. A jogger takes one of those
// bodies from the view's second CrowdHumans, the runners' (promenade/runners/index.js
// createRunnerBodies, run here as it is): the ten runner models in running clothes, each person
// keeping one for life (the two local kits the crowd gave its own, characterFor for the rest),
// played at the speed its drawSpeed gives (a runner easing behind someone keeps its stride down to
// 1.85 m/s), with no activity and no glance. The eye is the cab, all round (a headset has no one
// way it looks).
import { AnimationClip, Group, LoopPingPong, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { CrowdHumans } from '../../src/render/crowd-humans.ts';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { ActivityBank } from '../../src/render/crowd-activities.ts';
import { leapDrawOffset } from '../../src/render/human-motion.ts';
import { createGlances, glanceYaw } from '../../waterfront/promenade/glances.mjs';
import { walkingGait } from '../../waterfront/promenade/gait.mjs';
import { eagerHail } from '../../waterfront/lively-fares/pace.mjs';
import { cheerHop, thrillWeight } from '../../waterfront/promenade/thrills.mjs';
import { createGestures } from '../../waterfront/promenade/gestures.mjs';
import { RIDER_FILES } from '../../waterfront/occupants/roster.mjs';
import { createRunnerBodies, RUNNERS } from '../../waterfront/promenade/runners/index.js';
import { DT } from '../../src/sim/contract.ts';
import { packNearFall, NEAR_FALL } from './near-falls.mjs';

export { NEAR_FALL };

/**
 * view.js: `export const NEAR_CAP=14;`, `export const NEAR_M=64,NEAR_KEEP_M=70;`, the frame's
 * `w===pas&&d<nearKeep+10` and `const step=wasNear?dt:dt+lookOf(w).phase*.3;` (a body shown for
 * the first time starts its clips that far into them). A busy sidewalk's (the headset's crowd is busy:
 * `const BUSY_CAP=8,BUSY_M=32,BUSY_KEEP_M=36;`) fewer and closer; at the wheel from PASS_FROM m/s fewer
 * still, the reach eased to PASS_REACH (`const PASS_FROM=7,PASS_CAP=5,PASS_REACH=.72;`); one tumbling
 * kept out to `nearKeep+40` (`fallM`).
 */
export const NEAR_VIEW = Object.freeze({ cap: 14, nearM: 64, keepM: 70, fareM: 10, phaseStep: 0.3,
  busy: Object.freeze({ cap: 8, nearM: 32, keepM: 36 }), passFrom: 7, passCap: 5, passReach: 0.72, fallM: 40 });
/** How far from the eye the view may give someone a body: the tumbling's reach, or the fare's rider's. */
export const nearReach = (busy) => { const keepM = busy ? NEAR_VIEW.busy.keepM : NEAR_VIEW.keepM; return keepM + Math.max(NEAR_VIEW.fallM, NEAR_VIEW.fareM); };
/** view.js `horn(){if(time-hornAt>4.5)hornAt=time;}`: a horn heard again so soon is not noticed again. */
export const NEAR_HORN_S = 4.5;
/**
 * A body in nearPacked(): the person's id; their body (RIDER_FILES, then RUNNERS: a jogger's is
 * RIDER_FILES.length + its runner's place, as the near clips file lists them); where its root stands and the
 * way it faces (PlayerBodies' eased yaw, a compass heading); the floor under them (the surface,
 * less a dodge's hop: HumanFeet keeps the shoes above it); the head's turn (glances.mjs, radians
 * about up, + to the left); how many clips weigh on the pose; then that many of NEAR_PLAY.
 */
export const NEAR_ROW = Object.freeze(['id', 'body', 'x', 'y', 'z', 'yaw', 'floor', 'glance', 'plays']);
/** gestures.mjs POSES by name, in the order NEAR_GESTURE's kind counts them. */
export const GESTURE_KINDS = Object.freeze(['cheer', 'fist', 'hands', 'laugh', 'film']);
/**
 * A body in gesturesPacked() whose arms gestures.mjs lays over its clips (view.js: `if(w.thrill&&
 * !w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,
 * w.id%6,phoneAt))`): the person's id, the gesture (GESTURE_KINDS), its weight (thrillWeight: the
 * arms going up and coming down), the view's clock and the person's offset (`w.id%6`).
 */
export const NEAR_GESTURE = Object.freeze(['id', 'kind', 'weight', 'time', 'phase']);
/**
 * A clip weighing on a body's pose, in the order three.js's mixer mixes them: its place in the
 * body's clips (its own, then the activity bank's), the clip's time and its weight.
 */
export const NEAR_PLAY = Object.freeze(['clip', 'time', 'weight']);

/**
 * view.js activityFor (mirrored under a drift guard): what the person is doing for the body's
 * activity clips, or null for its plain motion.
 */
export function activityFor(w, tick, speed, look) {
  if (w.dodge || w.fall || w.jog || speed >= 2.4) return null;
  if (w.thrill && speed < .2) return { activity: 'wait' };
  if (w.hailSince !== undefined && !w.onFare && !w.dodge && speed < .2 && w.hailActive) return { activity: 'hail', t: (tick - w.hailSince) * DT };
  if (w.attention && tick >= w.attention.start && tick < w.attention.end) return { activity: 'lookAround' };
  if ((w.state === 'waiting' || w.state === 'hailing') && w.hailTick !== undefined) {
    return { activity: 'hail', t: (tick - w.hailTick) * DT };
  }
  if (speed > .2) {
    const gait = walkingGait(look, speed);
    // Keep some of the walking clips that came with each character.
    return w.id % 4 === 0 ? null : { activity: gait };
  }
  if (w.chat) return { activity: 'chat' };
  if (w.mode === 'talk') return { activity: 'wait' };
  if (w.lookOut || w.phase === 'rest' || w.mode === 'pause' || w.activity === 'watching') return { activity: 'lookAround' };
  return { activity: 'wait' };
}

/**
 * A body for PlayerBodies made as PlayerBodies.load makes it, from what nearCore says of the
 * model and the dodge file: a scene that carries the model's notes of its speeds (and the one
 * bone glances.mjs turns), the model's clips by name and length, the dodge file's note of the
 * sprint's speed. Its clips move nothing: the mixer only keeps their times and weights.
 */
function standIn(body) {
  const scene = new Group();
  scene.userData = { walkSpeedMps: body.walkSpeedMps, runSpeedMps: body.runSpeedMps };
  const head = new Object3D();
  head.name = 'Bip01_Head';
  scene.add(head);
  const dodge = sprintNote(body.sprintSpeedMps);
  // (PlayerBodies.load: `new PlayerBodies(body, shadows, dodge, await mixamoDodge(bytes, file), ...)`, `body`
  // the crowd's shared prototype, crowd-prototypes.ts: { gltf, release }; its clips are
  // `[...gltf.animations, ...dodge.animations, ...mixamoDodge]`, looked up by name in that order)
  const gltf = { scene, animations: body.clips.map(([name, duration]) => new AnimationClip(name, duration, [])) };
  return oneDraw(new PlayerBodies({ gltf, release: () => true }, false, { scene: dodge, animations: [] }, [], false));
}
/**
 * A body costs CrowdHumans' budget what the game's crowd body costs it: one draw (CrowdHumans loads
 * each with `compactCrowd`, crowd-avatar-compact.ts: one skin, one geometry, one material), so the
 * view's fourteen always fit its budget of fourteen.
 */
export function oneDraw(bodies) {
  bodies.renderCost = Object.freeze({ drawCalls: 1, triangles: bodies.renderCost.triangles });
  return bodies;
}
/** The note of the sprint's speed PlayerBodies reads from the dodge file (its scene's `userData.clips`). */
export function sprintNote(mps) {
  const dodge = new Group();
  dodge.userData = { clips: JSON.stringify([{ name: 'sprint', sourceSpeed: mps }]) };
  return dodge;
}

/** The clip's time the mixer evaluated its tracks at this update (AnimationAction._updateTime's return). */
function clipTime(action) {
  const t = action.time, loops = action._loopCount;
  if (loops === -1) return t;
  return action.loop === LoopPingPong && (loops & 1) === 1 ? action._clip.duration - t : t;
}

/**
 * The near bodies for the record nearCore wrote. `step(list, ...)` once a tick does the view's
 * near part for the people listed (the view's list: the nearest first, the fare's rider ahead of
 * all, each { w, d, y, phase }); `packed()` gives the bodies drawn, NEAR_ROW each, and
 * `fallsPacked()` the falls among them, NEAR_FALL each, `totesPacked()` the ids of those
 * whose person carries a canvas tote (view.js's bags: market-bags.js), in their order, and
 * `gesturesPacked()` those whose arms cheer or film (NEAR_GESTURE each); `near(id)` says
 * whether a person has one (their figure is not drawn then). `people`: the crowd's people as the
 * view is made with them (`state.people`: the runners read the outfits the crowd gave its own).
 */
export function createNearBodies(record, game = null, people = []) {
  if (!record?.bodies || record.bodies.length !== RIDER_FILES.length || record.bodies.some((b, i) => b.file !== RIDER_FILES[i]))
    throw new Error('the near bodies\' record is not the game\'s RIDER_FILES: run node visionos/tools/export-scene.mjs');
  if (!record.runners || record.runners.length !== RUNNERS.length || record.runners.some((b, i) => b.id !== RUNNERS[i].id))
    throw new Error('the near bodies\' record has not the game\'s runners: run node visionos/tools/export-scene.mjs');
  const humans = new CrowdHumans(() => Promise.reject(new Error('the near bodies have no files here')), false, RIDER_FILES, { stream: true });
  // (view.js: `const runners=createRunnerBodies(bytes,!low,state.people);`, the game's own, its bodies given at once below)
  const runners = createRunnerBodies(() => Promise.reject(new Error('the runner bodies have no files here')), false, people);
  // (`game`, for the tests: the game's own bodies and bank as tools/game-near-bodies.mjs loads them,
  // each made afresh here, so the same choices are made on real bones)
  const bank = game ? game.bank : new ActivityBank(new Map(record.activity.map(([name, duration]) => [name, new AnimationClip(name, duration, [])])), new Map(), new WeakSet());
  // (CrowdHumans' own loading, made here at once: `this.kinds[i] = bodies` and the shared activity bank)
  const kinds = game ? game.make() : record.bodies.map((b) => standIn(b));
  kinds.forEach((k, i) => { humans.kinds[i] = k; k.useActivities(bank); });
  humans.activityBank = bank;
  // (and the runners', without the bank: createRunnerBodies' CrowdHumans asks for no activities)
  const runnerKinds = game ? game.makeRunners() : record.runners.map((b) => standIn(b));
  runnerKinds.forEach((k, i) => { runners.kinds[i] = k; });
  // (view.js: `humans.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));`, the floor its
  // HumanFeet keeps each shoe above: the person's own height where they have one, else the surface
  // under the shoe. Here the surface where the person stands, for both shoes: see NEAR_ROW's floor.)
  let floor = 0;
  humans.setSupportHeight(() => floor);
  // (view.js: `runners.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));`, the same)
  runners.setSupportHeight(() => floor);
  // Each body's clips by name, as the file of keyframes numbers them (game-near-bodies.mjs clipsOf).
  const clipIndex = record.bodies.map((b) => {
    const at = new Map();
    b.clips.forEach(([name], i) => { if (!at.has(name)) at.set(name, i); });
    record.activity.forEach(([name], i) => at.set(`activity:${name}`, b.clips.length + i));
    return at;
  });
  const runnerClipIndex = record.runners.map((b) => {
    const at = new Map();
    b.clips.forEach(([name], i) => { if (!at.has(name)) at.set(name, i); });
    return at;
  });
  /** The row of a body drawn: the clips weighing on its mixer, as the file numbers them (`clips`: the body's clip numbers by name). */
  const playsOf = (body, clips) => {
    const mixer = body.mixer, plays = [];
    for (let i = 0; i < mixer._nActiveActions; i++) {
      const action = mixer._actions[i];
      if (!(action._effectiveWeight > 0)) continue;
      const clip = clips.get(action._clip.name);
      if (clip === undefined) throw new Error(`a near body plays ${action._clip.name}, a clip the record does not have`);
      plays.push(clip, clipTime(action), action._effectiveWeight);
    }
    return plays;
  };
  const glances = createGlances();
  // (view.js: `const gestures=createGestures()`: laid over the bodies as there, the game's own when
  // the tests give them, a stand-in having no arms; the phone where a filming person holds it, for the tests)
  const gestures = createGestures(), phoneAt = new Matrix4(), phones = new Map();
  const seen = new Set(), nearNow = new Set(), looks = new Map(), offset = { x: 0, z: 0 };
  const before = new Quaternion(), turn = new Quaternion(), parentTurn = new Quaternion(), up = new Vector3();
  let time = 0, hornAt = -Infinity, lastSweep = 0, rows = [], falls = [], totes = [], gesturing = [], reach = 1;
  /** view.js lookOf, the part the near bodies use: the phase, and the gait walkingGait keeps on it. */
  const lookOf = (w, phase) => {
    let l = looks.get(w.id);
    if (!l) looks.set(w.id, l = { phase });
    return l;
  };
  return {
    /** view.js horn(), when main.js's step hands the horn to the promenade. */
    horn() { if (time - hornAt > NEAR_HORN_S) hornAt = time; },
    /**
     * The view's frame for its near tier. `dt` the frame's seconds, `tick` the crowd's, `car` the
     * cab (x, y, z, speed), `pas` the fare's rider (or null), `lively` the crowd's `state.lively`,
     * `keep(id)` whether a person's look is kept (a resident, or one of the view's other people now),
     * `busy` view.js's `busy` (`state.people.some(w=>w.busy)`, the quality not low).
     */
    step(list, dt, tick, car, pas, lively = false, keep = null, busy = false) {
      // (view.js: `gestures.begin();glances.begin();` then `time+=dt;`)
      gestures.begin();
      glances.begin();
      time += dt;
      // (view.js: `const passing=busy&&!player&&Math.abs(car.speed??0)>PASS_FROM;` then the reach eased a frame's seconds at a time,
      // `const zoom=portraitScale(camera)*reach,bodyCap=passing?PASS_CAP:nearCap;`: portraitScale is 1 here, a headset's eye no zoom lens)
      const tier = busy ? NEAR_VIEW.busy : NEAR_VIEW, nearCap = tier.cap, nearM = tier.nearM, nearKeep = tier.keepM;
      const passing = busy && Math.abs(car.speed ?? 0) > NEAR_VIEW.passFrom;
      reach += Math.max(-dt, Math.min(dt, (passing ? NEAR_VIEW.passReach : 1) - reach));
      const zoom = reach, bodyCap = passing ? NEAR_VIEW.passCap : nearCap;
      if (keep && time - lastSweep > 8) {
        // (view.js: `if(time-lastLookSweep>8){` the residents persist, fares and streetcar riders arrive
        // and leave: a look, with the gait walkingGait keeps on it, goes with one who has gone)
        for (const id of looks.keys()) if (!keep(id)) looks.delete(id);
        lastSweep = time;
      }
      humans.begin(dt, nearCap);
      runners.begin(dt, nearCap);
      nearNow.clear();
      rows = [];
      falls = [];
      totes = [];
      gesturing = [];
      phones.clear();
      for (const item of list) {
        const { w, d, y } = item;
        leapDrawOffset(w.dodge, 0, offset);
        const x = w.x + offset.x, z = w.z + offset.z;
        const speed = w.dodge ? Math.hypot(w.dodge.vx, w.dodge.vz) : w.groundSpeed ?? w.v ?? 0;
        // A ground escape is ordinary locomotion. The player's authored dodge
        // sequence starts a run even at walking speed and holds it while braking.
        const pose = w.dodge?.phase === 'dive' && !w.dodge.leap ? null : w.dodge;
        const wasNear = seen.has(w.id);
        // (view.js: `const falling=w.fall?.points??null;fallers.get(rigId)?.restore();`: the app's pose starts from the clips each tick)
        const falling = w.fall?.points ?? null;
        if ((nearNow.size < bodyCap || wasNear && nearNow.size < nearCap) && (w.fall?.points && d < nearKeep + NEAR_VIEW.fallM || d < nearM * zoom || wasNear && d < nearKeep * zoom || w === pas && d < nearKeep + NEAR_VIEW.fareM)) {
          const look = lookOf(w, item.phase);
          const step = wasNear ? dt : dt + look.phase * NEAR_VIEW.phaseStep;
          let activity = activityFor(w, tick, speed, look);
          if (lively && w === pas) activity = eagerHail(activity); // (lively fares: the fare's rider waves hard)
          // (the ground under the feet: less a dodge's hop and a cheer's, drive-core.mjs stepNear)
          floor = y - (w.dodge?.hop ?? 0) - (w.thrill ? cheerHop(w, tick) : 0);
          if (w.jog) {
            // (view.js: `w.jog?runners.add(rigId,x,y,z,w.heading,runners.drawSpeed(w,speed),step,pose)`: a runner
            // body at its drawn speed, no activity; no glance, portrait or dye for a jogger)
            if (runners.add(w.id, x, y, z, w.heading, runners.drawSpeed(w, speed), step, pose)) {
              nearNow.add(w.id);
              const index = runners.characterIndex(w.id);
              const body = runners.kinds[index].bodies.get(String(w.id)), plays = playsOf(body, runnerClipIndex[index]);
              rows.push(w.id, RIDER_FILES.length + index, x, y, z, body.yaw, floor, 0, plays.length / 3, ...plays);
              // (view.js: `if(falling){ ... fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w); continue; }`)
              if (falling) packNearFall(falls, w);
            }
            continue;
          }
          if (humans.add(w.id, x, y, z, w.heading, speed, step, pose, activity)) {
            nearNow.add(w.id);
            if (falling) {
              // (view.js: `if(falling){ // In the air, on the ground or getting up: the skeleton follows the fourteen joints of the tumble.
              // ... fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w); continue; }`: before the glance, which the head does not get)
              const index = humans.characterIndex(w.id);
              const body = humans.kinds[index].bodies.get(String(w.id)), plays = playsOf(body, clipIndex[index]);
              rows.push(w.id, index, x, y, z, body.yaw, floor, 0, plays.length / 3, ...plays);
              packNearFall(falls, w);
              continue;
            }
            let glance = 0;
            const root = humans.rootOf(w.id);
            if (w !== pas && root) {
              const head = root.getObjectByName('Bip01_Head');
              before.copy(head.quaternion);
              glances.apply(root, glanceYaw(w, -root.rotation.y, car, time - hornAt, y, null), dt, wasNear);
              // (glances.mjs turns the head about up as its parent sees it: the turn is what it put
              // before the head's own, and its angle is read about that axis)
              turn.copy(head.quaternion).multiply(before.invert());
              head.parent.getWorldQuaternion(parentTurn);
              up.set(0, 1, 0).applyQuaternion(parentTurn.invert());
              glance = 2 * Math.atan2(turn.x * up.x + turn.y * up.y + turn.z * up.z, turn.w);
              // (view.js: `if(w.thrill&&!w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,w.id%6,phoneAt))`:
              // the arms laid over the clips after the glance; the app lays them over its bones from what is handed over)
              if (w.thrill && !w.robot) {
                const weight = thrillWeight(w, tick), kind = GESTURE_KINDS.indexOf(w.thrill.kind);
                if (gestures.apply(root, w.thrill.kind, weight, -root.rotation.y, time, w.id % 6, phoneAt)) phones.set(w.id, Array.from(phoneAt.elements));
                if (kind >= 0 && weight > .01) gesturing.push(w.id, kind, weight, time, w.id % 6);
              }
            }
            const index = humans.characterIndex(w.id);
            const body = humans.kinds[index].bodies.get(String(w.id)), plays = playsOf(body, clipIndex[index]);
            rows.push(w.id, index, x, y, z, body.yaw, floor, glance, plays.length / 3, ...plays);
            // (view.js: `if(w.tote)bags.add(w,humans.rootOf(rigId));` after the glance, the fare's rider too:
            // market-bags.js hangs the bag from the hand on their side; none in a tumble, none on a jogger)
            if (w.tote && root) totes.push(w.id);
            continue;
          }
        }
      }
      humans.end();
      runners.end();
      seen.clear();
      for (const id of nearNow) seen.add(id);
    },
    packed: () => rows,
    /** The falls among the bodies drawn (NEAR_FALL each), in their order. */
    fallsPacked: () => falls,
    /** The ids of the bodies drawn whose person carries a canvas tote (view.js's bags), in their order. */
    totesPacked: () => totes,
    /** The bodies drawn whose arms cheer or film (NEAR_GESTURE each), in their order. */
    gesturesPacked: () => gesturing,
    /** Where the game's gestures put a filming person's phone this tick (16 numbers, for the tests; none on a stand-in). */
    phoneOf: (id) => phones.get(id) ?? null,
    /** The body PlayerBodies keeps for a person (its root, mixer, feet: for the tests): a rider's body, else a runner's. */
    bodyOf: (id) => humans.kinds[humans.characterIndex(id)]?.bodies.get(String(id)) ?? runners.kinds[runners.characterIndex(id)]?.bodies.get(String(id)) ?? null,
    near: (id) => nearNow.has(id),
    get count() { return nearNow.size; },
  };
}
