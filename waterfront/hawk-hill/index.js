// The Hawk Hill ride (issue 877): from the Golden Gate Bridge Welcome Center over the bridge's west sidewalk and up
// Conzelman Road to the top of Hawk Hill. A chunk of its own, loaded by distance: nothing of it is fetched until a
// rider comes within LOAD_M of the bridge's south end (or the page has ?hawk=1), and the Headlands' ground is built
// piece by piece, near first, as the rider goes (view.js).
//
// While a rider on the bike is on it, the ride is an outing (main.js setOuting): ride.mjs gives the height under the
// wheels and the road's edges as walls; the city's own streets take over again before the deck.
import * as T from 'three';
import { setHazeScale } from '../look/index.js';
import { LAND_AIR } from '../art/air.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createRide } from './ride.mjs';
import { createHawkView, holeBox } from './view.js';
import { GRID, WATER } from './grid.mjs';
import { buildSummit, createSummitCrowd, tunnelCut, PEOPLE_M, TOP } from './summit.js';
import { createScrub } from './scrub.js';
import { buildWelcome } from './welcome.js';
import { createFinishClock, createFinishCard } from './finish.mjs';
import { createDeckCars } from './deck-cars.js';
import { cityReturn } from './city-return.mjs';

/** The scanned grass the Marin landforms use (CC0), for the ground up close. */
const SCRUB = new URL('../art/land-scrub.webp', import.meta.url).href, ROCK = new URL('../art/land-rock.webp', import.meta.url).href;
/** The data comes this near the bridge's south end (m)... */
const LOAD_M = 1400;
/** ...and the ride takes the bike over this near it, or this near its road (m). */
const TAKE_M = 260, ON_M = 45;
/** Where the ride starts (m along its line), and over how many of its 2 m points its height meets the city's ground. */
const START_S = 104, HANDOFF_I = 40;

