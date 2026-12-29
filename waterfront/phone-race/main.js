// The small phone game: one race from the Ferry Building to Marina Boulevard, and nothing else. All of it is loaded
// before the race, one thing after the other, and nothing is loaded while you drive: the memory it needs does not grow.
// The street goes on in a page of its own, to the Golden Gate Bridge (tour.mjs): the same program with other files (gate/).
//
// For tests, in the address:
//   ?drive=1          the race starts and drives by itself, there and back again (&minutes=10: until then). After that, or
//                     when somebody touches the screen, it is the game as anybody finds it; silent, or &loud=1
//   ?parts=road,city  only these parts of the street (street.js PARTS); ?parts= none
//   ?looks=0          without the pieces made from street photos (looks/); ?wear=0: only without their worn walls and ground
//   ?cars=6 &sky=0 &shadows=0 &ratio=1.5 &pictures=low   fewer or lighter things
//   ?pixels=1500000   so many pixels, and no change of it while you play (governor.mjs)
//   ?shadows=three ?walls=full ?even=0   the shadows, the walls and the light of the sky with all their work, to compare on a device
//   ?cost=1           with ?drive=1: what each part of the street costs, place by place (cost.js), and no race
//   ?cold=1           the start as after an install: the graphics chip makes all programs anew (each test needs a number of its own)
//   ?perf=1           window.__phoneRace: the game's own objects, to look into it
import * as T from 'three';
import { countWaits } from './ahead.mjs';
import { createPhoneRace, DT, HZ, RULES } from './race.mjs';
import { DATA } from './data/files.js';
import { FILES, FINE, readPhoneRace } from './data/read.mjs';
import { addReflection, createScene, createSky, loadSurfaces } from './scene.js';
import { loadStreet } from './street.js';
import { createPlayerCar, shadowPicture, shrinkPictures, PLAYER_RIG } from './cars.js';
import { createEffects } from './effects.js';
import { betweenRails, createCrash } from './crash.mjs';
import { createCrashView } from './crash-view.js';
import { createRocketView, launcherParts } from './rocket-view.js';
import { build as buildRoad } from './looks/road.js';
import { build as buildFronts } from './looks/fronts.js';
import { build as buildPalms } from './looks/palms.js';
import { build as buildTrim } from './looks/house-trim.js';
import { build as buildThings, replacedThing } from './looks/things.js';
import { build as buildParked } from './looks/parked.js';
import { build as buildTraffic } from './looks/traffic.js';
import { build as buildBarriers } from './looks/barriers.js';
import { matteStreet } from './looks/even-light.mjs';
import { build as buildFinish } from './looks/finish.js';
import { build as buildStreetcar } from './looks/streetcar.js';
import { build as buildPeople, peoplePicture } from './looks/people.js';
import PARKED from './looks/parked.json';
import { lightGround } from './looks/ground.js';
import { weatherWalks } from './looks/surfaces.js';
import { dressHomes } from './looks/homes.js';
import { loadPicture } from './looks/picture.js';
import { lightWalls } from './looks/walls.js';
import { useDayWalls } from './day-walls.js';
import { replaced } from './looks/fronts-kit.mjs';
import { createChase } from '../chase.js';
import { createBodyFilter } from '../driving-pose.mjs';
import { createRivals, rivalNear } from './rivals.js';
import { tallBoom } from './rivals-levels.mjs';
import { vehicleFamily, vehicleFamilyFar } from '../family-models.js';
import { createControls } from './controls.js';
import { createHud } from './hud.js';
import { createCredits } from './credits.js';
import { createResults } from './results.mjs';
import { createPurse, PURSE } from './purse.mjs';
import { createBoard } from './board.mjs';
import { createNext } from './next.mjs';
import { createGas } from './pedals.mjs';
import { drawn } from './drivers.mjs';
import { brakeNow, cornerAt, helpHands } from './help.mjs';
import { createBuzz } from './buzz.mjs';
import { createSizes } from './governor.mjs';
import { watchGraphics } from './graphics-lost.mjs';
import { createSound } from './sound.js';
import { createTour } from './tour.mjs';
import { createTrace } from './trace.js';
import { createVisitors } from './visitors.mjs';
import { PIECE, WAYS } from './here.mjs';
import { covers, pages } from 'virtual:tour'; // (build.mjs: the pages of all pieces and their loading pictures, or none)
import { drawEveryKind, newPrograms, onePass, steadyShadows, warmUp } from './warm.js';

