// Coordinates match the street wings in assets/blender/models/ferry_building.py.
// x increases to the north; depth is measured inward from the street face.
import { meshGroundHeight } from '../../src/sim/world.ts';
import { replaceFootBuilding } from '../foot-building.mjs';
import { floor, door as rearDoor, lobby as hall, crossAisle, frontLobby, backLobby,
  backDoor, doorHalf, rampEnd, near, far, end, center, southDoor, gableHalf, inMarket } from './ferry-hall-plan.mjs';
import { ferryTransform } from './plan.mjs';
import { wetaFootWalls } from './weta-foot.mjs';
import { ferryNorthStation } from './ferry-north-station.mjs';
import { addDiningPatioParts } from './ferry-dining-foot.mjs';
import { addPublicPassageParts, publicPassageProfile, withinPublicPassage } from './ferry-public-passage-foot.mjs';
import arcadeGrade from '../../assets/blender/data/north-arcade-grade.json' with { type: 'json' };
import marketGrade from '../../assets/blender/data/north-market-grade.json' with { type: 'json' };
import passageGrade from '../../assets/blender/data/north-public-passage-grade.json' with { type: 'json' };
import gottsGrade from '../../assets/blender/data/north-gotts-grade.json' with { type: 'json' };
import northContact from '../../assets/blender/data/north-arcade-contact.json' with { type: 'json' };
import returnPaving from '../../assets/blender/data/south-return-grade.json' with { type: 'json' };
import seatingGrade from '../../assets/blender/data/north-seating-grade.json' with { type: 'json' };
import seating from '../../assets/blender/data/north-seating-contact.json' with { type: 'json' };
import paired from '../../assets/blender/data/north-paired-kiosk-contact.json' with { type: 'json' };
import pairedGrade from '../../assets/blender/data/north-paired-kiosk-grade.json' with { type: 'json' };
import finalArch from '../../assets/blender/data/north-last-round-contact.json' with { type: 'json' };
import finalGrade from '../../assets/blender/data/north-last-round-grade.json' with { type: 'json' };
import market from '../../assets/blender/data/north-market-contact.json' with { type: 'json' };

const ferry = ferryTransform();
const cos = Math.cos(ferry.rotationY), sin = Math.sin(ferry.rotationY);
const facadeZ = 2.10;

// Only the public aisle and the central approach get directions, never the
// neighboring closed storefronts or the roof above the hall.
export function ferryMarketAt(player) {
  const dx = player.x - ferry.x, dz = player.z - ferry.z;
  const x = Math.abs(dx * cos - dz * sin), z = dx * sin + dz * cos;
  if (player.y > 8 || z < -15) return null;
  if (z >= rearDoor) return inMarket(x,z) ? 'Ferry Building Marketplace' : null;
  return x < 3.5 ? 'Ferry Building' : null;
}
const wingStart = -93.58, last = -22.52, pitch = (last - wingStart) / 12;
const first = wingStart + 7 * pitch, count = 5, rear = 4.57;
const pierHalf = (pitch - 4.10) / 2;

const point = (x, depth) => ferry.toWorld(x, facadeZ + depth);
const rect = (x0, x1, front, back) =>
  [point(x0, front), point(x1, front), point(x1, back), point(x0, back)];

// The accepted north-wing studies and their furniture share one authored frame.
const northPoint = (x, depth) => point(ferryNorthStation(x), depth);
const northRect = (x0, x1, front, back) => rect(ferryNorthStation(x0), ferryNorthStation(x1), front, back);
const registeredProfile = profile => profile.map(([x, depth]) => [ferryNorthStation(x), depth]);

function local([x, z]) {
  return [(x - ferry.x) * cos - (z - ferry.z) * sin,
    (x - ferry.x) * sin + (z - ferry.z) * cos - facadeZ];
}

// Splice an open gallery into its surveyed street edge, in the ring's winding.
// Leave all vertices on the other elevations and both projecting pavilions alone.
function recess(ring, profile) {
  const start = profile[0][0], end = profile.at(-1)[0];
  const uv = ring.map(local);
  const edge = uv.findIndex(([a, d], i) => {
    const [b, e] = uv[(i + 1) % uv.length];
    return Math.min(a,b) <= start && Math.max(a,b) >= end &&
      Math.abs(d) < .3 && Math.abs(e) < .3;
  });
  if (edge < 0) return ring;
  const [a, d] = uv[edge], [b, e] = uv[(edge + 1) % uv.length];
  const path = a < b ? profile : [...profile].reverse();
  const streetDepth = x => d + (e - d) * (x - a) / (b - a);
  const entry = path[0][0], exit = path.at(-1)[0];
  return [...ring.slice(0, edge + 1), point(entry, streetDepth(entry)),
    ...path.map(([x, y]) => point(x, y)), point(exit, streetDepth(exit)), ...ring.slice(edge + 1)];
}

