// The solid pieces of the city's own places along the drive, as the web game's cab meets them:
// main.js nearbyObjects asks, after the street furniture kit and before the roadside, `...westBluff.nearby(point),
// ...lagoonWalk.nearby(point), ...turnaround.nearby(point), ...hydePier.nearby(point), ...bakeryCourt.nearby(point),
// ...wharfWheels.nearby(point), ...skyStarBoarding.nearby(point), ...pier41Plaza.nearby(point),
// ...littleEmbarcadero.nearby(point)`. Each place's nearby is mirrored here word for word (the drift
// guard pins each one in its file), on the circles the slice carries from the place as the game made
// it (tools/game-places.mjs, export-slice.mjs placeContactsRecord, which fails unless these lists equal
// the game's own at every point 2 m along the drive's ways and 1 m across, out to where it turns the
// cab back).
//
// West Bluff's shop door is the game's own: marine-drive/shop-visitor.js runs here as it runs there,
// its visitor walking in and out and opening the leaf, stepped once a tick with the cab
// (main.js `westBluff.tick(walking.player ?? car,car,walking.player,DT)`), so the leaf's circles stand
// where its angle puts them; its visitor is among the circles as in the game (a person, whom the
// car's own list leaves out, main.js `nearbyObjects(car).filter(o => !o.person)`). Neither is drawn
// (the scenery shows the hut's door closed). Not carried: the lagoon walk's own walkers (people,
// whom the car steps round; not drawn either).
import { shopVisitor } from '../../waterfront/marine-drive/shop-visitor.js';

/** main.js nearbyObjects' order of the places. */
export const PLACE_ORDER = Object.freeze(['westBluff', 'lagoonWalk', 'turnaround', 'hydePier', 'bakeryCourt', 'wharfWheels', 'skyStarBoarding', 'pier41Plaza', 'littleEmbarcadero']);

const NONE = Object.freeze([]);

/**
 * The places from the slice's record (null: none, an older slice): { nearby(point) }, the circles a
 * car meets near `point` ({ x, z }) in main.js's order, each list the game's own.
 */