export function attachHawkHill(ctx) {
  const { scene, params, act } = ctx;
  let kit = null, loading = null, active = false;
  // (?hawk=1, or Menu → Trainer → Ride to Hawk Hill pressed before this module was in: trainer/menu.js)
  const start = params.get('hawk') === '1' || Boolean(globalThis.__hawkHillWanted);
  globalThis.__hawkHillWanted = false;

  function groundOf(heights) {
    const { nx, nz, step, x0, z0 } = GRID;
    return (x, z) => {
      const fi = (x - x0) / step, fj = (z - z0) / step, i = Math.floor(fi), j = Math.floor(fj);
      if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return null;
      const v = [heights[j * nx + i], heights[j * nx + i + 1], heights[(j + 1) * nx + i], heights[(j + 1) * nx + i + 1]];
      if (v.some((h) => h === WATER)) return null;
      const u = fi - i, w = fj - j;
      return ((v[0] * (1 - u) + v[1] * u) * (1 - w) + (v[2] * (1 - u) + v[3] * u) * w) / 10;
    };
  }

  /**
   * The ride is its own road from START_S on: OpenStreetMap's line out of the Welcome Center runs into the city's
   * concrete parapet at 97 m (MacBook test: stuck on the first curve), so the rider starts just past it, on the plaza
   * road, and the ride's road, its walls and its height carry them from there. For its first HANDOFF_I points the road's
   * height is the city's own ground, eased back into the survey's, so the two meet without a step (they disagreed by
   * 0.7 to 1.3 m there).
   */
  function startOnOwnRoad(route, cityGround) {
    const i0 = Math.round(START_S / 2), points = route.points.map((p) => p.slice());
    for (let k = 0; k < HANDOFF_I; k++) {
      const p = points[i0 + k], g = cityGround?.(p[0], p[1]);
      if (!Number.isFinite(g) || Math.abs(g - p[2]) > 3) continue;
      const w = k / HANDOFF_I, ease = w * w * (3 - 2 * w);
      p[2] = g + (p[2] - g) * ease;
    }
    return { ...route, points, enter: Math.min(route.enter, i0), start: i0 };
  }

  function load() {
    loading ??= Promise.all([
      import('./route.json').then((m) => m.default),
      fetch(CITY_ASSET_ROOT + 'hawk-hill/ground.bin').then((r) => { if (!r.ok) throw new Error(`ground.bin ${r.status}`); return r.arrayBuffer(); }),
      new T.TextureLoader().loadAsync(CITY_ASSET_ROOT + 'hawk-hill/cover.webp'),
      new T.TextureLoader().loadAsync(SCRUB).catch(() => null),
      new T.TextureLoader().loadAsync(CITY_ASSET_ROOT + 'textures/surfaces/asphalt_albedo.webp').catch(() => null),
      new T.TextureLoader().loadAsync(ROCK).catch(() => null),
    ]).then(([route, buffer, cover, detail, asphalt, rock]) => {
      if (asphalt) { asphalt.colorSpace = T.SRGBColorSpace; asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping; asphalt.anisotropy = 8; }
      if (rock) { rock.colorSpace = T.SRGBColorSpace; rock.wrapS = rock.wrapT = T.RepeatWrapping; rock.anisotropy = 8; }
      if (detail) { detail.colorSpace = T.SRGBColorSpace; detail.wrapS = detail.wrapT = T.RepeatWrapping; detail.anisotropy = 8; }
      cover.colorSpace = T.SRGBColorSpace;
      cover.anisotropy = 8;
      const heights = new Int16Array(buffer), groundAt = groundOf(heights);
      route = startOnOwnRoad(route, ctx.ground);
      const ride = createRide(route);
      const view = createHawkView({ heights, route, cover, groundAt, detail, rock, asphalt, shape: tunnelCut(groundAt) });
      const summit = buildSummit({ route, groundAt });
      view.group.add(summit.mesh);
      const welcome = buildWelcome(ctx.ground, route.points[0][2]);
      view.group.add(welcome.group);
      // (no scrub on the paths, the toilets, the rack or the parking lane at the top)
      const keepOut = [...TOP.toilets.map(([x, z]) => [x, z, 6]), ...TOP.crossing.map(([x, z]) => [x, z, 4]), [...TOP.tunnel[0], 9], [...TOP.rack, 6], ...TOP.parking.map(([x, z]) => [x, z, 9])];
      const scrub = createScrub({ route, groundAt, keepOut });
      view.group.add(scrub.group);
      view.group.visible = false;
      scene.add(view.group);
      kit = { route, ride, view, groundAt, summit, scrub, crowd: null, world: ride.world(ctx.world), clock: createFinishClock(ride.length, ctx.storage ?? globalThis.localStorage), deckCars: createDeckCars(scene), welcome: welcome.spots };
      globalThis.__hawkHill = hook;
      return kit;
    }).catch((error) => { console.warn('[hawk hill]', error); loading = null; throw error; });
    return loading;
  }

  // the Marin landforms (art/landforms.js) leave the box this ground covers, while it is drawn
  function hole(on) {
    const land = scene.getObjectByName('atmosphere-landforms'), u = land?.material?.uniforms?.uLandHole;
    if (u) u.value.set(...(on ? holeBox() : [0, 0, -1, -1]));
  }

  const outing = {
    deck(car) {
      const rideSurface = kit.ride.rideSurface(car);
      return rideSurface ? { world: kit.world, rideSurface } : null;
    },
    draw(car, dt) { kit.view.update(car, 1); kit.scrub.update(car); people(car, dt ?? 1 / 60); clearAir(car); watch(car); opening(dt ?? 1 / 60); kit.deckCars.update(riderAt.set(car.x, car.y ?? 0, car.z)); },
    back(car) { const p = kit.ride.at(car.x, car.z, car.y); return p && Math.abs(p.d) < ON_M ? kit.ride.back(car) : null; },
    // a trainer rider on the ride (trainer/index.js drive): a road bike's own speed for the watts and the grade, and the
    // ride's line steered for a rider hands off, from the Welcome Center to the top (MacBook test 2026-12-30)
    trainer: { real: true, steer: (car) => kit.ride.steer(car) },
  };
  const riderAt = new T.Vector3();
  // The opening look: the ride starts on the Welcome Center's plaza with the bridge ahead and the plaza behind, so for a
  // few seconds the camera stands over the plaza and looks along it, from the Round House to the statue of Joseph
  // Strauss (welcome.json), before it goes back behind the rider. (Coordinator's review 2026-12-30: from the start the
  // tester saw the parapet and no Welcome Center.)
  // Two shots, cut between: the Round House across its lawn from the north-west, then the statue on its plinth
  // from the plaza's edge, each drifting a little, then back behind the rider.
  const SHOTS = [
    { dur: 2.6, from: () => [-7240, 59, -1338], move: [3, -.5, -1], to: () => { const [x, y, z] = kit.welcome.roundHouse; return [x, y + 2.5, z]; } },
    { dur: 2.4, from: () => { const [x, y, z] = kit.welcome.strauss; return [x + 5.6, y + 2.2, z + 5.4]; }, move: [-1, 0, -1], to: () => { const [x, y, z] = kit.welcome.strauss; return [x, y + 1.8, z]; } },
  ];
  let openT = null;
  function opening(dt) {
    if (openT === null) return;
    openT += dt;
    let t = openT, shot = SHOTS.find((s) => (t < s.dur ? true : ((t -= s.dur), false)));
    if (!shot) { openT = null; act.shot?.(null); return; }
    const k = t / shot.dur, e = k * k * (3 - 2 * k), [fx, fy, fz] = shot.from(), [tx, ty, tz] = shot.to();
    act.shot?.({ x: fx + shot.move[0] * e, y: fy + shot.move[1] * e, z: fz + shot.move[2] * e, to: { x: tx, y: ty, z: tz } });
  }
  // the finish: the clock from the Welcome Center to the top, and the card with the time and the two ways on (finish.mjs)
  let card = null;
  function watch(car) {
    const p = kit.ride.at(car.x, car.z, car.y);
    if (!p) return;
    const done = kit.clock.step(p.s, Math.abs(car.speed ?? 0), performance.now());
    if (!done) return;
    card ??= createFinishCard({ onAgain: () => { go(); }, onCity: backToCity });
    card.show(done);
    hook.finished = done;
  }
  /** Off the bike and into the car, on the city's road by the Welcome Center where the ride began. */
  function backToCity() {
    ctx.trainer?.setBike?.(false);
    // (a straight, clear lane near the Welcome Center, facing along it: city-return.mjs; the nearest lane otherwise)
    const p = kit.route.points[0], g = ctx.geography;
    const pose = g?.roads && g.world && ctx.ground ? cityReturn({ x: p[0], z: p[1] }, g.roads, g.world, ctx.ground, ctx.standing ?? (() => [])) : null;
    hook.cityReturn = pose;
    if (pose) act.place({ x: pose.x, z: pose.z, heading: pose.heading });
    else act.travel?.(p[0], p[1]);
    // (handed over standing: a rider still pedalling from the climb does not set off with nobody steering; it goes when they
    //  steer, brake or press the gas, main.js act.hold)
    act.hold?.(true);
  }
  // the people at the top: made once a rider comes within PEOPLE_M of the finish, drawn only while that near
  let making = null;
  function people(car, dt) {
    const f = kit.ride.point(kit.ride.length), close = Math.hypot(car.x - f.x, car.z - f.z) < PEOPLE_M;
    if (kit.crowd) { kit.crowd.frame(dt, close ? car : null); return; }
    if (!close || making) return;
    making = Promise.all([import('../trainer/bike-model.js'), import('../trainer/bike-rider.js')]).then(([{ createBikeModel }, { KITS }]) => {
      kit.crowd = createSummitCrowd(kit.view.group, { route: kit.route, groundAt: kit.groundAt, benches: kit.summit.benches,
        riderFiles: [KITS.tee, KITS.jacket, KITS.singlet], makeBike: (paint) => { const b = createBikeModel({ paint }); b.pose?.({ roll: 0, crank: 1.2, steer: .3 }); return b; } });
    }).catch((error) => { console.warn('[hawk hill] summit people', error); });
  }
  // On the ride the screen is a bike ride's: the trainer's panel and the map, without the cab's money, fares, pedals,
  // drift, boost and its bottles, the gun, the race button's tips, the car's hints (back up, reset: the ride's walls and the trainer's own
  // steering keep the bike on its way), the district's name and the game's own speed
  if (!document.getElementById('hawk-ride-hud')) {
    const css = document.createElement('style');
    css.id = 'hawk-ride-hud';
    css.textContent = ['#hud header .shift-meter', '#hail', '#meter', '#control-bar', '#gun-hint', '#gun-box', '#race-start-hint', '#district-name', '#lively-next', '#lively-rating',
      '#control-hint', '#reset-hint', '#race-start', '#trainer-hud .th-hint', '#trainer-hud .th-grid > :last-child'].map((q) => `body.hawk-ride ${q}`).join(',\n') + ' { display: none !important; }';
    document.head.append(css);
  }
  // Up on the hill the air is clearer than the street's haze: from the top on a clear day the city stands sharp 9 km off
  // (Commons, 'Golden Gate Bridge seen from Hawk Hill', 2013). The look's haze is thinned with the rider's height, to 35
  // percent at the top, and given back when the ride is left.
  // The far land's air (art/air.js: the hills, the bridge and the far city) is thinned the same way, its visibility
  // raised up to 2.5 times, so from the top the bridge keeps its orange and the city its edges at 3 to 9 km. Its base is
  // kept and given back; a weather blend (atmosphere.js) writing a new one in between becomes the base.
  let landBase = null, landMine = null;
  function clearAir(car) {
    const k = Math.max(0, Math.min(1, ((car?.y ?? 0) - 90) / 140)), e = k * k * (3 - 2 * k);
    setHazeScale(1 - 0.8 * e);
    const air = LAND_AIR.uniforms?.uLandAir?.value;
    if (!air) return;
    if (landMine === null || Math.abs(air.x - landMine) > 1e-3) landBase = air.x;
    air.x = landMine = landBase * (1 + 3.5 * e);
  }
  function restoreAir() {
    setHazeScale(1);
    const air = LAND_AIR.uniforms?.uLandAir?.value;
    if (air && landMine !== null && Math.abs(air.x - landMine) < 1e-3) air.x = landBase;
    landBase = landMine = null;
  }
  function show(on) {
    if (active === on) return;
    if (!on) { restoreAir(); card?.hide(); kit.deckCars.update(null); }
    active = on;
    kit.view.group.visible = on;
    document.body.classList.toggle('hawk-ride', on); // (loops/quiet.mjs: no missions or offers on the ride)
    hole(on);
    act.outing(on ? outing : null);
  }

  /** Is this rider at the ride: near its start, or on (or beside) its road? */
  function near(car, metres) {
    const e = kit.ride.point(kit.ride.enter * 2);
    if (Math.hypot(car.x - e.x, car.z - e.z) < metres) return true;
    const p = kit.ride.at(car.x, car.z, car.y);
    return Boolean(p && p.i >= kit.ride.enter && Math.abs(p.d) < ON_M);
  }
  function tick() {
    const { car, walking, mode } = ctx.get();
    if (!car) return;
    if (!kit) {
      const e = { x: -7300, z: -1300 }; // the bridge's south end, by the Welcome Center
      if (start || Math.hypot(car.x - e.x, car.z - e.z) < LOAD_M) load().catch(() => {});
      return;
    }
    const bike = ctx.trainer?.onBike?.() ?? false;
    show(Boolean(bike && !walking && mode === 'driver' && near(car, TAKE_M)));
  }
  const timer = setInterval(tick, 100);

  /** On the bike at the Welcome Center, facing the way to the bridge (?hawk=1, Menu → Trainer → Ride to Hawk Hill). */
  function go() {
    return load().then(() => {
      ctx.trainer?.setBike?.(true); act.hold?.(false);
      kit.clock.reset(); card?.hide(); hook.finished = null; openT = 0;
      const p = kit.ride.point(START_S + 2);
      act.place({ x: p.x, z: p.z, heading: p.heading });
      return true;
    }).catch(() => false);
  }
  if (start) go();

  // for the QA tools and the spec: where the ride stands, and putting a rider s metres along it
  const hook = {
    info: () => {
      const land = scene.getObjectByName('atmosphere-landforms');
      return { loaded: Boolean(kit), active, hole: land?.material?.uniforms?.uLandHole?.value.toArray() ?? null, landMaterial: land?.material?.type ?? null,
        ...(kit ? { length: kit.ride.length, enter: kit.ride.enter, view: kit.view.stats(), summit: kit.summit.triangles, scrub: kit.scrub.count, scrubTriangles: kit.scrub.triangles(), crowd: kit.crowd?.info() ?? null, deckCars: kit.deckCars.info(), welcome: kit.welcome } : {}) };
    },
    /** (QA) the Marin landforms shown or not, to see what each ground draws */
    landforms: (on) => { const land = scene.getObjectByName('atmosphere-landforms'); if (land) land.visible = on; return Boolean(land); },
    load,
    go,
    at: (s) => kit?.ride.point(s) ?? null,
    put(s, turn = 0) {
      if (!kit) return false;
      const p = kit.ride.point(s);
      show(true);
      // (setOuting puts the rider at `at` on the ride's own road; act.place would put them on the city's ground)
      act.outing({ ...outing, at: { x: p.x, y: p.y, z: p.z, heading: p.heading + turn, speed: 0 } });
      return true;
    },
    ride: () => kit?.ride ?? null,
    /** (QA) what the scene draws within r metres of the ride at s: meshes by name, with the instances that near */
    near(s, r = 12) {
      const p = kit?.ride.point(s); if (!p) return [];
      const at = new T.Vector3(p.x, p.y, p.z), m = new T.Matrix4(), v = new T.Vector3(), out = [];
      scene.traverse((o) => {
        if (!o.isMesh || !o.visible || o.name.startsWith('hawk-hill')) return;
        if (o.isInstancedMesh) { let k = 0; for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); v.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld); if (v.distanceTo(at) < r) k++; } if (k) out.push(`${o.name || o.parent?.name}#${k}`); return; }
        o.geometry.computeBoundingSphere?.(); const b = o.geometry.boundingSphere; if (!b) return;
        v.copy(b.center).applyMatrix4(o.matrixWorld); if (v.distanceTo(at) < r + b.radius * o.matrixWorld.getMaxScaleOnAxis() && b.radius < 60) out.push(`${o.name || o.parent?.name}`);
      });
      // and what a ray from the rider back toward the chase camera (behind and above) passes through
      const back = new T.Vector3(-Math.sin(p.heading), 0.35, Math.cos(p.heading)).normalize(), ray = new T.Raycaster(at.clone().add(new T.Vector3(0, 1.5, 0)), back, 0, 9);
      const hits = [];
      scene.traverse((o) => { if (!o.isMesh || o.isSkinnedMesh || !o.visible) return; try { ray.intersectObject(o, false, hits); } catch { /* (no camera for sprites) */ } });
      for (const h of hits) if (!h.object.name.startsWith('hawk-hill')) out.push(`ray:${h.object.name || h.object.parent?.name}|${h.object.parent?.name}|${h.object.parent?.parent?.name}@${h.distance.toFixed(1)}`);
      return out;
    },
    /** (QA) the first object of the scene with this name, to try a change on it in a review */
    /** (QA) the finish clock (finish.mjs), and the last finish shown: { seconds, best, newBest } */
    clock: () => kit?.clock ?? null,
    /** (QA) the camera at { x, y, z } looking `to` a point; null gives it back */
    shot: (at) => act.shot?.(at),
    finished: null,
    named(name) { return scene.getObjectByName(name) ?? null; },
    /** (QA) the scene's named objects matching a pattern: whether they and every parent are visible, and where */
    scan(pattern) {
      const re = new RegExp(pattern, 'i'), out = [], v = new T.Vector3();
      scene.traverse((o) => {
        if (!re.test(o.name)) return;
        let shown = true; for (let q = o; q; q = q.parent) if (!q.visible) shown = false;
        o.getWorldPosition(v); out.push(`${o.name}${shown ? '' : ' (hidden)'} @${v.x.toFixed(0)},${v.y.toFixed(0)},${v.z.toFixed(0)} kids ${o.children.length}`);
      });
      return out.slice(0, 80);
    },
    /** (QA) show or hide one part of the drawn ride by its name (hawk-hill-scrub, hawk-hill summit people, ...) */
    part(name, on) { const o = kit?.view.group.getObjectByName(name) ?? scene.getObjectByName(name); if (o) o.visible = on; return Boolean(o); },
  };
  globalThis.__hawkHill = hook;
  return { stop() { clearInterval(timer); if (kit) { show(false); kit.view.dispose(); } } };
}