// The five west openings share one 8.68 m deep gallery. The tower entrance
// connects to the Back Plaza through the middle of the market.
function westPavilionParts(body, grade, part) {
  const plan = body.map(local).map(([x, d]) => [x, d + facadeZ]);
  const corner = sign => plan.findIndex(([x, z]) => Math.abs(x - sign * 22.52) < .1 && z < -6.65);
  const north = corner(1), south = corner(-1);
  if (north <= 0 || south <= north || south + 1 >= body.length) return null;
  const rear = rearDoor;
  const rearPoint = (corner, side) => {
    const [x, z] = plan[corner], [otherX, otherZ] = plan[side];
    return ferry.toWorld(x + (otherX - x) * (rear - z) / (otherZ - z), rear);
  };
  // Split the pedestrian footprint along the cross aisle, preserving the
  // surveyed outer edges of both wings. Cars still meet the original shell.
  const bayEdge = plan.findIndex(([x, z], i) => x < -hall && Math.abs(z - backDoor) < .1 &&
    plan[i + 1]?.[0] > hall && Math.abs(plan[i + 1][1] - backDoor) < .1);
  if (bayEdge <= south) return null;
  const wing = sign => [
    [hall, rear], [hall, frontLobby], [crossAisle, frontLobby], [crossAisle, near],
    [end, near], [end, far], [crossAisle, far], [crossAisle, backLobby],
    [hall, backLobby], [hall, backDoor],
  ].map(([x, z]) => ferry.toWorld(sign * x, z));
  const parts = [
    part('body-north', [...body.slice(bayEdge + 1), ...body.slice(0, north),
      rearPoint(north, north - 1), ...wing(1)]),
    part('body-south', [...wing(-1).reverse(), rearPoint(south, south + 1),
      ...body.slice(south + 1, bayEdge + 1)]),
  ];
  const solid = (id, a, b, z0, z1, top, bottom) => {
    const piece = part('pavilion-' + id, rect(a, b, z0 - facadeZ, z1 - facadeZ),
      top === undefined ? undefined : grade + top);
    if (bottom !== undefined) piece.underY = grade + bottom;
    parts.push(piece);
  };
  solid('hall-floor', -hall, hall, rear, near, floor);
  solid('hall-ceiling', -hall, hall, rear, near, undefined, 5.14);
  solid('nave-floor', -end, end, near, far, floor);
  solid('nave-ceiling', -end, end, near, far, undefined, 12.9);
  solid('back-floor', -hall, hall, far, backDoor, floor);
  solid('back-ceiling', -hall, hall, far, backDoor, undefined, 5.14);
  for (const sign of [-1, 1]) {
    const side = (id, x, front, end, top) =>
      solid(id + sign, sign < 0 ? -hall : x, sign < 0 ? -x : hall, front, end, top);
    side('jamb', 3, rear, 3.10);
    side('sidelight', doorHalf, rear - .05, rear, 4.38);
    side('back-sidelight', doorHalf, backDoor - .15, backDoor, 4.38);
  }
  solid('hall-lintel', -doorHalf, doorHalf, rear - .21, rear, undefined, 3.095);
  solid('back-lintel', -doorHalf, doorHalf, backDoor - .21, backDoor, undefined, 3.095);
  solid('floor', -22.52, 22.52, -7.08, rear, .17);
  solid('ceiling', -22.52, 22.52, -7, rear, undefined, 5.14);
  solid('north-side-wall', 22.02, 22.56, -7, 2.10);
  solid('south-side-west-jamb', -22.556, -21.82, -7, -4.65);
  solid('south-side-east-jamb', -22.556, -21.82, -.25, 2.10);
  solid('south-side-lintel', -22.57, -21.76, -4.65, -.25, undefined, 5.035);

  const ends = [-22.52, -14.1, -4.7, 4.7, 14.1, 22.52];
  for (let i = 0; i < ends.length; i++) {
    const at = ends[i], last = i === ends.length - 1;
    const pier = at + (i === 0 ? .79 : last ? -.79 : 0);
    solid('column-foot-' + i, pier - 1.185, pier + 1.185, -8.11, -6.61, 3.20);
    if (i > 0 && !last) solid('crossbeam-' + i, at - .17, at + .17, -6.85, rear - .15, undefined, 4.90);
    if (last) break;
    const next = ends[i+1], center = (at + next) / 2;
    const gap = (next - at) / 2 - (i === 0 || i === 4 ? 1.08 : .96);
    solid('west-jamb-left-' + i, at, center - gap, -7, -6.15);
    solid('west-jamb-right-' + i, center + gap, next, -7, -6.15);
    // The door lights give sight into the interior through the closed glazing.
    // Their bars and paired handles project into the public gallery.
    const halfGlass = gap * .82;
    if (i !== 2) solid('rear-doors-' + i, center - halfGlass, center + halfGlass, rear - .05, rear, 4.38);
    for (let j = -2; j <= 2; j++) {
      if (i === 2 && j === 0) continue;
      const x = center + j * halfGlass / 2;
      solid('mullion-' + i + '-' + j, x - .0425, x + .0425, rear - .19, rear, 4.38);
    }
    if (i === 2) continue;
    for (const sign of [-1,1]) {
      const x = center + sign * .22;
      solid('pull-' + i + '-' + sign, x - .0225, x + .0225, rear - .24, rear, 1.325, .935);
    }
    solid('transom-' + i, center - halfGlass, center + halfGlass, rear - .21, rear, 3.205, 3.095);
  }
  for (const fraction of [.35, .72]) {
    const z = -7 + 8.68 * fraction;
    solid('long-beam-' + fraction, -22.52, 22.52, z - .095, z + .095, undefined, 5.0);
  }
  return parts;
}