const query = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const number = (key, fallback) => { const v = Number(query.get(key)); return query.has(key) && Number.isFinite(v) ? v : fallback; };
const STREET = new URL(document.querySelector('meta[name="street"]')?.content ?? './street/', document.baseURI).href; // (the website's build gives it another name: build.mjs --web)
const minutes = number('minutes', 0), shadows = query.get('shadows') !== '0'; let drives = query.get('drive') === '1'; // (drives: a test, until its minutes are over)
const PICTURE = `fogcity.phone.picture${PIECE === 'piers' ? '' : `.${PIECE}`}`; // (the sizes of the picture that this device holds at 60 frames a second)
const BUILD = new URL(import.meta.url).pathname.split('/').pop(); // (another build draws at another price: it finds the sizes anew)
const ahead = window.__ahead ?? null; // (the website asks for the files of the start itself: ahead.mjs)
const parts = query.has('parts') ? new Set(query.get('parts').split(',').filter(Boolean)) : null;

const IDLE_SECONDS = 45;

let session = null; try { session = sessionStorage; } catch { /* storage is optional */ }
const tour = createTour({ here: PIECE, pages, store: session }), came = tour.arrive(); // (came: from the other piece of the street, to race on here at once)
const until = drives && minutes ? came?.until ?? Date.now() + minutes * 60000 : 0; // (the end of a test drive, over both pages)
const hud = createHud(), trace = createTrace({ tell: createVisitors({ piece: PIECE, raced: came?.rounds }) }), sound = createSound({ quiet: drives && query.get('loud') !== '1', stored: !ahead, from: came?.radio, note: trace.note }), credits = createCredits();
let failed = false, leaving = false, gone = false; // (leaving: the other piece's picture comes over the view; gone: this page has given its graphics back)
/** It could not load, or the picture was lost: one sentence and one button. It never starts again by itself. */
function fail(error) {
  if (failed || leaving) return;
  failed = true;
  console.error(error);
  trace.step('fail', { why: String(error?.message ?? error).slice(0, 160) });
  hud.show('fail'); sound.away(true);
}
$('retry').onclick = () => location.reload();
addEventListener('error', (e) => { if (hud.screen === 'load') fail(e.error ?? e.message); });
addEventListener('unhandledrejection', (e) => { if (hud.screen === 'load') fail(e.reason); });

const file = async (name, how) => {
  const response = await fetch(DATA[`./${name}`]);
  if (!response.ok) throw new Error(`${response.status} ${name}`);
  return response[how]();
};

