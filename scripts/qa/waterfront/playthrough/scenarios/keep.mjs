// The keep list (GitHub issue 529): what the owner likes and what must stay as good as it is. These robots measure the lines that
// have a number and take the pictures of the lines that have none, always at the same places. ../keep.mjs has the list itself: which
// step belongs to which line, and what may change between two copies of the game.
import { StepFailed } from '../session.mjs';
import { FEET, MPH, ROAD, hold, lineOf, place } from './car-numbers.mjs';
import { GUNS } from '../../../../../waterfront/robot-uprising/guns.mjs';
import { jumped, start, watch } from './car-turns.mjs';
import { fight, gunLook, keyHands, wait } from './guns.mjs';
import { getOut, open } from './on-foot.mjs';
import { pickCourse } from './races.mjs';
import { densify, loadRoads, planRoute, streetGraph } from './street-plan.mjs';

const round = (v, n = 1) => +v.toFixed(n);
const STRAIGHT = new URL('../straight.page.js', import.meta.url), FOOT = new URL('../on-foot.page.js', import.meta.url), PAD = new URL('../pad.page.js', import.meta.url);

// ------------------------------------------------------------------ pictures from fixed cameras
/**
 * The cameras: the line of the keep list, the weather, and [eye x, y, z, target x, y, z, field of view]. With `up` the eye stands
 * that many metres over the ground instead.
 */
export const LOOKS = Object.freeze([
  { line: 5, id: 'fog-embarcadero', weather: 'fog', pose: [-112.5, 6, -104.1, -128.3, 4.5, -126, 56] },
  { line: 5, id: 'fog-aquatic-park', weather: 'fog', pose: [-2590, 7.5, -1276, -2685, 8, -1236, 60] },
  { line: 5, id: 'fog-golden-gate', weather: 'fog', pose: [-6790, 8, -1500, -7533, 113, -2169, 46] },
  { line: 7, id: 'grass-bridge', weather: 'clear', pose: [-6192, 6.2, -943, -7390, 70, -1687, 30] },
  { line: 7, id: 'grass-road', weather: 'clear', pose: [-5900, 5.2, -872, -6060, 3, -960, 55] },
  { line: 7, id: 'grass-car', weather: 'clear', up: 2.6, pose: [-6060, 0, -836, -6190, 3, -960, 55] },
  { line: 16, id: 'smile', weather: 'clear', pose: [-6306.2, 78.6, 2557.2, -6306.9, 74.5, 2546.2, 40] },
  { line: 16, id: 'cliff-house', weather: 'clear', up: 2.6, pose: [-10362, 0, 2480, -10597, 30, 1887, 30] },
  { line: 16, id: 'city-hall', weather: 'night', pose: [-2105, 21.5, 1795, -2248, 40, 1801, 55] },
]);
/** The cars that are looked at from ten feet: the parked one of each kind that is the nearest to the start. */
const CLOSE = Object.freeze(['sedan', 'utility-suv', 'riptide-spider']);
/** An evening of December, when City Hall is red and green. */
const DECEMBER = Date.parse('2026-12-20T04:00:00Z');

/** The camera at `pose` in `weather`, once the city there has come in: what the game draws now. */
async function look(s, pose, weather, { up = null, wall = 90 } = {}) {
  await s.eval(([pose, weather, up]) => {
    const w = window.__waterfront, pick = document.getElementById('weather');
    if (up !== null) pose[1] = w.surfaceProbe([[pose[0], pose[2]]])[0][0] + up;
    w.reviewPose(pose);
    if (pick && w.info().weather !== weather) { pick.value = weather; pick.dispatchEvent(new Event('change', { bubbles: true })); }
  }, [pose, weather, up]);
  const end = Date.now() + wall * 1000;
  let last = null, same = 0, i = null;
  // (the start menu has no game time: pictures are counted)
  while (Date.now() < end && same < 3) {
    await s.eval(() => window.__pt.frames(5));
    i = await s.eval(() => { const i = window.__waterfront.info(); return { settled: Boolean(i.cityLoad?.settled), busy: window.__airPerf?.info?.().busy ?? null, triangles: i.triangles, draws: i.draws, weather: i.weather, camera: i.camera }; });
    const key = i.settled && !i.busy ? `${Math.round(i.triangles / 2e4)}:${Math.round(i.draws / 20)}` : null;
    same = key && key === last ? same + 1 : 0; last = key;
  }
  if (i.weather !== weather) throw new StepFailed(`The weather is "${i.weather}", not "${weather}"`, i);
  return { triangles: i.triangles, draws: i.draws, settled: same >= 3 };
}

