// Use uninterrupted strips of the same raised pavement the taxi and the player can touch.
// Each entry selects a road edge, sidewalk side, and inclusive curb-segment indices.
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { propsNear } from '../../src/sim/props.ts';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { carBox } from '../../src/sim/car.ts';
import { circleInBoxes } from '../../src/sim/collide.ts';
import { createFerryShoppers } from './ferry-shoppers.mjs';
import { stoneTopIn } from '../curbs.mjs';
import { standHeld } from '../small-talk/hold.mjs';
import { hash01, sidewalkRuns } from '../street-furniture-plan.mjs';

export const RESIDENT_BLOCKS = [
  {
    street: 'Columbus Ave',
    center: [-1440, -526],
    chunks: [
      [-22, -8],
      [-23, -8],
      [-23, -9],
      [-24, -9],
      [-24, -10],
    ],
    walks: [
      [760410, 'c4295000', 1, 13, 24],
      [760411, 'c4295000', -1, 14, 24],
      [760412, 'c4295000', -1, 27, 35],
      [760413, 'c4296000', 1, 0, 13],
    ],
  },
  {
    street: 'Castro St',
    center: [-3629, 3970],
    chunks: [
      [-57, 61],
      [-57, 62],
      [-57, 63],
    ],
    walks: [
      [760420, 'c3791000', -1, 26, 33],
      [760421, 'c3791000', 1, 14, 19],
      [760422, 'c3791000', -1, 0, 12],
      [760423, 'c3792000', 1, 52, 62],
    ],
  },
  {
    street: 'Hayes St',
    center: [-2690, 2080],
    chunks: [
      [-42, 32],
      [-43, 32],
      [-44, 32],
    ],
    walks: [
      [760430, 'c6816000', -1, 16, 23],
      [760431, 'c6816000', 1, 16, 34],
      [760432, 'c6816000', -1, 26, 40],
      [760433, 'c6817000', 1, 0, 13],
    ],
  },
  {
    street: 'Irving St',
    center: [-7352, 3545],
    chunks: [
      [-114, 55],
      [-115, 55],
      [-116, 55],
      [-117, 55],
    ],
    walks: [
      [760440, 'c7295000', -1, 0, 8],
      [760441, 'c7295000', -1, 17, 26],
      [760442, 'c7295000', 1, 5, 26],
      [760443, 'c7296000', 1, 0, 22],
    ],
  },
];
const OFFSET = 1.25;
const RADIUS = 0.32;

function sidewalkPoint(sample, offset) {
  return [sample.x + offset * sample.nx, sample.z + offset * sample.nz];
}

function sidewalkPath(segments, offset) {
  const line = [segments[0].a, ...segments.map(s => s.b)].map(p => sidewalkPoint(p, offset));
  return makePath(line.map(p => p[0]), line.map(p => p[1]));
}

function walkable(world, segments, x, z) {
  const y = stoneTopIn(segments, x, z);
  return y !== null &&
    !circleBlockedBand(world, x, z, 0.52, y + 0.12, y + 1.9) &&
    !propsNear(world, x, z, 2).some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.55);
}

// A chunk is the same 64 m square the curb renderer already streams. Give
// each side of a block its own seeded walking lane. Keep the longest clear
// stretch between fixtures, leaving a turning margin at both ends. Authored
// routes on the four shopping streets already have their own residents.
const reserved = new Set(RESIDENT_BLOCKS.flatMap((b) => b.walks.map(([, edge]) => edge)));
// On a main street (`main`: its edges) there are up to MAIN_WALKERS more, each in a lane of their own.
const MAIN_WALKERS = 4;
export function localRoutes(chunk, world, main = null) {
  const walks = [], stretches = [];
  const runs = sidewalkRuns(chunk.segments).filter(r => !reserved.has(r.edge) && r.parts.length >= 7);
  runs.sort((a, b) => b.parts.length - a.parts.length);
  for (const run of runs) {
    if (walks.length === 2 && !main.has(run.edge)) continue;
    const offset = 1.35 + .42 * hash01(chunk.key + '/' + run.key);
    let best = [], clear = [];
    for (const { seg } of run.parts) {
      const [ax, az] = sidewalkPoint(seg.a, offset);
      const [bx, bz] = sidewalkPoint(seg.b, offset);
      // The pavement already excludes buildings and water. Check for poles,
      // street trees and bends too sharp to keep a continuous walking line.
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / .4), strip = [seg];
      let ok = n > 0;
      for (let i = 0; ok && i <= n; i++)
        ok = walkable(world, strip, ax + (bx - ax) * i / n, az + (bz - az) * i / n);
      if (ok) {
        clear.push(seg);
        if (clear.length > best.length) best = clear;
      } else clear = [];
    }
    if (best.length < 7) continue;
    const segments = best.slice(1, -1);
    const path = sidewalkPath(segments, offset);
    if (path.len < 12) continue;
    if (main?.has(run.edge)) stretches.push(segments);
    if (walks.length === 2) continue; // (only a main street's stretches are looked at beyond the two)
    // Reserve two disjoint IDs per SF chunk. IDs survive unloads, and are
    // independent of the order in which neighbouring chunks were visited.
    const id = 10_000_000 + 2 * ((chunk.cx + 512) * 1024 + chunk.cz + 512) + walks.length;
    walks.push({ id, segments, path });
    if (walks.length === 2 && !main) break;
  }
  // Two more on each clear stretch, half a lane nearer the curb or the wall and at another point of it.
  const base = 20_000_000 + MAIN_WALKERS * ((chunk.cx + 512) * 1024 + chunk.cz + 512), busy = [];
  for (const segments of stretches)
    for (const offset of [1.02, 2.0]) {
      const path = sidewalkPath(segments, offset);
      let clear = busy.length < MAIN_WALKERS;
      for (let i = 0, n = Math.ceil(path.len / .4); clear && i <= n; i++) {
        const { x, z } = pathPoint(path, Math.min(path.len, i * .4));
        clear = walkable(world, segments, x, z);
      }
      if (clear) busy.push({ id: base + busy.length, segments, path });
    }
  return walks.concat(busy);
}

