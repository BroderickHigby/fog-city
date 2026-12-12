// Use uninterrupted strips of the same raised pavement the taxi and the player can touch.
// Each entry selects a road edge, sidewalk side, and inclusive curb-segment indices.
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { propsNear } from '../../src/sim/props.ts';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { carBox } from '../../src/sim/car.ts';
import { circleInBoxes } from '../../src/sim/collide.ts';
import { createFerryShoppers } from './ferry-shoppers.mjs';
import { stoneTopIn } from '../curbs.mjs';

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

function sidewalkPoint(sample) {
  return [sample.x + OFFSET * sample.nx, sample.z + OFFSET * sample.nz];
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
    const line = [segments[0].a, ...segments.map((s) => s.b)].map(sidewalkPoint);
    const path = makePath(
      line.map((p) => p[0]),
      line.map((p) => p[1]),
    );
    // Recheck the continuous route when the district loads. A later frontage,
    // tree or signal change should never leave an adult walking through it.
    let clear = true;
    for (let i = 0; i <= Math.ceil(path.len / 0.4); i++) {
      const { x, z } = pathPoint(path, Math.min(path.len, i * 0.4));
      const y = stoneTopIn(segments, x, z);
      if (
        y === null ||
        circleBlockedBand(world, x, z, 0.52, y + 0.12, y + 1.9) ||
        propsNear(world, x, z, 2).some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.55)
      ) {
        clear = false;
        break;
      }
    }
    if (clear) routes.push({ id, segments, path });
  }
  return routes;
}

function start(route) {
  const id = route.id;
  const distance = route.path.len * (0.18 + (0.62 * ((id * 17) % 23)) / 22);
  const { x, z, tx, tz } = pathPoint(route.path, distance);
  const direction = id % 2 ? 1 : -1;
  return {
    route,
    distance,
    direction,
    wait: 0,
    pace: 0.98 + 0.12 * (id % 5),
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
    },
  };
}

export function createNeighborhoodWalkers(stream, world, { apronHeight } = {}) {
  const shoppers = createFerryShoppers(world, apronHeight);
  const districts = RESIDENT_BLOCKS.map((block) => ({ block, walks: null }));
  let visible = [];
  function reset() {
    shoppers.reset();
    for (const district of districts)
      if (district.walks) district.walks = district.walks.map((w) => start(w.route));
    visible = [];
  }
  function step(focus, car, player, dt) {
    visible = [];
    const bodies = [carBox(car)];
    const occupied = (x, z) =>
      circleInBoxes(x, z, RADIUS + 0.15, bodies) ||
      (player && Math.hypot(player.x - x, player.z - z) < 0.72);
    for (const district of districts) {
      const { block } = district;
      if (Math.abs(focus.x - block.center[0]) > 190 || Math.abs(focus.z - block.center[1]) > 190) {
        if (district.active) for (const w of district.walks) w.person.visible = false;
        district.active = false;
        continue;
      }
      district.active = true;
      district.walks ??= residentRoutes(block, stream, world).map(start);
      for (const w of district.walks) {
        const { person, route } = w;
        // A car or player can already be on this sidewalk when it first streams in.
        if (!person.visible && occupied(person.x, person.z)) continue;
        person.visible = true;
        visible.push(person);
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
        for (let ahead = .12; ahead < Math.min(room, .85); ahead += .12) {
          const probe = pathPoint(route.path, w.distance + w.direction * ahead);
          if (occupied(probe.x, probe.z)) {
            room = ahead - .12;
            break;
          }
        }
        const target = Math.min(w.pace, Math.sqrt(3 * room));
        const pace = speed + Math.max(-2.4 * dt, Math.min(1.5 * dt, target - speed));
        const distance = Math.min(route.path.len, Math.max(0, w.distance + w.direction * pace * dt));
        const p = pathPoint(route.path, distance);
        if (occupied(p.x, p.z)) continue;
        person.v = dt > 0 ? Math.abs(distance - w.distance) / dt : 0;
        person.x = p.x;
        person.z = p.z;
        person.y = stoneTopIn(route.segments, p.x, p.z);
        person.heading = Math.atan2(p.tx * w.direction, -p.tz * w.direction);
        w.distance = distance;
        if (distance === 0 || distance === route.path.len) {
          w.direction *= -1;
          w.wait = 0.9 + 0.27 * (person.id % 5);
        }
      }
    }
    shoppers.step(focus, player, occupied, dt, visible);
    return visible;
  }
  function nearby(point) {
    return visible
      .filter((p) => Math.abs(p.x - point.x) < 7 && Math.abs(p.z - point.z) < 7)
      .map((p) => ({ id: p.id, x: p.x, z: p.z, r: RADIUS, person: true }));
  }
  return { step, reset, nearby };
}