async function boot() {
  hud.show('load'); trace.step('open', { piece: PIECE, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, drive: drives });
  // How far the start is after each step. The last half is for the programs of the graphics chip (warm.js): they take one and a
  // half of an iPad's five seconds, and most of the first start after an install.
  const steps = { data: .04, light: .1, surfaces: .12, 'street-files': .14, 'street-pictures': .3, 'street-shapes': .4, cars: .5, ready: 1 };
  let ready = 0;
  // (On the website the rest of the street comes behind the title. The way back begins in that rest: there the loading picture waits for it too.)
  const bar = () => {
    if (!ahead) return hud.loading(ready);
    const part = ahead.part(ready), rest = ahead.later();
    hud.loading(came?.back ? .6 * part + .4 * rest : ready < 1 ? part : rest);
  };
  const step = (name, more) => { trace.step(name, more); ready = steps[name] ?? ready; bar(); };
  if (ahead) { ahead.here(bar); loadPicture(); shadowPicture(4); peoplePicture(); } // (these come as pictures, not as files: ask for them now)

  const bytes = (name) => file(name, 'arrayBuffer').then((b) => new Uint8Array(b));
  const [pack, boundary, street, raceFile, fine] = await Promise.all([bytes(FILES[0]), ...FILES.slice(1).map((name) => file(name, 'json')), DATA[`./${FINE}`] ? bytes(FINE) : null]);
  const data = readPhoneRace({ pack, fine, boundary, street, race: raceFile });
  const race = createPhoneRace(data, { seed: number('seed', 1), cars: Math.max(2, Math.min(RULES.most, number('cars', RULES.cars))), parked: query.get('looks') === '0' ? [] : PARKED.rows });
  if (came?.back) race.grid(undefined, true); // (the way back starts at the other end)
  // What stays on the device: how good the player is, the money and the best times. (A test drive remembers nothing.)
  let results, purse, board, local = null; try { local = localStorage; } catch { /* storage is optional */ }
  const rivalsDrive = () => { race.pace = results.pace; race.push = results.push; race.edge = results.edge; race.hard = results.hard; race.answer = results.answer; };
  function remember() { const store = drives ? null : local; results = createResults(store, PIECE); purse = createPurse(store); board = createBoard(store, { piece: PIECE, mine: results.times }); rivalsDrive(); }
  remember();
  step('data');
  if (!ahead) sound.prepare(); // (the website: behind the title)

  if (query.has('cold')) newPrograms(number('cold', 1));
  const view = createScene($('view'), { ratio: number('ratio', 3), pixels: number('pixels', undefined), shadows, plainShadows: query.get('shadows') === 'three' }), { renderer, scene, camera } = view;
  // As many pixels as this device can show 60 times a second; it starts with what it found the last time.
  let picture = null; try { picture = JSON.parse(localStorage.getItem(PICTURE) ?? 'null'); if (picture?.of !== BUILD) picture = null; } catch { /* storage is optional */ }
  const governor = query.has('pixels') ? null : createSizes({ most: view.most, first: view.first, saved: picture });
  if (governor) { view.pixels = governor.pixels; view.onResize = () => { governor.most = view.most; view.pixels = governor.pixels; }; }
  watchGraphics({ canvas: renderer.domElement, page: document, store: session, reopen: () => { if (leaving) return; trace.step('reopen'); location.reload(); }, fail });
  const light = query.get('sky') === '0' ? null : await createSky(view, { shadows, plain: query.get('sky') !== 'full' });
  if (!light) { scene.background = new T.Color('#8fb4cf'); scene.add(new T.HemisphereLight('#dbe8f2', '#6d675c', 2.4)); }
  await addReflection(view, { even: query.get('even') !== '0' });
  step('light');
  const wear = query.get('looks') !== '0' && query.get('wear') !== '0';
  const shared = await loadSurfaces({ pictures: query.get('pictures') === 'low' ? 'low' : 'high', scans: !wear, lightWalls: wear && !query.get('walls') });
  if (wear) await lightGround(shared);
  // (?walls=day: the city's own wall program, by day; ?walls=full: all of it)
  if (wear && !query.get('walls')) lightWalls(shared);
  else { if (wear) dressHomes(shared); if (query.get('walls') !== 'full') useDayWalls(shared); }
  step('surfaces');
  const opening = loadStreet({ renderer, shared, base: STREET, parts, shadows, step, without: query.get('looks') === '0' ? null : (...at) => replaced(...at) || replacedThing(...at) });
  if (!ahead) sound.wake(); // (up to a third of a second, while the files are on their way; the website may do it only with a tap)
  const streetView = await opening;
  if (wear) await weatherWalks(streetView.group);
  scene.add(streetView.group);
  // The pieces made from street photos. The race street's own road is one of them: the packed street leaves it out.
  const looks = query.get('looks') === '0' ? [] : await Promise.all([buildRoad, buildFronts, buildTrim, buildPalms, buildThings, buildParked, buildTraffic, buildBarriers, buildFinish, buildStreetcar, buildPeople].map((build) => build({ scene, renderer, camera, data, ground: race.ground, places: race.barriers, shadows })));
  if (query.get('even') !== '0') matteStreet(scene);
  const LIFT = .205, player = await createPlayerCar(view, { lift: LIFT, more: launcherParts }), effects = createEffects(scene, player.body, race.ground), road = (x, z) => race.ground(x, z) + LIFT;
  const looksOf = new Map(), asDrawn = (entry) => { if (!looksOf.has(entry)) looksOf.set(entry, drawn(entry)); return looksOf.get(entry); }, driven = race.entries.map(asDrawn); // (other drivers come with every race, in the same two cars)
  // (nothing loads during a race: every shape of every rival's car is here before it, on the website the full ones behind the title)
  await shrinkPictures(await Promise.all([...new Set(driven.map((entry) => entry.model))].flatMap((id) => [...(ahead ? [] : [rivalNear(id)]), vehicleFamily(id), vehicleFamilyFar(id)])));
  const rivals = await createRivals({ scene, renderer, entries: driven, shadows, later: !!ahead });
  // What a hit does to the cars. (The parts that fly off have the color of their car.)
  const paints = new Map(), paintOf = (key) => { const paint = key === 'player' ? null : asDrawn(race.entries.find((it) => `race:${it.id}` === key) ?? race.entries[0]).paint; if (!paints.has(paint)) paints.set(paint, paint ? new T.Color(paint) : player.paint); return paints.get(paint); };
  const crash = createCrash({ ground: road, side: betweenRails(race) }), flying = createCrashView(scene, { coat: player.coat, paintOf, ground: road }), ear = { x: 0, z: 0, fx: 0, fz: -1 };
  const rockets = createRocketView({ scene, coat: player.coat, body: player.body, ground: road, smoke: effects.trail });
  const sum = (key) => looks.reduce((all, it) => all + (it.info()[key] ?? 0), 0);
  step('cars', { ...streetView.info(), looks: { MB: Math.round(sum('MB') + sum('bytes') / 1e6), draws: sum('draws'), people: sum('people') } });

  const follow = createChase(camera, data.world);
  Object.assign(follow.rig, PLAYER_RIG, { fast: false }); // (the boom below is this game's own)
  const sprung = createBodyFilter();
  const fx = follow.race = { on: 0, drift: 0, swing: 0, kick: 0, fov: 0, shake: 0, slide: 0, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, seconds: 0 };
  const gas = createGas(local), next = createNext(), controls = createControls({ steer: $('steer'), hands: $('hands'), gas, corner: (top) => cornerAt(race.course.route, race.progress.s, race.car, top) }), brakes = document.querySelector('#hands .brake'); let buzz = createBuzz({ on: !drives });
  const setGas = (auto) => { gas.auto = auto; showGas(); }, showGas = () => { document.body.dataset.gas = gas.auto ? 'auto' : 'own'; $('auto').setAttribute('aria-checked', String(gas.auto)); };
  showGas();

  const began = performance.now(), IDLE = Object.freeze({ throttle: 0, brake: 1, steer: 0, drift: false, boost: false });
  let waiting = 0, held = false, reset = true, input = IDLE, clock = 0, over = 0, idle = 0, padA = false, padMenu = false, rounds = came?.rounds ?? 0;
  // The website shows the title when the start of the street is there, and the rest comes behind it (`more` in street.js and
  // rivals.js). The race waits on the grid until all of it is here: the count begins when that is expected at its end.
  const fresh = [], late = [streetView, rivals].filter((it) => it.more);
  // What boot() itself learns after a wait stands in this object, never in a `let` of its own. Safari's engine drops the program
  // of an async function that has waited for some seconds, and what the next one sets no longer reaches a function that was
  // optimized before: the count stood at "1" for ever in three of ten slow starts, with everything loaded and no error.
  // (late-values.spec-node.mjs finds such a variable.)
  const run = { last: began, whole: !late.length, warm: false, done: false }; // (warm: at the start everything takes its place first, and nothing is drawn)
  const early = () => !run.whole && countWaits(race, ahead?.seconds());
  function go() {
    if (leaving || hud.screen === 'load') return;
    if (race.phase === 'grid') race.start();
    else if (race.phase === 'done' && (next.open || drives)) { const to = tour.after(race.back); if (to.page) return void leave(to).catch(() => location.replace(to.page)); race.again(to.back); } else return;
    begin();
  }
  /**
   * The next race is on the other piece of the street, in a page of its own. Its loading picture comes over the view; then this page
   * gives back what it holds, because a phone has no room for two streets, and the other one opens behind the same picture.
   */
  async function leave(to) {
    leaving = true; if (!drives) query.delete('drive'); // (somebody took a test drive over: the game is theirs)
    const cover = $('cover'), [wide, tall] = covers[to.piece], from = performance.now(), rest = String(query), page = new URL(to.page + (rest && `?${rest}`), document.baseURI);
    if (!(await fetch(page).then((it) => it.ok, () => false))) { leaving = false; race.again(!race.back); return begin(); } // (a visitor without a connection: the next race is here once more)
    cover.previousElementSibling.srcset = tall; cover.src = wide;
    await cover.decode().catch(() => {});
    hud.show('load');
    tour.leave(to, { radio: sound.info().at, rounds, until });
    await new Promise((covered) => setTimeout(covered, 520)); // (style.css: the picture comes in half a second, over the live view)
    trace.step('leave', { ...numbers(), took: Math.round(performance.now() - from) });
    gone = true; sound.close(); renderer.dispose(); renderer.forceContextLoss();
    location.replace(page);
  }
  /** What stands on the street is right for the way that is driven now. */
  const turn = () => { for (const it of looks) it.turn?.(race.back); };
  // What a race was like, for the line in the record: how a real thumb drives tells how hard the rivals should be.
  const blank = () => ({ level: results.level, hits: 0, cars: 0, knocks: 0, rolls: 0, boosts: 0, rockets: 0, blasts: 0, brakes: 0, slides: 0, helped: 0, touch: 0 });
  let tale = blank(), rolls = false;
  function begin() {
    const from = performance.now();
    tale = blank(); turn(); governor?.rest(); rounds++; reset = true; over = idle = 0; controls.clear(); effects.clear(); crash.clear(); rockets.clear(); sound.clear(); board.begin(); sound.start(); hud.begin(); hud.show('race');
    trace.step('race', { round: rounds, back: race.back, gas: gas.auto ? 'auto' : 'own', money: purse.money, took: Math.round(performance.now() - from) });
  }
  /** The player is in: the money moves, and the next race is on its way. */
  let times = 0;
  function ended() {
    const { place, seconds, back } = race, won = purse.settle(place), { level } = tale;
    results.finish(place, seconds, race.size, back); rivalsDrive(); hud.finish(place, seconds, { won, money: purse.money });
    next.begin({ alone: !tale.touch && controls.hand === 'touch' }); times = over = 0; card(); hud.show('finish');
    trace.step('finish', { round: rounds, back, place, seconds: +seconds.toFixed(1), ...Object.fromEntries(Object.entries(tale).map(([key, n]) => [key, Math.round(n)])), level, next: results.level, won, money: purse.money });
  }
  /** The best times on the result: those of the rivals who come in after the player too. */
  function card() {
    if (race.times.length > times) { times = race.times.length; board.add(race.back, race.times.map(({ id, seconds }) => [id, seconds])); hud.times(board.rows(race.back)); }
    hud.next(next.part);
  }
  const title = () => { hud.purse(purse.money, purse.entry); hud.show('title'); };
  // With the automatic gas the car brakes for the corners by itself too (help.mjs). Who brakes with a key or a controller's trigger does it alone from then on.
  let alone = false;
  const hands = (wants) => {
    if (!gas.auto) return wants;
    const touch = controls.hand === 'touch';
    if (!touch && wants.brake > .3) alone = true;
    return race.phase !== 'race' || (alone && !touch) ? wants : helpHands(wants, race.course.route, race.car, race.progress.s);
  };
  function tick() {
    if (early()) return;
    const c = race.car, own = race.phase === 'race' || race.phase === 'count';
    input = drives ? { ...race.autopilot(), rocket: race.rocket.loaded && Boolean(race.rocket.aim) } : own ? hands(controls.read(c.speed, DT)) : IDLE;
    race.step(input);
    if (race.phase === 'race') { if (input.helped) tale.helped += DT; else if (input.brake > .1) tale.brakes += DT; if (race.drifting) tale.slides += DT; if (!drives && controls.hand === 'touch' && Math.abs(input.steer) > .02) tale.touch += DT; }
    // (nobody is there: the car stands, and after a while the game waits too, so that the screen can go off)
    idle = drives || controls.busy || race.phase !== 'race' || Math.abs(c.speed) > 3 ? 0 : idle + DT; if (idle > IDLE_SECONDS) return hold(true);
    sound.step(race.car, race.phase === 'race' ? input : IDLE, race, DT);
    const heard = crash.step(race, ear, DT); sound.hits(heard);
    for (const e of heard.events) if (e.key === 'road') { fx.shake = 1; buzz(.9); } // (the car bangs on the road)
    rockets.tell(race);
    if (rolls !== Boolean(race.springs.tumble)) { rolls = !rolls; if (rolls) tale.rolls++; }
    for (const e of race.events) {
      if (e.type === 'back') reset = true;
      if (e.type === 'hit') { fx.shake = Math.min(1, e.speed / 14); buzz(.2 + e.speed / 16); tale[e.car ? 'cars' : 'hits']++; }
      if (e.type === 'knock') { fx.shake = Math.max(fx.shake, .75); buzz(.8); tale.knocks++; } // (a rival went for the car)
      if (e.type === 'launch') { fx.shake = Math.max(fx.shake, .3); buzz(.6); sound.rocket('launch', 1); tale.rockets++; }
      if (e.type === 'blast') { const near = 1 / (1 + Math.hypot(e.x - c.x, e.z - c.z) / 45); fx.shake = Math.max(fx.shake, 1.1 * near); buzz(near); sound.rocket('boom', near); tale.blasts++; } // (one feels it from afar)
      if (e.type === 'boost') { buzz(.35); tale.boosts++; } if (e.type === 'go') { buzz(.5); purse.enter(); }
      if (e.type === 'finish') ended();
    }
    if (race.phase === 'done') { over += DT; const now = next.step(DT); card(); if (drives ? over > 4 && !run.done : now) go(); }
  }
  const viewer = { x: 0, z: 0, dx: 0, dz: 0 }, forward = new T.Vector3(), look = { yaw: 0, pitch: 0 }, ASIDE = .17, TALL = .7; // (a phone held upright, up to 7 : 10, has the name above the car: style.css)
  let front = 1; // 1: the first picture; 0: the race
  /**
   * The length of the camera's boom, for chase.js. The car stays large on a small screen: 6.1 m from the camera when it
   * stands and 7.4 m at 120 mph. (The camera trails by a twelfth of a second of travel, so the boom gets shorter.)
   */
  const boom = (speed) => { const v = Math.abs(speed), t = Math.min(1, v / 54); return (6.1 + 1.3 * t - v / 12) / (5.3 + 2.45 * t); };
  const field = (alpha) => race.rivals.map((it) => { const at = race.rivalPose(it, alpha); return { key: it.key, entry: asDrawn(it.entry), pose: at.pose, susp: at.springs, dents: crash.dents(it.key) }; });
  /** Draw the player's car at `pose`, at metre `s` of the street. */
  function show(pose, springs, s, dt, alpha, title) {
    if (reset) sprung.reset(); springs = sprung.apply(pose, springs, dt); // (the body does not shake on every seam of the road)
    player.place(pose, springs, dt, race.phase === 'grid' || input.brake > .1); player.dents(crash.dents('player'));
    // The camera: behind the car's left side on the first picture, with the Ferry Building ahead and the car to the right of
    // the name; then it swings behind the car.
    const ease = 1 - Math.exp(-dt * 3), boost = race.boost.firing ? 1 : 0, first = title ? 1 : 0;
    front = reset ? first : front + (first - front) * ease; if (front < .003) front = 0;
    fx.on = 1 - front; fx.kick += (boost - fx.kick) * (1 - Math.exp(-dt * (boost ? 6 : 2.5)));
    fx.fov = -5 * Math.min(1, Math.abs(pose.speed) / 54);
    fx.drift += ((race.drifting ? 1 : 0) - fx.drift) * ease; fx.shake *= Math.exp(-dt * 6); fx.seconds = clock;
    look.yaw = front * (.74 + Math.sin(clock * .16) * .05); look.pitch = front * -.05;
    follow.rig.boom = PLAYER_RIG.boom * front + boom(pose.speed) * (1 - front);
    const how = [springs.offset ?? 0, front ? look : undefined];
    follow(pose, dt, reset, ...how); if (reset) follow(pose, 2, false, ...how); // (at its place at once, not on the way there)
    reset = false;
    if (front) { const { clientWidth: w, clientHeight: h } = renderer.domElement; camera.setViewOffset(w, h, -(w / h > TALL ? ASIDE : 0) * front * w, 0, w, h); } else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateMatrixWorld();
    camera.getWorldDirection(forward);
    Object.assign(viewer, { x: camera.position.x, z: camera.position.z, dx: forward.x, dz: forward.z, more: tallBoom(camera.aspect) * follow.rig.boom }); Object.assign(ear, { x: viewer.x, z: viewer.z, fx: viewer.dx, fz: viewer.dz });
    // (on the first picture no rival stands right before the camera)
    rivals.frame(front ? field(alpha).filter((it) => Math.hypot(it.pose.x - viewer.x, it.pose.z - viewer.z) > 6.5) : field(alpha), viewer, dt);
    light?.sky.update(dt, camera, clock);
    streetView.setPlace(s); streetView.update(camera, clock, light?.aimShadow(pose)); for (const it of looks) it.update(dt, camera);
    const fresh = crash.take(); if (fresh.dust.length) effects.dust(fresh.dust);
    effects.update(pose, { drifting: race.drifting, boosting: race.boost.firing && !race.springs.tumble, dt, camera }); flying(dt, crash, fresh); rockets.frame(race, alpha, dt);
    renderer.info.reset();
    if (run.warm) renderer.render(scene, camera);
  }
  function draw(alpha, dt) {
    clock += dt;
    const { pose, springs } = race.pose(alpha), title = race.phase === 'grid', racing = race.phase === 'race';
    show(pose, springs, race.metre, dt, alpha, title);
    brakes.classList.toggle('now', racing && (gas.auto ? Boolean(input.helped) : brakeNow(race.course.route, race.progress.s, race.car.speed)));
    controls.launcher(racing && race.rocket.loaded, racing && Boolean(race.rocket.aim));
    $('hands').classList.toggle('calls', !gas.auto && !title && race.car.speed < 3 && !controls.held.size); // (nothing moves without Gas)
    if (!title) { const waits = early() && race.count === RULES.count; hud.race(race, pose.speed, racing ? (race.place === 1 ? PURSE.prize : -purse.atStake) : null); hud.count(waits ? 0 : race.count); document.body.classList.toggle('waits', waits); }
    sound.frame(race.phase === 'race' || race.phase === 'done');
  }
  /** For tests: the picture from the car, standing at metre `s` of the street, as on the way that the race is set to. */
  function lookAt(s, side = 0) {
    const { route } = race.course, own = race.back ? route.length - s : s, p = route.at(own, route.lane(own) + side), pose = { ...race.car, x: p.x, z: p.z, y: race.ground(p.x, p.z), heading: p.heading, speed: 0, lateral: 0, pitch: 0, roll: 0, steer: 0 };
    reset = true;
    show(pose, race.springs, s, .2, 1, false); show(pose, race.springs, s, DT, 1, false);
    const { render, memory } = renderer.info;
    return { x: Math.round(p.x), z: Math.round(p.z), draws: render.calls, triangles: render.triangles, textures: memory.textures };
  }
  const numbers = () => {
    const { render, memory, programs } = renderer.info;
    return { phase: race.phase, round: rounds, s: Math.round(race.metre), mph: Math.round(race.car.speed * 2.237), place: race.place, draws: render.calls, triangles: render.triangles, textures: memory.textures, geometries: memory.geometries, programs: programs?.length ?? 0, kpx: Math.round(view.pixels / 1000), sound: sound.state, radio: Math.round(sound.info().at), held, ...(sound.info().stood ? { stood: sound.info().stood } : {}) }; // (radio: the second of the songs that plays; stood: the player of the songs had to be woken, radio-watch.mjs)
  };
  function frame(now) {
    if (failed || gone) return;
    requestAnimationFrame(frame);
    const ms = now - run.last, woke = performance.now(); run.last = now;
    if (!held && !run.done) {
      waiting = Math.min(waiting + ms / 1000, 5 * DT);
      while (waiting >= DT) { tick(); waiting -= DT; }
      if (fresh.length) { const [meshes, drawn] = fresh.shift(); drawEveryKind(renderer, scene, camera, meshes); drawn(); } // (the picture below covers it)
      draw(waiting / DT, Math.min(.1, ms / 1000));
    }
    // (a controller's main button presses the button on the screen, its menu button is the pause)
    const a = controls.padA, menu = controls.padMenu;
    if (menu && !padMenu && hud.screen === 'race') hold(!held);
    else if ((a && !padA) || (menu && !padMenu)) { if (held) hold(false); else if (credits.shown) credits.open(false); else if (!$('board').hidden) sheet(false); else go(); }
    padA = a; padMenu = menu;
    if (document.body.dataset.hand !== controls.hand) document.body.dataset.hand = controls.hand;
    if (!held && !run.done && race.phase !== 'grid' && governor?.frame(ms, race.phase === 'count' ? 0 : Math.max(1, race.progress.best - race.course.start))) { view.pixels = governor.pixels; try { localStorage.setItem(PICTURE, JSON.stringify({ ...governor.saved, of: BUILD })); } catch { /* storage is optional */ } }
    trace.frame(ms, numbers, performance.now() - woke);
    if (drives && minutes && Date.now() > until && !leaving) freeHands();
  }
  /** Back to the first picture. */
  function home() { race.grid(); turn(); reset = true; effects.clear(); crash.clear(); rockets.clear(); sound.clear(); title(); }
  /** A test drive is over, by its clock or because somebody `touched` the screen. (Its last picture stood still on a tablet for a quarter of an hour, and Race did nothing.) */
  function freeHands(touched = false) {
    trace.step('done', { ...numbers(), touched });
    drives = false; sound.fresh(); buzz = createBuzz(); remember(); home();
  }
  // A pause, or the app goes away: everything waits, and goes on with a tap.
  function hold(on) {
    if (held === on) return;
    held = on; idle = 0; if (on) hud.leaving(purse.atStake); $('hold').hidden = !on; document.body.classList.toggle('held', on); sound.away(on); controls.clear(); waiting = 0; governor?.rest();
    trace.step(on ? 'away' : 'back');
  }
  // (another size empties the picture, and in a pause nobody else draws it again)
  const resized = view.onResize;
  view.onResize = () => { resized?.(); if (held && !document.hidden) draw(1, DT); };
  // (nothing goes on by itself for somebody who comes back, but the title and the result are there again at once)
  document.addEventListener('visibilitychange', () => { if (document.hidden) hold(true); else if (drives || hud.screen === 'title' || hud.screen === 'finish') { next.stay(); hold(false); } });
  $('pause').onclick = () => hold(true);
  $('go-on').onclick = () => { sound.start(); hold(false); };
  // (who gives a race up after Go loses the entry)
  $('restart').onclick = () => { purse.leave(); race.again(race.back); begin(); hold(false); };
  $('leave').onclick = () => { purse.leave(); home(); hold(false); };
  $('auto').onclick = () => setGas(!gas.auto);
  $('go').onclick = go; $('again').onclick = go; $('end-leave').onclick = () => { if (next.open) home(); };
  $('end').onclick = (e) => { if (e.target.closest('button')) return; next.stay(); hud.next(0); };
  const sheet = (on) => { if (on) hud.board(WAYS.map((words, i) => ({ words, rows: board.rows(i === 1) }))); $('board').hidden = !on; };
  $('board-open').onclick = () => sheet(true); $('board-close').onclick = () => sheet(false);
  $('sound').onclick = () => { sound.start(); sound.on = !sound.on; $('sound').setAttribute('aria-pressed', String(sound.on)); };
  $('sound').setAttribute('aria-pressed', String(sound.on));
  document.addEventListener('keydown', (e) => {
    if (e.repeat || credits.shown || !$('board').hidden) return;
    if (e.key === 'Escape' && hud.screen === 'race') hold(!held);
    else if ((e.key === 'Enter' || e.key === ' ') && (held || hud.screen !== 'race')) { e.preventDefault(); if (held) hold(false); else go(); }
  });

  // (the iPhone and iPad app asks this now and then, and keeps the screen on while a race runs: PageBridge.activity)
  window.__waterfrontStatus = () => ({ mode: !held && !run.done && (drives || hud.screen === 'race') ? 'tour' : '' });

  // Every shader and picture is made ready behind the loading picture: the first metres of the race do not stop for them.
  if (came) turn(); // (what stands on the street is right for the way that is driven now)
  tick(); draw(1, DT); reset = true;
  rivals.frame(field(1), { x: camera.position.x + 80, z: camera.position.z }); // (their far shapes too)
  steadyShadows(scene); onePass(scene);
  const { slow, ...warmed } = await warmUp({ renderer, scene, camera, moved: (part) => { ready = steps.cars + (steps.ready - .01 - steps.cars) * part; bar(); } });
  run.warm = true;
  for (let i = 0; i < 3; i++) { await new Promise(requestAnimationFrame); draw(1, DT); }
  if (query.get('perf') === '1') window.__phoneRace = { follow, looks, race, controls, setGas, purse: () => purse, board: () => board, next, renderer, scene, camera, street: streetView, light, trace, hud, sound, player, effects, crash, rockets, rivals, view, T, draw, tick, go, hold, lookAt, boom: (speed) => { follow.rig.boom = boom(speed); }, HZ };
  trace.step('warm', { slow }); step('ready', { ...numbers(), ...warmed, woke: sound.info().woke });
  if (failed) return;
  if (query.get('cost') === '1') { // (a test of the picture alone: cost.js)
    const { measureCost } = await import('./cost.js');
    await measureCost({ renderer, scene, camera, lookAt, trace, view, pictures: number('pictures', 10), places: query.get('places')?.split(',').map(Number) });
    run.done = true; trace.step('done', numbers()); return;
  }
  if (run.whole || !race.back) title();
  if (run.whole) hud.loading(0); // (nobody sees the bar now: at the next change of piece it begins empty)
  run.last = performance.now();
  requestAnimationFrame(frame); sound.prepare();
  if (came && !drives && !ahead && !document.hidden) go(); // (it goes on at once. On the website a tap wakes the sound: there the title waits for it)
  if (drives) { setTimeout(() => { if (drives) go(); }, 1500); addEventListener('pointerdown', () => { if (drives) freeHands(true); }, { capture: true, once: true }); }
  if (run.whole) return;
  await Promise.all(late.map((it) => it.more((meshes) => { steadyShadows(scene); onePass(scene); return new Promise((drawn) => { fresh.push([new Set(meshes), drawn]); }); })));
  run.whole = true; if (hud.screen === 'load') title();
  hud.loading(0); trace.step('whole', streetView.info());
}
boot().catch(fail);
