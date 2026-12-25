// The street lab: the real streets of the city with their traffic, the things a car knocks about and the street events
// (waterfront/street-events), without the rest of the game. An event can be played and measured here in seconds, not minutes.
// It runs in Node (statistics over many drives: drive.mjs) and in the page beside it (pictures: index.html, look.mjs).
//
//   const lab = await createLab({ read, scene, camera });   read(name): the bytes of a file of public/tiles/sf
//   lab.start({ street: 'Folsom St', mph: 35, seed: 1 });   a drive that begins on that street and wanders on from there
//   lab.step(2)                 two seconds of the game, 30 frames a second (`each(lab)` after every frame)
//   lab.events                  the module: startNow(kind, lead), info()
//   lab.car, lab.cents()        the player's car; what the events have paid
//   lab.aim = (car) => ...      where the driver goes now, { x, z, mph }, or null: along the street (to chase what an event leaves)
//   `cars`: so many drive near the player; `parked`: how full the curbs are (parked.mjs), as in the game when left out (parked-share.mjs: none)
import * as T from 'three';
import { prepareStreetDetail, prepareWorld } from '../../../../waterfront/world.mjs';
import { makeIntersections } from '../../../../waterfront/intersections.mjs';
import { createTraffic, followingSpeed } from '../../../../waterfront/traffic.mjs';
import { createKnocks } from '../../../../waterfront/knockables/knocks.mjs';
import { createTaximeter } from '../../../../waterfront/taximeter.mjs';
import { tourInput } from '../../../../waterfront/journey.mjs';
import { roadGround } from '../../../../waterfront/crossings/streets.mjs';
import { createRig } from '../../../../waterfront/race/feel.mjs';
import { makeRoute } from '../../../../waterfront/route.mjs';
import { attachStreetEvents } from '../../../../waterfront/street-events/index.js';
import { makeCar } from '../../../../src/sim/car.ts';
import { circleBlocked } from '../../../../src/sim/world.ts';
import { ringRoom } from '../../../../waterfront/missions/table.mjs';
import { recoveryPose } from '../../../../waterfront/recovery.mjs';
import { createParked } from './parked.mjs';
import { PARKED_LEVEL } from '../../../../waterfront/parked-share.mjs';

export const DT = 1 / 60, TICKS = 2, MPH = 0.44704;
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Stands in for the page in Node: the flying money writes into it and nobody looks. */
function noPage() {
  const node = () => ({ style: {}, hidden: false, textContent: '', className: '', append() {}, remove() {}, setAttribute() {}, animate: () => ({ cancel() {}, finished: Promise.resolve() }), getAnimations: () => [], getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0 }) });
  return { createElement: node, head: node(), body: node(), getElementById: () => null };
}
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const outOf = (e) => Math.atan2(e.points[1][0] - e.points[0][0], -(e.points[1][1] - e.points[0][1]));
const intoOf = (e) => Math.atan2(e.points.at(-1)[0] - e.points.at(-2)[0], -(e.points.at(-1)[1] - e.points.at(-2)[1]));

