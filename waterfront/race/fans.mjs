// One cast for the browser and native games. Metres in src/geo/project.ts,
// clockwise headings from north. No camera, quality setting or wall clock in the plan.
import { circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { curbRuns } from '../street-furniture-kit/placements.mjs';
import { FURNITURE_KINDS } from '../street-furniture-plan.mjs';
import { curbCellKey, insertCurbCell, stoneTopIn } from '../curbs.mjs';
import { crosswalksNear, crosswalkDistance } from './pickups.mjs';
import { bodyDims, hash32, rand, smooth, clamp } from '../park-life/rig.mjs';
import { dance, side, stand, wave } from '../park-life/moves.mjs';

export function fanObstacles(course, world, junctions) {
  const crossings = crosswalksNear(course.route, junctions, course.start, course.finish);
  return (x, z, y) => circleBlockedBand(world, x, z, .48, y + .12, y + 2.45)
    || propsNear(world, x, z, 2).some(p => Math.hypot(x - p.x, z - p.z) < p.r + .58)
    || crossings.some(c => Math.abs(c.x - x) < 28 && Math.abs(c.z - z) < 28 && crosswalkDistance(c, x, z) < 2);
}

// Browser-only exclusion. Furniture streams in and out, so keep the shared cast,
// sign assignments and slots stable and skip occupied spots at draw time.
export function furnitureBlocksFans(items) {
  const grid = new Map();
  for (const { kind, x, z } of items) {
    const [width, , depth] = FURNITURE_KINDS[kind].size;
    const r = Math.hypot(width, depth) / 2 + .48;
    insertCurbCell(grid, [x - r, z - r, x + r, z + r], { x, z, r });
  }
  return (x, z) => grid.get(curbCellKey(x, z))?.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < p.r ** 2) ?? false;
}

// Two short lines on a piece of card. Start with the bakery queues, finish with the hills.
export const SIGNS = [
  'BEAT THE\nFERRY!', 'HONK FOR\nSOURDOUGH', 'GO FOG\nOR GO HOME', 'KARL IS\nWATCHING',
  'I PAID $9\nFOR TOAST', 'MY OTHER\nCAR IS MUNI', 'FERRY\nFAST!', 'LET KARL\nCOOK',
  'FEAR THE\nSEA LIONS', 'CLAM DOWN\nAND DRIVE', 'BRAKE FOR\nCRABS', 'ALCATRAZ\nOR BUST',
  'WHAT\nHILL?', 'I WALKED\nUP THAT', 'IN FOG\nWE TRUST', 'NO MORE\nHILLS!',
];

export function planFans(course, segments, blocked) {
  const { route, start, finish } = course;
  const streets = new Set(route.streets.map(e => e.id)), fans = [];
  // Follow connected runs of drawn stone, even where the road bends or the map
  // digitised the edge backwards. Leave a through path along the back of the walk.
  for (const run of curbRuns(segments)) {
    const first = run.segs[0];
    if (!streets.has(first.edge ?? first.embarcadero) || run.len < 8) continue;
    const key = hash32(first.a.x, first.a.z);
    let at = 2.5 + 3 * rand(key), cursor = 0, inGroup = 0;
    for (const seg of run.segs) {
      const { a, b, len } = seg;
      while (at < cursor + len && at < run.len - 2.5) {
        const t = (at - cursor) / len, seed = hash32(key, at);
        const depth = .54 + .37 * rand(seed, 1);
        const x = a.x + seg.dx * t + (a.nx + (b.nx - a.nx) * t) * depth;
        const z = a.z + seg.dz * t + (a.nz + (b.nz - a.nz) * t) * depth;
        const { s, d } = route.nearest(x, z);
        const atGate = s < start + 110 || s > finish - 90;
        if (!inGroup) inGroup = (atGate ? 6 : 3) + Math.floor(rand(seed, 2) * 5);
        at += 1.16 + .49 * rand(seed, 3);
        if (--inGroup === 0) at += (atGate ? 3 : 7) + (atGate ? 4 : 13) * rand(seed, 4);
        if (s < start - 28 || s > finish + 16 || Math.abs(d) < route.street(s).width / 2 + .42) continue;
        const y = stoneTopIn(run.segs, x, z);
        if (y == null || blocked(x, z, y)) continue;
        const side = Math.sign(d);
        const heading = route.at(s).heading - side * (Math.PI / 2 + .32 + rand(seed, 5) * .51);
        const u = rand(seed, 6);
        const action = u < .31 ? 'wave' : u < .53 ? 'cheer' : u < .74 ? 'clap'
          : u < .86 ? 'airGuitar' : u < .94 ? 'robot' : 'raiseRoof';
        fans.push({ x, y, z, s, heading, side, seed, action, sign: null });
      }
      cursor += len;
    }
  }
  fans.sort((a, b) => a.s - b.s);
  let next = start + 12, n = 0;
  for (const f of fans) {
    if (f.s < next) continue;
    const zone = f.s < 900 ? 0 : f.s < 2100 ? 1 : f.s < 3100 ? 2 : 3;
    f.sign = SIGNS[zone * 4 + (n++ % 4)];
    f.action = 'sign';
    next = f.s + 33 + 44 * rand(f.seed, 7);
  }
  return fans;
}

