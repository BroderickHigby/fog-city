import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeFoot, jumpFoot, stepFoot } from '../../src/sim/foot.ts';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, circleBlockedBand, groundWater, meshGroundHeight, surfaceHeight } from '../../src/sim/world.ts';
import { ferryArcadeFootWorld, ferryMarketAt } from './ferry-arcade-foot.mjs';
import { ferryNorthStation } from './ferry-north-station.mjs';
import { ferryTransform, planSouthWaterfront, pointInPolygon } from './plan.mjs';

const pack = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
const tiles = decodeColliderPack(pack).tiles.filter(t => ['t0_0', 't0_-1', 't-1_-1', 't-1_0'].includes(t.tileId));
const street = buildWorld(tiles), walking = ferryArcadeFootWorld(street);
const ferry = ferryTransform();
const nativePoint = (x, depth) => ferry.toWorld(x, 2.10 + depth);
// The earlier art studies and their contact probes share authoring coordinates.
// The new passage tests below use independently measured physical stations.
const pt = (x, depth) => nativePoint(x >= 22.52 ? ferryNorthStation(x) : x, depth);
const input = { throttle: .52, steer: 0, brake: 0, actions: 0 };
const dist = (feet, goal) => Math.hypot(feet.x - goal[0], feet.z - goal[1]);
function start(world, point) {
  return makeFoot(point[0], meshGroundHeight(world, ...point), point[1], 0);
}
function move(world, from, goal, observe, support, circles = []) {
  let feet = { ...from, heading: Math.atan2(goal[0] - from.x, from.z - goal[1]) };
  for (let i = 0; i < 1300 && dist(feet, goal) > .04; i++) {
    feet = stepFoot(world, feet, input, [], circles, support);
    observe?.(feet);
  }
  return feet;
}

test('the selected street arches admit a walker and the aisle connects their interiors', t => {
  const centers = [-49.18, -43.26, -37.34, -31.42, -25.50];
  const aisle = 1.90;
  for (const x of centers) {
    const outside = pt(x, -2.0), inside = pt(x, aisle);
    assert.ok(dist(move(street, start(street, outside), inside), inside) > 2.0);
    const feet = move(walking, start(walking, outside), inside);
    assert.ok(dist(feet, inside) < .05, 'cannot enter at model x ' + x);
    assert.ok(feet.grounded);
  }

  const from = pt(centers[0], -2.0), entry = pt(centers[0], aisle);
  const end = pt(centers.at(-1), aisle), exit = pt(centers.at(-1), -2.0);
  const entered = move(walking, start(walking, from), entry);
  const reached = move(walking, entered, end), left = move(walking, reached, exit);
  assert.ok(dist(reached, end) < .05 && dist(left, exit) < .05);
  t.diagnostic('Entered ' + dist(entered, from).toFixed(2) + ' m, walked ' +
    Math.hypot(reached.x - entered.x, reached.z - entered.z).toFixed(2) +
    ' m along the aisle, and exited ' + dist(left, end).toFixed(2) + ' m.');
});

test('the walker follows the surveyed paving across all five bays and into the low corner', t => {
  let min = Infinity, max = -Infinity, steps = 0;
  const route = [[-49.1675, -2], [-49.1675, 1.9], [-23.10, 1.9], [-23.10, 3.93]];
  let feet = start(walking, pt(...route[0]));
  for (const [x, depth] of route.slice(1)) {
    const goal = pt(x, depth);
    feet = move(walking, feet, goal, foot => {
      const ground = meshGroundHeight(walking, foot.x, foot.z);
      assert.ok(foot.grounded, 'airborne on the paved walking route');
      assert.ok(Math.abs(foot.y - ground) < .001, 'the floor must follow the native grade');
      min = Math.min(min, foot.y);
      max = Math.max(max, foot.y);
      steps++;
    });
    assert.ok(dist(feet, goal) < .05);
  }
  assert.ok(max - min > .20);
  t.diagnostic(steps + ' grounded ticks on ' + min.toFixed(3) + ' to ' + max.toFixed(3) +
    ' m terrain, including the low corner behind the last opening.');
});

test('the pier, rear storage wall, adjacent closed facade and upstairs remain solid', t => {
  for (const [label, x, fromDepth, goalDepth, obstruction] of [
    ['pier', -40.30, -2, 1.9, 0],
    ['storage display', -49.75, 1.9, 6, 4.315],
    ['prep cart', -36.9689, 1.9, 5, 3.12],
    ['folding table', -30.2774, 1.9, 5, 3.12],
    ['next closed bay', -55.1, -2, 1.9, 0],
  ]) {
    const goal = pt(x, goalDepth), obstructionPoint = pt(x, obstruction);
    const stopped = move(walking, start(walking, pt(x, fromDepth)), goal);
    assert.ok(dist(stopped, goal) > 1.0, label);
    assert.ok(dist(stopped, obstructionPoint) < .52, label + ' blocks at the modeled face');
    t.diagnostic(label + ' stopped the walker ' + dist(stopped, obstructionPoint).toFixed(2) + ' m from its face.');
  }
  // The 30 cm gaps between panels are narrower than the player's 70 cm diameter.
  // A point probe through that gap checks the wall behind the player's contact.
  const gapX = -43.2458;
  const rearWall = pt(gapX, 4.57), behind = pt(gapX, 4.67);
  const stopped = move(walking, start(walking, pt(gapX, 1.9)), behind);
  const gapStop = dist(stopped, rearWall);
  assert.ok(gapStop >= .34 && gapStop <= .65);
  assert.equal(circleBlockedBand(walking, ...pt(gapX, 4.52), .01, 3.6, 4.8), false);
  assert.ok(circleBlockedBand(walking, ...behind, .01, 3.6, 4.8));
  t.diagnostic('At a narrow panel gap the walker stops ' + gapStop.toFixed(2) +
    ' m ahead of the rear wall; a point probe places the solid wall at depth 4.57 m.');
  // The cart rail and tabletop now stand on their own surveyed floor heights.
  for (const [x, depth, height] of [[-36.96887, 3.48, 1.035], [-30.27738, 3.51, .9325]]) {
    const center = pt(x, depth);
    const top = meshGroundHeight(walking, ...center) + .010 + height;
    assert.ok(circleBlockedBand(walking, ...center, .02, top - .02, top + .02));
    assert.equal(circleBlockedBand(walking, ...center, .02, top + .02, top + .10), false);
  }
  const inside = pt(-37.34, 1.9);
  assert.ok(circleBlockedBand(walking, ...inside, .35, 10, 11));
});

