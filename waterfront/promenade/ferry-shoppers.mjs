// All paths use the hall's authored metre grid. Shoppers use the promenade's
// existing people, gestures, bags and shadows.
import { meshGroundHeight } from '../../src/sim/world.ts';
import { center, floor, door, far, near, backDoor, rampEnd } from '../south-waterfront/ferry-hall-plan.mjs';
import { ferryTransform } from '../south-waterfront/plan.mjs';
import { isHeld, standHeld } from '../small-talk/hold.mjs';

const ferry = ferryTransform();
const firstPair = 760565;
const cos = Math.cos(ferry.rotationY), sin = Math.sin(ferry.rotationY);
const yaw = (dx, dz) => Math.atan2(dx, -dz) - ferry.rotationY;

// A stop can face the counter or a companion while the feet are planted.
function point(x, z, pause = 0, dx = 0, dz = 0) {
  return { x, z, pause, facing: pause ? yaw(dx, dz) : null };
}

function visitors() {
  const people = [];
  // Distinct ID ranges keep nearby staff, passing walkers and shoppers from
  // drawing the same outfits in the shared 13-character roster.
  let nextId = 760500;
  function add(path, start, pace, role = 'market shopper') {
    const id = nextId++;
    const from = path[start], next = (start + 1) % path.length;
    const heading = from.facing ?? yaw(path[next].x - from.x, path[next].z - from.z);
    people.push({
      path, next, pace, x: from.x, z: from.z, wait: from.pause, facing: from.facing,
      person: { id, role, type: 'walker', v: 0, heading, tote: pace > 0 && id % 3 === 1 },
    });
  }

  // Cross the market on the right, pause at the bay overlook, then take
  // the opposite lane back. Keep the centre of both doorways free.
  const entry = [
    point(-3.6,-11.2,3,-1,0), point(-1.3,-8.4), point(-.91,.2), point(-.91,2.8),
    point(-1.57,6.9), point(-1.12,19.6), point(-1.12,35), point(-.91,48.5),
    point(-.91,53), point(-1.7,55.8,6,-.25,1), point(0,56.8), point(.9,55.8), point(.91,53),
    point(.91,48.5), point(1.12,35), point(1.12,14), point(1.5,6.2),
    point(.9,2.7), point(.9,.3), point(1.3,-8.7), point(3.8,-11.6,5,1,0),
    point(3.8,-13), point(1.3,-13.8), point(-2.5,-13.5), point(-3.6,-12.6),
  ];
  for (const start of [0,2,4,5,6,9,13,15,16,19]) add(entry, start, 1.1 + start % 4 * .08);

  // Foot traffic in both directions along the nave, with space at its
  // near and far edges for visitors pausing at the individual shopfronts.
  nextId = 760520;
  const aisle = [
    ...[-87,-69,-42,-28,-12,6,29,48,71,87].map((x,i) => point(x, center - 1 + .32*Math.sin(i*4))),
    ...[87,64,50,24,13,-5,-22,-41,-67,-87].map((x,i) => point(x, center + 1 + .31*Math.cos(i*2))),
  ];
  for (let i=0; i<aisle.length; i++) add(aisle, i, 1.05 + (i*7 % 6) * .085);
  nextId = 760545;
  for (const side of [-1, 1]) {
    for (const [i, x] of [-72,-48,-23,15,32,56,72].entries()) {
      const direction = i % 2 ? -1 : 1;
      const z = center + side * 2.8, to = x + direction * 8;
      const path = [
        point(x, z, 4 + i, 0, side), point(x + direction * .8, z - side*.55),
        point(to, z, 9 - i, .3, side), point(to - direction * .8, z - side*.6),
      ];
      add(path, (i + (side > 0 ? 1 : 0)) % 4, .86 + i * .043);
    }
  }
  // Small groups stand off the main flow near shopfronts and under the portico.
  nextId = firstPair;
  for (const [x,z] of [[-8,24.15],[17,29.8],[-32,29.6],[44,24.2],[8,-3],[-5.5,-1]]) {
    for (const side of [-1,1]) add([point(x + side * .66,z,Infinity,-side,.2)], 0, 0);
  }
  // Merchants behind the display cases face into the aisle.
  nextId = 760595;
  for (const x of [-16, -8, 24, 8, 16]) {
    const behind = x !== 16;
    add([point(x + .57, behind ? far + 1.39 : near - 1.39, Infinity, -.3, behind ? -1 : 1)], 0, 0, 'market vendor');
  }
  return people;
}