export function residentRoutes(block, stream, world) {
  const loaded = new Map(stream.liveChunks().map((chunk) => [chunk.key, chunk]));
  const strips = block.chunks.flatMap(
    ([cx, cz]) => (loaded.get(cx + ',' + cz) ?? stream.inspectChunk(cx, cz)).segments,
  );
  const routes = [];
  for (const [id, edge, side, first, last] of block.walks) {
    const segments = strips
      .filter((s) => s.edge === edge && s.side === side && s.k >= first && s.k <= last)
      .sort((a, b) => a.k - b.k);
    if (segments.length !== last - first + 1) continue;
    const path = sidewalkPath(segments, OFFSET);
    // Recheck the continuous route when the district loads. A later frontage,
    // tree or signal change should never leave an adult walking through it.
    let clear = true;
    for (let i = 0; i <= Math.ceil(path.len / 0.4); i++) {
      const { x, z } = pathPoint(path, Math.min(path.len, i * 0.4));
      if (!walkable(world, segments, x, z)) {
        clear = false;
        break;
      }
    }
    if (clear) routes.push({ id, segments, path });
  }
  return routes;
}

function start(route, elapsed = 0) {
  const { id, path } = route;
  const pace = 0.98 + 0.12 * (id % 5);
  // Distant residents move on a timetable. Only when the sidewalk is
  // visible do we need a body, animation, acceleration and local avoidance.
  const fraction = 0.18 + (0.62 * ((id * 17) % 23)) / 22;
  const offset = id % 2 ? fraction : 2 - fraction;
  const phase = (path.len * offset + pace * elapsed) % (2 * path.len);
  const distance = Math.min(phase, 2 * path.len - phase);
  const { x, z, tx, tz } = pathPoint(route.path, distance);
  const direction = phase < path.len ? 1 : -1;
  return {
    route,
    distance,
    direction,
    wait: 0,
    pace,
    fixtures: null,
    person: {
      id,
      x,
      z,
      y: stoneTopIn(route.segments, x, z),
      v: 0,
      heading: Math.atan2(tx * direction, -tz * direction),
      role: 'neighborhood resident',
      type: 'walker',
      mode: 'walk',
      visible: false,
      knockable: true,
    },
  };
}

function obstructed(w, x, z) {
  return w.fixtures.some(f => (x - f.x) ** 2 + (z - f.z) ** 2 < (f.reach + RADIUS + .12) ** 2);
}

function turnAround(w) {
  w.direction *= -1;
  w.wait = 0.9 + 0.27 * (w.person.id % 5);
}