test('both north entrances connect on foot and the nave approach stops at the glass', t => {
  const route = [[25.8, -1.6], [25.8, 2.2], [37.32, 2.2], [37.32, -1.6],
    [37.32, 2.2], [25.8, 2.2], [25.8, 8.35]];
  let feet = start(walking, pt(...route[0])), ticks = 0;
  for (const [x, depth] of route.slice(1)) {
    const goal = pt(x, depth);
    feet = move(walking, feet, goal, foot => {
      assert.ok(foot.grounded);
      assert.ok(Math.abs(foot.y - (walking.walkableGround(foot.x, foot.z) ?? meshGroundHeight(walking, foot.x, foot.z))) < .001);
      ticks++;
    });
    assert.ok(dist(feet, goal) < .05, 'could not reach ' + [x, depth]);
  }
  const stopped = move(walking, feet, pt(25.8, 10));
  // The closed nave doors are set 2.84 m behind the gallery wall. Their
  // kickplates and pulls give contact a little before the actual glass plane.
  const glassClearance = dist(stopped, pt(25.8, 8.96));
  assert.ok(glassClearance > .46 && glassClearance < .59);
  const shopGlass = pt(38.35, 6.5), shopFrame = pt(37.1, 6.38);
  for (const [x, threshold] of [[38.35, shopGlass], [37.1, shopFrame]]) {
    const feetAtDoor = move(walking, start(walking, pt(x, 4.9)), pt(x, 7.2));
    const room = dist(feetAtDoor, threshold);
    assert.ok(room > .33 && room < .38, 'shop glazing or frame at wrong recess: ' + room);
  }
  for (const x of [25.8, 37.32]) {
    const uncut = move(street, start(street, pt(x, -1.6)), pt(x, 2.2));
    assert.ok(dist(uncut, pt(x, 2.2)) > 2, 'the vehicle world retains the survey footprint');
  }
  t.diagnostic(ticks + ' grounded ticks, with the final nave glazing reached from the street.');
});

test('north masonry, set dressing and upper tenant floor block the pedestrian', () => {
  for (const [id, x, from, face, goal] of [
    ['double-bay jamb', 34.15, -2, 0, 2.2], ['outer arch jamb', 39.9, -2, 0, 2.2],
    ['projecting pavilion plinth', 21.73, -13, -10.21, -6],
    ['rear tenant wall', 29.2, 2.2, 6.12, 8.1], ['host counter', 32.05, 2.0, 3.25, 5.3],
    ['bench', 23.6, 1.4, 2.825, 4.7], ['dining table', 37.2, 1.8, 2.89, 4.5],
  ]) {
    const stopped = move(walking, start(walking, pt(x, from)), pt(x, goal));
    const clearance = dist(stopped, pt(x, face));
    assert.ok(clearance > .28 && clearance < .55, id + ' clearance ' + clearance.toFixed(3));
  }
  const root = meshGroundHeight(walking, ferry.x, ferry.z), doorway = pt(25.8, 7.3);
  assert.equal(circleBlockedBand(walking, ...doorway, .2, root + 2.5, root + 3.80), false);
  assert.ok(circleBlockedBand(walking, ...doorway, .2, root + 3.85, root + 3.95));
  assert.ok(circleBlockedBand(walking, ...pt(31.5, 3), .2, root + 6.0, root + 6.3));
  assert.equal(circleBlockedBand(walking, ...pt(37.32, .4), .05, root + 4.5, root + 5.0), false);
  assert.ok(circleBlockedBand(walking, ...pt(39.18, .4), .05, root + 4.8, root + 5.0));
});

test('the three northern market arches share a walkable aisle up to the shop doors', t => {
  // The table at the last arch leaves the southern side of that arch accessible.
  const route = [[43.25, -1.85], [43.25, 1.43], [49.17, 1.43], [53.72, 1.43],
    [53.72, 3.35], [53.72, 1.43], [53.72, -1.85]];
  let feet = start(walking, pt(...route[0])), ticks = 0;
  for (const [x, depth] of route.slice(1)) {
    const goal = pt(x, depth);
    feet = move(walking, feet, goal, foot => {
      assert.ok(foot.grounded);
      assert.ok(Math.abs(foot.y - (walking.walkableGround(foot.x, foot.z) ?? meshGroundHeight(walking, foot.x, foot.z))) < .001);
      ticks++;
    });
    assert.ok(dist(feet, goal) < .05, 'pedestrian cannot reach ' + [x, depth]);
  }
  for (const x of [43.25, 49.17, 53.72]) {
    const previous = start(street, pt(x, -1.65));
    assert.ok(dist(move(street, previous, pt(x, 1.65)), pt(x, 1.65)) > 1.65,
      'vehicle collided too far into market at ' + x);
  }
  t.diagnostic(ticks + ' grounded ticks from the first opening across both stalls to the dining entrance and back to the sidewalk.');
});