function advance(w, people, player, occupied, dt) {
  const p = w.person;
  // Aim through bends 0.4 s ahead so passing a route marker never
  // clips a step short. Only destinations require an exact landing.
  let goal = w.path[w.next];
  if (!goal.pause && Math.hypot(goal.x - w.x, goal.z - w.z) < .4 * w.pace) {
    w.next = (w.next + 1) % w.path.length;
    goal = w.path[w.next];
  }
  const dx = goal.x - w.x, dz = goal.z - w.z;
  // Start facing the next destination just before stepping away.
  const heading = w.wait > .55 ? w.facing : yaw(dx, dz);
  const turn = Math.atan2(Math.sin(heading - p.heading), Math.cos(heading - p.heading));
  p.heading += Math.sign(turn) * Math.min(Math.abs(turn), 3.2 * dt);
  if (w.wait > 0) {
    p.v = 0;
    p.mode = 'pause';
    w.wait -= dt;
    return;
  }

  // Sweep and move along the same heading, including mid-turn.
  const ux = Math.sin(p.heading + ferry.rotationY), uz = -Math.cos(p.heading + ferry.rotationY);
  const stopDistance = goal.pause ? Math.hypot(dx, dz) : Infinity;
  let room = stopDistance;
  function yieldTo(x, z, margin) {
    const along = x * ux + z * uz;
    const across = z * ux - x * uz;
    if (along > 0 && Math.abs(across) < margin) {
      room = Math.min(room, Math.max(0, along - Math.sqrt(margin * margin - across * across)));
    }
  }
  if (player) yieldTo(player.x - w.x, player.z - w.z, .83);
  // Wait just outside both streams of nave traffic for a long enough gap
  // to cross. Stopping halfway can strand two walkers in each other's path.
  const crossing = (center - w.z) * uz - 2.4;
  const approach = Math.abs(w.x) < 2 && Math.abs(uz) > .99 && crossing > -.01 && crossing < 2;
  for (const other of people) {
    if (other === w) continue;
    if (approach && other.path !== w.path && Math.abs(other.z-center) < 1.4) {
      // Look upstream early enough to brake and let departing walkers go.
      const ahead = Math.sin(other.person.heading + ferry.rotationY) > 0 ? w.x - other.x : other.x - w.x;
      if (ahead > -.9 && ahead < 5 + crossing * 1.5) room = Math.min(room, Math.max(0, crossing));
    }
    if (Math.abs(w.x-other.x) > 2 || Math.abs(w.z-other.z) > 2) continue;
    yieldTo(other.x - w.x, other.z - w.z, .82);
  }
  const target = Math.min(w.pace, Math.sqrt(3 * room));
  const v = p.v + Math.max(-2.4 * dt, Math.min(1.4 * dt, target - p.v));
  let move = Math.min(v * dt, room);
  // The street survey keeps vehicles outside the doors. On the plaza stop
  // before a parked cab rather than walking through it.
  if (w.z < 0 && occupied(...ferry.toWorld(w.x + ux * move, w.z + uz * move))) move = 0;
  p.v = move / dt;
  p.mode = move > 0 ? 'walk' : 'wait';
  w.x += ux * move;
  w.z += uz * move;
  if (move === stopDistance) {
    w.next = (w.next+1) % w.path.length;
    w.wait = goal.pause;
    w.facing = goal.facing;
  }
}

export function createFerryShoppers(world, apronHeight) {
  // Match the hall's foot collider even if the landmark has not downloaded.
  const grade = meshGroundHeight(world, ferry.x, ferry.z);
  let shoppers, elapsed = 0;
  function reset() { shoppers = null; elapsed = 0; }
  function step(focus, player, occupied, dt, visible, talk = null) {
    if (Math.hypot(focus.x - ferry.x, focus.z - ferry.z) > 160 || !(dt > 0)) return;
    shoppers ??= visitors();
    elapsed += dt;
    const walker = player && Math.abs(player.y - grade) < 2
      ? { x:(player.x-ferry.x)*cos - (player.z-ferry.z)*sin, z:(player.x-ferry.x)*sin + (player.z-ferry.z)*cos }
      : null;
    const depth = (focus.x-ferry.x)*sin + (focus.z-ferry.z)*cos;
    for (const shopper of shoppers) {
      const held = isHeld(talk, shopper.person.id); // (they talk with the player on foot: small-talk/)
      if (!held) advance(shopper, shoppers, walker, occupied, dt);
      // The walls of the cross aisle occlude the wings from the plaza.
      // Leave the near-body and shadow budgets for pedestrians in view.
      if (depth < door && shopper.z >= near && Math.abs(shopper.x) > 7) continue;
      const p = shopper.person;
      // Companions take turns talking and listening. A vendor occasionally
      // looks around rather than gesturing continuously at an empty counter.
      if (p.role === 'market vendor') {
        const serving = walker && Math.hypot(walker.x-shopper.x, walker.z-shopper.z) < 3;
        p.chat = Boolean(serving && (elapsed + p.id * 2.3) % 6 < 2.8);
      } else if (!shopper.pace) {
        // Keep the listener facing their companion. Stagger the pairs so the
        // whole market doesn't switch speakers at exactly the same moment.
        const pair = Math.floor((p.id - firstPair) / 2);
        const half = 2.8 + .35 * (pair % 4);
        p.mode = 'talk';
        p.chat = Math.floor((elapsed + pair * 1.7) / half) % 2 === p.id % 2;
      }
      [p.x,p.z] = ferry.toWorld(shopper.x,shopper.z);
      if (held) standHeld(talk, p, dt);
      if (shopper.z < -7) p.y = apronHeight?.(p.x, p.z) ?? meshGroundHeight(world, p.x, p.z);
      else if (shopper.z > backDoor) {
        const rise = Math.max(0, (rampEnd - shopper.z) / (rampEnd - backDoor));
        p.y = grade + floor * rise;
      } else p.y = grade + (shopper.z < door ? .17 : floor);
      // Don't appear on top of a player when they first approach. Once
      // visible, the normal foot collider lets people brush past each other.
      p.visible ||= !occupied(p.x,p.z);
      if (p.visible) visible.push(p);
    }
  }
  return { reset, step };
}