// Use the two triangles the model generator draws in each paving cell. The
// original level slab shows through the low end of the measured terrain.
function pavedArea(world, xs, zs, height, fallback, frontZ = zs[0], contains) {
  const bounds = rect(xs[0], xs.at(-1), frontZ - facadeZ, zs.at(-1) - facadeZ);
  const east = bounds.map(p => p[0]), south = bounds.map(p => p[1]);
  const left = Math.min(...east), right = Math.max(...east), front = Math.min(...south), back = Math.max(...south);
  return (x, z) => {
    if (x >= left && x <= right && z >= front && z <= back) {
      const [u, depth] = local([x, z]), v = depth + facadeZ;
      if (u >= xs[0] && u <= xs.at(-1) && v >= frontZ && v <= zs.at(-1) && (!contains || contains(u, depth))) {
        const i = xs.findIndex((end, n) => n > 0 && end >= u) - 1;
        const j = zs.findIndex((end, n) => n > 0 && end >= v) - 1;
        const a = (u - xs[i]) / (xs[i + 1] - xs[i]), b = (v - zs[j]) / (zs[j + 1] - zs[j]);
        const h10 = height[j][i + 1], h01 = height[j + 1][i];
        const paving = a + b <= 1
          ? (1 - a - b) * height[j][i] + a * h10 + b * h01
          : (a + b - 1) * height[j + 1][i + 1] + (1 - b) * h10 + (1 - a) * h01;
        return Math.max(paving, meshGroundHeight(world, x, z));
      }
    }
    return fallback?.(x, z);
  };
}

function addArchSoffit(parts, overhead, id, center, radius, depth, springHeight = 3.68) {
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * i / 8, b = Math.PI * (i + 1) / 8;
    const underside = springHeight + radius * Math.sin((a + b) / 2);
    parts.push(overhead(id + '-' + i, center - radius * Math.cos(a),
      center - radius * Math.cos(b), 0, depth, underside));
  }
}

function addPendant(parts, center, depth, grade, piece) {
  for (const [name,r,low,high] of [['globe',.181,4.27,4.62], ['holder',.119,4.62,4.73], ['cord',.023,4.73,5.84]]) {
    const ring = Array.from({length:6}, (_,i) => northPoint(center+r*Math.cos(i*Math.PI/3),depth+r*Math.sin(i*Math.PI/3)));
    parts.push(piece('pendant-'+name,ring,grade+high,grade+low));
  }
}