const looks = {
  id: 'keep-looks',
  title: 'The keep list in pictures: fog, the grass of Crissy Field, the smile sculpture, the Cliff House, City Hall in December, and three cars from ten feet',
  task: 'keep 16', minutes: 25,
  async run(s) {
    const first = LOOKS[0];
    const ready = await s.step('Open the game with a camera of its own', async () => {
      // (the look of a computer: the robots' other plays draw at Low)
      const v = await s.boot({ view: 'ferry', quality: 'high', buildingId: 'survey', weather: first.weather, reviewCamera: first.pose.join(',') }, { clockAt: DECEMBER });
      await s.eval(() => { const e = document.createElement('style'); e.textContent = 'body > :not(#world) { visibility: hidden !important }'; document.head.append(e); });
      return { mode: v.mode };
    });
    if (!ready.ok) return;
    // (PT_LOOKS=smile,cliff-house takes only these)
    const only = process.env.PT_LOOKS?.split(',');
    for (const { line, id, weather, pose, up } of LOOKS.filter((l) => !only || only.includes(l.id))) {
      await s.step(`Picture ${id}`, async () => {
        const seen = await look(s, pose, weather, { up });
        const picture = await s.picture(id);
        if (id !== 'city-hall') return { picture, ...seen };
        const { found, scheme } = await s.eval(() => window.__cityHall?.() ?? {});
        if (!found || scheme !== 'holiday') throw new StepFailed(`City Hall's lights on a December evening: "${scheme}"`, { found, scheme, picture });
        return { picture, ...seen, scheme };
      }, { task: `keep ${line}` });
    }
    if (only && !only.includes('cars')) return;
    await s.step('Pictures of three cars from ten feet', async () => {
      const cars = await s.eval((kinds) => {
        const w = window.__waterfront, c = w.info().car, all = w.vehiclesNear(c.x, c.z, 1500);
        const list = [...all.parked, ...all.strays].sort((a, b) => a.d - b.d);
        return kinds.map((model) => list.find((v) => v.model === model) ?? null);
      }, CLOSE);
      const out = [];
      for (const [k, v] of cars.entries()) {
        if (!v) throw new StepFailed(`No ${CLOSE[k]} is parked near the start`, { cars });
        // (its front left corner, ten feet from the paint)
        const side = -(v.halfWidth + 1.9), front = 4.2, sin = Math.sin(v.heading), cos = Math.cos(v.heading);
        const eye = [v.x + side * cos + front * sin, v.y + 1.55, v.z + side * sin - front * cos];
        await look(s, [...eye, v.x, v.y + .7, v.z, 50], 'clear');
        out.push({ model: v.model, picture: await s.picture(`car-${v.model}`) });
      }
      return { cars: out };
    }, { task: 'keep 13' });
  },
};

// ------------------------------------------------------------------ cars: take one, push one aside, scratches
/** The kinds of car that a player can take: the seven of the street, the two sports cars, and one that stands in the traffic. */
const KINDS = 10;
/** Half the width of the player's own car (m). */
const HALF = .96;
const nearCars = (s) => s.eval((r) => {
  const w = window.__waterfront, i = w.info(), p = i.onFoot ?? i.car, all = w.vehiclesNear(p.x, p.z, r);
  return [...all.parked.map((v) => ({ ...v, stands: 'parked' })), ...all.kerb.map((v) => ({ ...v, stands: 'curb' })), ...all.traffic.filter((v) => Math.abs(v.speed) < .2).map((v) => ({ ...v, stands: 'traffic' }))];
}, 900);

