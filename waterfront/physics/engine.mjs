// The wreck physics (owner, 2026-12-23: "add real physics so it can blow up other cars ... make everything
// flip, and use real physics engines"). Rapier (rapier.rs, Apache-2.0) runs only for cars that a blast
// has thrown loose: each is a rigid box with mass that tumbles, rolls and bounces on a patch of the real
// ground, off the walls of the buildings near it and off the other loose cars. Cars still driving near
// the action are boxes with their real mass that go where their own step puts them: a wreck and a driving
// car trade momentum, and drive's car gets its share back from taken(). Nothing else in the
// city is in this world, and the engine is loaded only when a race with rockets starts (phone memory:
// App Store thread, 2026-12-23: under 24 MB, given back after the race).
//
// Frames: game metres (+x east, +y up, +z south), headings clockwise from north. A model faces -z and
// is drawn with rotation.y = -heading, so a car's rest rotation is a turn of -heading about +y.

let loading = null, loaded = null;
/**
 * The engine, loaded once (a separate chunk in the web build). Resolves to the Rapier module. A load that
 * fails (a lost download) is not kept: the next call tries again.
 */
export function loadEngine(load = () => import('@dimforge/rapier3d-compat')) {
  loading ??= load().then(async (m) => {
    const R = m.default ?? m;
    await R.init();
    loaded = R;
    return R;
  }).catch((e) => { loading = null; throw e; });
  return loading;
}
/** The engine once loadEngine() has resolved, else null. */
export const loadedEngine = () => loaded;

export const WRECK = Object.freeze({
  hz: 60,
  /** The ground patch: cells of `cell` m, `cells` across, rebuilt when the action is `recentre` m off its middle. */
  ground: Object.freeze({ cell: 1.5, cells: 64, recentre: 26 }),
  /** Walls of the buildings within `reach` m of a loose car: `thick` m, at most `high` m tall. */
  walls: Object.freeze({ reach: 40, thick: .4, high: 14 }),
  /** (a car on its roof or side slides at 0.36 to 0.65 g) */
  friction: .5, restitution: .18,
  /** A car is at rest after `still` s under `slow` m/s and `turn` rad/s. */
  rest: Object.freeze({ still: .9, slow: .45, turn: .5 }),
  /** Linear and angular damping (air and scraping). */
  damping: Object.freeze({ linear: .02, angular: .35 }),
});

// Who touches whom (Rapier: 16 bits of what it is, 16 bits of what it meets): a driving car meets only the
// loose ones; its own step (race/car-step.mjs) has the ground and the walls.
const GROUPS = Object.freeze({ loose: 0x0001ffff, driven: 0x00020001, fixed: 0x00040001 });

/** A rotation of -heading about +y as a quaternion. */
export function headingQuat(heading) {
  const h = -heading / 2;
  return { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) };
}
/** Rotates v by q. */
export function rotate(q, v) {
  const { x, y, z, w } = q;
  const ix = w * v.x + y * v.z - z * v.y, iy = w * v.y + z * v.x - x * v.z, iz = w * v.z + x * v.y - y * v.x, iw = -x * v.x - y * v.y - z * v.z;
  return { x: ix * w + iw * -x + iy * -z - iz * -y, y: iy * w + iw * -y + iz * -x - ix * -z, z: iz * w + iw * -z + ix * -y - iy * -x };
}
/** The heading a body faces (its -z axis on the ground) and how upright it stands (its +y axis's y: 1 on its wheels, -1 on its roof). */
export function poseOf(q) {
  const f = rotate(q, { x: 0, y: 0, z: -1 }), u = rotate(q, { x: 0, y: 1, z: 0 });
  return { heading: Math.atan2(f.x, -f.z), up: u.y };
}

/**
 * A wreck world. Options: R (the Rapier module), ground(x, z) (the ground height), buildings(x, z, r)
 * (BuildingCollider-like: { id, footprint: [[x, z]...], baseY, topY, underY? } near a point).
 * Returns { add, drive, taken, push, step, bodies, pose, atRest, remove, has, count, dispose, info }.
 */