// The through-aisle opens into the deeper seventh bay. The adjacent tenant's glass
// and the nave wall remain solid. Furnishings use the same local heights as the model.
function addSeatingBay(parts, world, grade, part) {
  const {startX: left, endX: right, backDepth: back, archHalfWidth: radius, pierDepth} = seating;
  const center = (left + right) / 2;
  const piece = (name, footprint, top, bottom) => {
    const result = part('north-seating-' + name, footprint, top);
    if (bottom !== undefined) result.underY = bottom;
    return result;
  };
  const roof = (name, a, b, front, rear, h) =>
    piece(name, northRect(a, b, front, rear), undefined, grade + h);
  parts.push(piece('left-pier', northRect(left, center - radius, 0, pierDepth)),
    piece('right-pier', northRect(center + radius, right, 0, pierDepth)),
    roof('ceiling', left, right, pierDepth, back, seating.soffitHeight));
  addArchSoffit(parts, roof, 'arch', center, radius, pierDepth);
  const ground = (x, depth) => meshGroundHeight(world, ...northPoint(x, depth));
  for (const [i, group] of seating.tableGroups.entries()) {
    const {x, depth, radius: r} = group, base = ground(x, depth), bevel = r - .055;
    const top = [[-bevel,-r],[bevel,-r],[r,-bevel],[r,bevel],[bevel,r],[-bevel,r],[-r,bevel],[-r,-bevel]]
      .map(([dx, dz]) => northPoint(x + dx, depth + dz));
    parts.push(piece('table-' + i, top, base + seating.tableHeight, base + .719));
    for (const [name, rad, high] of [['foot', .23, .08], ['stem', .043, .72]]) {
      const ring = Array.from({length: 6}, (_, k) => northPoint(x + rad * Math.cos(k * Math.PI / 3),
        depth + rad * Math.sin(k * Math.PI / 3)));
      parts.push(piece('table-' + name + '-' + i, ring, base + high));
    }
    for (const [j, seatX] of group.chairs.entries()) {
      const y = ground(seatX, depth), hw = seating.chairWidth / 2, hd = seating.chairDepth / 2;
      const id = 'chair-' + i + '-' + j;
      const rearX = seatX + Math.sign(seatX - x) * (hw - .015);
      parts.push(piece(id, northRect(seatX-hw+.009, seatX+hw-.009, depth-hd+.04, depth+hd-.04), y+.446, y+.400),
        piece(id+'-back', northRect(rearX-.015, rearX+.015, depth-hd, depth+hd), y+seating.chairHeight, y+.65));
    }
  }
  const bench = seating.wallBench, y = ground((bench.left+bench.right)/2, (bench.frontDepth+bench.rearDepth)/2);
  for (const offset of [0,.15,.30]) {
    const z=bench.frontDepth+offset;
    parts.push(piece('bench-seat-' + offset, northRect(bench.left,bench.right,z,z+.12), y+bench.seatHeight, y+.415));
  }
  for (const x of [bench.left+.18,bench.right-.18]) {
    parts.push(piece('bench-leg-' + x,northRect(x-.027,x+.027,bench.frontDepth,bench.rearDepth),y+.42),
      piece('bench-upright-' + x,northRect(x-.025,x+.025,bench.rearDepth-.04,bench.rearDepth),y+bench.backHeight,y+.42));
  }
  for (const h of [.67,.80]) {
    parts.push(piece('bench-back-' + h, northRect(bench.left,bench.right,bench.rearDepth-.060,bench.rearDepth-.050),
      y+h+.043, y+h-.043));
  }
  addPendant(parts, center, 1.48, grade, piece);
  parts.push(roof('rear-light',center-.55,center+.55,9.46,9.64,5.64));
}

// Short horizontal sections follow a sloping furniture leg to within a centimetre
// and leave the open space beneath each tabletop clear.
function addInclinedContact(parts, piece, id, x0, d0, y0, x1, d1, y1, radius) {
  for (let i = 0; i < 3; i++) {
    const f = (i + .5) / 3, x = x0 + (x1 - x0) * f, d = d0 + (d1 - d0) * f;
    parts.push(piece(id + '-' + i, x - radius, x + radius, d - radius, d + radius,
      y0 + (y1 - y0) * (i + 1) / 3, y0 + (y1 - y0) * i / 3));
  }
}