test('north market counters, table and door block at the visible surfaces', t => {
  for (const [label, x, startDepth, targetDepth, visibleDepth] of [
    ['southern stall', 43.25, -1.9, 3.2, 2.063],
    ['middle stall', 49.17, -1.9, 3.2, 2.063],
    ['round dining table', 55.86, -2.6, -.45, -1.2],
    ['dining chair back', 54.924, -2.6, -.45, -.977],
    ['third bay glazing', 53.72, 1.43, 5.3, 3.95],
    ['original north-side return', 40.21, -1.9, 2.6, 0],
  ]) {
    const feet = move(walking, start(walking, pt(x, startDepth)), pt(x, targetDepth));
    const face = pt(x, visibleDepth), inward = pt(x, visibleDepth + 1);
    const clearance = (face[0] - feet.x) * (inward[0] - face[0]) +
      (face[1] - feet.z) * (inward[1] - face[1]);
    assert.ok(clearance >= .30 && clearance <= .46, label + ' clearance ' + clearance);
    t.diagnostic(label + ' stopped a walking player ' + clearance.toFixed(2) + ' m before the surface.');
  }
  const rootY = meshGroundHeight(walking, ferry.x, ferry.z);
  const aisle = pt(47, 1.42), archX = 43.24583;
  assert.equal(circleBlockedBand(walking, ...aisle, .02, rootY + 2.0, rootY + 4.6), false);
  assert.equal(circleBlockedBand(walking, ...aisle, .02, rootY + 5.86, rootY + 6.3), true);
  assert.equal(circleBlockedBand(walking, ...pt(archX, .4), .03, rootY + 4.7, rootY + 5.15), false);
  assert.equal(circleBlockedBand(walking, ...pt(archX + 1.95, .4), .03, rootY + 4.7, rootY + 5.15), true);
  const at = (x, depth, low, high) =>
    circleBlockedBand(walking, ...pt(x, depth), .003, rootY + low, rootY + high);
  assert.ok(at(42.1, 3.1, 1.48, 1.50));
  assert.equal(at(42.1, 3.1, 1.52, 1.65), false);
  assert.equal(at(42.1, 3.1, 3.52, 3.60), false);
  assert.ok(at(42.1, 3.1, 3.63, 3.68));
  assert.ok(at(43.4, 2.181, 2.1, 2.2), 'first stall hatch is half closed');
  assert.equal(at(49.2, 2.181, 2.1, 2.2), false, 'second stall hatch is open here');
  assert.equal(at(53.72, 3.92, 1.35, 1.6), false);
  assert.ok(at(53.72, 3.96, 1.35, 1.6));
  const handleX = 52.12833 + .10 + (57.91 - 52.12833 - .20) * 2/5 + .105;
  assert.equal(at(handleX, 3.85, 1.35, 1.6), false);
  assert.ok(at(handleX, 3.89, 1.35, 1.6));
});

test('the south pavilion connects its side passage to its own west arch on the visible paved grade', t => {
  const bay = (x, z) => ferry.toWorld(x, z);
  const center = bay(-18.31, -2.45);
  const side = bay(-25.5, -2.45), west = bay(-18.31, -10.2);
  let feet = start(walking, side), ticksInside = 0;
  for (const target of [center, west, center, side]) {
    feet = move(walking, feet, target, f => {
      const paving = walking.walkableGround(f.x, f.z);
      if (paving !== undefined) {
        assert.ok(f.grounded, 'airborne over south return paving');
        assert.ok(Math.abs(f.y - paving) < .001, 'shoe above or below the drawn finish');
        ticksInside++;
      }
    });
    assert.ok(dist(feet, target) < .05, 'could not traverse the bay to ' + target);
  }
  assert.ok(ticksInside > 300);
  const grade = meshGroundHeight(street, ferry.x, ferry.z);
  // These three model vertices form the upper triangle across the natural grade/slab crease.
  const vertices = [[-18.5, -4.2], [-20, -2.8], [-18.5, -2.8]];
  const centroid = bay(vertices.reduce((v, p) => v + p[0]/3, 0), vertices.reduce((v,p) => v + p[1]/3, 0));
  assert.ok(Math.abs(walking.walkableGround(...centroid) - (grade + .015 + (.19988+.17922+.17)/3)) < .0001);
  assert.ok(Math.abs(walking.walkableGround(...bay(-18.5, -.4)) - (grade + .185)) < .0001);
  assert.equal(walking.walkableGround(...west), undefined);
  assert.ok(dist(move(street, start(street, side), center), center) > 3, 'vehicle survey stays intact');
  t.diagnostic(ticksInside + ' grounded ticks entering and exiting through both faces.');
});

test('solid jambs, west column feet, back glazing and ceiling bound the south pavilion bay', () => {
  const bay = (x, z) => ferry.toWorld(x, z);
  for (const [id, from, end, surface] of [
    ['side west jamb', [-25.5,-5.4], [-19,-5.4], [-22.556,-5.4]],
    ['side east jamb', [-25.5,.55], [-19,.55], [-22.556,.55]],
    ['terminal plinth', [-21.73,-11], [-21.73,-3], [-21.73,-8.11]],
    ['inner plinth', [-14.7,-11], [-14.7,-3], [-14.7,-8.11]],
    ['mullion', [-18.31,-2.45], [-18.31,3], [-18.31,1.49]],
    ['glass', [-17.67,-2.45], [-17.67,3], [-17.67,1.63]],
  ]) {
    const endFeet = move(walking, start(walking, bay(...from)), bay(...end));
    const clearance = dist(endFeet, bay(...surface));
    assert.ok(clearance > .31 && clearance < .40, id + ' contact ' + clearance.toFixed(3));
  }
  const grade = meshGroundHeight(street, ferry.x, ferry.z);
  for (const [x,z,height] of [[-22.2,-2.45,5.035], [-18.31,-2.45,5.14]]) {
    const p = bay(x,z);
    assert.equal(circleBlockedBand(walking,...p,.03,grade+height-.20, grade+height-.02),false);
    assert.ok(circleBlockedBand(walking,...p,.03,grade+height,grade+height+.1));
  }
  // The opposing north-facing side remains enclosed.
  for (const [x,z] of [[22.30,-4],[22.30,-3],[22.30,-2.45]]) {
    const p = bay(x,z);
    assert.equal(circleBlockedBand(walking,...p,.05,grade+.6,grade+1.8),true);
  }
});

