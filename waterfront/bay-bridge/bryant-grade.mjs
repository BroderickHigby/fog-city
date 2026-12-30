// DataSF CNN 3277000 and USGS 3DEP bare-earth cross sections. Bryant climbs
// beside Delancey. The elevated roadway disappears from the DEM over a short
// span near x=241; continue the upper street's grade between its two abutments.
// Each station is [x, z, Bryant pavement, lower-side ground], in local metres.
import { arcLengths, pointAt, project, smoothstep } from '../marine-drive/corridor.mjs';
import { refineStreetFieldSteps } from '../marine-drive/field.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export const bryantSections = [
  [344.98,1034.62,3.51,3.51], [318.9,1060.9,4.67,4.09],
  [292.88,1087.14,7.09,4.7], [266.83,1113.4,9.40,5.15],
  [240.78,1139.66,11.78,5.67], [225.92,1160.45,13.15,6.12],
  [211.28,1180.93,14.62,6.40], [198.44,1195.71,15.84,6.43],
  [185.59,1210.49,16.98,8.41], [161,1233.39,18.94,15.60], [139.27,1253.63,19.02,18.64],
];
const stations = arcLengths(bryantSections);
export const delanceySections = [[250.42,1230.84,5.55],[225.29,1205.72,6.02],[223.22,1190.42,6.24],
  [224.88,1179,6.29],[252.63,1143.61,5.55],[305.61,1090.74,4.51],[355.32,1041.13,3.62]];
const lowerStations = arcLengths(delanceySections);
const source = new WeakMap();
const wallOffset = 7.8;

function heightAt(samples, distances, s, column) {
  let i = 1;
  while (i < distances.length - 1 && s > distances[i]) i++;
  const u = (s - distances[i - 1]) / (distances[i] - distances[i - 1]);
  return samples[i - 1][column] + u * (samples[i][column] - samples[i - 1][column]);
}

// Farther than this from a street's line its weight in `terrace` is exactly zero: 20 m to the side of
// Bryant (13 + 7) and 10 m past its end, 7 m from Delancey. Only one point in five of the box below is
// nearer, so ask in strips first, before the two projections.
const STRIP = 8;
function nearStrips(points, reach) {
  const strips = new Map();
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    for (let row = Math.floor((Math.min(az, bz) - reach) / STRIP); row <= Math.floor((Math.max(az, bz) + reach) / STRIP); row++) {
      // The part of the segment that a point of this strip can be near.
      const z0 = row * STRIP - reach, z1 = (row + 1) * STRIP + reach;
      const f0 = bz === az ? 0 : Math.max(0, Math.min(1, Math.min((z0 - az) / (bz - az), (z1 - az) / (bz - az))));
      const f1 = bz === az ? 1 : Math.max(0, Math.min(1, Math.max((z0 - az) / (bz - az), (z1 - az) / (bz - az))));
      const x0 = ax + (bx - ax) * f0, x1 = ax + (bx - ax) * f1, span = strips.get(row) ?? [Infinity, -Infinity];
      strips.set(row, [Math.min(span[0], x0 - reach, x1 - reach), Math.max(span[1], x0 + reach, x1 + reach)]);
    }
  }
  return strips;
}
const bryantStrips = nearStrips(bryantSections, Math.hypot(20, 10) + 0.1), delanceyStrips = nearStrips(delanceySections, 7.1);
const within = (strips, x, row) => { const span = strips.get(row); return Boolean(span) && x >= span[0] && x <= span[1]; };