function addPairedKiosk(parts, world, grade, part) {
  const {startX, endX, bayPitch, archHalfWidth, pierDepth, backDepth} = paired;
  const piece = (name, a, b, front, back, top, bottom) => {
    const solid = part('paired-kiosk-' + name, northRect(a,b,front,back), top);
    if (bottom !== undefined) solid.underY = bottom;
    return solid;
  };
  const overhead = (id, a, b, front, back, h) => piece(id,a,b,front,back,undefined,grade+h);
  const band = (id, a, b, front, back, top, bottom) =>
    piece(id,a,b,front,back,grade+top,bottom === undefined ? undefined : grade+bottom);
  const pierHalfWidth = bayPitch / 2 - archHalfWidth;
  for (let i = 0; i <= 2; i++) {
    const x = startX + i * bayPitch;
    parts.push(piece('pier-' + i, Math.max(startX,x-pierHalfWidth),Math.min(endX,x+pierHalfWidth),0,pierDepth));
    if (i === 2) break;
    const center = x + bayPitch / 2;
    addArchSoffit(parts, overhead, 'arch-'+i, center, archHalfWidth, pierDepth);
    addPendant(parts, center, 1.48, grade, (id, ring, top, bottom) =>
      ({...part('paired-kiosk-'+id+'-'+i, ring, top), underY:bottom}));
  }
  parts.push(overhead('soffit',startX,endX,pierDepth,backDepth,paired.soffitHeight));

  const k = paired.kiosk;
  parts.push(band('counter',k.startX,k.endX,k.bodyDepth,k.backDepth,k.baseTop),
    band('ledge',k.ledgeStartX,k.ledgeEndX,k.ledgeFrontDepth,k.bodyDepth+.05,k.ledgeTop,k.ledgeUnder),
    band('roof',k.startX,k.endX,k.roofFrontDepth,k.backDepth,k.roofTop,k.roofBottom),
    band('south-end',k.startX,k.startX+.09,k.bodyDepth,k.backDepth,k.roofBottom,k.baseTop),
    band('north-end',k.endX-.09,k.endX,k.bodyDepth,k.backDepth,k.roofBottom,k.baseTop),
    band('rear',k.startX,k.endX,k.backDepth-.09,k.backDepth,k.roofBottom,k.baseTop),
    band('front-panel',k.startX,k.ledgeStartX,k.bodyDepth,5.05,k.roofBottom,k.baseTop),
    band('hatch-head',k.ledgeStartX,k.endX,k.bodyDepth,5.06,k.roofBottom,3.14),
    band('shelf-backing',71.23,74.02,7.56,7.57,3.17,1.42));
  for (const h of [1.67,2.23]) parts.push(band('work-shelf-'+h,71.23,74.02,6.54,7.52,h+.047,h));
  for (const x of [70.47,71.32,73.93,75.18]) {
    parts.push(band('hatch-post-'+x,x-.0275,x+.0275,k.bodyDepth,5.028,3.14,k.ledgeTop));
  }
  for (const [x0,x1] of [[70.50,71.29],[73.965,75.15]]) {
    parts.push(band('sidelight-'+x0,x0,x1,5.2025,5.2375,3.14,k.ledgeTop));
  }
  const t=paired.apronTable, x=(t.startX+t.endX)/2, d=(t.frontDepth+t.backDepth)/2;
  const base=meshGroundHeight(world,...northPoint(x,d));
  parts.push(piece('apron-top',t.startX,t.endX,t.frontDepth,t.backDepth,base+t.height,base+t.underside));
  for (const legX of [t.startX+.16,t.endX-.16]) {
    for (const [foot,upper] of [[t.frontDepth+.018,t.frontDepth+.09],[t.backDepth-.018,t.backDepth-.09]]) {
      addInclinedContact(parts, piece, 'trestle-'+legX+'-'+foot,legX,foot,meshGroundHeight(world,...northPoint(legX,foot)),
        legX,upper,base+t.underside,.024);
    }
    parts.push(piece('trestle-brace-'+legX,legX-.019,legX+.019,t.frontDepth+.066,t.backDepth-.066,
      base+.61,base+.57));
  }
  const sx=t.stackedSeatX, sd=t.stackedSeatDepth;
  parts.push(piece('inverted-seat',sx-t.stackedSeatWidth/2,sx+t.stackedSeatWidth/2,
    sd-t.stackedSeatLength/2,sd+t.stackedSeatLength/2,base+1.162,base+1.118),
    piece('inverted-seat-back',sx-.185,sx+.185,sd-.205,sd-.167,base+.8275,base+.7525));
  for (const side of [-1,1]) {
    addInclinedContact(parts, piece, 'seat-upright-'+side,sx+side*.17,sd-.19,base+.75,sx+side*.17,sd-.18,base+1.15,.017);
    for (const end of [-1,1]) {
      addInclinedContact(parts, piece, 'seat-leg-'+side+'-'+end,sx+side*.146,sd+end*.160,base+1.15,
        sx+side*.181,sd+end*.206,base+t.stackedSeatTop,.015);
    }
  }
}

// The kiosk-side aisle continues through the last round arch. The separate
// rectangular street entrance starts at its north end and retains its own footprint.
function addFinalRoundArch(parts, world, grade, part) {
  const {startX, endX, archHalfWidth, pierDepth, backDepth, rearSill, streetTable, pendant} = finalArch;
  const center = (startX + endX) / 2;
  const piece = (id, a, b, front, back, top, bottom) => {
    const solid = part('north-final-' + id, northRect(a, b, front, back), top);
    if (bottom !== undefined) solid.underY = bottom;
    return solid;
  };
  const overhead = (id, a, b, front, back, height) =>
    piece(id, a, b, front, back, undefined, grade + height);
  for (const [side, a, b] of [['south', startX, center-archHalfWidth], ['north', center+archHalfWidth, endX]]) {
    parts.push(piece(side + '-pier', a, b, 0, pierDepth),
      piece(side + '-foot', a, b, -.118, 0, grade + .70),
      piece(side + '-toe', a, b, -.148, 0, grade + .76, grade + .68));
  }
  const side = finalArch.northReturn;
  // The masonry return behind the doorway coincides with the existing building edge.
  parts.push(piece('turned-jamb', side.nibStartX, side.nibEndX, side.nibFrontDepth, side.nibEndDepth,
    grade + finalArch.soffitHeight),
    piece('lateral-head', side.edgeX - side.headerThickness, side.edgeX, pierDepth, side.solidFromDepth,
      grade + finalArch.soffitHeight, grade + side.doorUnder));
  addArchSoffit(parts, overhead, 'arch', center, archHalfWidth, pierDepth);
  parts.push(overhead('soffit', startX, endX, pierDepth, backDepth, finalArch.soffitHeight));
  addPendant(parts, pendant.x, pendant.depth, grade, (id, footprint, top, bottom) =>
    ({...part('north-final-' + id, footprint, top), underY: bottom}));
  const {startX: sillStart, endX: sillEnd} = rearSill;
  const window = (id, a, b, bottom, top) =>
    piece(id, a, b, 10.975, backDepth, grade + top, grade + bottom);
  parts.push(piece('rear-sill', sillStart, sillEnd, rearSill.frontDepth, rearSill.backDepth,
    grade + rearSill.top, grade + rearSill.bottom),
    piece('rear-glass', sillStart, sillEnd, 11.02, backDepth, grade+4.11, grade+rearSill.top),
    window('transom', sillStart, sillEnd, 3.35, 3.42), window('head', sillStart, sillEnd, 4.10, 4.16));
  for (let i = 0; i <= 3; i++) {
    const x = sillStart + (sillEnd - sillStart) * i / 3;
    parts.push(window('mullion-'+i, x-.031, x+.031, rearSill.top, 4.11));
  }

  const t = streetTable, midX = (t.startX + t.endX)/2, midD = (t.frontDepth + t.backDepth)/2;
  const base = meshGroundHeight(world, ...northPoint(midX, midD));
  parts.push(piece('table-top', t.startX, t.endX, t.frontDepth, t.backDepth, base+t.height, base+t.underside));
  for (const x of [t.startX+t.legInset, t.endX-t.legInset]) {
    parts.push(piece('apron-tie-'+x, x-.017, x+.017, t.frontDepth+.105, t.backDepth-.105,
      base+.677, base+.641));
    for (const [foot, top] of [[t.frontDepth+.035,t.frontDepth+.11], [t.backDepth-.035,t.backDepth-.11]]) {
      addInclinedContact(parts, piece, 'leg-'+x+'-'+foot, x, foot, meshGroundHeight(world,...northPoint(x,foot)),
        x, top, base+t.underside, .015);
    }
  }
}