/** The walker beside the driver's door of a car, and one press of B: { model, stands, seconds }. */
async function take(s, v) {
  await s.goal({ kind: 'idle' });
  await s.quiet('moved', 5);
  const at = { x: v.x - Math.cos(v.heading) * (v.halfWidth + .75) + Math.sin(v.heading) * .35, z: v.z - Math.sin(v.heading) * (v.halfWidth + .75) - Math.cos(v.heading) * .35 };
  if (!await s.eval(({ x, z, heading }) => window.__waterfront.placeWalker(x, z, heading, true), { ...at, heading: v.heading + Math.PI / 2 })) throw new StepFailed('The game did not put the player beside the car', v);
  await s.pass(.6);
  const before = (await s.view()).extra.foot;
  if (!before.target || before.target.kind === 'taxi') return { model: v.model, stands: v.stands, ok: false, why: 'no car is offered', prompt: before.prompt };
  const t0 = s.last.t;
  await s.tap(1, 8);
  try {
    const now = await s.until('the player at the wheel', (v) => !v.onFoot && !v.extra.foot.door.active && !v.extra.foot.door.walkingToDoor && !v.extra.foot.takeover?.active, { sim: 25 });
    return { model: v.model, stands: v.stands, ok: Boolean(now.extra.foot.riding), seconds: round(now.t - t0), vehicle: now.vehicle };
  } catch (error) {
    if (!(error instanceof StepFailed)) throw error;
    return { model: v.model, stands: v.stands, ok: false, why: 'one press did not do it', prompt: before.prompt };
  }
}

/** The cars at the road's curbs from `from` to `to` metres, [along, across, id, model, half width], from the south. (The game looks 30 m far for them.) */
export const atCurb = (s, from, to) => s.eval(({ x, z, heading, from, to }) => {
  const sin = Math.sin(heading), cos = Math.cos(heading), all = new Map();
  for (let a = from; a <= to; a += 40) {
    const { kerb, parked } = window.__waterfront.vehiclesNear(x + a * sin, z - a * cos, 30);
    for (const v of [...kerb, ...parked]) all.set(v.id, [(v.x - x) * sin - (v.z - z) * cos, (v.x - x) * cos + (v.z - z) * sin, v.id, v.model, v.halfWidth]);
  }
  return [...all.values()].filter(([, across]) => Math.abs(across) < 9).sort((p, q) => p[0] - q[0]);
}, { ...lineOf(ROAD), from, to });
/** Where the car `id` stands now, up to 160 metres north of `along` on the test road (a hard hit throws it far); null when it is not there. */
const carAt = (s, id, along) => s.eval(({ id, points }) => {
  for (const { x, z } of points) {
    const all = window.__waterfront.vehiclesNear(x, z, 30), v = [...all.kerb, ...all.parked].find((v) => v.id === id);
    if (v) return { x: v.x, z: v.z };
  }
  return null;
}, { id, points: [0, 1, 2, 3, 4, 5, 6].map((k) => lineOf(ROAD, along + k * 25)) });

/** The run-up to a car at the curb (m), and the free curb that it needs before it and behind it: else the player hits another one first, or pushes a whole row. */
const RUN_UP = 20, BEFORE = 26, BEHIND = 18;
/** The cars at the curb of the test road that have this room round them, from the south. */
export async function aloneAtCurb(s) {
  const all = new Map();
  for (const from of [1450, 1750]) {
    await place(s, from);
    // (a street's cars come in while the player is near: the same number three times, with nothing left to load, is all of them)
    for (let n = 0, last = -1, same = 0; n < 60 && same < 2; n++) {
      await s.pass(1.5);
      const now = await atCurb(s, from - 60, from + 300), settled = await s.eval(() => Boolean(window.__waterfront.info().cityLoad?.settled));
      same = settled && now.length && now.length === last ? same + 1 : 0; last = now.length;
      for (const car of now) all.set(car[2], car);
    }
  }
  const list = [...all.values()].sort((p, q) => p[0] - q[0]);
  return list.filter(([a, b]) => a > 1420 && a < 2020 && !list.some(([p, q]) => b * q > 0 && Math.abs(p - a) > 1 && p > a - BEFORE && p < a + BEHIND));
}
/**
 * Into a car at the curb at `mph`, `overlap` metres of the player's width on it, and on, as a player does: round what is in the way, on the
 * gas. How far that car went, and how the player's car drives on.
 */