test('all five west doors lead into a continuous public gallery with a southern side exit', t => {
  const bay = ferry.toWorld;
  let ticks = 0;
  const root = meshGroundHeight(street, ferry.x, ferry.z);
  const entered = (x, z) => move(walking, start(walking, bay(x, -10.4)), bay(x, z));
  for (const x of [-18.31, -9.4, 0, 9.4, 18.31]) {
    const target = bay(x, -1.25);
    assert.ok(dist(entered(x, -1.25), target) < .05, 'cannot walk through west bay ' + x);
    const vehicle = move(street, start(street, bay(x, -10.4)), target);
    assert.ok(dist(vehicle, target) > 4.5, 'vehicle footprint at ' + x);
  }
  const route = [[18.31,-9.6],[18.31,-2.45],[0,-2.45],[-18.31,-2.45],
    [-25.5,-2.45],[-25.5,-10.4],[-15,-10.4]];
  let feet = start(walking, [-24.05,-2.93]);
  for (const [x,z] of route) {
    const target = bay(x,z);
    feet = move(walking, feet, target, f => {
      assert.ok(f.grounded, 'lost contact between the five openings and the plaza');
      const dx = f.x - ferry.x, dz = f.z - ferry.z;
      const lx = dx * Math.cos(ferry.rotationY) - dz * Math.sin(ferry.rotationY);
      const lz = dx * Math.sin(ferry.rotationY) + dz * Math.cos(ferry.rotationY);
      const ground = meshGroundHeight(walking,f.x,f.z);
      const floor = walking.walkableGround(f.x, f.z) ??
        (Math.abs(lx) < 22.52 && lz > -7.08 && lz < 1.68 ? Math.max(root + .17, ground) : ground);
      assert.ok(Math.abs(f.y - floor) < .025, 'foot above or below the gallery floor');
      ticks++;
    });
    assert.ok(dist(feet, target) < .05, 'unreachable gallery waypoint ' + [x,z]);
  }
  assert.ok(ticks > 1800);
  t.diagnostic(ticks + ' grounded ticks from the forecourt through all five bays and the south side, then back to the west plaza.');
});

test('west columns and shut rear doors block the player while the northern side stays closed', () => {
  const bay = ferry.toWorld, grade = meshGroundHeight(street, ferry.x, ferry.z);
  for (const x of [-21.73,-14.1,-4.7,4.7,14.1,21.73]) {
    const stop = move(walking, start(walking, bay(x,-10.4)), bay(x,-5));
    assert.ok(Math.abs(dist(stop,bay(x,-8.11)) - .35) < .035, 'column footprint ' + x);
  }
  for (const x of [-18.31, -9.4, 9.4, 18.31]) {
    const stop = move(walking,start(walking,bay(x+.62,-1)),bay(x+.62,3.7));
    assert.ok(Math.abs(dist(stop,bay(x+.62,1.63)) - .35) < .035, 'rear glass ' + x);
    assert.equal(circleBlockedBand(walking,...bay(x,-2.2),.02,grade+3.7,grade+4.8),false);
    assert.ok(circleBlockedBand(walking,...bay(x,-2.2),.02,grade+5.14,grade+5.2));
  }
  const closed = move(walking,start(walking,bay(25,-2.45)),bay(19,-2.45));
  assert.ok(Math.abs(dist(closed,bay(22.56,-2.45)) - .35) < .04, 'north-facing side');
});


test('the seventh north arch connects the sidewalk, deep seating bay and neighboring gallery on foot', t => {
  const route = [[60.91, -2.45], [60.91, 1.65], [60.91, 9.60],
    [59.13, 9.60], [59.13, 2.0], [56.70, 2.0], [53.72, 1.43], [53.72, -1.9]];
  let feet = start(walking, pt(...route[0])), ticks = 0;
  for (const step of route.slice(1)) {
    const goal = pt(...step);
    feet = move(walking, feet, goal, f => {
      assert.ok(f.grounded);
      assert.ok(Math.abs(f.y - meshGroundHeight(walking, f.x, f.z)) <= .035);
      ticks++;
    });
    assert.ok(dist(feet, goal) < .05, 'cannot reach ' + step);
  }
  assert.ok(ticks > 800);
  for (const [label, from, goal, solid] of [
    ['rear nave wall', [59.2,8], [59.2,12], [59.2,11.05]],
    ['old bay six back wall', [60.1,6.2], [56.75,6.2], [58.05,6.2]],
    ['northern street pier', [63.63,-2], [63.63,1.9], [63.63,0]],
    ['south table', [59.21,-2.55], [59.21,-.71], [59.21,-1.33]],
  ]) {
    const stopped = move(walking, start(walking, pt(...from)), pt(...goal));
    const clearance = dist(stopped, pt(...solid));
    assert.ok(clearance > .30 && clearance < .46, label + ' clearance ' + clearance);
  }
  const driver = move(street, start(street,pt(...route[0])), pt(60.91,2.5));
  assert.ok(dist(driver,pt(60.91,2.5))>2.5);
  const origin = meshGroundHeight(street, ferry.x, ferry.z);
  assert.equal(circleBlockedBand(walking,...pt(60.91,8.5),.01,origin+4.2,origin+5.8),false);
  assert.ok(circleBlockedBand(walking,...pt(60.91,8.5),.01,origin+5.85,origin+5.95));
  const at = (x,d,low,high) => {
    const floor=meshGroundHeight(walking,...pt(x,d));
    return circleBlockedBand(walking,...pt(x,d),.006,floor+low,floor+high);
  };
  assert.ok(at(59.21,-.91,.10,.19), 'table stem');
  assert.equal(at(59.48,-.91,.36,.50),false, 'empty space under table edge');
  assert.ok(at(59.48,-.91,.73,.75), 'square tabletop');
  assert.equal(at(61.77,-.20,.28,.35),false, 'empty below chair seat');
  assert.ok(at(61.77,-.20,.415,.441), 'chair seat');
  assert.ok(at(60.8,10.50,.43,.449), 'rear bench front slat');
  assert.equal(at(60.8,10.50,.50,.60),false);
  const seat=pt(61.77,-.20),ground=meshGroundHeight(walking,...seat);
  assert.ok(Math.abs(surfaceHeight(walking,...seat,ground)-ground-.446)<.01, 'walking can step onto the visible seat');
  const floorPt=pt(60.91,5.4),terrain=meshGroundHeight(walking,...floorPt);
  assert.ok(Math.abs(walking.walkableGround(...floorPt)-terrain-.024)<.009,'feet contact the surveyed floor finish');
  t.diagnostic(ticks+' grounded ticks from the street, behind the arch, through the shared aisle and out the neighboring arch.');
});

