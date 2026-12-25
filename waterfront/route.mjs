// The tour follows directed DataSF street edges. Its geometry is also used by the
// minimap, curb targets, route progress and replay driver.
import { CRISSY_STOP } from './presidio/mason.mjs';
import { makePath, pathPoint, projectOnPath, MAX_LANE_WIDTH_M } from '../src/sim/roads.ts';

const stops = [
  ['n24550000', 'Ferry Building'],
  ['n25475000', 'North piers'],
  ['n26759000', 'Fort Mason'],
  ['n27014000', 'Marina Green'],
  ['n27027000', 'Presidio · Marina Gate'],
];
const preferred = new Set([
  'The Embarcadero',
  'Beach St',
  'North Point St',
  'Bay St',
  'Laguna St',
  'Buchanan St',
  'Marina Blvd',
  'Mason St',
]);
function connect(adjacency, start, end, bounds) {
  const previous = new Map(),
    best = new Map([[start, 0]]),
    open = new Set([start]);
  while (open.size) {
    let id;
    for (const candidate of open)
      if (id === undefined || best.get(candidate) < best.get(id)) id = candidate;
    if (id === end) break;
    open.delete(id);
    for (const step of adjacency.get(id) ?? []) {
      const cost = best.get(id) + step.cost;
      if (cost >= (best.get(step.to) ?? Infinity) || !inBounds(step, bounds)) continue;
      best.set(step.to, cost);
      previous.set(step.to, { from: id, step });
      open.add(step.to);
    }
  }
  const steps = [];
  for (let node = end; node !== start; ) {
    const hop = previous.get(node);
    if (!hop) throw Error('Disconnected waterfront route at ' + node);
    steps.unshift(hop.step);
    node = hop.from;
  }
  return steps;
}

const OFF_STREET = new Set(['stairs', 'path', 'freeway', 'ramp']);
/** Has the step's street a point inside the bounds? */
function inBounds({ edge, box: [x0, x1, z0, z1] }, [minX, maxX, minZ, maxZ]) {
  if (!(x1 > minX && x0 < maxX && z1 > minZ && z0 < maxZ)) return false;
  if (x0 > minX && x1 < maxX && z0 > minZ && z1 < maxZ) return true;
  for (const p of edge.points) if (p[0] > minX && p[0] < maxX && p[1] > minZ && p[1] < maxZ) return true;
  return false;
}
/**
 * Every street that a route may use, as steps from node to node, with its cost and the box of its points. Some forty
 * courses and rounds ask for it before the first picture, each with bounds of its own, so it is worked out once for a
 * list of streets (kept only as long as the browser has the memory: a new one is the same).
 */
let last = null;
function streetSteps(edges) {
  const known = last?.edges.deref() === edges && last.count === edges.length ? last.adjacency.deref() : null;
  if (known) return known;
  const adjacency = new Map();
  for (const edge of edges) {
    if (!edge.name || OFF_STREET.has(edge.kind)) continue;
    const points = edge.points, box = [Infinity, -Infinity, Infinity, -Infinity];
    let length = 0;
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i];
      if (x < box[0]) box[0] = x;
      if (x > box[1]) box[1] = x;
      if (z < box[2]) box[2] = z;
      if (z > box[3]) box[3] = z;
      if (i) length += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
    }
    if (length < 1) continue;
    const cost = length * (preferred.has(edge.name) ? 1 : 2.6);
    const add = (from, to, reverse) => {
      const steps = adjacency.get(from);
      if (steps) steps.push({ edge, to, reverse, cost, box });
      else adjacency.set(from, [{ edge, to, reverse, cost, box }]);
    };
    add(edge.a, edge.b, false);
    if (!edge.oneway) add(edge.b, edge.a, true);
  }
  last = { edges: new WeakRef(edges), count: edges.length, adjacency: new WeakRef(adjacency) };
  return adjacency;
}
export function buildItinerary(roads, waypoints = stops, bounds = [-6200,450,-1750,420]) {
  const adjacency = streetSteps(roads.edges);
  const edges = [],
    districts = [{ s: 0, name: waypoints[0][1] }];
  let length = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const hops = connect(adjacency, waypoints[i - 1][0], waypoints[i][0], bounds);
    for (const { edge, reverse } of hops) {
      const points = reverse ? edge.points.slice().reverse() : edge.points;
      edges.push({
        id: edge.id,
        name: edge.name,
        points,
        width: edge.widthM,
        lanes: edge.lanes,
        oneway: edge.oneway,
      });
      for (let j = 1; j < points.length; j++)
        length += Math.hypot(points[j][0] - points[j - 1][0], points[j][1] - points[j - 1][1]);
    }
    districts.push({ s: length, name: waypoints[i][1] });
  }
  return { edges, districts, attribution: roads.attribution };
}

const ballparkStops = [
  ['n24572000', 'Ferry Building'],
  ['n24545000', 'Rincon Park'],
  ['n23597000', 'South Beach Harbor'],
  ['n23799000', 'Oracle Park'],
];

export function makeBallparkRoute(roads, returning = false) {
  const points = returning ? ballparkStops.slice().reverse() : ballparkStops;
  return makeRoute(buildItinerary(roads, points, [-600,1000,-550,2300]));
}

export function makeReturnRoute(roads) {
  return makeRoute(buildItinerary(roads, [CRISSY_STOP, ...stops.slice().reverse()]));
}

export function makeRoute(itinerary) {
  const xs = [],
    zs = [],
    streets = [];
  let length = 0;
  for (const edge of itinerary.edges) {
    streets.push({
      s: length,
      name: edge.name,
      width: edge.width,
      lanes: edge.lanes,
      oneway: edge.oneway,
      id: edge.id,
    });
    for (const [x, z] of edge.points) {
      if (xs.length) {
        const distance = Math.hypot(x - xs.at(-1), z - zs.at(-1));
        if (distance < 0.001) continue;
        length += distance;
      }
      xs.push(x);
      zs.push(z);
    }
  }
  const path = makePath(xs, zs);
  function at(s, offset = 0) {
    const p = pathPoint(path, s);
    return {
      x: p.x - p.tz * offset,
      z: p.z + p.tx * offset,
      heading: Math.atan2(p.tx, -p.tz),
      s: Math.max(0, Math.min(length, s)),
    };
  }
  function street(s) {
    for (let i = streets.length - 1; i > 0; i--) if (s >= streets[i].s) return streets[i];
    return streets[0];
  }
  function lane(s) {
    const e = street(s),
      lanes = Math.max(1, e.lanes ?? 2),
      laneWidth = Math.min(MAX_LANE_WIDTH_M, e.width / lanes);
    // The centre lane of a three-lane one-way street is offset zero; the
    // centre stripe on a two-way street separates the opposing traffic.
    if (e.oneway) return lanes % 2 === 1 ? 0 : laneWidth * 0.5;
    return lanes === 1 ? Math.min(1.25, e.width * 0.18) : Math.min(laneWidth * 0.5, e.width * 0.25);
  }
  return {
    path,
    length,
    streets,
    districts: itinerary.districts,
    at,
    /** The centre line itself at metre s: { x, z, tx, tz }. `at` is this point moved sideways by its offset. */
    point: (s) => pathPoint(path, s),
    street,
    lane,
    nearest: (x, z) => projectOnPath(path, x, z),
  };
}