export async function knock(s, [along, across, id, model, half], { mph = 30, overlap = .5 } = {}) {
  const v = mph / MPH, side = -Math.sign(across), lane = across + side * (half + HALF - overlap), a = lineOf(ROAD).heading;
  await place(s, along - RUN_UP, v, lane);
  // (the hit comes after about 95 steps; then three metres to the middle of the road)
  await hold(s, [{ steps: 115, keep: v }, { steps: 80, keep: v, steer: .3 * side }, { keep: v, steer: .09 * side }]);
  const was = await carAt(s, id, along), notes = await watch(s, (q) => q.length > 60 * 9, 12), now = await carAt(s, id, along);
  await s.eval(() => window.__pt.straight.end());
  const slow = Math.min(...notes.map((q) => q[1])) * MPH, end = notes.at(-1), dx = was && now ? now.x - was.x : NaN, dz = was && now ? now.z - was.z : NaN;
  return { model, movedFeet: round(Math.hypot(dx, dz) * FEET), asideFeet: round(-side * (dx * Math.cos(a) + dz * Math.sin(a)) * FEET), slowest: round(slow), mph: round(end[1] * MPH), beyondFeet: round((end[2] - along) * FEET, 0), jumped: jumped(notes) };
}
/** The middle one of three. (One of them may stand against a person: a car never touches anybody, so it stops there, and the player's car with it.) */
const middle = (list) => [...list].sort((p, q) => p - q)[Math.floor(list.length / 2)];

/**
 * A straight wall in the Presidio with an empty lawn beside it, 62 metres long, on the left of a car that drives southwest. (On a
 * sidewalk somebody stands in the way sooner or later, and one person stops the car.)
 */
const WALL = Object.freeze({ from: Object.freeze([-4977.3, -757.2]), to: Object.freeze([-5024.8, -796.7]) });
const scuffs = (s) => s.eval(() => window.__waterfront.info().race.m3.scuffs.map((k) => ({ x: +k.x.toFixed(2), z: +k.z.toFixed(2), w: +k.w.toFixed(2) })));
/** Into the wall at 27 mph, 23 degrees off its line, and along it: the scratches that this leaves on the car's left side. The car stands then. */
async function scrape(s) {
  const [x, z] = WALL.from, [x2, z2] = WALL.to, heading = Math.atan2(x2 - x, z - z2), sin = Math.sin(heading), cos = Math.cos(heading), v = 27 / MPH;
  const at = { x: x + sin * 6 + cos * 3.6, z: z - cos * 6 + sin * 3.6 }, line = { x, z, heading };
  await s.quiet('moved', 5);
  if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), { ...at, heading })) throw new StepFailed('The game did not take the car to the wall', at);
  await s.pass(3);
  const clean = await scuffs(s);
  await s.eval(({ at, line, heading, v }) => { window.__pt.straight.hold([{ steps: 100, keep: v, free: true }, { brake: 1 }]); window.__waterfront.placeCar(at.x, at.z, heading - .4, v); return window.__pt.straight.go(line); }, { at, line, heading, v });
  await s.pass(4);
  const made = await scuffs(s);
  if (clean.length || !made.some((m) => m.x < -.5)) throw new StepFailed(clean.length ? 'The car had scratches before' : 'The wall left no scratch on the side of the car', { clean, made });
  // (off the wall by five metres; a jump of twelve would repair the car)
  const c = await s.eval(({ cos, sin, heading }) => {
    const c = window.__waterfront.info().car, x = c.x + cos * 5, z = c.z + sin * 5;
    window.__pt.straight.end();
    window.__waterfront.placeCar(x, z, heading, 0);
    return { x, z, heading };
  }, { cos, sin, heading });
  await s.pass(1);
  return { made, at: c };
}

