import { MapAtlas, paintAtlas } from '../src/ui/map-atlas.ts';
import { pointInPolygon } from '../src/sim/world.ts';
import coastSites from './landscape/surfaces.json' with { type: 'json' };
import fortMason from './landscape/fort-mason/surfaces.json' with { type: 'json' };
const coast = [...coastSites, ...fortMason];

const SIZE = 768,
  SCALE = 1.12,
  RADIUS = SIZE / (2 * SCALE);
const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createStreetMap({ world, roads, boundary, districts }) {
  const atlas = new MapAtlas({ tiles: world.tiles, roads, boundary, districts });
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = SIZE;
  const ink = sheet.getContext('2d');
  let cached = null,
    lastPlace = null,
    repaints = 0;
  function paint(position, heading) {
    if (
      cached &&
      Math.hypot(cached.x - position.x, cached.z - position.z) < 66 &&
      Math.abs(delta(heading - cached.heading)) < 0.85
    )
      return;
    cached = { x: position.x, z: position.z, heading };
    repaints++;
    paintAtlas(ink, atlas, position, RADIUS, SIZE, 1, heading);
    ink.save();
    ink.translate(SIZE / 2, SIZE / 2);
    ink.rotate(-heading);
    ink.scale(SCALE, SCALE);
    ink.translate(-position.x, -position.z);
    for (const site of coast) {
      const [x0, z0, x1, z1] = site.bounds;
      if (
        position.x + RADIUS < x0 ||
        position.x - RADIUS > x1 ||
        position.z + RADIUS < z0 ||
        position.z - RADIUS > z1
      )
        continue;
      for (const area of site.areas) {
        ink.beginPath();
        for (const [i, [x, z]] of area.ring.entries()) {
          if (i) ink.lineTo(x, z);
          else ink.moveTo(x, z);
        }
        ink.closePath();
        ink.fillStyle = { meadow: '#314537', wetland: '#26424c', sand: '#494738' }[area.kind];
        ink.fill();
      }
    }
    ink.restore();
  }
  function draw(ctx, car) {
    paint(car, car.heading);
    ctx.save();
    ctx.translate(cached.x - car.x, cached.z - car.z);
    ctx.rotate(cached.heading);
    ctx.drawImage(sheet, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
    ctx.restore();
  }
  function streetAt(car) {
    let best = Infinity,
      street = null;
    for (const road of atlas.query([car.x - 65, car.z - 65, car.x + 65, car.z + 65])) {
      if (road.kind !== 'road' || !road.name) continue;
      // Fort Point and Marine Drive pass beneath the elevated US-101 approach.
      if (car.x < -6650 && car.x > -7600 && car.z < -1180 && car.z > -1900
        && car.y < 24 && /(?:hwy|highway|us)[ -]?101|golden gate bridge/i.test(road.name)) continue;
      for (let i = 1; i < road.points.length; i++) {
        const [x, z] = road.points[i - 1],
          [bx, bz] = road.points[i],
          dx = bx - x,
          dz = bz - z;
        const t = Math.max(
          0,
          Math.min(1, ((car.x - x) * dx + (car.z - z) * dz) / (dx * dx + dz * dz || 1)),
        );
        const distance = Math.hypot(x + t * dx - car.x, z + t * dz - car.z);
        if (distance < best && distance < 65) {
          best = distance;
          street = distance < road.width * .5 + 4 ? road.name : 'Near ' + road.name;
        }
      }
    }
    return street;
  }
  function placeAt(car) {
    if (lastPlace && Math.hypot(car.x - lastPlace.x, car.z - lastPlace.z) < 30) return lastPlace.place;
    const district = districts?.districts.find((d) =>
      d.polygons.some(
        ([outer, ...holes]) =>
          pointInPolygon(car.x, car.z, outer) && !holes.some((h) => pointInPolygon(car.x, car.z, h)),
      ),
    );
    lastPlace = { x: car.x, z: car.z, place: district?.name ?? 'San Francisco' };
    return lastPlace.place;
  }
  return { draw, streetAt, placeAt, info: () => ({ features: atlas.features, repaints }) };
}
