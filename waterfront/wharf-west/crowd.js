// Sidewalk crowd on Jefferson Street: visitors walking both sidewalks between Hyde and Powell,
// and people standing at the crab stands and photographing the wharf sign. Drawn with the
// park-life figure kit (instanced, per-instance colours), and as real bodies near the camera (near-crowd.js). Updated once per rendered frame from
// the camera, only within LIVE_M of it.
import {Vector3} from 'three';
import {Figures} from '../park-life/figures.js';
import {alive, bodiesHere, createNearCrowd, createPhones, crowdMember, photoArms} from '../park-life/near-crowd.js';
import {rand} from '../park-life/rig.mjs';
import {walk, stand, side} from '../park-life/moves.mjs';
import {streetPoint, STREET, LANES, CRAB_STANDS} from './jefferson-site.mjs';
import {SIGN} from '../pier45/wharf-wheels.js';

export const LIVE_M = 230;
const LIFT = .02;

export function crowdPlan(count = 84) {
  const people = [];
  const span = STREET.east - STREET.west;
  for (let i = 0; i < count; i++) {
    const [off, dir] = LANES[i % LANES.length];
    people.push({
      kind: 'walk', seed: 7100 + i, off: off + (rand(i, 3) - .5) * .5, dir,
      x0: STREET.west + 6 + rand(i, 1) * (span - 12), speed: 1.05 + rand(i, 2) * .45,
      height: 1.55 + rand(i, 4) * .35, build: rand(i, 5) * 1.4 - .6,
    });
  }
  // Queues at the crab stands, facing the counter (north).
  for (const [k, s] of CRAB_STANDS.entries()) for (let j = 0; j < (k % 2 ? 2 : 3); j++) {
    const n = people.length;
    people.push({kind: 'stand', seed: 8300 + n, x: s.x + (j - 1) * .75 + (rand(n, 1) - .5) * .3, off: s.off - .95 - (j % 2) * .45,
      face: 0, height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: false});
  }
  // A group photographing the crab wheel from the sidewalk south-east of it.
  for (let j = 0; j < 6; j++) {
    const n = people.length;
    people.push({kind: 'stand', seed: 9100 + n, x: -1935 + j * 1.3 - 3, off: 6.8 + (j % 2) * .8, face: .4 - j * .1,
      height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: j % 3 === 0, sign: true});
  }
  return people;
}

export function addCrowd(parent, ground) {
  const figures = new Figures(130);
  figures.group.name = 'Jefferson Street crowd';
  parent.add(figures.group);
  const plan = crowdPlan().map((p, slot) => {
    const m = crowdMember(p.seed, {slot, height: p.height, build: p.build});
    return {...p, m, d: m.d, entry: {m}};
  });
  const crowd = createNearCrowd(parent, figures), phones = bodiesHere() ? createPhones(parent, 8) : null;
  if (phones) for (const p of plan) if (p.photo) p.entry.after = (e, joints) => phones.put(e, joints);
  const span = STREET.east - STREET.west;
  let lastFrame = -1, t0 = null, drawn = 0, last = null, api = null;
  function draw(eye, seconds, camera = null, dt = 0) {
    const here = [];
    for (const p of plan) {
      let x, off, heading, pose;
      if (p.kind === 'walk') {
        const run = ((p.x0 - STREET.west + p.dir * p.speed * seconds) % span + span) % span;
        x = STREET.west + run; off = p.off;
        const [, , east] = streetPoint(x, off);
        heading = p.dir > 0 ? east : east + Math.PI;
        pose = walk(p.d, seconds * p.speed / (.58 * p.d.H / 1.72) / 2 + rand(p.seed, 9));
      } else {
        x = p.x; off = p.off;
        const [, , east] = streetPoint(x, off);
        if (p.sign) {
          const [sx, sz] = streetPoint(x, off);
          heading = Math.atan2(SIGN.x - sx, -(SIGN.z - sz));
        } else heading = east - Math.PI / 2 + p.face;
        pose = alive(stand(p.d), seconds, p.seed);
        if (p.photo && phones) Object.assign(pose, photoArms(p.d, seconds, p.seed));
        else if (p.photo) pose.handR = side(1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H), pose.handL = side(-1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H);
      }
      const [wx, wz] = streetPoint(x, off);
      if (Math.hypot(wx - eye.x, wz - eye.z) > LIVE_M) continue;
      here.push(Object.assign(p.entry, {wx, wy: (api?.floor?.(wx, wz) ?? ground(wx, wz)) + LIFT, wz, wh: heading, pose}));
    }
    drawn = here.length;
    phones?.begin();
    crowd.draw(here, camera, dt);
    phones?.end();
    figures.m.head.mesh.visible = true;
  }
  // One update per rendered frame from the head mesh, which Figures never culls. It stays visible
  // (an empty instance count draws nothing) so the hook keeps running when nobody is near.
  const hook = figures.m.head.mesh, v = new Vector3(), onFrame = [];
  hook.onBeforeRender = (renderer, scene, camera) => {
    const frame = renderer.info.render.frame;
    if (frame === lastFrame || !camera?.isPerspectiveCamera) return;
    lastFrame = frame;
    camera.getWorldPosition(v);
    // The game's own clock when it hands one over (api.clock): the walkers then stand still under a
    // held or paused game clock, and two loads place them alike. Before that, page time from the first frame.
    let seconds;
    if (api.clock) seconds = api.clock();
    else {
      const now = performance.now() / 1000;
      if (t0 === null) t0 = now;
      seconds = now - t0;
    }
    draw(v, seconds, camera, last === null ? 0 : Math.max(0, Math.min(.5, seconds - last)));
    last = seconds;
    for (const fn of onFrame) fn();
    hook.visible = true;
  };
  // (api.floor(x, z): the paving's height where it stands above the ground, from main.js.)
  // Draw once at the origin of the street so a first frame has bodies in place.
  draw({x: -1960, y: 0, z: -1410}, 0);
  api = {figures, crowd, plan, count: () => drawn, draw, onFrame, clock: null, floor: null};
  return api;
}
