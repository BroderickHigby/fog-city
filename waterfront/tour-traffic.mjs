import { MAX_LANE_WIDTH_M } from '../src/sim/roads.ts';
import { pedestrianSpeedLimit } from './promenade/crosswalks.mjs';

// The offsets use the same lane centres as the itinerary. A two-way centreline
// is a hard boundary, including on streets with an odd number of marked lanes.
function adjacentLanes(route, s) {
  const street = route.street(s), home = route.lane(s);
  const count = street.lanes ?? 2, width = Math.min(MAX_LANE_WIDTH_M, street.width / count);
  if (width < 2.7 || (street.oneway ? count < 2 : count < 4)) return [];
  const bound = (street.oneway ? count : Math.floor(count / 2) * 2) * width / 2;
  return [home - width, home + width].filter(lane =>
    Math.abs(lane) <= bound - width / 2 + .01 && (street.oneway || lane > 0));
}

function trafficAround(route, s, car, vehicles, parked) {
  const nearby = [];
  for (const group of [vehicles, parked]) {
    for (const vehicle of group) {
      const other = vehicle.state;
      if (Math.abs(other.x - car.x) > 90 || Math.abs(other.z - car.z) > 90) continue;
      const pos = route.nearest(other.x, other.z);
      if (Math.abs(pos.s - s) > 90 || pos.dist > route.street(pos.s).width / 2 + 2) continue;
      const heading = other.heading - route.at(pos.s).heading;
      nearby.push({
        vehicle, along: pos.s - s, lane: pos.d, alignment: Math.cos(heading),
        forward: other.speed * Math.cos(heading), sideways: other.speed * Math.sin(heading),
      });
    }
  }
  return nearby;
}

function clearLane(lane, traffic, speed) {
  return traffic.every(({vehicle, along, lane: d, forward, sideways}) => {
    const clearance = vehicle.model.totalWidthM / 2 + 1.2;
    const end = d + sideways * 2.8;
    if (Math.min(d, end) > lane + clearance || Math.max(d, end) < lane - clearance) return true;
    const gap = vehicle.model.lengthM / 2 + 2.4 + 3;
    const predicted = along + (forward - speed) * 2.8;
    return Math.min(along, predicted) > gap + speed * .55 || Math.max(along, predicted) < -gap;
  });
}

export function createTourPassing(kerbCarsNear = null) {
  let target = null, offset = 0, side = 0, clock = 0, passes = 0;
  function reset() { target = null; offset = 0; side = 0; clock = 0; }
  function update(route, pos, car, vehicles, parked, people, stop, dt) {
    const s = pos.s, home = route.lane(s);
    clock -= dt;
    if (clock <= 0) {
      clock = .22;
      const lanes = adjacentLanes(route, s);
      if (lanes.length || target) {
        const traffic = trafficAround(route, s, car, vehicles, parked);
        const heading = route.at(s).heading;
        const horizon = Math.max(55, car.speed * 4.3);
        const clearRoad = lane => ![12, 29, horizon].some(distance => {
          const p = route.at(s + distance);
          return Math.cos(p.heading - heading) < .93 || !adjacentLanes(route, p.s).some(d => Math.abs(d - lane) < .4);
        });
        if (target) {
          const lead = traffic.find(v => v.vehicle === target);
          const passed = !lead || lead.along < -9;
          const mustMerge = !clearRoad(home + side) || (stop && stop.s - s < 48);
          if ((passed || mustMerge) && clearLane(home, traffic, car.speed)) {
            if (passed) passes++;
            target = null;
            side = 0;
          }
        } else if (Math.abs(offset) < .05 && Math.abs(pos.d - home) < 1.35 &&
                   (stop?.s ?? route.length) - s > horizon && Math.cos(car.heading - heading) > .95) {
          const lead = traffic.filter(v => v.along > 7 && v.along < Math.max(34, car.speed * 2.9) &&
            Math.abs(v.lane - home) < 1.6 && v.alignment > .85 && v.forward < 18.5)
            .sort((a, b) => a.along - b.along)[0];
          if (lead && pedestrianSpeedLimit(car, people, 24) === 24) {
            for (const lane of lanes) {
              const candidate = {...route.at(s, lane), speed: car.speed};
              if (!clearRoad(lane) || !clearLane(lane, traffic, car.speed) ||
                  pedestrianSpeedLimit(candidate, people, 24) < 24) continue;
              target = lead.vehicle;
              side = lane - home;
              break;
            }
          }
        }
      }
    }
    // The target changes at traffic-decision frequency. The steering target
    // travels across the lane continuously at the physics timestep.
    const step = 1.65 * dt;
    offset += Math.max(-step, Math.min(step, side - offset));
    // Braking as a left turn ends can swing the nose into the first parked car (Prado to Scott).
    // For the first six metres aim 40 cm inside this lane, only with a row at the outside of the turn.
    if (kerbCarsNear && offset === 0 && home >= 1.7 && !route.street(s).oneway &&
        Math.sin(route.at(s).heading - route.at(Math.max(0, s - 6)).heading) < -.85) {
      const row = route.at(s + 6, route.street(s).width / 2 - 1.2);
      if (kerbCarsNear(row, 6).length) return home - .4;
    }
    return home + offset;
  }
  return { update, reset, info: () => ({ vehicle: target?.id ?? null, offset, completed: passes }) };
}