export function ferryArcadeFootWorld(world) {
  const tile = world.tiles.find(tile => tile.tileId === 't0_-1');
  const source = tile?.buildings.find(b => b.id === '201006.0000058');
  if (!source) return world;
  const southBody = recess(source.footprint, [[first, rear], [last, rear]]);
  if (southBody === source.footprint) return world;
  // The north arcade has a solid rear tenant wall and one deeper public doorway
  // that ends at the nave glazing. Its three street bays share an aisle.
  const north = 22.52, northEnd = north + 3 * pitch;
  const {rearDepth: gallery, nave, shop} = northContact;
  const jambA = north + pitch * nave.startBay + nave.jambWidth;
  const jambB = north + pitch * nave.endBay - nave.jambWidth;
  const shopA = north + pitch * shop.startBay, shopB = north + pitch * shop.endBay;
  const shopGlass = gallery + shop.glassSetback;
  const northBody = recess(southBody, registeredProfile([[north + .13, gallery], [jambA, gallery],
    [jambA, nave.glassDepth], [jambB, nave.glassDepth], [jambB, gallery],
    [shopA, gallery], [shopA, shopGlass], [shopB, shopGlass], [shopB, gallery], [northEnd - .14, gallery]]));

  const marketStart = north + market.firstBay * pitch;
  const marketEnd = marketStart + market.bayCount * pitch;
  const diningStart = marketEnd - pitch;
  const kioskProfile = registeredProfile([[marketStart, 5.55], [diningStart, 5.55],
    [diningStart, market.rearDoorDepth], [seating.startX, market.rearDoorDepth],
    [seating.startX, seating.backDepth], [finalArch.endX, finalArch.backDepth]]);
  const body = recess(northBody, [...kioskProfile, ...publicPassageProfile]);

  const grade = meshGroundHeight(world, ferry.x, ferry.z);
  const part = (suffix, footprint, topY = source.topY) =>
    ({ ...source, id: source.id + ':arcade:' + suffix, footprint, topY });
  const strip = rect(first, last, 0, rear);
  // The visible paving follows the tile's terrain triangles. A flat floor
  // collider would raise the walker above grade at the low end of the aisle.
  const pavilion = westPavilionParts(body, grade, part);
  const parts = pavilion ?? [part('body', body)];
  const middle = center - facadeZ;
  parts.push(part('south-doors', rect(southDoor, -101.55, middle-3.47, middle+3.47)));
  for (const s of [-1,1]) {
    const a = middle + s*3.47, b = middle + s*gableHalf;
    parts.push(part('gable-'+s, rect(southDoor-.21, -101.55, Math.min(a,b), Math.max(a,b))));
  }
  parts.push({ ...part('overhead', strip), underY: grade + 5.84 });
  for (let i = 0; i <= count; i++) {
    const x = first + i * pitch;
    parts.push(part('pier-' + i, rect(Math.max(x - pierHalf, first),
      Math.min(x + pierHalf, last), 0, .83)));
  }
  // The transverse walls close the transitions to the unmodified bays.
  parts.push(part('south-return', rect(first, first + .12, .83, rear)),
    part('north-return', rect(last - .12, last, .83, rear)));
  for (let i = 0; i < count; i++) {
    const start = first + i * pitch;
    for (const [j, fraction] of [.265, .735].entries()) {
      const x = start + pitch * fraction;
      parts.push(part('panel-' + i + '-' + j, rect(x - 1.24, x + 1.24, 4.315, 4.48), grade + 2.72));
    }
    if (i > 0) {
      parts.push({ ...part('beam-' + i, rect(start - .12, start + .12, .83, rear)), underY: grade + 5.40 });
    }
  }
  const cart = first + 2.56 * pitch, table = first + 3.69 * pitch;
  // Tops stay level. The artist grounds each at the center of its footprint on
  // the 10 mm paving finish, measuring its height from the old 65 mm threshold.
  const cartPaving = meshGroundHeight(world, ...point(cart, 3.48)) + .010;
  const tablePaving = meshGroundHeight(world, ...point(table, 3.51)) + .010;
  parts.push(part('prep-cart', rect(cart - .85, cart + .945, 3.12, 3.84), cartPaving + 1.10 - .065),
    part('folding-table', rect(table - 1.183, table + 1.183, 3.1245, 3.885), tablePaving + .9975 - .065));
  if (northBody !== southBody) {
    const pier = (id, a, b, front, back) => part('north-' + id, northRect(a, b, front, back));
    const overhead = (id, a, b, front, back, height) =>
      ({ ...pier(id, a, b, front, back), underY: grade + height });
    const wideA = north + .83, wideB = north + 2 * pitch - .83;
    const arch = north + 2.5 * pitch;
    parts.push(pier('entry-left', north + .13, wideA, -.025, .93),
      pier('entry-right', wideB, north + 2 * pitch, -.025, .93),
      pier('arch-left', north + 2 * pitch, arch - 2.05, 0, .83),
      pier('arch-right', arch + 2.05, northEnd - .14, 0, .83),
      overhead('lintel', wideA, wideB, -.13, .94, 5.37),
      overhead('gallery', north + .13, northEnd - .14, .86, gallery, 5.84),
      overhead('doorway', jambA, jambB, gallery, nave.glassDepth, nave.headHeight),
      overhead('shop-head', shopA, shopB, gallery, shopGlass, shop.headHeight));
    addArchSoffit(parts, overhead, 'arch', arch, 2.05, .83);
    for (let i = 1; i <= 2; i++) {
      const x = north + pitch * i;
      parts.push(overhead('beam-' + i, x - .105, x + .105, .94, 6.36, 5.53));
    }
    const middle = (jambA + jambB) / 2;
    const kickFront = nave.kickDepth - nave.kickThickness / 2;
    parts.push(part('north-nave-kickplate', northRect(jambA, jambB, kickFront, nave.glassDepth), grade + .60),
      {...part('north-nave-rail', northRect(jambA, jambB, 8.83, nave.glassDepth), grade + 1.32), underY: grade + 1.24});
    for (const [i, x] of [middle - nave.pullOffset, middle + nave.pullOffset].entries()) {
      parts.push({...part('north-nave-pull-' + i, northRect(x - .017, x + .017,
        nave.pullDepth - nave.pullThickness / 2, nave.glassDepth), grade + 1.56), underY: grade + 1.20});
    }
    const frames = [shopA + shop.frameInset, shopA + (shopB - shopA) * shop.centerFraction, shopB - shop.frameInset];
    for (const [i, x] of frames.entries()) {
      parts.push(part('north-shop-frame-' + i, northRect(x - shop.frameWidth / 2, x + shop.frameWidth / 2,
        gallery + shop.frameSetback - shop.frameThickness / 2, shopGlass), grade + shop.headHeight));
    }

    const prop = (id, x, depth, halfW, halfD, height) => {
      const y = meshGroundHeight(world, ...northPoint(x, depth)) + .018;
      return part('north-' + id, northRect(x - halfW, x + halfW, depth - halfD, depth + halfD), y + height);
    };
    const diningX = north + 2.48 * pitch;
    parts.push(prop('host-counter', north + 1.61 * pitch, 3.63, .975, .38, 1.185),
      prop('bench', north + 1.08, 3.80, .22, .975, .548),
      prop('dining-table', diningX, 3.35, .46, .46, .76),
      prop('dining-chair-west', diningX - .65, 3.42, .21, .215, .815),
      prop('dining-chair-east', diningX + .65, 3.22, .21, .215, .815));
  }
  if (body !== northBody) {
    const solid = (id, left, right, front, back, height) =>
      part('north-market-' + id, northRect(left, right, front, back), height);
    const band = (id, left, right, front, back, bottom, top) =>
      ({...solid(id, left, right, front, back, grade + top), underY: grade + bottom});
    const overhead = (id, left, right, front, back, underside) =>
      ({ ...solid(id, left, right, front, back), underY: grade + underside });
    addSeatingBay(parts, world, grade, part);
    addPairedKiosk(parts, world, grade, part);
    addFinalRoundArch(parts, world, grade, part);
    addPublicPassageParts(parts, part, rect, grade, addArchSoffit);
    addDiningPatioParts(parts, world, part, point, rect);
    const r = market.archHalfWidth, pier = pitch / 2 - r;
    for (let i = 0; i <= market.bayCount; i++) {
      const x = marketStart + i * pitch;
      parts.push(solid('pier-' + i, Math.max(x - pier, marketStart),
        Math.min(x + pier, marketEnd), 0, market.pierDepth));
      if (i < market.bayCount) {
        addArchSoffit(parts, overhead, 'arch-' + i, x + pitch / 2, r, market.pierDepth);
      }
    }
    parts.push(overhead('gallery-roof', marketStart, marketEnd, .82, 5.55, market.soffitHeight));
    for (let i = 0; i < market.bayCount - 1; i++) {
      const start = marketStart + i * pitch, center = start + pitch / 2;
      const left = start + .10, right = start + pitch - .10;
      const {counterDepth: front, counterBack: back, kioskTop: top} = market;
      const closedHatch = i === 0;
      const hatchLeft = closedHatch ? center - .53 : right - .90;
      parts.push(solid('counter-' + i, left, right, front - .017, back, grade + market.counterTop),
        solid('stall-left-' + i, left, left + .075, front, back, grade + top),
        solid('stall-right-' + i, right - .075, right, front, back, grade + top),
        solid('stall-back-' + i, left, right, back - .03, back, grade + top),
        band('canopy-' + i, left, right, front, back, top - .10, top),
        band('hatch-lintel-' + i, left, right, front, front + .06, 3.05, top - .10),
        band('hatch-panel-' + i, hatchLeft, right - .17, front + .096, front + .105, 1.52, 3.05));
      for (const [j, x] of [left + .14, center + (closedHatch ? 1.20 : 1.56), right - .17].entries()) {
        parts.push(band('hatch-frame-' + i + '-' + j, x - .032, x + .032,
          front, front + .045, market.counterTop, 3.64));
      }
    }
    const glass = market.rearDoorDepth, glassRight = marketEnd - .14;
    for (let i = 0; i < 5; i++) {
      const x = diningStart + .10 + (glassRight - diningStart - .20) * i / 5;
      parts.push(band('shop-frame-' + i, x - .023, x + .023, glass - .0455, glass, .485, 3.555));
      if (i === 2) {
        for (const offset of [-.105, .105]) {
          parts.push(band('shop-pull-' + offset, x + offset - .015, x + offset + .015,
            glass - market.glassFrameProjection, glass, 1.33, 1.71));
        }
      }
    }
    parts.push(band('shop-head', diningStart, glassRight, glass - .065, glass, 3.63, 3.73));
    const table = market.outerTable;
    const tableBase = meshGroundHeight(world, ...northPoint(table.x, table.depth));
    const disk = Array.from({length: 16}, (_, i) => {
      const angle = i * Math.PI / 8;
      return northPoint(table.x + table.radius * Math.cos(angle), table.depth + table.radius * Math.sin(angle));
    });
    parts.push({...part('north-market-table', disk, tableBase + .755), underY: tableBase + .715});
    parts.push(solid('table-pedestal', table.x - .041, table.x + .041, table.depth - .041,
      table.depth + .041, tableBase + .715));
    for (const [i, seat] of market.outerChairs.entries()) {
      const base = meshGroundHeight(world, ...northPoint(seat.x, seat.depth));
      const left = seat.x - .208, right = seat.x + .208;
      const backX = seat.x + Math.sign(seat.x - table.x) * .196;
      parts.push(solid('seat-' + i, left, right, seat.depth - .22, seat.depth + .22, base + .45),
        solid('chair-back-' + i, backX - .015, backX + .015, seat.depth - .197, seat.depth + .197, base + .815));
    }
  }
  // The city collider pack places a separate tower mass over the nave.
  // Preserve its rooftop contact without blocking the floor underneath.
  const tower = tile.buildings.find(b => b.id === source.id + '-tower');
  const base = pavilion && tower
    ? replaceFootBuilding(world, tower, [{ ...tower, underY: source.topY }]) : world;
  const walking = replaceFootBuilding(base, source, parts);
  const westHeight = returnPaving.grade.map(row => row.map(y => grade + Math.max(.17, y) + .015));
  const west = pavilion ? pavedArea(world, returnPaving.x, returnPaving.z, westHeight, world.walkableGround)
    : world.walkableGround;
  // The raised market floor meets the level bayside deck at a 1:8 slope.
  let paving = pavilion ? pavedArea(world, [-doorHalf, doorHalf], [backDoor, rampEnd],
    [[grade + floor, grade + floor], [grade, grade]], west) : west;
  for (const [grid, finish] of [[arcadeGrade,.018], [marketGrade,.024], [seatingGrade,.024],
    [pairedGrade,.024], [finalGrade,.024], [passageGrade,.024], [gottsGrade,.024]]) {
    const xs = grid === passageGrade || grid === gottsGrade ? grid.x : grid.x.map(ferryNorthStation);
    const heights = grid.heights.map(row => row.map(y => grade + y + finish));
    paving = pavedArea(world, xs, grid.z, heights, paving, 2.065,
      grid === passageGrade ? withinPublicPassage : undefined);
  }
  return {...walking, walls:wetaFootWalls(walking.walls), walkableGround: paving};
}