test('the paired kiosk keeps both street entrances and the aisle to the seventh bay walkable', t => {
  const route = [[67.45,-2.40], [67.45,2.20], [61.50,2.20], [65.05,2.20],
    [65.05,10.40], [65.05,2.20], [72.65,2.20], [72.65,4.0], [72.65,-2.40]];
  let feet = start(walking,pt(...route[0])), ticks = 0;
  for (const waypoint of route.slice(1)) {
    const target = pt(...waypoint);
    feet = move(walking,feet,target,f => {
      assert.ok(f.grounded, 'left ground on the cross-bay route');
      const finish = walking.walkableGround(f.x,f.z) ?? meshGroundHeight(walking,f.x,f.z);
      assert.ok(Math.abs(f.y-finish)<.006, 'shoe height differs from sloping tile finish');
      ticks++;
    });
    assert.ok(dist(feet,target) < .05, 'unreachable aisle waypoint ' + waypoint);
  }
  const seamA=walking.walkableGround(...pt(63.97167-.001,5.8));
  const seamB=walking.walkableGround(...pt(63.97167+.001,5.8));
  assert.ok(Math.abs(seamA-seamB)<.001, 'visible and physical tile seam across seven/eight');
  for (const x of [67.45,72.65]) {
    const end=pt(x,2.2), from=pt(x,-2.3);
    assert.ok(dist(move(street,start(street,from),end),end)>2.3,'vehicles must stay out of the paired kiosk');
  }
  t.diagnostic(ticks+' grounded ticks through both new arches, across the shared seventh-bay threshold and to the rear wall.');
});

test('the paired kiosk blocks its occupied surfaces and retains the open serving hatch', () => {
  for (const [label,from,goal,face] of [
    ['shared 8/9 pier',[69.89333,-2],[69.89333,2],[69.89333,0]],
    ['counter ledge',[72.65,2.2],[72.65,6],[72.65,4.62]],
    ['kiosk front',[67.75,2.2],[67.75,6],[67.75,4.94]],
    ['kiosk side',[65.05,7.5],[67.35,7.5],[66.15,7.5]],
    ['nave wall behind open end',[65.05,8.5],[65.05,12.3],[65.05,11.05]],
    ['loose table top',[65.10,-2.2],[65.10,-.4],[65.10,-1.15]],
  ]) {
    const stopped=move(walking,start(walking,pt(...from)),pt(...goal));
    const clearance=dist(stopped,pt(...face));
    assert.ok(clearance>.30 && clearance<.42,label+' clearance '+clearance);
  }
  const origin=meshGroundHeight(street,ferry.x,ferry.z);
  const at=(x,d,low,high)=>circleBlockedBand(walking,...pt(x,d),.004,origin+low,origin+high);
  assert.equal(at(72.65,4.70,1.30,1.40),false,'clear immediately below ledge overhang');
  assert.ok(at(72.65,4.70,1.44,1.48),'service ledge lies in front of hatch');
  assert.equal(at(72.65,4.70,1.51,1.8),false);
  assert.ok(at(72.65,5.12,1.36,1.42),'solid kiosk plinth');
  assert.equal(at(72.65,5.02,1.55,3.10),false,'open central portion of the transaction hatch');
  assert.ok(at(70.85,5.22,2.1,2.4),'recessed dark sidelight');
  assert.ok(at(71.32,5.00,1.55,2.1),'service aperture upright');
  assert.ok(at(72.65,5.0,3.20,3.45),'header over serving hatch');
  assert.ok(at(72.65,4.91,3.75,3.82),'overhanging kiosk roof');
  const tableBase=meshGroundHeight(street,...pt((64.48+66.35)/2,(-1.15-.51)/2));
  const tableContact=(x,d,a,b)=>circleBlockedBand(walking,...pt(x,d),.007,tableBase+a,tableBase+b);
  assert.equal(tableContact(65.1,-.84,.2,.65),false,'empty under the trestle tabletop');
  assert.ok(tableContact(64.64,-.552,.15,.19),'inclined trestle leg');
  assert.ok(tableContact(65.10,-.84,.72,.745),'tabletop');
  assert.ok(tableContact(65.52,-.84,1.125,1.15),'stacked chair seat');
  assert.equal(tableContact(65.52,-.84,1.20,1.45),false,'air between the chair legs');
  assert.ok(tableContact(65.697,-.640,1.50,1.55),'stacked chair leg');
  assert.ok(at(67.15,2.15,5.86,5.95),'overhead roof of public aisle');
  assert.equal(at(67.15,2.15,4.1,5.75),false);
});

test('street and ninth-bay pedestrians can reach the last round arch on its finished grade', t => {
  const route = [[77.50,-2.40],[77.50,2.20],[72.65,2.20],[78.78,2.20],
    [78.78,10.10],[78.78,2.78],[81.22,2.78],[78.78,2.78],[77.50,8.55],[77.50,2.20],[77.50,-2.40]];
  let feet = start(walking,pt(...route[0])), ticks = 0;
  for (const step of route.slice(1)) {
    const target=pt(...step);
    feet=move(walking,feet,target,f => {
      assert.ok(f.grounded, 'lost floor under final arch');
      const floor=walking.walkableGround(f.x,f.z) ?? meshGroundHeight(walking,f.x,f.z);
      assert.ok(Math.abs(f.y-floor)<.006, 'shoe above or below the paved aisle');
      ticks++;
    });
    assert.ok(dist(feet,target)<.05,'unreachable '+step);
  }
  const seamA=walking.walkableGround(...pt(75.815-.001,3.40));
  const seamB=walking.walkableGround(...pt(75.815+.001,3.40));
  assert.ok(Math.abs(seamA-seamB)<.001,'grade discontinuity at kiosk seam');
  const aim=pt(77.5,2.20);
  assert.ok(dist(move(street,start(street,pt(77.5,-2.4)),aim),aim)>2.2,'taxi keeps its surveyed building edge');
  t.diagnostic(ticks+' grounded ticks from street through bay ten, into bay nine, beside the rear sill and lateral doorway, then back to the plaza.');
});