function terrace(x, z, base) {
  if (x < 116 || x > 377 || z < 1010 || z > 1280) return { y: base };
  const row = Math.floor(z / STRIP);
  if (!within(bryantStrips, x, row) && !within(delanceyStrips, x, row)) return { y: base };
  const q = project(bryantSections, stations, x, z);
  const upper = heightAt(bryantSections, stations, q.s, 2);
  const lower = heightAt(bryantSections, stations, q.s, 3);
  // Set the back edge of the earth a little inside the vertical retaining
  // face. Its concrete coping covers the last metre at the top.
  const split = smoothstep(wallOffset - 2.60, wallOffset - 1.35, q.d);
  const level = upper + (lower - upper) * split;
  const width = q.d < 0 ? 10 : 13;
  const weight = (1 - smoothstep(width, width + 7, Math.abs(q.d))) * (1 - smoothstep(0, 10, q.beyond));
  let y = base + weight * (level - base);
  const l = project(delanceySections, lowerStations, x, z);
  const streetWeight = (1 - smoothstep(4.0, 7, l.dist)) * (1 - smoothstep(0, 8, l.beyond));
  // At the tightest point, only the lower side can belong to Delancey.
  y += streetWeight * (q.dist > 18 ? 1 : split) * (heightAt(delanceySections, lowerStations, l.s, 2) - y);
  return { y };
}

/** How much of the ground here is this place's own (1: all of it), for a grade that comes later (road-level/). */
export function bryantShare(x, z) {
  if (x < 116 || x > 377 || z < 1010 || z > 1280) return 0;
  const q = project(bryantSections, stations, x, z), l = project(delanceySections, lowerStations, x, z), width = q.d < 0 ? 10 : 13;
  return Math.max((1 - smoothstep(width, width + 7, Math.abs(q.d))) * (1 - smoothstep(0, 10, q.beyond)), (1 - smoothstep(4, 7, l.dist)) * (1 - smoothstep(0, 8, l.beyond)));
}

function offsetPoint(p, distance) {
  return [p.x + p.dz * distance, p.z - p.dx * distance];
}

// Use the same stations and coping line for the visual wall and the solid the
// taxi meets. A miter at each bend keeps the skins watertight.
// Include the measured bends in the station list. Offsetting their bisectors makes the two
// sides of each joint meet even where the two streets begin to diverge.
const samples = new Set(stations);
for(let s=0;s<stations.at(-1);s+=3)samples.add(s);
const wall = [...samples].sort((a,b)=>a-b).flatMap(s=>{
  const high=heightAt(bryantSections,stations,s,2), low=heightAt(bryantSections,stations,s,3);
  if(high-low<.55)return [];
  const p=pointAt(bryantSections,stations,s);
  const from=pointAt(bryantSections,stations,s-.1), to=pointAt(bryantSections,stations,s+.1);
  const norm=Math.hypot(from.dx+to.dx,from.dz+to.dz)||1;
  const dx=(from.dx+to.dx)/norm, dz=(from.dz+to.dz)/norm, miter=1/(from.dx*dx+from.dz*dz);
  const offset=d=>offsetPoint({...p,dx:dx*miter,dz:dz*miter},d);
  return [{s,edge:offset(wallOffset),back:offset(wallOffset-3.20),inner:offset(wallOffset-.22),
    toe:offset(wallOffset+.55),high,low}];
});
export const bryantWall = wall;
const barriers = wall.slice(1).map((b,i) => {
  const a = wall[i];
  return {id:'bryant-parapet-'+i,footprint:[a.edge,b.edge,b.inner,a.inner],
    baseY:Math.min(a.low,b.low)-0.35,topY:Math.max(a.high,b.high)+1.04};
});

export function correctBryantCollider(tile) { return runSteps(bryantTile(tile)); }
/** The steps in which the tile gets its two streets (air-perf/steps.mjs); any other tile as it is. */
export const bryantTile = (tile) => (tile?.tileId !== 't0_2' || tile.ground?.cellSizeM !== 10 ? tile : tileSteps(tile));
function* tileSteps(tile) {
  // A 2.5 m sample can place interpolated Bryant asphalt on the exposed Delancey wall.
  // A metre resolves two driveable benches; the steep interpolation stays behind the concrete.
  const result = yield* refineStreetFieldSteps(tile.ground, terrace, 1);
  source.set(result.field, { original:tile.ground, changed:result.changed });
  return {...tile, ground:result.field, buildings:[...tile.buildings,...barriers]};
}
export const bryantSource = field => source.get(field);