const cars = {
  id: 'keep-cars',
  title: 'The keep list, cars: ten kinds of car taken at the first press, a street car pushed aside at 30 mph, and scratches that stay',
  query: { view: 'marina' }, page: [FOOT, STRAIGHT], task: 'keep 14', minutes: 25,
  async run(s) {
    if (!(await open(s, 'marina')).ok) return;
    await s.step('Take ten kinds of car, each at the first press', async () => {
      await getOut(s);
      // (beside the own car the button means the own car)
      const own = s.last.car, got = [];
      for (let n = 0; n < KINDS + 3 && got.filter((g) => g.ok).length < KINDS; n++) {
        const list = (await nearCars(s)).filter((v) => Math.hypot(v.x - own.x, v.z - own.z) > 9).sort((a, b) => a.d - b.d), had = new Set(got.map((g) => `${g.stands === 'traffic' ? 'traffic' : g.model}`));
        const next = list.find((v) => !had.has(v.stands === 'traffic' ? 'traffic' : v.model));
        if (!next) break;
        const one = await take(s, next);
        got.push(one);
        if (s.last.onFoot || !one.ok) continue;
        await s.pass(1);
        try { await getOut(s); } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
          const foot = s.last.extra.foot;
          await s.tap(1, 8);
          await s.pass(6);
          throw new StepFailed(`After the ${one.model} (${one.stands}) the player could not get out${s.last.onFoot ? ' at the first press' : ''}`, { got, car: s.last.car, foot });
        }
      }
      const bad = got.filter((g) => !g.ok);
      if (bad.length || got.length < KINDS) throw new StepFailed(bad.length ? `One press did not take ${bad.map((g) => `the ${g.model} (${g.stands})`).join(', ')}` : `Only ${got.length} kinds of car stand near the start`, { got });
      return { kinds: got.length, slowest: Math.max(...got.map((g) => g.seconds)), got };
    }, { task: 'keep 14' });
    await s.step('Back to the own car ("Restart drive")', async () => {
      await s.quiet('moved', 5);
      await s.eval(() => document.getElementById('restart').click());
      await s.until('the own car', (v) => !v.onFoot && !v.extra.foot.riding, { sim: 20 });
      await s.pass(2);
      return {};
    }, { task: '#417' });
    await s.step('Push a car at the curb aside at 30 mph and drive on', async () => {
      await s.goal({ kind: 'idle' });
      const alone = (await aloneAtCurb(s)).slice(0, 3), cars = [];
      if (!alone.length) throw new StepFailed('No car stands alone at the curb of the test road');
      for (const car of alone) cars.push(await knock(s, car));
      const out = { movedFeet: middle(cars.map((c) => c.movedFeet)), mph: middle(cars.map((c) => c.mph)), cars };
      const list = cars.map((c) => `${c.model} ${c.movedFeet} feet, then the player at ${c.mph} mph`).join('; ');
      if (!(out.movedFeet >= 3)) throw new StepFailed(`The cars hardly moved: ${list}`, out);
      if (!(out.mph >= 20)) throw new StepFailed(`The player's car did not drive on: ${list}`, out);
      return out;
    }, { task: 'keep 3' });
    await s.step('Scrape along a wall: the scratches stay, until the repair', async () => {
      const { made, at } = await scrape(s);
      await s.eval((at) => { window.__pt.straight.hold({ keep: 2.5 }); return window.__pt.straight.go(at); }, at);
      await s.pass(10);
      await s.eval(() => window.__pt.straight.end());
      await s.goal({ kind: 'brake' });
      await s.pass(1);
      const later = await scuffs(s);
      if (later.length < made.length || made.some((m, k) => later[k].w < m.w)) throw new StepFailed('The scratches went away while the car drove on', { made, later });
      await s.eval(() => document.getElementById('restart').click());
      await s.quiet('moved', 5);
      await s.pass(2);
      const repaired = await scuffs(s);
      if (repaired.length) throw new StepFailed('After "Restart drive" the scratches are still there', { repaired });
      return { scratches: later.length, deepest: Math.max(...later.map((m) => m.w)), marks: later };
    }, { task: 'keep 4' });
  },
};

