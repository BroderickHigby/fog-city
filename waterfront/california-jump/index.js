// The California jump (owner, 2026-12-01: "move the jump to California to Powell because you want to see the Bay
// Bridge in the back"; "6 cars over the crest in the scene after the jump"; review: shorter air, show the taxi land).
//
//   ?trailer=california-jump[&cam=front|side|inside|drone|field|tight][&shot=field][&pre=<s>]&tune=race
//
// The taxi climbs California St westbound from Stockton St, overtakes a California line cable car that climbs
// the same track, leaves the road where the climb meets the level Powell St crossing (crest.mjs) and flies over
// the cable car's roof toward the lens, the Bay Bridge and the Ferry Building behind it down the street; it lands
// on the crossing's far side, brakes and drives on up the hill. The riders on the cable car's front boards film
// it with their phones, gasp as it goes over and cheer after it lands (cablecar-jump/riders.js, react.mjs).
// &shot=field (or &field=1): after the taxi, the field over the same crest on cue (field.mjs): Dax first, then the
// six other rivals, two of them sideways, splitting round the cable car.
// The world is held round the shot (trailer/hold-world.js): streaming and scenery tiers follow the shot's centre,
// not the moving taxi. &pre=<s>: a longer run-up (cablecar-jump/run.mjs, R1); the taxi waits out of sight below.
//
// cablecar-jump/index.js hands ?trailer=california-jump to attachCaliforniaJump (the same main.js hooks:
// drive(car) at the top of each fixed step, frame(dt, alpha) after the view).
import * as T from 'three';
import { californiaLine, carPose, LINE } from './line.mjs';
import { CAL_CREST } from './crest.mjs';
import { createCaliforniaCar } from './car.js';
import { fieldPlan, fieldPose, FIELD } from './field.mjs';
import { stuntField } from '../trailer/stunt/stunt.mjs';
import { createStuntField } from '../trailer/stunt/stunt-field.js';
import { createTaxiStuntView } from '../trailer/stunt/stunt-taxi.js';
import { createBoardRiders } from '../cablecar-jump/riders.js';
import { REACT } from '../cablecar-jump/react.mjs';
import { runUp } from '../cablecar-jump/run.mjs';
import { raceAutopilot } from '../race/autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { createTieredView, TIERED } from '../race/field-game.js';
import { worldHold } from '../trailer/hold-world.js';
import { REAL_CAR_ZONES, REAL_CAR_SOURCE } from '../street-life/real-cars.js';
import { FLEET_TIER_OVERRIDE } from '../fleet-tiers.mjs';
import { trailerDetail, installDetail } from './detail.mjs';
import { createCaliforniaPeople } from './people.js';
import { createCaliforniaRails } from './rails.js';
import { capGlassUnder } from './glass-sun.mjs';
import { softHold } from './cam-ease.mjs';

// Full detail for the trailer takes (detail.mjs): laid over the shared tables when this module loads, before the
// city and its parked cars are made. Only ?trailer=california-jump (and not &detail=0).
const DETAIL = typeof location !== 'undefined' ? trailerDetail(new URLSearchParams(location.search)) : null;
installDetail(DETAIL, { zones: REAL_CAR_ZONES, source: REAL_CAR_SOURCE, tiers: FLEET_TIER_OVERRIDE });

export const CALIFORNIA = Object.freeze({
  id: 'california-jump',
  /** The taxi: speed to the lip (m/s), start (m short of the lip), lane (m right of travel: over the uphill track). */
  speed: 48, start: 120, lane: LINE.track, // (start: above the Stockton St crossing, where a fixed obstacle stands in the street)
  /** The cable car's centre is this far past the lip when the taxi is over it (the apex, spec: jump.spec-node.mjs). */
  under: 32,
  /** After the landing the taxi brakes (input) for this long, then drives on. */
  brake: 2.4,
  /** Seconds of the shot from the run start (plus the R1 wait); the field shot runs longer. */
  length: 9, fieldLength: 13,
  cams: Object.freeze(['front', 'side', 'inside', 'drone', 'field', 'tight', 'land', 'taxi-land']),
  /** The Powell-Hyde line's cars, pinned away from the Powell St crossing (route metres from the outbound table). */
  away: Object.freeze([200, 450, -600, -300, 300, 600]),
});