test('the table, pier feet, occupied rear and adjacent rectangular entrance bound the final arch', () => {
  for (const [name,from,goal,face] of [
    ['outdoor tabletop',[79.5,-2.15],[79.5,.35],[79.5,-1.06]],
    ['north jamb above its low walkable shoe',[81.36,-2.15],[81.36,1.5],[81.36,0]],
    ['back sill',[78.78,8.6],[78.78,12],[78.78,10.9]],
    ['rear wall beside sill',[76.15,8.6],[76.15,12],[76.15,11.05]],
    ['turned jamb from the rear',[80.875835,3.2],[80.875835,1.4],[80.875835,2.28]],
    ['turned jamb from the aisle',[79.70,1.45],[81.08,1.45],[80.825835,1.45]],
    ['masonry north return',[80.40,6.4],[82.80,6.4],[81.73667,6.4]],
  ]) {
    const stopped=move(walking,start(walking,pt(...from)),pt(...goal));
    const clearance=dist(stopped,pt(...face));
    assert.ok(clearance>.29 && clearance<.49,name+' contact '+clearance);
  }
  const grade=meshGroundHeight(street,ferry.x,ferry.z);
  const at=(x,d,low,hi)=>circleBlockedBand(walking,...pt(x,d),.004,grade+low,grade+hi);
  assert.ok(at(81.36,-.11,.685,.695),'masonry shoe projects into the apron');
  assert.equal(at(81.36,-.11,.78,.83),false);
  assert.equal(at(78.78,1.8,3.0,5.7),false);
  assert.ok(at(78.78,1.8,5.84,6.1),'stone soffit');
  assert.ok(at(78.775835,1.48,4.3,4.48),'pendant');
  assert.equal(at(78.775835,1.48,4.0,4.25),false);
  assert.equal(at(78.78,10.93,1.10,1.27),false,'air beneath rear sill');
  assert.ok(at(78.78,10.93,1.32,1.36),'rear sill');
  assert.equal(at(78.78,10.989,2.10,2.95),false,'clear in front of glass between mullions');
  assert.ok(at(78.78,11.024,2.10,2.95),'infilled rear glazing');
  assert.ok(at(77.98667,10.982,2.10,2.95),'projecting window mullion');
  assert.equal(at(81.717,2.78,2.60,3.00),false,'open below the lateral doorway header');
  assert.ok(at(81.717,2.78,3.05,3.19),'lateral doorway header');
  assert.equal(at(84.4,4.2,1.4,2.2),false,'the previous false storefront has become the public foyer');
  const tbase=meshGroundHeight(street,...pt(79.42,-.775));
  assert.equal(circleBlockedBand(walking,...pt(79.42,-.775),.004,tbase+.30,tbase+.60),false);
  assert.ok(circleBlockedBand(walking,...pt(79.42,-.775),.004,tbase+.73,tbase+.75));
  assert.ok(circleBlockedBand(walking,...pt(78.72,-1.011),.005,tbase+.10,tbase+.19));
});

test('the public street entrance near station 70.32 leads through the 10-foot passage and into the nave', t => {
  // Native physical stations from independently measured Port drawings.
  const route = [[70.319,-2.5],[70.319,2.8],[64.8,2.8],[70.319,2.8],[70.319,7.0],
    [70.319,10],[70.319,18.05],[75.8,18.05],[70.319,18.05],[70.319,8.5],
    [70.319,2.8],[64.8,2.8],[70.319,2.8],[70.319,-2.5]];
  let feet = start(walking,nativePoint(...route[0])), ticks = 0;
  for (const step of route.slice(1)) {
    const target = nativePoint(...step);
    feet = move(walking,feet,target,f => {
      const floor = walking.walkableGround(f.x,f.z) ?? meshGroundHeight(walking,f.x,f.z);
      assert.ok(f.grounded && Math.abs(f.y - floor) < .006, 'grounded on the modeled pavement');
      ticks++;
    });
    assert.ok(dist(feet,target)<.05,'cannot reach surveyed passage waypoint '+step);
  }
  const target = nativePoint(70.319,3);
  assert.ok(dist(move(street,start(street,nativePoint(70.319,-2)),target),target)>3,'ordinary car collider blocks the foyer');
  t.diagnostic(ticks+' grounded ticks from the plaza, across the relocated last arch, to the nave turn and back.');
});