// ------------------------------------------------------------------ a drive past people and kites, and the city at night
const KEEP = new URL('../keep.page.js', import.meta.url);
/** Marina Boulevard from the east end of the Green on, and Mason Street along the airfield: [from, to], the car's place and way. */
export const DRIVES = Object.freeze({
  marina: { from: { x: -3790, z: -1214, heading: -1.66 }, to: { x: -5195, z: -991, heading: -1.41 }, metres: 1400 },
  crissy: { from: { x: -5790, z: -894, heading: -1.75 }, to: { x: -6310, z: -868, heading: -1.43 }, metres: 480 },
});
/** Three streets at night, the car in a lane of each: Oak Street beside the Panhandle, Hyde Street down to the Bay, and the Ferry Building ahead. */
export const NIGHTS = Object.freeze([
  { id: 'night-oak', x: -4244, z: 2545.4, heading: 1.41 },
  { id: 'night-hyde', x: -2286.9, z: -762.6, heading: -.155 },
  { id: 'night-embarcadero', x: 3.6, z: 53.4, heading: -.638 },
]);
let graph = null;
async function street({ from, to }) {
  graph ??= streetGraph(await loadRoads(), (e) => !['footway', 'path', 'service'].includes(e.kind));
  const r = planRoute(graph, from, to);
  if (!r) throw new StepFailed('No street leads there', { from, to });
  return densify(r.points);
}
/** Along one of the drives at 28 mph: what the player passes and sees. */
async function drivePast(s, name) {
  const way = DRIVES[name], points = await street(way);
  await s.quiet('moved', 5);
  await s.goal({ kind: 'idle' });
  if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), way.from)) throw new StepFailed('The game did not take the car to the street', way.from);
  await s.pass(4);
  await s.eval(() => window.__pt.keep.begin());
  const t0 = (await s.view()).t, a = s.last.car;
  await s.drive(`${way.metres} metres of ${name}`, { kind: 'points', points, top: 12.5 }, (v) => Math.hypot(v.car.x - a.x, v.car.z - a.z) > way.metres, { sim: 420, progress: (v) => Math.hypot(v.car.x - a.x, v.car.z - a.z) });
  const picture = await s.picture(`drive-${name}`), seen = await s.eval(() => window.__pt.keep.end());
  await s.goal({ kind: 'brake' });
  return { seconds: round(s.last.t - t0, 0), ...seen, picture };
}

const drive = {
  id: 'keep-drive',
  title: 'The keep list, a drive: people who do things along Marina Boulevard, kites in view from the road, a scratched car, and three streets at night',
  page: [KEEP, STRAIGHT], task: 'keep 8', minutes: 25,
  async run(s) {
    const go = await s.step('Open the game at the Marina', async () => {
      // (a computer's look: on Low there are fewer people, and no kites)
      const v = await s.boot({ view: 'marina', quality: 'high', weather: 'clear' });
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      // (the houses of the Marina come in after the start, and the kites with them)
      for (let n = 0; n < 15 && !await s.eval(() => Boolean(window.__waterfront.info().marinaHouses)); n++) await s.pass(2);
      return { bootSeconds: s.bootSeconds, houses: await s.eval(() => Boolean(window.__waterfront.info().marinaHouses)) };
    });
    if (!go.ok) return;
    let marina = null;
    await s.step('Two minutes along Marina Boulevard: the groups of people on the way', async () => {
      marina = await drivePast(s, 'marina');
      if (!marina.groups) throw new StepFailed('Nobody does anything beside the road', marina);
      return marina;
    });
    await s.step('Kites fly at Marina Green and Crissy Field, in view from the road', async () => {
      const crissy = await drivePast(s, 'crissy'), green = marina?.kites['Marina Green'] ?? { most: 0 };
      const field = Object.entries(crissy.kites).filter(([place]) => place !== 'Marina Green').reduce((n, [, k]) => n + k.most, 0);
      const out = { marinaGreen: green.most, crissyField: field, marina: marina?.kites, crissy: crissy.kites, picture: crissy.picture };
      if (!green.most || !field) throw new StepFailed(`${green.most} kites are in view at Marina Green and ${field} at Crissy Field`, out);
      return out;
    }, { task: 'keep 6' });
    // (keep-cars counts the scratches; at its Low quality no scratch is drawn)
    await s.step('A picture of the scratches that a wall leaves', async () => {
      const { made } = await scrape(s), worst = made.reduce((a, b) => (b.w > a.w ? b : a));
      await s.eval((back) => window.__waterfront.film({ car: true, side: [-1, back], dist: 3.4, y: 1.3, lookY: .6 }), worst.z / 2.5);
      await s.pass(.5);
      const picture = await s.picture('scratches');
      await s.eval(() => window.__waterfront.film());
      return { marks: made, picture };
    }, { task: 'keep 4' });
    await s.step('Three streets at night', async () => {
      const out = [];
      await s.eval(() => { const e = document.getElementById('weather'); e.value = 'night'; e.dispatchEvent(new Event('change', { bubbles: true })); });
      for (const { id, x, z, heading } of NIGHTS) {
        await s.quiet('moved', 5);
        await s.goal({ kind: 'idle' });
        if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), { x, z, heading })) throw new StepFailed('The game did not take the car there', { id });
        await s.pass(12);
        out.push({ id, weather: await s.eval(() => window.__waterfront.info().weather), picture: await s.picture(id) });
      }
      if (out.some((o) => o.weather !== 'night')) throw new StepFailed('It is not night', { out });
      return { places: out };
    }, { task: 'keep 12' });
  },
};