export async function createLab({ read, scene = new T.Scene(), camera = new T.PerspectiveCamera(56, 844 / 390, 0.15, 14000), renderer = null, kinds, events = null, cars = 12, parked = PARKED_LEVEL, seed = 1, audio = () => null } = {}) {
  globalThis.document ??= noPage(); globalThis.innerWidth ??= 844; globalThis.innerHeight ??= 390;
  Math.random = rng(seed); // (the game's own dice, the same each time here)
  const json = async (name) => JSON.parse(new TextDecoder().decode(await read(name)));
  const { route, world, roads } = prepareWorld(await read('world.colliders.bin'), await json('roads.json'), await json('boundary.json'));
  const { furniture, markings } = prepareStreetDetail({ furniture: await json('street-furniture.json'), markings: await json('street-markings.json'), signs: await json('street-signs.json') });
  const ground = (x, z) => roadGround(world, x, z);
  const traffic = createTraffic(world, route, roads, makeIntersections(roads, await json('signals.json'), markings, furniture), { ambientCars: cars });
  const curb = parked ? await createParked({ roads, world, ground, json, clear: ringRoom(), level: Number(parked) }) : null;
  const people = []; // (the lab has none; a test may put some here: { x, z, r })
  const near = (p) => people.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 60);
  const knocks = createKnocks({ floor: ground, blocked: (x, z, r) => circleBlocked(world, x, z, r), people: near });
  const meter = createTaximeter(null), lines = [];
  meter.watch((line) => lines.push(line));
  const state = { driving: true, free: true, roam: true, calm: false, quiet: false, hold: false, menu: false, onFoot: false, racing: false, run: null, fare: null, shift: false, intro: false };
  const lab = { car: makeCar(0, 0, 0, 0), aim: null, state, world, roads, ground, traffic, parked: curb, knocks, meter, lines, people, scene, camera, tick: 0, weather: 'clear', drive: null, mph: 35 };
  const get = () => ({ mode: 'driver', car: lab.car, walking: null, riding: null, menuOpen: false, weather: lab.weather, simTick: lab.tick, vehicles: traffic.vehicles });
  lab.ctx = { scene, camera, renderer, roads, world, ground, floor: ground, knocks, traffic, people: near, standing: (p) => curb?.circles(p) ?? [], meter, params: new URLSearchParams(events ? { events } : {}), storage: null, touchScreen: true, audio, get, emit() {}, on() {} };
  lab.events = attachStreetEvents(lab.ctx, kinds ? { kinds } : {});

  // ---------------------------------------------------------------- a drive through the streets
  const { exits } = traffic.streets, DRIVE = { arterial: 3, collector: 2, residential: 1 };
  function wander(first, metres, rand, straight = false) {
    const parts = [first], seen = new Map([[first.edge.id, 1]]);
    let length = 0;
    while (length < metres) {
      const here = parts.at(-1), list = (exits.get(here.to) ?? []).filter((o) => o.edge !== here.edge && DRIVE[o.edge.kind] && (exits.get(o.to) ?? []).length > 1);
      if (!list.length) break;
      const w = list.map((o) => { const turn = Math.abs(angle(outOf(o) - intoOf(here))); return DRIVE[o.edge.kind] * (turn < 0.5 ? 1 : turn > 2.4 ? 0.001 : straight ? 0.002 : 0.15) * 0.12 ** (seen.get(o.edge.id) ?? 0); });
      let r = rand() * w.reduce((a, b) => a + b, 0), next = list.at(-1);
      for (let i = 0; i < list.length; i++) if ((r -= w[i]) <= 0) { next = list[i]; break; }
      parts.push(next); seen.set(next.edge.id, (seen.get(next.edge.id) ?? 0) + 1);
      for (let i = 1; i < next.points.length; i++) length += Math.hypot(next.points[i][0] - next.points[i - 1][0], next.points[i][1] - next.points[i - 1][1]);
    }
    return makeRoute({ edges: parts.map((o) => ({ id: o.edge.id, name: o.edge.name, width: o.edge.widthM, lanes: o.edge.lanes, oneway: o.edge.oneway, points: o.points })), districts: [] });
  }
  /** The place of a point on the drive, { s, d, dist }, from a bit behind the car to `ahead` metres on. (A long drive crosses itself: the
   *  nearest point of the whole of it may be one that comes ten minutes later.) Further off than a street: the nearest of all. */
  lab.where = (x, z, ahead = 120) => {
    const { xs, zs, cum } = lab.drive.path;
    let best = { s: 0, d: 0, dist: Infinity };
    for (let i = 0; i + 1 < xs.length; i++) {
      if (cum[i + 1] < lab.s - 40 || cum[i] > lab.s + ahead) continue;
      const ex = xs[i + 1] - xs[i], ez = zs[i + 1] - zs[i], l = Math.hypot(ex, ez) || 1, t = Math.min(1, Math.max(0, ((x - xs[i]) * ex + (z - zs[i]) * ez) / (l * l)));
      const dx = x - xs[i] - ex * t, dz = z - zs[i] - ez * t, dist = Math.hypot(dx, dz);
      if (dist < best.dist) best = { s: cum[i] + t * l, d: (dx * -ez + dz * ex) / l, dist };
    }
    return best.dist < 30 ? best : lab.drive.nearest(x, z);
  };
  let rig = null;
  /** `pose` { x, z, heading }: the car stands there, and the drive goes on along that street. Else: somewhere on `street`, or `near` a place.
   *  `straight`: it stays on its street for as long as that goes on, as somebody in a hurry does. */
  lab.start = ({ street = null, near: at = null, heading = null, pose = null, mph = 35, seed: s = 1, metres = 8000, speed = null, straight = false } = {}) => {
    const rand = rng(s);
    if (pose) {
      const way = traffic.wayAt(pose.x, pose.z, pose.heading, 16), first = way && (exits.get(way.from) ?? []).find((o) => o.edge === way.edge && o.to === way.to);
      if (!first) throw Error('no street at ' + pose.x + ', ' + pose.z);
      lab.drive = wander(first, metres, rand, straight); lab.mph = mph;
      rig = createRig({ world, car: { ...makeCar(pose.x, pose.z, pose.heading, ground(pose.x, pose.z)), speed: speed ?? 0 } });
      lab.car = rig.car; lab.wheel = 0; lab.s = 0; lab.s = lab.where(pose.x, pose.z, first.edge.lengthM ?? 600).s;
      return lab;
    }
    const all = [...exits.values()].flat().filter((e) => DRIVE[e.edge.kind] && (exits.get(e.to) ?? []).length > 1 && (!street || e.edge.name === street));
    if (!all.length) throw Error('no such street: ' + street);
    const mid = (e) => e.points[Math.floor(e.points.length / 2)], far = (e) => (at ? Math.hypot(mid(e)[0] - at[0], mid(e)[1] - at[1]) : 0) + (heading === null ? 0 : 200 * Math.abs(angle(outOf(e) - heading)));
    const first = at || heading !== null ? all.reduce((a, b) => (far(b) < far(a) ? b : a)) : all[Math.floor(rand() * all.length)];
    lab.drive = wander(first, metres, rand, straight); lab.mph = mph;
    const p = lab.drive.at(8, lab.drive.lane(8));
    rig = createRig({ world, car: { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: speed ?? mph * MPH * 0.8 } });
    lab.car = rig.car; lab.wheel = 0; lab.s = 8;
    return lab;
  };
  /** The car is put back on the road, as by key R in the game. */
  lab.recover = () => {
    const c = lab.car, p = recoveryPose(c, roads, world, ground, (q) => [...traffic.nearby(q), ...(curb?.circles(q) ?? [])]);
    if (!p) return false;
    rig = createRig({ world, car: makeCar(p.x, p.z, p.heading, p.y) });
    lab.car = rig.car; lab.s = lab.where(p.x, p.z).s;
    return true;
  };
  /** The human at the wheel: along the street in its lane, slower for a corner, behind whoever is ahead, or to where lab.aim says. */
  function drive() {
    const car = lab.car, way = lab.drive, pos = lab.where(car.x, car.z), wish = lab.aim?.(car) ?? null;
    let cruise = (wish?.mph ?? lab.mph) * MPH, lane = way.lane(pos.s);
    if (wish && Number.isFinite(wish.x)) { const to = lab.where(wish.x, wish.z, 400); if (to.s > pos.s - 2) lane = to.d; }
    for (let d = 10; d < 60; d += 10) { const turn = Math.abs(angle(way.at(Math.min(way.length, pos.s + d + 6)).heading - way.at(Math.min(way.length, pos.s + d - 6)).heading)); if (turn > 0.5) cruise = Math.min(cruise, Math.sqrt((turn > 1 ? 7 : 11) ** 2 + 2 * 5 * Math.max(0, d - 8))); }
    if (!wish?.through) cruise = followingSpeed(car, traffic.vehicles, cruise, { route: way, pos, lane });
    return tourInput(way, car, pos, null, cruise, lane);
  }
  lab.frame = () => {
    for (let i = 0; i < TICKS; i++) {
      lab.tick++;
      const contacts = [], input = lab.input?.(lab.car) ?? drive();
      rig.car = lab.car;
      const stepped = rig.step(input, { obstacles: [...traffic.nearby(lab.car), ...(curb?.circles(lab.car) ?? [])], contacts });
      lab.car = knocks.step(stepped, DT, contacts);
      lab.s = lab.where(lab.car.x, lab.car.z).s;
      lab.contacts = contacts;
      curb?.step(contacts);
      traffic.update(contacts, lab.car, lab.tick, [], [], near);
    }
    lab.events?.frame({ dt: TICKS * DT, ticks: TICKS, t: lab.tick * DT, g: get(), state });
  };
  lab.step = (seconds, each = null) => { for (let n = Math.round(seconds / (TICKS * DT)); n > 0; n--) { lab.frame(); if (each?.(lab) === false) return false; } return true; };
  lab.cents = () => meter.read().cents;
  return lab;
}