test('the public route ends at its physical walls and the six Gott’s arches stop at their glazing', () => {
  for (const [name,from,to,face] of [
    ['street jamb',[66.7,-2],[66.7,2],[66.7,0]],
    ['south foyer bronze rail',[68.1,5],[64.1,5],[66.063,5]],
    ['north foyer bronze rail',[72,5],[76.9,5],[74.575,5]],
    ['south shoulder to narrow passage',[67.7,5],[67.7,9.8],[67.7,7.88]],
    ['throat south side',[70.319,12],[66.5,12],[68.795,12]],
    ['throat north side',[70.319,12],[74,12],[71.843,12]],
    ['throat side bronze rail',[70.319,10.7],[74,10.7],[71.767,10.7]],
    ['rear bronze window rail',[70.319,17.5],[70.319,21.2],[70.319,19.497]],
    ['turned nave wall',[74.8,18.05],[78.5,18.05],[77.15,18.05]],
    ['tenant behind nave elbow',[75,18.05],[75,14.5],[75,16.60]],
  ]) {
    const stopped = move(walking,start(walking,nativePoint(...from)),nativePoint(...to));
    assert.ok(Math.abs(dist(stopped,nativePoint(...face))-.35)<.045, name);
  }
  for (const x of [76.8165,81.148,85.480,89.812,94.1435,98.614]) {
    const face=nativePoint(x,.82);
    const feet=move(walking,start(walking,nativePoint(x,-1.8)),nativePoint(x,2.1));
    assert.ok(Math.abs(dist(feet,face)-.35)<.035,'closed tenant glazing '+x);
  }
  const origin=meshGroundHeight(street,ferry.x,ferry.z);
  const at=(x,d,lo,hi)=>circleBlockedBand(walking,...nativePoint(x,d),.004,origin+lo,origin+hi);
  for (const [x,d,h] of [[70.319,.4,5.35],[70.319,4.1,5.84],[70.319,13,4.12],[74.8,18,5.84]]) {
    assert.equal(at(x,d,h-.12,h-.01),false);
    assert.ok(at(x,d,h+.01,h+.15));
  }
  for (const [wall, normal, depth] of [[74.651,-1,2.1], [74.651,-1,6.0],
    [65.987,1,5.1], [71.843,-1,10.7], [71.843,-1,14.6]]) {
    for (const h of [1.085,2.86,3.67]) {
      assert.ok(at(wall+normal*.07,depth,h-.009,h+.009),'bronze rail occupies the projected edge');
      assert.equal(at(wall+normal*.085,depth,h-.009,h+.009),false,'footprint ends with the bronze face');
    }
    assert.equal(at(wall+normal*.06,depth,1.25,2.13),false,'no invisible infill between the rails');
    assert.ok(at(wall+normal*.01,depth,1.25,2.13),'glass below the middle rail');
  }
  assert.equal(at(71.843-.06,12.15,1.07,1.1),false,'gap between separate throat windows');
  assert.ok(at(71.843-.047,9.25,1.4,2.4),'bronze end mullion');
  assert.equal(at(71.92,19.485,.97,1.00),false,'clear in front of the projecting bronze rail');
  assert.ok(at(71.92,19.51,.97,1.00),'reachable front section of the lowest rail');
  assert.equal(at(71.92,19.51,1.14,1.85),false,'open above the rail between vertical bars');
  assert.ok(at(71.92,19.58,1.14,1.85),'actual glazing behind the bronze');
  assert.ok(at(69.175,19.53,1.14,1.85),'first mullion sits forward of the glazing');
  assert.equal(at(69.00,19.53,.97,1.00),false,'free outside the divided window');
  assert.equal(at(89.812,.75,1.0,2.3),false,'clear recess on the previously misregistered street corner');
  assert.ok(at(89.812,.86,1.0,2.3),'Gott’s glass, rather than a second public passage');
});

test('a sprinting jump cannot cut through the nave elbow, the throat shoulder, or Gott’s shop glass', () => {
  for (const [from,face,beyond] of [
    [[75.5,19.0],[75.5,16.6],[75.5,12.5]],
    [[67.96,3.3],[67.96,7.88],[67.96,11]],
    // Take the run-up between the outdoor seating and the storefront.
    [[89.812,-1.18],[89.812,.82],[89.812,4.3]],
  ]) {
    const launch = nativePoint(...from), wall = nativePoint(...face), end = nativePoint(...beyond);
    const len = Math.hypot(end[0]-launch[0],end[1]-launch[1]);
    const heading = Math.atan2(end[0]-launch[0],launch[1]-end[1]);
    let feet = {...start(walking,launch),heading}, jumped = false, peak = 0;
    for (let tick=0; tick < 110; tick++) {
      if (!jumped && dist(feet,wall)<1.35) {
        feet=jumpFoot(feet);
        jumped=true;
      }
      feet=stepFoot(walking,feet,{...input,brake:1,throttle:1},[],[]);
      const floor=walking.walkableGround(feet.x,feet.z) ?? meshGroundHeight(walking,feet.x,feet.z);
      peak=Math.max(peak,feet.y-floor);
      const along=((feet.x-wall[0])*(end[0]-launch[0])+(feet.z-wall[1])*(end[1]-launch[1]))/len;
      assert.ok(along<-.345,'swept foot crossed the occupied plane at '+face);
    }
    assert.ok(jumped && peak>.40 && feet.grounded,'completed native jump and landing at '+face);
    assert.ok(Math.abs(dist(feet,wall)-.35)<.04);
  }
  assert.equal(walking.walkableGround(...nativePoint(75.5,13)),undefined,'no public finished floor behind private glass');
});

test('the restaurant terrace leaves both end gates, its storefront aisle, and the outer sidewalk walkable', () => {
  const route = [[74.0, -.90], [76.82, -.90], [76.82, .14], [76.82, -.90],
    [98.61, -.90], [98.61, .14], [98.61, -.90], [101.38, -.90], [101.38, -5.85],
    [74.0, -5.85], [74.0, -.90]];
  const launch = nativePoint(...route[0]);
  let walker = start(walking, launch);
  for (const station of route.slice(1)) {
    const goal = nativePoint(...station);
    walker = move(walking, walker, goal, foot => assert.ok(foot.grounded, 'continuous public pavement'));
    assert.ok(dist(walker, goal) < .05, 'reached patio waypoint ' + station);
  }
});

test('the patio railing stops a walker, with open space between the rails and above the furniture', () => {
  const stopAt = (from, target, face) => {
    const stopped = move(walking, start(walking,nativePoint(...from)), nativePoint(...target));
    assert.ok(Math.abs(dist(stopped,nativePoint(...face))-.35)<.045, 'solid at ' + face);
  };
  stopAt([80.90,-6.70], [80.90,-3.40], [80.90,-4.983]);
  stopAt([73.9,-3.20], [77,-3.20], [75.317,-3.20]);
  stopAt([101.90,-3.20], [98.70,-3.20], [100.303,-3.20]);
  stopAt([85.38,-1.24], [85.38,-3.20], [85.38,-1.815]);
  const at = (x,d,lo,hi) => {
    const q = nativePoint(x,d), ground = meshGroundHeight(street,...q);
    return circleBlockedBand(walking,...q,.003,ground+lo,ground+hi);
  };
  assert.ok(at(80.90,-4.95,.56,.64), 'middle fence tube');
  assert.equal(at(80.90,-4.95,.34,.45), false, 'gap between tubes');
  assert.ok(at(75.35,-4.95,.37,.45), 'corner fence post');
  assert.ok(at(85.38,-2.62,.72,.74), 'table slab');
  assert.equal(at(85.38,-2.62,1.15,1.26), false, 'above the tabletop');
  assert.ok(at(87.63,-1.90,.50,.55), 'terrace planter');
});