// ------------------------------------------------------------------ the smoke of a drift
/** Stops the game `steps` simulation steps from now, so that every run's picture shows the same moment; it goes on after `work`. */
async function at(s, steps, work) {
  await s.eval(async (steps) => {
    const tick = () => window.__waterfront.info().simTick, end = tick() + steps;
    while (tick() < end) await window.__pt.frames(1);
    window.__pt.hold(true);
  }, steps);
  try { return await work(); } finally { await s.eval(() => window.__pt.hold(false)); }
}

const smoke = {
  id: 'keep-smoke',
  title: 'The keep list, the smoke of a drift at 45 mph, from the player\'s seat and from the side',
  page: [STRAIGHT, new URL('./races.page.js', import.meta.url)], task: 'keep 15', minutes: 20,
  async run(s) {
    const go = await s.step('Open the game in a race along the ocean', async () => {
      const v = await s.boot({ view: 'inner-sunset', quality: 'high', weather: 'clear' });
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      return { bootSeconds: s.bootSeconds };
    }, { task: '#417' });
    if (!go.ok || !(await pickCourse(s, 'ocean')).ok) return;
    await s.step('Pictures of the smoke in a drift', async () => {
      await s.quiet('moved', 600);
      await s.goal({ kind: 'idle' });
      const g = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      const course = { x: g.car.x, z: g.car.z, heading: g.car.heading }, v = 45 / MPH, out = {};
      await s.pass(6);
      for (const [name, film] of [['smoke-behind', null], ['smoke-side', { car: true, side: [1, .5], dist: 7.5, y: 1.9, lookY: .5 }]]) {
        await start(s, { course, mph: 45, lane: 3.6, off: -40 * Math.PI / 180, plan: [{ steps: 18, keep: v }, { steps: 54, keep: v, steer: 1, free: true, buttons: { 5: 1 } }, { gas: 1, free: true }] });
        await s.eval((film) => window.__waterfront.film(film), film);
        out[name] = await at(s, 62, async () => ({ picture: await s.picture(name), fx: await s.eval(() => { const m = window.__waterfront.info().race.m3; return { drift: m.drift?.phase ?? null, smoke: m.fx?.own ?? null, marks: m.fx?.marks ?? null }; }) }));
      }
      await s.eval(() => { window.__waterfront.film(); return window.__pt.straight.end(); });
      const thin = Object.entries(out).filter(([, o]) => !(o.fx.smoke > 0));
      if (thin.length) throw new StepFailed(`No smoke in ${thin.map(([n]) => n).join(', ')}`, out);
      return { smoke: Math.min(...Object.values(out).map((o) => o.fx.smoke)), ...out };
    });
  },
};