export function createPlaceContacts(record, { ground = () => 0 } = {}) {
  if (!record) return { nearby: () => [], step() {} };
  const P = record.places;

  // marine-drive/west-bluff.js: grid() with `key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8)`, its
  // obstacles' cells as the slice carries them
  const bluffCells = new Map(P.westBluff.cells.map(([k, list]) => [k, list]));
  const bluffKey = (x, z) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);
  const obstacles = { get: (x, z) => bluffCells.get(bluffKey(x, z)) ?? NONE };
  // (west-bluff.js: `const shop=shopVisitor((x,z)=>deckAt(x,z)??ground(x,z),hut.setDoor);`: the visitor's
  // height alone takes the ground, and the door's drawing is the hut's, not drawn here)
  const shop = shopVisitor(ground, () => {});
  function westBluff({ x, z }) {
    if (x < -7415 || x > -6660 || z < -1741 || z > -1382) return NONE;
    const close = shop.nearby({ x, z });
    for (let i = Math.floor((x - 5) / 8); i <= Math.floor((x + 5) / 8); i++)
      for (let j = Math.floor((z - 5) / 8); j <= Math.floor((z + 5) / 8); j++)
        for (const obstacle of obstacles.get(i * 8, j * 8))
          if (Math.abs(x - obstacle.x) < 5 && Math.abs(z - obstacle.z) < 5) close.push(obstacle);
    return close;
  }

  // fishermans-wharf/lagoon-walk.js (its walkers, `people.filter(close).map(...)`, are not carried)
  const envelope = P.lagoonWalk.envelope;
  const inArea = ({ x, z }) => x >= -2152 && x <= -1984 && z >= -1515 && z <= -1377;
  function lagoonWalk(point) {
    if (!inArea(point)) return NONE;
    const close = (p) => Math.abs(p.x - point.x) < 6 && Math.abs(p.z - point.z) < 6;
    return envelope.filter(close);
  }

  // hyde-pier/park-sign.js nearby, the turnaround's entrance
  const ring = P.turnaround.entrance.ring, s = P.turnaround.entrance.sign;
  const box = ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  const entrance = {
    nearby(p) {
      if (p.x < box[0] - 5 || p.x > box[2] + 5 || p.z < box[1] - 5 || p.z > box[3] + 5) return [];
      const out = [];
      for (let i = 0; i < 4; i++) {
        const a = ring[i], b = ring[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
        out.push({ x: a[0] + t * dx, z: a[1] + t * dz, r: 0.12, person: false });
      }
      // (`const [sx, sz] = bedPoint(...)`: the sign's place as the game made it)
      const [sx, sz] = s;
      out.push({ x: sx, z: sz, r: 0.3, person: false });
      return out;
    },
  };
  // hyde-pier/turnaround.js nearby
  const fixed = P.turnaround.fixed, fence = P.turnaround.fence;
  function turnaround(p) {
    if (p.x < -2449 || p.x > -2381 || p.z < -1313 || p.z > -1244) return entrance.nearby(p);
    const out = fixed.filter((o) => Math.abs(p.x - o.x) < 7 && Math.abs(p.z - o.z) < 7);
    for (const [a, b, r] of fence) {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
      const x = a[0] + t * dx, z = a[1] + t * dz; if (Math.hypot(p.x - x, p.z - z) < 4) out.push({ x, z, r, person: false });
    }
    out.push(...entrance.nearby(p));
    return out;
  }

  // hyde-pier/pier.js nearby
  const pierObstacles = P.hydePier.obstacles, barriers = P.hydePier.barriers;
  function hydePier(p) {
    if (p.x < -2577 || p.z < -1644 || p.x > -2371 || p.z > -1360) return NONE;
    const out = pierObstacles.filter((o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6);
    for (const { a, b, r } of barriers) {
      if (p.x < Math.min(a[0], b[0]) - 5 || p.x > Math.max(a[0], b[0]) + 5 || p.z < Math.min(a[2], b[2]) - 5 || p.z > Math.max(a[2], b[2]) + 5) continue;
      const dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[2]) * dz) / (dx * dx + dz * dz)));
      out.push({ x: a[0] + t * dx, z: a[2] + t * dz, r, person: false });
    }
    return out;
  }

  // pier45/bakery-court.js nearby
  const courtFixed = P.bakeryCourt.fixed;
  function bakeryCourt(p) {
    if (p.x < -1892 || p.x > -1852 || p.z < -1474 || p.z > -1449) return NONE;
    return courtFixed.filter((o) => Math.abs(p.x - o.x) < 6.5 && Math.abs(p.z - o.z) < 6.5);
  }

  // pier45/wharf-wheels.js nearby (its one post, the same each time)
  const SIGN = P.wharfWheels.sign, signPost = P.wharfWheels.signPost;
  const wharfWheels = (point) => (Math.abs(point.x - SIGN.x) < 7 && Math.abs(point.z - SIGN.z) < 7 ? [signPost] : NONE);

  // pier45/skystar-boarding.js nearby
  const WHEEL = P.skyStarBoarding.wheel, circles = P.skyStarBoarding.circles;
  function skyStarBoarding(p) {
    if (Math.abs(p.x - WHEEL.x) > 39 || Math.abs(p.z - WHEEL.z) > 26) return NONE;
    return circles.filter((b) => Math.abs(p.x - b.x) < 7 && Math.abs(p.z - b.z) < 7);
  }

  // pier41/plaza.js nearby
  const plaza = P.pier41Plaza.obstacles;
  function pier41Plaza(point) {
    if (point.x < -1660 || point.x > -1580 || point.z < -1502 || point.z > -1450) return NONE;
    return plaza.filter((p) => Math.abs(point.x - p.x) < 7 && Math.abs(point.z - p.z) < 7);
  }

  // pier45/little-embarcadero.js nearby
  const little = P.littleEmbarcadero.obstacles;
  function littleEmbarcadero(p) {
    if (p.x < -1806 || p.x > -1682 || p.z < -1508 || p.z > -1478) return NONE;
    return little.filter((o) => Math.abs(o.x - p.x) < 7 && Math.abs(o.z - p.z) < 7);
  }

  const asks = [westBluff, lagoonWalk, turnaround, hydePier, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero];
  return {
    /** main.js nearbyObjects' part of the places, in its order. */
    nearby(point) {
      let out = null;
      for (const ask of asks) {
        const got = ask(point);
        if (got.length) (out ??= []).push(...got);
      }
      return out ?? NONE;
    },
    /** One tick of the places that move (main.js step: `westBluff.tick(walking.player ?? car,car,walking.player,DT)`, no one on foot). */
    step(car, dt) { shop.step(car, car, undefined, dt); },
    /** West Bluff's shop: its visitor and door (shop-visitor.js info). */
    shop: () => shop.info(),
    /** Each place's own answer (for the checks). */
    each: { westBluff, lagoonWalk, turnaround, hydePier, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero },
  };
}
