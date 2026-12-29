// The Alcatraz heist (a mission of waterfront/missions): race to Pier 33, take the gold by speedboat, get away by car
// over the Golden Gate Bridge.
//   plan.mjs  where everything is        run.mjs   the stages, the clock, the pay
//   boat.mjs  how the boats move         deck.mjs  the bridge as a road        boat-view.js, deck-view.js, foam.js  the drawing
// The place in the street, the start card, the goal line, the arrow, the result and the chasing cars are the shared
// mission start's (`m`). This file moves the player between the stages: main.js setOuting, through ctx.act.outing.
import { addStyle } from '../loops/ui.js';
import { circleBlocked } from '../../src/sim/world.ts';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';
import { PIER, BERTH, BARGE, CAR, GOLD, GUARDS, HOME, LANDING, PATROL, RAMPS, SPOT, TURNS } from './plan.mjs';
import { bayWorld, dropCrumb, hullsNear, launch, PATROL_BOAT, stepBoat, stepPatrol } from './boat.mjs';
import { createDeck, FINISH, fromBridge, modelHeight, toBridge } from './deck.mjs';
import { islandPush } from './island.mjs';
import { GOALS, payOf, STAGES, starsOf, startRun, stepRun } from './run.mjs';

/** The chase camera's distances behind the boat. */
const BOAT_RIG = Object.freeze({ boom: 1.75, rise: 1.6, aim: 1.9 });
/** Further than this from the pier (m) nobody gets there before the boat leaves. */
const FAR_M = 1300;
/** On the way over the bridge the camera looks from higher up, over the cars at the bumper (chase.js follow.high). */
const OVER = Object.freeze({ high: 1 });
const IDLE = Object.freeze({ throttle: 0, steer: 0, brake: .7 });
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** What stays between two runs: the shapes, the bridge's road, the Bay without the edge of the streets. */
let kit = null;
function kitOf({ scene, ground, world, renderer, camera }) {
  if (kit) return kit;
  const veil = document.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;background:#05080c;pointer-events:none;opacity:0;z-index:19;transition:opacity .7s ease-in';
  document.body.append(veil);
  // (in the boat: no street map, and nothing to press that only a car has)
  addStyle('heist', `body.heist-boat :is(#navcard,#race-boost,#race-nos-hint,#touch [data-key="shift"],#touch [data-key="drift"]){display:none!important}`);
  kit = { fleet: null, road: null, deck: null, bay: null, bridge: null, ready: false, last: null,
    /** A cut: dark at once, then the new place comes up. */
    cut() { veil.style.transition = 'none'; veil.style.opacity = 1; void veil.offsetWidth; setTimeout(() => { veil.style.transition = ''; veil.style.opacity = 0; }, 180); },
  };
  const low = beamGeometry(16, 1.1);
  kit.loading = Promise.all([import('./boat-view.js'), import('./deck-view.js'), import('./foam.js')]).then(async ([boats, road, water]) => {
    kit.deck = createDeck(ground); kit.bay = bayWorld(world); kit.bridge = kit.deck.world(world);
    const fleet = kit.fleet = boats.createFleet();
    for (const r of RAMPS) { const o = fleet.ramp(); o.position.set(r.x, 0, r.z); o.rotation.y = -r.heading; }
    fleet.crates = GOLD.map((g) => { const o = fleet.crate(); o.position.set(g.x, 0, g.z); o.rotation.y = g.id * 1.3; return o; });
    fleet.sparks = GOLD.map((g) => { const b = createBeam(low, '#ffd23f'); b.position.set(g.x, 0, g.z); fleet.group.add(b); return b; });
    fleet.pose(fleet.barge, BARGE);
    fleet.foam = water.createFoam(1 + PATROL.length); fleet.group.add(fleet.foam.group);
    kit.road = road.createDeckView(kit.deck, ground);
    // (their shaders are ready before they are seen: compileAsync looks only at what is visible)
    for (const g of [fleet.group, kit.road]) {
      g.visible = true;
      const wait = renderer?.compileAsync?.(g, camera, scene);
      g.visible = false;
      scene.add(g);
      try { await wait; } catch { /* it compiles when it is first drawn */ }
    }
    kit.ready = true;
  }).catch((error) => { kit = null; throw error; });
  return kit;
}