// ------------------------------------------------------------------ the ray gun, a burning robot, the robots
const guns = {
  id: 'keep-guns',
  title: 'The keep list, Robot night: the ray gun from the eyes and from the side, the robots close up, and the one robot that burns and bursts',
  page: PAD, task: 'keep 11', minutes: 20,
  async run(s) {
    const hand = keyHands(s), ray = GUNS.at(-1), film = (options) => s.eval((o) => window.__waterfront.film(o ?? undefined), options);
    const go = await s.step('Open the game, get out, and pull the ray gun', async () => {
      await s.boot({ view: 'ferry', quality: 'high', weather: 'clear' });
      await hand.begin();
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await hand.rest();
      await s.pass(1);
      await hand.door();
      await s.until('the player on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(1);
      await hand.pull(ray);
      const v = await gunLook(s);
      if (v.gun !== ray.id) throw new StepFailed(`The hand holds "${v.gun}"`, v);
      return { gun: v.gun, low: v.low };
    }, { task: '#469' });
    if (!go.ok) return;
    await s.step('Pictures of the ray gun, fired: from the eyes and from the side', async () => {
      const a = await gunLook(s), out = {};
      // (A bolt is in the air for a tenth of a second, as long as one picture of the robots' fast clock: a finer clock for these
      // two. The game stands still for both at the first look that shows a bolt, just out of the muzzle.)
      await s.eval(() => window.__pt.setWarp(true, 1 / 120));
      await hand.footFire(true);
      const v = await wait(s, async (v) => {
        if (v.shots < a.shots + 3 || !v.tracers) return false;
        Object.assign(out, { shots: v.shots - a.shots, tracers: v.tracers, eyes: await s.picture('gun-eyes') });
        await s.eval(() => { const p = window.__waterfront.info().onFoot; window.__waterfront.film({ side: [Math.cos(p.heading), Math.sin(p.heading)], dist: 4, y: p.y + 1.5, lookY: p.y + 1.25, fov: 45 }); });
        out.side = await s.picture('gun-side');
        await film(null);
        return true;
      }, 2, () => {});
      await s.eval(() => window.__pt.setWarp(true, .1));
      await hand.footFire(false); await hand.rest();
      if (!v) { const b = await gunLook(s); throw new StepFailed(`Held for two seconds the ray gun fired ${b.shots - a.shots} shots, and no bolt was seen`, b); }
      return out;
    });
    await s.step('The robot that is hit burns and bursts, and it is the only one', async () => {
      if (!await wait(s, (v) => v.ready >= 3 && v.nearest.metres < 22, 30)) throw new StepFailed('Fewer than three robots came', await gunLook(s));
      const state = () => s.eval(() => ({ robots: window.__waterfront.guns.robots(), effects: window.__waterfront.guns.info().effects }));
      const a = await gunLook(s), full = Math.max(...(await state()).robots.map((r) => r.hp)), out = { burning: 0 };
      const hurt = (now) => now.robots.filter((r) => r.hp < full).map((r) => r.id);
      // (it burns from its third hit to its last, for a second at most: the pictures are of the first look that shows flames)
      const v = await fight(s, hand, async (v) => {
        if (v.burning && !out.burning) {
          const now = await state();
          Object.assign(out, { burning: now.effects.burning, first: hurt(now), eyes: await s.picture('burning-eyes') });
          await film({ robot: out.first[0], side: [.6, 1], dist: 4.2, y: 1.7, lookY: .9 });
          out.close = await s.picture('burning-robot');
          await film(null);
        }
        if (v.broken === a.broken) return false;
        const now = await state();
        Object.assign(out, { robot: now.effects.lastBlast, blasts: now.effects.blasts, harmed: hurt(now), shots: v.shots - a.shots, burst: await s.picture('robot-bursts') });
        return true;
      }, 40);
      if (!v?.gun) throw new StepFailed('No robot was beaten', { ...out, look: await gunLook(s) });
      if (!out.burning) throw new StepFailed('The robot does not burn before it bursts', out);
      if (!out.blasts) throw new StepFailed('The robot does not burst', out);
      if (out.first.length !== 1 || out.harmed.some((id) => id !== out.first[0] && id !== out.robot)) throw new StepFailed(`${out.harmed.length} robots were harmed`, out);
      return out;
    }, { task: 'keep 10' });
    await s.step('Pictures of the robots: a face, and one that walks', async () => {
      const v = await wait(s, (v) => v.near.some((r) => r.metres > 4), 20);
      if (!v) throw new StepFailed('No robot stands farther than four metres away', await gunLook(s));
      const id = v.near.find((r) => r.metres > 4).id;
      await film({ robot: id, side: [.15, 1], dist: 1.6, y: 1.7, lookY: 1.55 });
      const face = await s.picture('robot-face');
      await film({ robot: id, side: [1, .35], dist: 3.4, y: 1.4, lookY: .95 });
      const walk = await s.picture('robot-walk');
      await film(null);
      return { robots: v.ready, face, walk };
    }, { task: 'keep 9' });
  },
};

export const scenarios = [looks, cars, drive, smoke, guns];
