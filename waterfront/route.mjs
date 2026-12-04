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
function connect(adjacency, start, end) {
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
      if (cost >= (best.get(step.to) ?? Infinity)) continue;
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

export function buildItinerary(roads, waypoints = stops, bounds = [-6200,450,-1750,420]) {
  const adjacency = new Map();
  const [minX,maxX,minZ,maxZ]=bounds;
  for (const edge of roads.edges) {
    if (!edge.name || ['stairs', 'path', 'freeway', 'ramp'].includes(edge.kind)) continue;
    if (!edge.points.some(([x, z]) => x > minX && x < maxX && z > minZ && z < maxZ)) continue;
    const points = edge.points,
      length = points
        .slice(1)
        .reduce((s, p, i) => s + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
    if (length < 1) continue;
    const cost = length * (preferred.has(edge.name) ? 1 : 2.6);
    const add = (from, to, reverse) => {
      if (!adjacency.has(from)) adjacency.set(from, []);
      adjacency.get(from).push({ edge, to, reverse, cost });
    };
    add(edge.a, edge.b, false);
    if (!edge.oneway) add(edge.b, edge.a, true);
  }
  const edges = [],
    districts = [{ s: 0, name: waypoints[0][1] }];
  let length = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const hops = connect(adjacency, waypoints[i - 1][0], waypoints[i][0]);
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
  ['n23799000', 'Carpool Park'],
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
    return streets.findLast((e) => s >= e.s) ?? streets[0];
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
    street,
    lane,
    nearest: (x, z) => projectOnPath(path, x, z),
  };
}
