// Collision shapes use the same body dimensions as the renderer.
// Curb weights are representative of the five vehicle classes.
import { bodyAfter, spinKick, CAR } from '../src/sim/car.ts';
import specs from '../src/render/vehicle-models.json' with { type: 'json' };
import sportsFamilies from './sports-families.json' with { type: 'json' };

const curbMassKg = {
  'compact-hatch': 1130,
  sedan: 1480,
  'utility-suv': 2050,
  'short-pickup': 1940,
  'cargo-van': 2270,
};
const equippedModels = [
  {id:'surf-wagon', base:'utility-suv', heightM:2.033, mass:2075},
  {id:'service-van', base:'cargo-van', heightM:2.349, mass:2310},
].map(({id,base,heightM,mass})=>{
  const body=specs.find(model=>model.id===base);
  return {...body,id,heightM,mass,url:'models/waterfront-fleet/'+id+'.glb'};
});
const withBody = (model) => ({
  ...model,
  mass: model.mass ?? curbMassKg[model.id],
  dimensions: {
    halfLength: model.lengthM / 2,
    halfWidth: model.bodyWidthM / 2,
    bodyHeight: model.heightM,
  },
});
export const streetVehicles = [...specs,...equippedModels].map(withBody);
// Two open two-seat sports cars (waterfront/sports-cars.mjs). They are kept out of
// streetVehicles, so the `% length` picks of traffic and the other parked sets stay as
// they are: only createParked chooses them, rarely, and the player can drive them.
export const sportsVehicles = sportsFamilies.map((model) => withBody({ ...model, sports: true }));

// A cab's lower bumper can pass above a parked or moving roof after a ramp launch.
export function overlapsVehicleHeight(vehicle, cab) {
  const roof = vehicle.state.y + vehicle.model.dimensions.bodyHeight;
  return !(cab.y > roof + .08 || vehicle.state.y > cab.y + CAR.bodyHeight + .08);
}

export function vehicleCircles(vehicle) {
  const { x, z, heading } = vehicle.state;
  const { halfLength, halfWidth: r } = vehicle.model.dimensions;
  const along = halfLength - r,
    s = Math.sin(heading),
    c = Math.cos(heading);
  return [-along, 0, along].map((a) => ({ x: x + a * s, z: z - a * c, r, person: false }));
}

export function vehicleBody(vehicle) {
  const c = vehicle.state,
    s = Math.sin(c.heading),
    co = Math.cos(c.heading),
    d = vehicle.model.dimensions;
  return {
    key: vehicle.id,
    mass: vehicle.model.mass,
    x: c.x,
    z: c.z,
    vx: s * c.speed + co * c.lateral,
    vz: -co * c.speed + s * c.lateral,
    box: { heading: c.heading, hl: d.halfLength, hw: d.halfWidth },
    // (for a walker standing on it or holding on: waterfront/foot-moves)
    y: c.y ?? 0,
    kind: vehicle.model.sports ? 'sports' : vehicle.model.id,
    height: d.bodyHeight,
  };
}

export function receiveVehicleImpulse(vehicle, hit) {
  const c = vehicle.state,
    body = vehicle.body,
    after = bodyAfter(body, hit),
    s = Math.sin(c.heading),
    co = Math.cos(c.heading);
  const jx = (after.vx - body.vx) * body.mass,
    jz = (after.vz - body.vz) * body.mass;
  const inertia = (vehicle.model.lengthM ** 2 + vehicle.model.bodyWidthM ** 2) / 12;
  return {
    ...c,
    speed: s * after.vx - co * after.vz,
    lateral: co * after.vx + s * after.vz,
    yawRate: c.yawRate + spinKick(body.mass, inertia, hit.x - c.x, hit.z - c.z, jx, jz),
  };
}