/** Camera rigs, in shot metres: u past the lip (up the hill, toward Mason St), offset right of travel (north), height. */
const RIG = (() => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const n = (k, d) => (Number.isFinite(parseFloat(q.get(k))) ? parseFloat(q.get(k)) : d);
  return {
    // the owner's reference picture: low in the street up the hill, a long lens down California St over the crest
    front: { u: n('frontU', 156), off: n('frontOff', -1.2), h: n('frontH', 1.3), aimU: n('frontAimU', 28), aimOff: n('frontAimOff', 0.6), aimH: n('frontAimH', 10.0), fov: n('frontFov', 11) },
    // tight (smoke-2, S08): low in the street 63 m up the hill from the cable car, a 13 degree lens on the crest: the cable car and
    // the taxi over it fill about a third of the frame's height, a Bay Bridge tower behind them down California St (the taxi lands
    // and drives on at the lens)
    // (cablecar polish: the landing shake at half in this lens, `shake`; it peaked about 64x104 px at 4K)
    tight: { u: n('tightU', 95), off: n('tightOff', -1.2), h: n('tightH', 1.6), aimU: n('tightAimU', 30), aimOff: n('tightAimOff', 0.4), aimH: n('tightAimH', 6), fov: n('tightFov', 13), shake: n('tightShake', 0.5) },
    // land (stunt layer, trailer notes v3 item A, the landing test): low on the south side of the street where the field
    // lands, close; the lens pans with one car (&hero=, Dax by default) as it comes over, lands and drives past
    land: { u: n('landU', 50), off: n('landOff', -4.0), h: n('landH', 1.3), fov: n('landFov', 30), lead: n('landLead', 0.15), holdFrom: n('landHoldFrom', 40), holdU: n('landHoldU', 30) },
    // taxi-land (stunt verdict 1: "S08 must show the taxi landing; one low landing camera on the taxi, 3 s, a clear landing
    // zone"): low on the south side of the street up the hill from where the taxi lands (about 67 m past the lip); it
    // comes over the cable car at the lens and slams down in front of it; the lens follows it in, then holds as it goes by
    // v2 (cablecar polish): 9.5 m past the landing (u 77.5, was 86), the pan eased in over the whole approach (taxiU 0 to
    // 56, was 20 to 44) and it comes to rest softly (`soft` m) on the landing ground (`holdU`) as the taxi leaves the frame
    taxiLand: { u: n('taxiLandU', 77.5), off: n('taxiLandOff', -4.2), h: n('taxiLandH', 0.7), fov: n('taxiLandFov', 32), aimU: n('taxiLandAimU', 60), holdU: n('taxiLandHoldU', 68), soft: n('taxiLandSoft', 5),
      ease: Object.freeze([n('taxiLandEase0', 0), n('taxiLandEase1', 56)]) },
    field: { u: n('fieldU', 118), off: n('fieldOff', 0.4), h: n('fieldH', 2.7), aimU: n('fieldAimU', 22), aimOff: n('fieldAimOff', -0.4), aimH: n('fieldAimH', 6.0), fov: n('fieldFov', 17) },
    // inside: on the cable car, in its own frame (x right, y up, z to the downhill end): the eye and the point it looks
    // at. v2 (trailer review of assembly v3: "riders show as blank heads from behind with no phones"): at the uphill
    // end beside the left board, looking back down the car past the board riders' faces and phones to where the taxi
    // comes from; it goes over the roof at the lens. (v1 sat on the back bench looking downhill: inX -0.25, inY 1.95,
    // inZ 2.3, inLX 0.1, inLY 1.6, inLZ 30, inFov 74, inToward 0.45.)
    inside: { eye: [n('inX', -2.25), n('inY', 2.0), n('inZ', -6.6)], look: [n('inLX', -0.6), n('inLY', 2.5), n('inLZ', 3)], fov: n('inFov', 60), toward: n('inToward', 0.25),
      focus: [n('inFX', -1.4), n('inFY', 1.6), n('inFZ', -2.4)] },
  };
})();