test('walk through the central doors to a clear clock tower lobby and back outside', () => {
  const bay = ferry.toWorld, outside = bay(0, -10.4), inside = bay(0, 10.8);
  const feet = move(walking, start(walking, outside), inside, p => assert.ok(p.grounded));
  assert.ok(dist(feet, inside) < .05, JSON.stringify(feet));
  assert.equal(ferryMarketAt(feet), 'Ferry Building Marketplace');
  assert.equal(ferryMarketAt(start(walking, outside)), 'Ferry Building');
  assert.equal(ferryMarketAt(start(walking, bay(9.4, 0))), null);
  assert.equal(ferryMarketAt({ ...feet, y: 20 }), null);
  assert.ok(dist(move(walking, feet, outside), outside) < .05);
  assert.ok(dist(move(street, start(street, outside), inside), inside) > 10);
  const grade = meshGroundHeight(street, ferry.x, ferry.z);
  for (const side of [-1, 1]) {
    for (const [x, z] of [[4,6], [2.2,16], [2.2,36], [4,46]]) {
      const target = bay(side*x, z);
      assert.ok(!circleBlockedBand(walking,...target,.35,grade+.3,grade+1.8), 'clear at '+[side*x,z]);
      assert.equal(ferryMarketAt(start(walking, target)), 'Ferry Building Marketplace');
    }
    for (const [x, z] of [[2,1.65], [4.6,6], [2.7,16], [2.7,36], [4.6,46], [2,50.75]]) {
      assert.ok(circleBlockedBand(walking,...bay(side*x,z),.05,grade+.3,grade+1), 'solid at '+[side*x,z]);
    }
  }
  assert.ok(!circleBlockedBand(walking,...bay(0,12),.05,grade+.3,grade+1));
});

test('walk under the tower to the Back Plaza deck and return without a drop at the door', t => {
  const bay = ferry.toWorld, grade = meshGroundHeight(street, ferry.x, ferry.z);
  const plan = planSouthWaterfront({
    ground: (x,z) => meshGroundHeight(street,x,z),
    water: (x,z) => groundWater(street,x,z),
    include: { pier14:false, seawall:false, piers:false, pier30:false, greens:false, harbor:false, flags:false },
  });
  const deck = plan.walkable.find(d => d.id === 'ferry-bayside');
  const support = (x,z) => pointInPolygon(x,z,deck.polygon) ? deck.top : null;
  const plaza = bay(0,56);
  const obstacles = plan.colliders.filter(c => dist(c,plaza) < 10);
  let feet = start(walking,bay(0,-10)), ticks = 0;
  for (const z of [7,19,27,38,48,51.53,56,51.53,48,38,27,19,7,-10]) {
    const goal = bay(0,z);
    feet = move(walking,feet,goal,p => {
      assert.ok(p.grounded, 'lost footing on the way to '+z+' at '+JSON.stringify(p));
      ticks++;
    },support,obstacles);
    assert.ok(dist(feet,goal)<.05, 'blocked going to '+z+' at '+JSON.stringify(feet));
    if (z === -10) continue;
    const height = z === 56 ? deck.top : grade + (z === 51.53 ? .09 : .18);
    assert.ok(Math.abs(feet.y - height)<.006, 'wrong height at '+z+' of '+feet.y);
    assert.equal(ferryMarketAt(feet), z > 50.81 ? null : 'Ferry Building Marketplace');
  }
  assert.ok(circleBlockedBand(street,...bay(0,48),.35,grade+.3,grade+1.8), 'the original street shell stays closed');
  assert.ok(circleBlockedBand(walking,...bay(0,50.75),.05,grade+3.2,grade+3.3), 'rear lintel');
  assert.ok(circleBlockedBand(walking,...bay(0,38),.05,grade+5.15,grade+5.3), 'rear ceiling');
  t.diagnostic(ticks+' grounded ticks across both thresholds and the Back Plaza ramp.');
});

test('walk the full length of the market in either direction and return via the tower', () => {
  const bay = ferry.toWorld, outside = bay(0,-10), grade = meshGroundHeight(street, ferry.x, ferry.z);
  for (const z of [22,27,32]) {
    assert.ok(circleBlockedBand(walking,...bay(-102.4,z),.05,grade+.3,grade+1));
    assert.ok(!circleBlockedBand(walking,...bay(-103.1,z),.05,grade+.3,grade+1));
  }
  const route = [[0,9],[0,27]];
  for (const side of [-1,1]) {
    for (let i = 1; i <= 6; i++) route.push([side*i*16,27]);
    for (let i = 5; i >= 0; i--) route.push([side*i*16,27]);
  }
  let feet = start(walking, outside);
  for (const pos of route) {
    const goal = bay(...pos);
    feet = move(walking,feet,goal,p => assert.ok(p.grounded));
    assert.ok(dist(feet,goal)<.05,'blocked at '+pos);
    assert.ok(Math.abs(feet.y-grade-.18)<.003);
    assert.equal(ferryMarketAt(feet),'Ferry Building Marketplace');
  }
  for (const pos of [[-99.8,27],[99.8,27],[11,22.9],[11,31.1],[-3,17]]) {
    assert.ok(circleBlockedBand(walking,...bay(...pos),.05,grade+.3,grade+1), 'solid at '+pos);
  }
  const lobby = move(walking,feet,bay(0,9));
  assert.ok(dist(move(walking,lobby,outside),outside)<.05);
});