export function createWreckWorld({ R, ground = () => 0, buildings = () => [], dt = 1 / WRECK.hz }) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = dt;
  const bodies = new Map(); // key -> { body, kind: 'loose' | 'driven', still, half }
  const walls = new Map(); // building id -> [collider]
  const patches = []; // [{ collider, x, z }]: one ground patch for each group of loose cars
  let steps = 0;

  /** A ground patch centred near (x, z). */
  function placeGround(x, z) {
    const g = WRECK.ground, n = g.cells, size = n * g.cell;
    const cx = Math.round(x / g.cell) * g.cell, cz = Math.round(z / g.cell) * g.cell;
    const h = new Float32Array((n + 1) * (n + 1));
    // (Rapier's heightfield: heights[ix * (n + 1) + iz], centred on its body, spanning size by size)
    for (let ix = 0; ix <= n; ix++) for (let iz = 0; iz <= n; iz++) h[ix * (n + 1) + iz] = ground(cx - size / 2 + ix * g.cell, cz - size / 2 + iz * g.cell);
    const collider = world.createCollider(R.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size },
      // (without this a sliding box catches on the seams between the cells and loses up to 50 mph in a tick)
      R.HeightFieldFlags.FIX_INTERNAL_EDGES).setCollisionGroups(GROUPS.fixed)
      .setTranslation(cx, 0, cz).setFriction(WRECK.friction).setRestitution(WRECK.restitution));
    patches.push({ collider, x: cx, z: cz });
  }
  /** The patch whose middle is nearest a point, and how far off it is. */
  function nearestPatch(p) {
    let best = null, d = Infinity;
    for (const g of patches) { const r = Math.hypot(p.x - g.x, p.z - g.z); if (r < d) { d = r; best = g; } }
    return { best, d };
  }
  /**
   * Every loose car has a patch within `recentre` of it. A patch that is no car's nearest goes, so there is
   * at most one for each loose car (a wreck that slides far leaves no trail of them).
   */
  function coverGround(points) {
    for (const p of points) if (nearestPatch(p).d > WRECK.ground.recentre) placeGround(p.x, p.z);
    const used = new Set(points.map((p) => nearestPatch(p).best));
    for (let i = patches.length - 1; i >= 0; i--) {
      const g = patches[i];
      if (used.has(g)) continue;
      world.removeCollider(g.collider, false);
      patches.splice(i, 1);
    }
  }
  const loosePoints = () => [...bodies.values()].filter((b) => b.kind === 'loose').map((b) => b.body.translation());

  function placeWalls(points) {
    const want = new Map();
    for (const p of points) for (const b of buildings(p.x, p.z, WRECK.walls.reach)) want.set(b.id, b);
    for (const [id, list] of walls) if (!want.has(id)) { for (const c of list) world.removeCollider(c, false); walls.delete(id); }
    for (const [id, b] of want) {
      if (walls.has(id)) continue;
      const list = [], fp = b.footprint, bottom = b.underY ?? b.baseY, top = Math.min(b.topY, b.baseY + WRECK.walls.high);
      if (b.underY !== undefined && b.underY > b.baseY + 3) { walls.set(id, list); continue; } // (a deck over the street: the cars go under it)
      const half = Math.max(.5, (top - bottom) / 2);
      for (let i = 0; i < fp.length; i++) {
        const [ax, az] = fp[i], [bx, bz] = fp[(i + 1) % fp.length], len = Math.hypot(bx - ax, bz - az);
        if (len < .2) continue;
        const ang = Math.atan2(bz - az, bx - ax);
        // (a box along the edge: its x axis along the wall; turned about +y by -ang)
        const q = { x: 0, y: Math.sin(-ang / 2), z: 0, w: Math.cos(-ang / 2) };
        list.push(world.createCollider(R.ColliderDesc.cuboid(len / 2 + WRECK.walls.thick / 2, half, WRECK.walls.thick / 2)
          .setTranslation((ax + bx) / 2, bottom + half, (az + bz) / 2).setRotation(q).setFriction(.5).setRestitution(.1).setCollisionGroups(GROUPS.fixed)));
      }
      walls.set(id, list);
    }
  }

  /**
   * Throws a car loose: car { x, y, z, heading, vx, vy, vz }, half { x, y, z } (half extents, m: x
   * across, y up, z along), mass kg, kick { x, y, z } (m/s added to its speed), spin { x, y, z }
   * (rad/s about the world axes).
   */
  function add(key, { x, y, z, heading = 0, vx = 0, vy = 0, vz = 0, half = { x: .9, y: .7, z: 2.2 }, mass = 1500, kick = null, spin = null }) {
    remove(key);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + half.y, z).setRotation(headingQuat(heading))
      .setLinvel(vx + (kick?.x ?? 0), vy + (kick?.y ?? 0), vz + (kick?.z ?? 0)).setAngvel(spin ?? { x: 0, y: 0, z: 0 }).setLinearDamping(WRECK.damping.linear).setAngularDamping(WRECK.damping.angular).setCcdEnabled(true));
    // (the cabin is lighter than the chassis: the centre of mass sits low, so a car lands on its wheels or its side more often than its roof)
    world.createCollider(R.ColliderDesc.cuboid(half.x, half.y * .55, half.z).setTranslation(0, -half.y * .45, 0).setMass(mass * .8).setCollisionGroups(GROUPS.loose)
      .setFriction(WRECK.friction).setRestitution(WRECK.restitution), body);
    world.createCollider(R.ColliderDesc.cuboid(half.x * .82, half.y * .45, half.z * .55).setTranslation(0, half.y * .55, half.z * .05).setMass(mass * .2).setCollisionGroups(GROUPS.loose)
      .setFriction(WRECK.friction).setRestitution(WRECK.restitution), body);
    bodies.set(key, { body, kind: 'loose', still: 0, half, mass });
    // (ground and walls for every loose car, this one and the ones already thrown)
    const points = loosePoints();
    coverGround(points);
    placeWalls(points);
  }

  /**
   * A car still driving near the wrecks: a box of its mass that is where its own step put it, at its own
   * velocity (vx, vz m/s). Call each tick; drop it with remove(key). After step(), taken(key) is what the
   * wrecks did to it.
   */
  function drive(key, { x, y, z, heading, vx = 0, vz = 0, half = { x: .9, y: .7, z: 2.2 }, mass = 1400 }) {
    let it = bodies.get(key);
    if (it && it.kind !== 'driven') return;
    if (!it) {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + half.y, z).setGravityScale(0).lockRotations().enabledTranslations(true, false, true));
      world.createCollider(R.ColliderDesc.cuboid(half.x, half.y, half.z).setMass(mass).setFriction(.4).setRestitution(.1).setCollisionGroups(GROUPS.driven), body);
      it = { body, kind: 'driven', still: 0, half, mass };
      bodies.set(key, it);
    } else it.body.setTranslation({ x, y: y + half.y, z }, false);
    it.body.setRotation(headingQuat(heading), false);
    it.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    it.vx = vx; it.vz = vz;
  }

  /** The velocity change (m/s) the last step gave a driving car: { x, z }, or null when nothing touched it. */
  function taken(key) {
    const it = bodies.get(key);
    if (it?.kind !== 'driven') return null;
    const v = it.body.linvel(), x = v.x - it.vx, z = v.z - it.vz;
    return Math.hypot(x, z) > .02 ? { x, z } : null;
  }

  /** Another blast on a car already loose: kick (m/s) and spin (rad/s) added, as add's. */
  function push(key, { kick = null, spin = null }) {
    const it = bodies.get(key);
    if (!it || it.kind !== 'loose') return false;
    if (kick) { const v = it.body.linvel(); it.body.setLinvel({ x: v.x + kick.x, y: v.y + kick.y, z: v.z + kick.z }, true); }
    if (spin) { const w = it.body.angvel(); it.body.setAngvel({ x: w.x + spin.x, y: w.y + spin.y, z: w.z + spin.z }, true); }
    it.still = 0;
    return true;
  }

  /** Sets a loose car's sideways motion (m/s on the ground plane), its fall and spin left as they are. */
  function steer(key, vx, vz) {
    const it = bodies.get(key);
    if (!it || it.kind !== 'loose') return;
    const v = it.body.linvel();
    it.body.setLinvel({ x: vx, y: v.y, z: vz }, true);
  }

  function step() {
    const loose = [...bodies.values()].filter((b) => b.kind === 'loose');
    if (!loose.length) return;
    // (the ground and the walls follow the action: a patch for each group of loose cars)
    const points = loose.map((b) => b.body.translation());
    coverGround(points);
    if (steps % 30 === 0) placeWalls(points);
    world.step();
    steps++;
    for (const b of loose) {
      const v = b.body.linvel(), w = b.body.angvel();
      b.still = Math.hypot(v.x, v.y, v.z) < WRECK.rest.slow && Math.hypot(w.x, w.y, w.z) < WRECK.rest.turn ? b.still + dt : 0;
      // (a wreck that fell through a gap in the patch, or off a pier: stops where it is)
      const t = b.body.translation();
      if (t.y < ground(t.x, t.z) - 6) { b.body.setLinvel({ x: 0, y: 0, z: 0 }, false); b.body.setGravityScale(0, false); b.still = WRECK.rest.still; }
    }
  }

  /** A loose car's pose: { x, y (its box's lowest point at rest: the car's ground y), z, q, heading, up, vx, vy, vz, speed }. */
  function pose(key) {
    const it = bodies.get(key);
    if (!it) return null;
    const t = it.body.translation(), r = it.body.rotation(), v = it.body.linvel();
    const q = { x: r.x, y: r.y, z: r.z, w: r.w }, p = poseOf(q);
    return { x: t.x, y: t.y - it.half.y, z: t.z, cy: t.y, q, heading: p.heading, up: p.up, vx: v.x, vy: v.y, vz: v.z, speed: Math.hypot(v.x, v.z) };
  }

  const atRest = (key) => (bodies.get(key)?.still ?? 0) >= WRECK.rest.still;
  function remove(key) {
    const it = bodies.get(key);
    if (!it) return;
    world.removeRigidBody(it.body);
    bodies.delete(key);
  }
  const has = (key) => bodies.has(key);
  const loose = () => [...bodies].filter(([, b]) => b.kind === 'loose').map(([k]) => k);
  const count = () => loose().length;
  function dispose() {
    world.free();
    bodies.clear(); walls.clear(); patches.length = 0;
  }
  const info = () => ({ loose: count(), driven: bodies.size - count(), walls: [...walls.values()].reduce((n, l) => n + l.length, 0), steps, patch: patches[0] ? { x: patches[0].x, z: patches[0].z } : null, patches: patches.length });
  return { add, drive, taken, push, steer, step, pose, atRest, remove, has, loose, count, dispose, info };
}