export function attachCaliforniaJump({ params, scene, camera, ground, cablecars, roads, get, place, traffic = null, createCarView = null, obstacles = null, taxiView = null, parked = null, streetLife = null }) {
  const perf = params.has('perf');
  const fieldOn = params.get('shot') === 'field' || params.get('field') === '1' || params.get('cam') === 'land';
  // (&stunt=1: the stunt layer, trailer/stunt/: on the field its own run speeds and gaps, the nose drop, droop, landings;
  // on the taxi (any shot) the nose drop, droop, front wheels first, compression, bounces, dust, sparks, shake)
  const stuntAll = params.get('stunt') === '1';
  const stuntOn = fieldOn && stuntAll;
  const hero = params.get('hero') ?? 'dax';
  const { route, marks } = californiaLine(roads);
  const lip = marks.powell - CAL_CREST.table[0];
  const V = CALIFORNIA.speed;
  const R = runUp({ pre: params.get('pre'), start: CALIFORNIA.start, speed: V, length: fieldOn ? CALIFORNIA.fieldLength : CALIFORNIA.length });
  const lipAt = R.hold + CALIFORNIA.start / V; // shot time the taxi reaches the lip
  const passAt = lipAt + CALIFORNIA.under / V; // and is over the cable car
  const carU = (t) => CALIFORNIA.under + LINE.speed * (t - passAt);
  const car = createCaliforniaCar(scene);
  const lit = (params.get('weather') ?? 'clear') !== 'clear' && params.get('sky') !== 'sunrise';
  car.setLit(lit);
  // (cablecar-jump/riders.js stands its riders by the Powell car's frame: car.powellSpot maps it onto this car)
  const adapter = {
    state: { cars: [{ id: 'cal' }] },
    pose: () => { const p = car.pose(); return p && { ...p }; },
    worldSpot: (_, local) => car.powellSpot(local),
    hideBoard: (_, on) => car.hideBoard(on),
  };
  const riders = createBoardRiders(scene, adapter, DETAIL ? { range: DETAIL.riders } : undefined);
  const people = DETAIL ? createCaliforniaPeople(scene, { car, route, ground, lip, bystanders: DETAIL.bystanders }) : null;
  const rails = DETAIL?.rails ? createCaliforniaRails(scene, { route, ground, lip }) : null;
  const trigger = { hl: LINE.length / 2, hw: 1.22, h: 3.2, P: REACT };
  // the field (shot=field): drawn cars, loaded in the background
  const plan = fieldOn ? fieldPlan({ route, ground, lip, release: lipAt, until: R.length + 2, ...(stuntOn ? { field: stuntField(FIELD) } : {}) }) : [];
  const stunt = stuntOn ? createStuntField({ scene, camera, plan, ground }) : null;
  let taxiStunt = null;
  const newTaxiStunt = () => (stuntAll ? createTaxiStuntView({ scene, camera, ground, view: taxiView }) : null);
  const views = new Map();
  if (fieldOn) for (const run of plan) {
    const m = run.entry.model;
    const make = TIERED.has(m) && m !== 'riptide-spider' ? createTieredView(scene, m) : createCarView?.(m);
    Promise.resolve(make).then((v) => { if (!v) return; v.setVisible(false); v.setPaint?.(run.entry.paint); v.setCar?.(run.key); v.setTier?.(0); views.set(run.key, { view: v, springs: null }); }).catch((e) => console.warn('field car', m, e));
  }

  let cleared = 0;
  let phase = 'stage', t = 0, staged = 0, cam = CALIFORNIA.cams.includes(params.get('cam')) ? params.get('cam') : fieldOn ? 'field' : 'front';
  let taxiU = -Infinity, airAt = null, landedAt = null, peak = 0, peakU = null, minClear = Infinity, smoothed = false;
  const smoothEye = new T.Vector3(), smoothLook = new T.Vector3(), v3 = new T.Vector3();
  const at = (u, off = 0, h = 0) => { const p = route.at(lip + u, off); return new T.Vector3(p.x, ground(p.x, p.z) + h, p.z); };
  // the shot's centre for the world hold: the crest, between the camera and the bridge-ward view
  const centre = at(CALIFORNIA.under);
  worldHold.set({ x: centre.x, z: centre.z });

  function pinPowellCars() {
    const out = cablecars.route?.outbound ?? 3400, pins = {};
    CALIFORNIA.away.forEach((s, i) => { pins[i + 1] = { s: s < 0 || i >= 2 ? out + s : s, v: 0 }; });
    cablecars.pin?.(pins);
  }
  // Traffic on California St near the crest and on Powell St near the crossing goes elsewhere for the shot.
  const powellNode = roads.nodes.find((n) => n.id === 'n25002000');
  function inside(x, z) {
    const n = route.nearest(x, z), u = n.s - lip;
    if (n.dist < 14 && u > -260 && u < 240) return true;
    return Math.hypot(x - powellNode.x, z - powellNode.z) < 70;
  }
  function clearTraffic() {
    if (!traffic) return;
    for (const v of traffic.vehicles) {
      if (v.taken) continue;
      const L = v.path.length;
      let enters = inside(v.state.x, v.state.z);
      if (!enters && Math.hypot(v.state.x - centre.x, v.state.z - centre.z) < 420) {
        for (let d = 8; d <= 96 && !enters; d += 8) { const q = v.path.at((v.s + d) % L, v.path.lane((v.s + d) % L)); enters = inside(q.x, q.z); }
      }
      if (!enters) continue;
      for (let k = 1; k < 24; k++) {
        const s = (v.s + (k * L) / 24) % L, p = v.path.at(s, v.path.lane(s));
        if (inside(p.x, p.z) || Math.hypot(p.x - centre.x, p.z - centre.z) < 420) continue;
        v.s = s; v.state = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: v.cruise }; v.hitTime = 0;
        break;
      }
    }
  }
  // A landing camera's zone (stunt verdict 1 note 4: "the parked dark sedan in the middle of the landing camera hides the
  // cars"): no parked car (the fleet's or the street's kerb cars) between the lens and the landings, both kerbs.
  const LAND_ZONE = Object.freeze({ land: [-10, 58], 'taxi-land': [44, RIG.taxiLand.u + 8] });
  function clearLanding() {
    const span = LAND_ZONE[cam];
    if (!span) return 0;
    const zones = [];
    for (let u = span[0]; u <= span[1]; u += 4) for (const off of [-5.5, -2, 2, 5.5]) { const p = route.at(lip + u, off); zones.push({ x: p.x, z: p.z, r: 3.6 }); }
    streetLife?.keepOut?.(zones);
    let n = 0;
    for (const v of parked?.cars ?? []) {
      const c = v.state;
      if (v.taken || !c || !zones.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < q.r)) continue;
      v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
      v.home = v.state; v.awake = false; n++;
    }
    return n;
  }
  function startPose() {
    const p = route.at(lip - CALIFORNIA.start, CALIFORNIA.lane);
    return { x: p.x, z: p.z, heading: p.heading, y: ground(p.x, p.z) };
  }
  const lane = { ...route, lane: () => CALIFORNIA.lane };
  function run(which) {
    if (which && CALIFORNIA.cams.includes(which)) cam = which;
    phase = 'run'; t = 0; taxiU = -CALIFORNIA.start; airAt = null; landedAt = null; peak = 0; peakU = null; minClear = Infinity; smoothed = false;
    taxiStunt = newTaxiStunt();
    cleared = clearLanding();
    place(startPose());
    return true;
  }
  // the cable car at shot time tt (its centre carU(tt) past the lip, on the uphill track, climbing)
  const carAt = (tt) => carPose(route, ground, lip + carU(tt));

  // (cablecar polish note 6: the kerb cars' glass mirrors the sunrise sun of the environment as an orange blot; capped,
  // glass-sun.mjs. The real-car models load in the background: look for new glass about twice a second; &glassSun=0 off)
  let realCars = null, glassAt = -1, glassCapped = 0;
  const glassOn = params.get('glassSun') !== '0', glassMost = Number.isFinite(parseFloat(params.get('glassSunMost'))) ? parseFloat(params.get('glassSunMost')) : undefined;
  function capGlass(drawT) {
    if (!glassOn || (glassAt >= 0 && Math.abs(drawT - glassAt) < 0.5)) return;
    glassAt = drawT;
    realCars ??= scene.getObjectByName('street-life:real-cars') ?? null;
    if (realCars) glassCapped += capGlassUnder(realCars, glassMost === undefined ? {} : { most: glassMost });
  }
  function aim(dt, drawT) {
    capGlass(drawT);
    const taxi = get().car;
    const tp = new T.Vector3(taxi.x, taxi.y + 0.9, taxi.z);
    let e, l, fov;
    const U = CALIFORNIA.under;
    if (cam === 'front' || cam === 'field' || cam === 'tight') {
      const r = RIG[cam];
      e = at(r.u, r.off, r.h); l = at(r.aimU, r.aimOff, r.aimH); fov = r.fov;
      // (after the landing the lens holds on the taxi as it drives on toward it, about two seconds)
      if (cam !== 'field' && landedAt !== null) {
        const k = Math.min(1, Math.max(0, (t - landedAt) / 0.8));
        l.lerp(tp, 0.55 * k * k * (3 - 2 * k));
      }
    } else if (cam === 'land') {
      // (pans with the hero car: where it will be `lead` s on, eased; before it comes, the crest)
      const r = RIG.land, run = plan.find((q) => q.key === hero) ?? plan[0];
      e = at(r.u, r.off, r.h); fov = r.fov;
      const base = run && fieldPose(run, drawT + r.lead), q = run && (stunt?.pose(run, drawT + r.lead)?.car ?? base);
      l = q && base.u > -40 ? new T.Vector3(q.x, q.y + 0.7, q.z) : at(4, -0.8, 1.6);
      // (once it has landed and comes on toward the lens, the lens eases back onto the landing ground and holds there: the
      // rest of the field lands in the frame, no whip pan after the hero)
      if (q && base.u > r.holdFrom) { const k = Math.min(1, (base.u - r.holdFrom) / 10); l.lerp(at(r.holdU, -1.0, 1.0), k * k * (3 - 2 * k)); }
    } else if (cam === 'taxi-land') {
      // (in on the taxi as it comes over the cable car and lands, eased; it never turns past `holdU`: the taxi goes by)
      const r = RIG.taxiLand, d = taxiStunt?.drawn() ?? taxi;
      e = at(r.u, r.off, r.h); fov = r.fov;
      const rest = at(r.aimU, 0.8, 2.2), k = Math.max(0, Math.min(1, (taxiU - r.ease[0]) / (r.ease[1] - r.ease[0]))), w = k * k * k * (k * (6 * k - 15) + 10);
      const q = route.nearest(d.x, d.z), du = softHold(q.s - lip, r.holdU, r.soft), past = Math.max(0, Math.min(1, (q.s - lip - (r.holdU - r.soft)) / r.soft));
      const p = route.at(lip + du, CALIFORNIA.lane);
      l = rest.lerp(new T.Vector3(p.x, d.y + (ground(p.x, p.z) - d.y) * past + 0.8, p.z), w);
    } else if (cam === 'side') {
      // up the hill on the south pavement, looking back across the street at the crest: the bridge behind the jump
      e = at(U + 16, -7.2, 2.4); l = at(U - 20, 1.5, 3.0); fov = 50;
      l.lerp(tp, Math.max(0, Math.min(0.35, 1 - Math.abs(taxiU - U) / 40)));
    } else if (cam === 'drone') {
      // a drone over California St up the hill, looking down over the crest to the bridge, easing in
      const k = Math.min(1, t / R.length);
      e = at(U + 66 - 14 * k, 0.4, 12 - 2 * k); l = at(U - 300, 0, 22); fov = 36;
    } else {
      // inside: riding on the cable car (RIG.inside): the board riders film the taxi as it comes up behind the car
      // and goes over the roof
      const p = carAt(drawT);
      car.setPose(p);
      const r = RIG.inside;
      e = car.spot(r.eye);
      l = car.spot(r.look);
      // (toward the taxi as it comes, eased back after it has gone over: no snap)
      const w = taxiU < 0 ? Math.min(r.toward, Math.max(0, (taxiU + 70) / 90)) : r.toward * Math.max(0, 1 - (taxiU - 0) / 40);
      l.lerp(tp, w);
      fov = r.fov;
    }
    // the lens's focus (look/cinema.js depth of field): the taxi once it is near the cable car, else the cable car
    const cc = car.pose(), dCar = cc ? e.distanceTo(v3.set(cc.x, cc.y + 2, cc.z)) : 40, dTaxi = e.distanceTo(tp);
    // (the field shot holds focus on the crest, where the pack comes over: cars passing the lens go soft)
    // (inside: on the riders' faces and phones until the taxi is close, then on the taxi)
    const dRiders = e.distanceTo(car.spot(RIG.inside.focus, v3)), near = Math.max(0, Math.min(1, (taxiU - CALIFORNIA.under + 22) / 20));
    const dHero = (() => { const run = plan.find((q) => q.key === hero); const q = run && fieldPose(run, drawT); return q ? e.distanceTo(v3.set(q.x, q.y + 0.7, q.z)) : dCar; })();
    globalThis.__look?.setFocus?.(cam === 'taxi-land' ? dTaxi : cam === 'land' ? dHero : cam === 'field' ? dCar : cam === 'inside' ? dRiders + (dTaxi - dRiders) * near * near * (3 - 2 * near) : taxiU > CALIFORNIA.under - 8 || landedAt !== null ? dTaxi : dCar);
    if (!smoothed) { smoothEye.copy(e); smoothLook.copy(l); smoothed = true; }
    const fixed = cam === 'inside';
    const k = 1 - Math.exp(-Math.max(0, dt) * 10);
    smoothEye.lerp(e, fixed ? 1 : k); smoothLook.lerp(l, fixed ? 1 - Math.exp(-Math.max(0, dt) * 6) : k);
    camera.position.copy(smoothEye);
    camera.up.set(0, 1, 0);
    camera.lookAt(smoothLook);
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // (stunt layer: a small shake when a car lands near the lens)
    if (stunt) { const sh = stunt.shake(drawT, smoothEye); camera.rotateX(sh.y * Math.PI / 180); camera.rotateY(sh.x * Math.PI / 180); }
    if (taxiStunt && cam !== 'inside') { const sh = taxiStunt.shake(drawT, smoothEye), g = RIG[cam]?.shake ?? 1; camera.rotateX(g * sh.y * Math.PI / 180); camera.rotateY(g * sh.x * Math.PI / 180); }
  }

  function crowd() {
    if (phase !== 'run') return null;
    const cheer = landedAt !== null && t - landedAt > 0.25;
    return { film: !cheer, cheer, keep: 1 };
  }

  const api = {
    id: CALIFORNIA.id,
    active: () => true,
    drive(c0) {
      const DT = 1 / 60;
      if (phase === 'stage') {
        if (staged === 0) { place(startPose()); cleared = clearLanding(); }
        staged++;
        pinPowellCars();
        if (staged % 20 === 1) clearTraffic();
        if (!perf && staged > 180) run();
        return { car: get().car, input: { throttle: 0, steer: 0, brake: 1, actions: 0 } };
      }
      t += DT;
      pinPowellCars();
      clearTraffic();
      if (!perf && t > R.length) { cam = CALIFORNIA.cams[(CALIFORNIA.cams.indexOf(cam) + 1) % 4]; run(); }
      if (t <= R.hold) {
        taxiU = -CALIFORNIA.start;
        return { car: { ...c0, speed: 0, lateral: 0, yawRate: 0 }, input: { throttle: 0, steer: 0, brake: 1, actions: 0 } };
      }
      const near = route.nearest(c0.x, c0.z);
      taxiU = near.s - lip;
      let c = c0;
      if (taxiU < -2) {
        // (towed on its line to the lip, as the specs tow it)
        const p = route.at(near.s, CALIFORNIA.lane), k = Math.min(1, 6 * DT);
        const dh = Math.atan2(Math.sin(p.heading - c0.heading), Math.cos(p.heading - c0.heading));
        c = { ...c0, x: c0.x + (p.x - c0.x) * k, z: c0.z + (p.z - c0.z) * k, heading: c0.heading + dh * k * 2, speed: V, lateral: 0, yawRate: 0 };
      }
      const over = c.y - ground(c.x, c.z);
      if (!c.grounded && taxiU > -5) {
        airAt ??= t;
        if (over > peak) { peak = over; peakU = taxiU; }
        const cp = carAt(t);
        const along = (c.x - cp.x) * cp.tx + (c.z - cp.z) * cp.tz; // (the roof, pitched with the climb, where the taxi is)
        if (Math.abs(along) < LINE.length / 2 + 2.3) minClear = Math.min(minClear, c.y - (cp.y + Math.tan(cp.pitch) * Math.max(-LINE.length / 2, Math.min(LINE.length / 2, along)) + 3.2));
      } else if (airAt !== null && landedAt === null) { if (t - airAt > 0.4) landedAt = t; else airAt = null; }
      const ap = raceAutopilot(lane, c, near, { lateral: 17, cruise: V, drift: false, boost: false });
      const braking = landedAt !== null && t - landedAt < CALIFORNIA.brake;
      const input = { throttle: taxiU < 0 ? ap.throttle : braking ? 0 : landedAt !== null ? 0.35 : 0.5, steer: ap.steer, brake: braking ? 0.7 : 0, actions: 0 };
      return { car: c, input };
    },
    frame(dt, alpha = 1) {
      const drawT = Math.max(0, t - (1 - alpha) / 60);
      if (cam !== 'inside') car.setPose(carAt(drawT));
      const taxi0 = get().car;
      // (the stunt layer draws the taxi over the game's own drawing: main.js drew the cab just before this hook)
      const taxi = (phase === 'run' && taxiStunt?.frame(drawT, taxi0)) || taxi0;
      const bodies = [{ key: 'taxi', x: taxi.x, y: taxi.y, z: taxi.z, grounded: taxi.grounded !== false }];
      // the field
      for (const run of plan) {
        const it = views.get(run.key);
        if (!it) continue;
        const p = phase === 'run' ? fieldPose(run, drawT) : null;
        const show = p && p.u < 260;
        it.view.setVisible(Boolean(show));
        if (!show) continue;
        const sp = stunt?.pose(run, drawT);
        if (sp) {
          if (it.view.tiered) it.view.update(sp.car, sp.susp);
          else { it.view.update(sp.car, sp.susp, dt, false, 0); it.view.occupants?.update(dt, { driverSeated: true, steer: sp.car.steer }); }
          bodies.push({ key: run.key, x: sp.car.x, y: sp.car.y, z: sp.car.z, grounded: !sp.st.air });
          continue;
        }
        const pose = { ...p, speed: run.field.v, lateral: run.field.v * Math.sin(p.slip ?? 0), steer: (p.slip ?? 0) * 0.6, grounded: !p.air, yawRate: 0, vy: 0 };
        it.springs ??= restingSuspension(wheelSupports(pose, () => 0));
        if (it.view.tiered) it.view.update(pose, { offset: p.dip, pitch: 0, roll: 0 });
        else { it.view.update(pose, it.springs, dt, false, 0); it.view.occupants?.update(dt, { driverSeated: true, steer: pose.steer }); }
        bodies.push({ key: run.key, x: p.x, y: p.y, z: p.z, grounded: !p.air });
      }
      if (stunt && phase === 'run') stunt.update(drawT);
      aim(dt, drawT);
      riders.frame(dt, camera, bodies, crowd(), trigger);
      people?.frame(dt, phase === 'run' ? bodies[0] : null, crowd());
    },
    run,
    /** (tuning) which offsets are clear of fixed obstacles (parked cars, posts) along the shot, every 4 m. */
    lineProbe() {
      const out = [];
      for (let u = -20; u <= 80; u += 4) {
        let row = u + ' ';
        for (const off of [-5, -4.2, -3.4, -2.6, -1, 0, 1.75, 3.2, 3.8, 4.4, 5]) { const p = route.at(lip + u, off); row += (obstacles?.({ x: p.x, z: p.z, y: ground(p.x, p.z), heading: 0, speed: 0 }) ?? []).some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r ?? 0.5) + 0.9) ? 'X' : '.'; }
        out.push(row);
      }
      return out;
    },
    /** (tests) the obstacles the car step meets within r m of (x, z). */
    obstaclesNear(x, z, r = 4) { return (obstacles?.({ x, z, y: ground(x, z), heading: 0, speed: 0 }) ?? []).filter((o) => Math.hypot(o.x - x, o.z - z) < r + (o.r ?? 0)).map((o) => ({ x: +o.x.toFixed(1), z: +o.z.toFixed(1), r: o.r, person: o.person, keys: Object.keys(o).join(","), id: o.id ?? o.body?.id ?? o.source ?? null })); },
    info() {
      const p = car.pose();
      return { preset: CALIFORNIA.id, phase, t: +t.toFixed(3), cam, field: fieldOn, taxiU: +taxiU.toFixed(2), airAt, landedAt, air: airAt !== null && landedAt !== null ? +(landedAt - airAt).toFixed(3) : null,
        peak: +peak.toFixed(2), peakU: peakU === null ? null : +peakU.toFixed(1), minClear: Number.isFinite(minClear) ? +minClear.toFixed(2) : null,
        pre: R.pre, hold: +R.hold.toFixed(3), length: +R.length.toFixed(2), lipAt: +lipAt.toFixed(3), cableU: +carU(t).toFixed(2),
        cable: p ? [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)] : null, worldHold: worldHold.info(),
        stunt: stunt ? { hero, ...stunt.info() } : null, glassCapped, taxiStunt: taxiStunt?.info() ?? null, landingCleared: cleared,
        dax: fieldOn ? { active: t > lipAt, loaded: views.size } : null,
        fieldCars: plan.map((r) => { const q = fieldPose(r, t); return { key: r.key, loaded: views.has(r.key), u: q ? +q.u.toFixed(1) : null, air: q?.air ?? false, slip: q ? +q.slip.toFixed(2) : 0 }; }),
        riders: riders.info(), detail: DETAIL ? { people: people?.info() ?? null, railTris: rails?.triangles ?? 0 } : null, eye: camera.position.toArray().map((v) => +v.toFixed(1)) };
    },
  };
  window.__cablecarJump = api;
  window.__trailer = api;
  return api;
}