export function start(m, at = {}) {
  const ctx = m.env.ctx ?? m.env, { scene, act } = ctx, k = kitOf(ctx);
  let run = startRun(STAGES[at.stage ?? 0], k.last), began = false, held = true, ended = false;
  let boat = null, patrols = [], crumbs = [], time = 0, turn = 0, chase = null, high = false, away = false, ships = [], failed = null;
  k.loading.catch((error) => { failed = error; });
  // (asked for far from the pier, as after the ten-minute loop's race: the car is brought to the ring)
  if (run.stage === 'pier' && Math.hypot(at.x - PIER.x, at.z - PIER.z) > FAR_M) { k.cut(); m.env.place(SPOT); }

  // ---- the water ----
  function drive(car, input, dt) {
    if (!boat) return car;
    time += dt;
    const near = hullsNear(ships, boat.x, boat.z), rest = held || run.over;
    boat = stepBoat(boat, rest ? IDLE : input, { world: k.bay, hulls: near, ramps: RAMPS, rocks: islandPush }, dt);
    if (patrols.length && !held) {
      dropCrumb(crumbs, boat);
      patrols = patrols.map((p, i) => stepPatrol(p, i, patrols.length, boat, { world: k.bay, hulls: near, rocks: islandPush, crumbs, others: patrols.filter((_, j) => j !== i), t: time, dt }));
    }
    return { ...car, x: boat.x, y: boat.y, z: boat.z, heading: boat.heading, speed: boat.speed, lateral: boat.slide, steer: boat.steer * .4, yawRate: boat.yaw, vy: boat.vy,
      pitch: boat.pitch, roll: boat.roll, grounded: true };
  }
  /** Each drawn frame, with the boat's place between two ticks (main.js). */
  function drawBoats(car, dt) {
    if (!boat) return;
    const f = k.fleet;
    f.pose(f.player, { ...boat, x: car.x, y: car.y, z: car.z, heading: car.heading, pitch: car.pitch, roll: car.roll });
    f.patrols.forEach((o, i) => { o.visible = Boolean(patrols[i]); if (patrols[i]) f.pose(o, patrols[i]); });
    f.blink(time);
    f.foam.update([{ ...boat, x: car.x, z: car.z, heading: car.heading }, ...patrols], dt, daylight());
    f.crates.forEach((c, i) => { c.position.y = .12 * Math.sin(time * 1.7 + i); c.rotation.z = .06 * Math.sin(time * 1.3 + i * 2); });
  }
  let sun = null;
  /** 1 by day, near 0 at night, from the sun's light. */
  const daylight = () => { if (!sun) scene.traverse((o) => { if (o.isDirectionalLight) sun ??= o; }); return sun ? Math.min(1, Math.max(.05, sun.intensity / 2.5)) : 1; };
  function sail(from, speed) {
    boat = launch(from, speed); patrols = []; crumbs = []; time = 0;
    k.fleet.foam.clear(); k.fleet.group.visible = true;
    document.body.classList.add('heist-boat');
    act.outing({ drive, draw: drawBoats, rig: BOAT_RIG, at: { x: boat.x, y: 0, z: boat.z, heading: boat.heading, speed } });
  }
  function ashore() { document.body.classList.remove('heist-boat'); boat = null; patrols = []; if (k.fleet) k.fleet.group.visible = false; }

  // ---- the bridge ----
  function onDeck(car) {
    const rideSurface = k.deck.rideSurface(car);
    return rideSurface ? { world: k.bridge, rideSurface, hold: Boolean(run.over) } : null;
  }
  /** The plain boxes that stand for the bridge's traffic from the air are away while the player drives there. */
  function bridgeTraffic(on) { const boxes = scene.getObjectByName('gg-air-deck-traffic'); if (boxes) boxes.visible = on; return Boolean(boxes); }
  /** The arrow goes on to the turn after the last one reached (a short cut skips one). */
  function nextTurn(car) {
    for (let i = TURNS.length - 1; i >= turn; i--) if (Math.hypot(TURNS[i].x - car.x, TURNS[i].z - car.z) < 30) { turn = i + 1; aimAtTurn(); return; }
  }
  function aimAtTurn() {
    const next = TURNS[turn], far = fromBridge(FINISH);
    m.target(next ? { x: next.x, z: next.z, label: 'Bridge' } : { x: far.x, z: far.z, y: modelHeight(FINISH), label: 'Far side' });
  }

  /** What the hunters drive on: the streets, and the bridge once the player is up there (Marine Dr goes through under it). */
  function hunted() {
    const { ground, blocked, hides, people } = m.env, up = (x, z) => (high ? k.deck.height(x, z) : null);
    return {
      ground: (x, z) => up(x, z) ?? ground(x, z),
      blocked: (x, z, r) => (up(x, z) === null ? blocked(x, z, r) : circleBlocked(k.bridge, x, z, r)),
      hides: (ax, az, bx, bz) => (up(ax, az) === null || up(bx, bz) === null) && hides(ax, az, bx, bz),
      people: (p) => (up(p.x, p.z) === null ? people(p) : []),
    };
  }

  function enter(stage) {
    m.stage(STAGES.indexOf(stage));
    m.goal(GOALS[stage]); m.live(''); m.bar(null);
    const again = !began; began = true;
    if (stage === 'pier') { m.target({ x: PIER.x, z: PIER.z, label: 'Pier 33' }); return; }
    if (stage === 'out') {
      k.cut(); sail(BERTH, again ? 0 : 6); m.say('boat');
      k.fleet.cargo.visible = false;
      m.target({ x: BARGE.x, z: BARGE.z, y: 0, label: 'Gold' });
    } else if (stage === 'away') {
      if (again) { k.cut(); sail({ x: BARGE.x + 14, z: BARGE.z + 8, heading: BARGE.heading }, 0); }
      m.say('gold');
      patrols = PATROL.map((p) => launch({ ...p, heading: BARGE.heading }, again ? 0 : 12));
      k.fleet.cargo.visible = true;
      m.target({ x: LANDING.x, z: LANDING.z, y: 0, label: 'Your car' });
    } else {
      k.cut(); ashore(); turn = 0; k.road.visible = true; away = bridgeTraffic(false);
      act.outing({ deck: onDeck, back: (car) => (k.deck.on(car.x, car.z, car.y) ? k.deck.back(car) : null), at: { ...CAR, y: ctx.ground(CAR.x, CAR.z) } });
      chase = m.chase({ street: hunted(), rules: GUARDS }); m.signs(chase.pack.cars()); m.say('hunted');
      m.env.shot(OVER);
      aimAtTurn();
    }
    showGold();
  }
  const showGold = () => GOLD.forEach((g, i) => { k.fleet.crates[i].visible = k.fleet.sparks[i].visible = run.stage === 'away' && !run.crates.includes(i); });

  return {
    step(dt, f) {
      if (failed) throw failed;
      held = f.t < 0;
      if (!began) { if (run.stage !== 'pier' && !k.ready) return; enter(run.stage); }
      if (held || ended) return;
      const { car } = f;
      let facts;
      if (run.stage === 'pier') {
        if (!k.ready) return; // (the clock waits until the boat is there)
        facts = { me: car };
      } else if (run.stage === 'bridge') {
        if (k.deck.on(car.x, car.z, car.y)) high = true;
        const how = chase.step(dt, f), near = chase.pack.caught();
        if (!run.over) nextTurn(car);
        facts = { me: car, caught: how === 'caught', across: k.deck.on(car.x, car.z, car.y) && toBridge(car.x, car.z).t > FINISH };
        if (!run.over) { m.bar(near > .02 ? near : null, { hot: true }); m.signs(chase.pack.cars()); }
      } else facts = { me: boat, beside: patrols.filter((p) => Math.hypot(p.x - boat.x, p.z - boat.z) < PATROL_BOAT.reach).length };
      if (run.over) return;

      const events = [];
      run = stepRun(run, facts, dt, events);
      for (const e of events) {
        if (e.type === 'stage') enter(e.stage);
        else if (e.type === 'crate') { showGold(); m.flash('Gold!', .7); }
        else if (e.type === 'done') { m.bar(null); m.say('won'); m.finish({ cash: payOf(run), stars: starsOf(run), title: 'Got away!', lines: [`Gold ${run.crates.length} of ${GOLD.length}`, `Time ${clock(run.total)}`] }); }
        else { m.say('lost'); m.fail({ title: e.type === 'late' ? 'The boat left!' : 'Caught!' }); }
      }
      k.last = run;
      if (run.over) return;
      if (run.stage === 'pier') m.live(clock(Math.ceil(run.left)));
      if (run.stage === 'away') { m.live(`Gold ${run.crates.length} of ${GOLD.length}`); m.bar(run.held > .02 ? run.held : null, { hot: true }); }
    },
    draw(dt) {
      if (boat) {
        ships = globalThis.__bayWater?.info().boats ?? [];
        const eye = ctx.camera.position;
        if (run.stage === 'away') k.fleet.sparks.forEach((s, i) => { if (!run.crates.includes(i)) updateBeam(s, Math.hypot(s.position.x - eye.x, s.position.z - eye.z), { opacity: .8 }); });
      }
      if (chase && !away && !ended) away = bridgeTraffic(false); // (the bridge may come after the player)
      chase?.draw(dt);
    },
    end(why) {
      if (ended) return;
      ended = true;
      const { stage } = run;
      ashore(); bridgeTraffic(true);
      if (k.road) k.road.visible = false;
      act.outing(null);
      if (began && stage !== 'pier' && why !== 'retry') { k.cut(); act.place(stage === 'bridge' ? HOME : SPOT); }
    },
    info: () => ({ run: { ...run }, boat: boat && { ...boat }, patrols: patrols.map((p) => ({ x: p.x, z: p.z, speed: p.speed })), turn, ready: k.ready,
      hunters: (chase?.pack.list ?? []).map((h) => ({ on: h.on, how: h.how ?? null, mode: h.mode, gap: +(chase.track.car() - h.s).toFixed(1), d: +h.d.toFixed(1), v: +h.v.toFixed(1), y: +h.y.toFixed(1), hits: h.hits })) }),
  };
}
