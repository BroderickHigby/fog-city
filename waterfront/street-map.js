import { MapAtlas, paintAtlas } from '../src/ui/map-atlas.ts';
import { pointInPolygon } from '../src/sim/world.ts';
import coastSites from './landscape/surfaces.json' with { type: 'json' };
import fortMason from './landscape/fort-mason/surfaces.json' with { type: 'json' };
const coast = [...coastSites, ...fortMason];

const SIZE = 768,
  SCALE = 1.12,
  RADIUS = SIZE / (2 * SCALE);
// (frame test, 2026-12-03) The map is painted in north-up tiles of TILE_M metres, a few milliseconds each,
// at most TILE_BUDGET_MS of them per frame (at least one), nearest first, plus a ring ahead of the cab.
// Before, the whole 768 px sheet was painted again every 66 m and at every turn (0.85 rad of heading):
// 120 to 130 ms in one frame on the cloud CPU, a stutter at each corner on a MacBook Air. Only the street
// names are still painted on the old trigger (a cheap layer, upright for the heading).
const TILE_M = 100,
  PAD_M = 2, // tiles overlap by 2 PAD_M, so no seam shows where two meet
  TILE_PX = Math.round((TILE_M + 2 * PAD_M) * SCALE),
  TILE_BUDGET_MS = 2.5,
  MAX_TILES = 96;
const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const COAST_FILL = { meadow: '#314537', wetland: '#26424c', sand: '#494738' };

export function createStreetMap({ world, roads, boundary, districts }) {
  const atlas = new MapAtlas({ tiles: world.tiles, roads, boundary, districts });
  const sheet = document.createElement('canvas'); // street names
  sheet.width = sheet.height = SIZE;
  const ink = sheet.getContext('2d');
  const tiles = new Map(); // "ix,iz" -> canvas (insertion order: least recently drawn first)
  const spare = [];
  let cached = null,
    lastPlace = null,
    repaints = 0,
    tilePaints = 0,
    tileMs = 0;
  function paintCoast(c, cx, cz, half, px) {
    let open = false;
    for (const site of coast) {
      const [x0, z0, x1, z1] = site.bounds;
      if (cx + half < x0 || cx - half > x1 || cz + half < z0 || cz - half > z1) continue;
      if (!open) {
        c.save();
        c.translate(px / 2, px / 2);
        c.scale(px / (2 * half), px / (2 * half));
        c.translate(-cx, -cz);
        open = true;
      }
      for (const area of site.areas) {
        c.beginPath();
        for (const [i, [x, z]] of area.ring.entries()) {
          if (i) c.lineTo(x, z);
          else c.moveTo(x, z);
        }
        c.closePath();
        c.fillStyle = COAST_FILL[area.kind];
        c.fill();
      }
    }
    if (open) c.restore();
  }
  function paintTile(ix, iz) {
    const t0 = performance.now();
    const canvas = spare.pop() ?? document.createElement('canvas');
    canvas.width = canvas.height = TILE_PX;
    const c = canvas.getContext('2d');
    const cx = (ix + 0.5) * TILE_M,
      cz = (iz + 0.5) * TILE_M,
      half = TILE_M / 2 + PAD_M;
    paintAtlas(c, atlas, { x: cx, z: cz }, half, TILE_PX, 1, 0, 'base');
    paintCoast(c, cx, cz, half, TILE_PX);
    tiles.set(ix + ',' + iz, canvas);
    while (tiles.size > MAX_TILES) {
      const [key, old] = tiles.entries().next().value;
      tiles.delete(key);
      spare.push(old);
    }
    tilePaints++;
    tileMs += performance.now() - t0;
  }
  // Tiles within `reach` of the car (metres), nearest first.
  function tilesNear(car, reach) {
    const out = [];
    for (let ix = Math.floor((car.x - reach) / TILE_M); ix <= Math.floor((car.x + reach) / TILE_M); ix++)
      for (let iz = Math.floor((car.z - reach) / TILE_M); iz <= Math.floor((car.z + reach) / TILE_M); iz++) {
        const dx = Math.max(0, Math.abs((ix + 0.5) * TILE_M - car.x) - TILE_M / 2),
          dz = Math.max(0, Math.abs((iz + 0.5) * TILE_M - car.z) - TILE_M / 2);
        const d = Math.hypot(dx, dz);
        if (d <= reach) out.push({ ix, iz, d });
      }
    return out.sort((a, b) => a.d - b.d);
  }
  function paintLabels(position, heading) {
    if (
      cached &&
      Math.hypot(cached.x - position.x, cached.z - position.z) < 66 &&
      Math.abs(delta(heading - cached.heading)) < 0.85
    )
      return;
    cached = { x: position.x, z: position.z, heading };
    repaints++;
    paintAtlas(ink, atlas, position, RADIUS, SIZE, 1, heading, 'labels');
  }
  function draw(ctx, car) {
    // the minimap shows the car at (0.5 w, 0.7 h) at SCALE px per metre: what it can show is within reach
    const w = ctx.canvas?.width ?? SIZE,
      h = ctx.canvas?.height ?? SIZE;
    const reach = Math.min(RADIUS, Math.hypot(w * 0.5, h * 0.7) / SCALE + 8);
    const start = performance.now();
    const first = tiles.size === 0;
    let painted = 0;
    for (const { ix, iz, d } of tilesNear(car, reach + TILE_M)) {
      const key = ix + ',' + iz;
      let tile = tiles.get(key);
      if (!tile && (first || !painted || performance.now() - start < TILE_BUDGET_MS)) {
        paintTile(ix, iz);
        painted++;
        tile = tiles.get(key);
      }
      if (!tile) continue;
      tiles.delete(key); // (most recently used last)
      tiles.set(key, tile);
      if (d > reach) continue; // (painted ahead, not on the map yet)
      ctx.drawImage(tile, ix * TILE_M - PAD_M - car.x, iz * TILE_M - PAD_M - car.z, TILE_M + 2 * PAD_M, TILE_M + 2 * PAD_M);
    }
    paintLabels(car, car.heading);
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
  return { draw, streetAt, placeAt, info: () => ({ features: atlas.features, repaints, tiles: tiles.size, tilePaints, tileMs: Math.round(tileMs) }) };
}