/**
 * A fan's build. The arms and shoulders follow the full models' skeleton (measured at 144 handoffs:
 * its upper arm is 0.89 and its forearm 0.92 of the park rig's, its shoulders 0.91 as wide), so the
 * stand-in figure's hands are where the full model's will be when it takes over, and the full model's
 * hands reach where the pose puts them.
 */
export function fanDims(seed) {
  const d = bodyDims({ height: 1.54 + .38 * rand(seed, 10), build: 2 * rand(seed, 11) - 1 });
  d.upperArm *= .89; d.forearm *= .92; d.shoulderHalf *= .93;
  return d;
}

// The robot dance holds a pose a beat and moves to the next in the beat's last fifth (moves.mjs
// jumps there within one frame: 20 cm of hand travel between two frames at 30 a second).
const ROBOT_MOVE = .22;
function robot(d, b) {
  const at = Math.floor(b), k = smooth((b - at - (1 - ROBOT_MOVE)) / ROBOT_MOVE);
  const from = dance(d, 'robot', b);   // (the head keeps nodding to the beat through a held pose)
  if (k <= 0) return from;
  const to = dance(d, 'robot', at + 1.5), mix = (p, q) => p + (q - p) * k;
  return { ...from, cTurn: mix(from.cTurn, to.cTurn), hTurn: mix(from.hTurn, to.hTurn),
    handL: { c: from.handL.c.map((v, i) => mix(v, to.handL.c[i])) }, handR: { c: from.handR.c.map((v, i) => mix(v, to.handR.c[i])) } };
}

// Feet stay planted. As the pack reaches each group they look up, cheer
// and follow the car with their shoulders and heads through the turn.
export function fanPose(f, d, time, car) {
  const dx = car.x - f.x, dz = car.z - f.z;
  const turn = Math.atan2(dx, -dz) - f.heading;
  const energy = smooth((51 - Math.hypot(dx, dz)) / 37);
  const look = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -1.12, 1.12) * energy;
  const t = time * (.81 + .37 * rand(f.seed, 8)) + 17 * rand(f.seed, 9);
  const beat = Math.sin(t * 8), sway = Math.sin(t * 2.3);
  // Each fan's own slow push and pull on the tempo of a wave or a cheer (up to a tenth faster or
  // slower): two neighbours whose rates happen to match do not stay in step.
  const drift = 2.4 * Math.sin(time * (.23 + .2 * rand(f.seed, 12)) + 6.283 * rand(f.seed, 13));
  const base = stand(d, { hipY: d.hipY * (.98 - .014 * beat * energy), cLean: .045 * sway, hNod: .04 * beat });
  let pose;
  switch (f.action) {
    case 'sign':
      pose = { ...base, handL: side(-1, .095, .48 + .045 * sway, -.19),
        handR: side(1, .095, .48 - .045 * sway, -.19) };
      break;
    case 'clap': {
      const gap = .075 * (1 + beat);
      pose = { ...base, handL: side(-1, gap - d.shoulderHalf + .041, -.14, -.37),
        handR: side(1, gap - d.shoulderHalf + .041, -.14, -.37) };
      break;
    }
    case 'wave':
      pose = wave(d, t * .74 + drift / 13, base, f.seed % 2 ? 1 : -1);
      break;
    case 'robot':
      pose = robot(d, t * 1.93);
      break;
    default:
      pose = dance(d, f.action === 'cheer' ? 'armsUp' : f.action, t * 1.93 + (f.action === 'cheer' ? drift / 3.2 : 0));
  }
  pose.hTurn = (pose.hTurn ?? 0) * (1 - energy) + look * .71;
  pose.cTurn = (pose.cTurn ?? 0) + look * .29;
  if (f.action === 'cheer') pose.mouth = .3 + energy * .6;
  return pose;
}