export function createNeighborhoodWalkers(stream, world, { apronHeight, fixtures, main = null } = {}) {
  const shoppers = createFerryShoppers(world, apronHeight);
  const districts = RESIDENT_BLOCKS.map((block) => ({ block, walks: null }));
  let visible = [], elapsed = 0;
  // Walkers by the name of their sidewalk chunk. The stream makes every chunk near the car again when the car is
  // put back on the road after a crash: the same people must still be there, one of them perhaps in mid-fall.
  const locals = new Map();
  let surroundings = [], refreshAt = 0;
  function reset() {
    shoppers.reset();
    elapsed = 0;
    refreshAt = 0;
    surroundings = [];
    locals.clear();
    for (const district of districts)
      if (district.walks) district.walks = district.walks.map((w) => start(w.route));
    visible = [];
  }
  function step(focus, car, player, dt, talk = null) {
    visible = [];
    const bodies = [carBox(car)];
    const occupied = (x, z) =>
      circleInBoxes(x, z, RADIUS + 0.15, bodies) ||
      (player && Math.hypot(player.x - x, player.z - z) < 0.72);
    const active = [];
    // Never build a citywide population or request missing geometry at boot.
    // Amortize a teleport over several ticks, letting discarded chunks and
    // their walkers be collected together.
    let planned = false;
    const live = stream?.liveChunks() ?? [], keys = new Set(live.map(chunk => chunk.key));
    for (const key of locals.keys()) if (!keys.has(key)) locals.delete(key);
    for (const chunk of live) {
      if (!chunk.segments.length || !stream.isShown(chunk.key)) continue;
      if (!locals.has(chunk.key)) {
        if (planned) continue;
        planned = true;
        locals.set(chunk.key, localRoutes(chunk, world, main).map(route => start(route, elapsed)));
      }
      active.push(...locals.get(chunk.key));
    }
    elapsed += dt;
    for (const district of districts) {
      const { block } = district;
      if (Math.abs(focus.x - block.center[0]) > 190 || Math.abs(focus.z - block.center[1]) > 190) {
        if (district.active) for (const w of district.walks) w.person.visible = false;
        district.active = false;
        continue;
      }
      district.active = true;
      district.walks ??= residentRoutes(block, stream, world).map(route => start(route));
      active.push(...district.walks);
    }
    // Bike docks and patios can arrive after the sidewalk. Share a single
    // snapshot each second and only keep items a walker can reach soon.
    const refresh = active.length && fixtures && elapsed >= refreshAt;
    if (refresh) {
      surroundings = fixtures().filter(f => Math.abs(f.x - focus.x) < 350 && Math.abs(f.z - focus.z) < 350);
      refreshAt = elapsed + 1;
    }
    for (const w of active) {
      const { person, route } = w;
      if (refresh || !w.fixtures)
        w.fixtures = surroundings.filter(f => Math.abs(f.x - person.x) < 7 && Math.abs(f.z - person.z) < 7);
      if (!person.fall && obstructed(w, person.x, person.z)) {
        person.visible = false;
        continue;
      }
      // A car or player can already be on this sidewalk when it first streams in.
      if (!person.visible && occupied(person.x, person.z)) continue;
      person.visible = true;
      visible.push(person);
      if (person.fall) continue; // (stepping aside, or knocked over: tumble.mjs brings them back)
      if (standHeld(talk, person, dt)) continue; // (they talk with the player on foot: small-talk/)
      const speed = person.v;
      person.v = 0;
      if (w.wait > 0) {
        const p = pathPoint(route.path, w.distance);
        const yaw = Math.atan2(p.tx * w.direction, -p.tz * w.direction) - person.heading;
        const turn = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        person.heading += Math.sign(turn) * Math.min(Math.abs(turn), 3.6 * dt);
        w.wait -= dt;
        continue;
      }
      // Ease to a stop at a person, cab or end of the strip. The final
      // occupancy check below still handles a sudden step into the path.
      let room = w.direction > 0 ? route.path.len - w.distance : w.distance;
      let turnaround = false;
      const close = p => p && Math.abs(p.x - person.x) < 5 && Math.abs(p.z - person.z) < 5;
      if (w.fixtures.length || close(car) || close(player)) {
        for (let ahead = .12; ahead < Math.min(room, .85); ahead += .12) {
          const probe = pathPoint(route.path, w.distance + w.direction * ahead);
          const fixed = obstructed(w, probe.x, probe.z);
          if (fixed || occupied(probe.x, probe.z)) {
            room = ahead - .12;
            turnaround = fixed && room === 0;
            break;
          }
        }
      }
      const target = Math.min(w.pace, Math.sqrt(3 * room));
      const pace = speed + Math.max(-2.4 * dt, Math.min(1.5 * dt, target - speed));
      const distance = Math.min(route.path.len, Math.max(0, w.distance + w.direction * Math.min(room, pace * dt)));
      const p = pathPoint(route.path, distance);
      // The last step can be shorter than the spacing between lookahead samples.
      if (obstructed(w, p.x, p.z)) {
        turnAround(w);
        continue;
      }
      if (occupied(p.x, p.z)) continue;
      person.v = dt > 0 ? Math.abs(distance - w.distance) / dt : 0;
      person.x = p.x;
      person.z = p.z;
      person.y = stoneTopIn(route.segments, p.x, p.z);
      person.heading = Math.atan2(p.tx * w.direction, -p.tz * w.direction);
      w.distance = distance;
      if (turnaround || distance === 0 || distance === route.path.len) turnAround(w);
    }
    shoppers.step(focus, player, occupied, dt, visible, talk);
    return visible;
  }
  function nearby(point) {
    return visible
      .filter((p) => Math.abs(p.x - point.x) < 7 && Math.abs(p.z - point.z) < 7)
      .map((p) => ({ id: p.id, x: p.x, z: p.z, r: RADIUS, person: true }));
  }
  return { step, reset, nearby };
}
