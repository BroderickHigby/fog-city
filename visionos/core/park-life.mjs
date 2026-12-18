// Park life: the groups of people who do things together on Marina Green and in Golden Gate Park
// (waterfront/park-life/index.js: picnics, frisbee, tai chi, a band at the bandshell, a drum
// circle, skaters on the car-free park road), who turn, wave and cheer at a car rolling past.
// The game makes one call a frame (main.js `parkLife(scene, terrainGround, dt, camera, { player,
// car, onFoot, ride, weather })`); its step is the page's index.js update, so it is mirrored here
// line for line under a drift guard (visionos/tests/drift-guard.spec-node.mjs), with the game's own
// pure modules doing the work: where the groups stand (places.mjs), what each does (activities.mjs),
// how they react (react.mjs), their poses (rig.mjs) and their looks (figures.js lookFor). Each
// person, dog and duck is drawn as the game draws it, from a few shared shapes (head, hair, torso,
// limb, ball, shoe...), and the game's own figures.js writes each shape's place here: its Figures
// methods run with a `put` that keeps the parts instead of filling three.js's instance buffers.
// The eye is the cab's, all round (a headset has no one way it looks).
//
// Not carried: the skinned near bodies (near-bodies.js: adults within 26 m of the eye, which no
// group comes to from the road; they stay figures here), the contact shadows (the app grounds
// the groups with RealityKit's own), the Panhandle's own park (never near the drive's ways), and
// the dusk lamps (the drive is by day).
import { placeGroups, liveCaps, BANDSHELL, STAGE } from '../../waterfront/park-life/places.mjs';
import { ACTIVITIES, castGroup } from '../../waterfront/park-life/activities.mjs';
import { reactTo, reactionPose } from '../../waterfront/park-life/react.mjs';
import { solvePose, rand } from '../../waterfront/park-life/rig.mjs';
import { stand } from '../../waterfront/park-life/moves.mjs';
import { Figures, lookFor } from '../../waterfront/park-life/figures.js';
import { CONCOURSE_LIFT } from '../../waterfront/ggp-concourse/surface.js';
import { discoLook } from '../../waterfront/promenade/disco.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

/**
 * index.js: `export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, SMALL_PROP_M = 240;` and its
 * `const LIFT = 0.085;` (the park ground drawn over the terrain), the car's push (`cd < 2.8`).
 */
export const PARK_LIFE = Object.freeze({ liveM: 520, wakeM: 900, nearM: 26, smallPropM: 240, lift: 0.085, carM: 2.8 });
/** The shapes a figure is drawn from (figures.js Figures `this.m`), in this order: a part's key. */
export const PARK_SHAPES = Object.freeze(['head', 'hair0', 'hair1', 'hair2', 'torso', 'hips', 'skirt', 'limb', 'ball', 'shoe', 'skate', 'cone']);
/** The shapes figures.js draws with its hair material (roughness 0.6, the rest 0.82). */
export const PARK_HAIR = Object.freeze(['hair0', 'hair1', 'hair2']);
/** The numbers a part takes in parkLifePacked: its basis columns X, Y, Z (scaled) and its place, from its group's origin. */
export const PARK_PART = 12;

// near-bodies.js: `export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];` and
// `export function parkPrint(m) { if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;`
// `return discoLook(m.seed, outfitOf(m), m.role === 'dancer'); }` (a page file: three.js and the body loader)
const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];
export function parkPrint(m) {
  if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;
  return discoLook(m.seed, outfitOf(m), m.role === 'dancer');
}

const SHAPE_INDEX = new Map(PARK_SHAPES.map((k, i) => [k, i]));

/**
 * The game's figure drawing with its parts kept: figures.js's own person, dog and duck (and their
 * limb, framed and ball) write through `put`, which this keeps as [shape, X, Y, Z, P, colour].
 */
function partRecorder() {
  const fig = Object.create(Figures.prototype);
  let parts = [];
  fig.put = (key, X, Y, Z, P, color) => { parts.push([SHAPE_INDEX.get(key), X, Y, Z, P, color]); };
  return {
    fig,
    take() { const out = parts; parts = []; return out; },
  };
}

/**
 * The park's groups (places.mjs placeGroups) stepped as index.js steps them. `ground(x, z)`: the
 * drawn ground's height (main.js terrainGround); `grounded(x, z)`: whether the drive's slice has
 * ground there (a group beyond it is never drawn: its ground is not known).
 */
export function createParkLife({ ground, grounded = () => true, low = false } = {}) {
  const caps = liveCaps(low);
  const groups = placeGroups().map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));
  const recorder = partRecorder();
  const stats = { live: 0, people: 0, creatures: 0, parts: 0 };
  let awake = false, version = 0, liveIds = [];
  // (each live group's layout: its members' parts, shape and colour, as the app builds them; and the parts this tick)
  const layouts = new Map();

  const support = (g, x, z) => g.stage ? g.stageY
    : ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : PARK_LIFE.lift);

  /** A member's parts as figures.js draws them standing (its layout: their shapes and colours never change). */
  function restParts(m) {
    if (m.kind === 'dog') recorder.fig.dog([0, 0, 0], 0, {}, m.look, m.scale ?? 1);
    else if (m.kind === 'duck') recorder.fig.duck([0, 0, 0], 0, {}, m.look);
    else recorder.fig.person([0, 0, 0], 0, solvePose(m.d, stand(m.d)), m.d, m.look);
    return recorder.take();
  }

  /**
   * One frame of index.js update: `eye` the camera ({ x, y, z }), `car` the player's car ({ x, z,
   * speed }; the taxi, never a sports car: `ride` is the game's riding record, null in the taxi).
   */
  function step(dt, eye, car) {
    const state = { car, onFoot: false, ride: null };
    let nearest = Infinity;
    for (const g of groups) { g.d = Math.hypot(g.x - eye.x, g.z - eye.z, Math.max(0, eye.y - 60) * 0.8); nearest = Math.min(nearest, g.d); }
    if (nearest > PARK_LIFE.wakeM) { if (awake) { awake = false; setLive([]); } return; }
    awake = true;
    const live = groups.filter((g) => g.d < PARK_LIFE.liveM).sort((a, b) => a.d - b.d).slice(0, caps.groups);
    for (const g of groups) g.live = false;
    const player = state.player ?? state.car, onFoot = !!state.onFoot, sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);
    let people = 0, creatures = 0, parts = 0;
    for (const g of live) {
      g.live = true;
      // the stage floor of the bandshell model stands STAGE.top over the ground at the model's origin
      if (g.stage && g.stageY == null) g.stageY = ground(BANDSHELL.x, BANDSHELL.z) + STAGE.top;
      if (!g.members) g.members = castGroup(g).map((m) => ({ ...m, look: lookFor(m, parkPrint(m)), react: 0, wave: 0 }));
      const spec = ACTIVITIES[g.activity];
      // reactions: the player close on foot, or a sports car rolling by
      const rx = player ? player.x - g.x : 1e9, rz = player ? player.z - g.z : 1e9, pd = Math.hypot(rx, rz);
      const stareWanted = !onFoot && sports && pd < 34 + g.radius && speed < 16 && spec.stare === 'stop' ? 1 : 0;
      g.stare += (stareWanted - g.stare) * (1 - Math.exp(-dt * (stareWanted ? 2.5 : 1.2)));
      g.t = g.t + dt * (1 - 0.92 * g.stare);
      const fr = spec.frame(g, g.t, g.members);
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      // the player in the group frame
      const target = player ? [rx * c + rz * s, -rx * s + rz * c] : null;
      const drawn = new Array(g.members.length).fill(null);
      fr.members.forEach((st, i) => {
        const m = g.members[i];
        if (!st) return;
        let { x, z, heading } = st;
        let pose = st.pose;
        if (target && !st.creature && !g.stage) {
          const r = reactTo(g, m, st, target, { onFoot, sports, speed, dt, distance: pd, stare: g.stare });
          if (r.weight > 0.01) ({ pose, heading } = reactionPose(m, st, r, g.t));
        }
        let wx = g.x + x * c - z * s, wz = g.z + x * s + z * c;
        // a car never drives through anyone: people step clear of it
        if (state.car && !onFoot) {
          const cx = wx - state.car.x, cz = wz - state.car.z, cd = Math.hypot(cx, cz);
          if (cd < 2.8 && cd > 1e-3) { wx += (cx / cd) * (2.8 - cd); wz += (cz / cd) * (2.8 - cd); }
        }
        const gy = support(g, wx, wz), wy = gy + (st.lift ?? 0);
        const wh = g.heading + heading;
        // (index.js draws its creatures and people from its draw list; the figures as figures.js writes them)
        if (st.creature) {
          if (m.kind === 'dog') recorder.fig.dog([wx, wy, wz], wh, st.creature, m.look, m.scale ?? 1);
          else recorder.fig.duck([wx, wy, wz], wh, st.creature, m.look);
          creatures++;
        } else {
          const j = solvePose(m.d, pose);
          recorder.fig.person([wx, wy, wz], wh, j, m.d, m.look);
          people++;
        }
        drawn[i] = recorder.take();
      });
      let layout = layouts.get(g.id);
      // (a member whose parts are not the layout's has the layout made again: the app builds it anew)
      if (layout && drawn.some((p, i) => p && (p.length !== layout.members[i].length || p.some((q, k) => q[0] !== layout.members[i][k][0])))) layout = null;
      if (!layout) {
        const origin = [g.x, support(g, g.x, g.z), g.z];
        layout = { origin, members: g.members.map((m, i) => (drawn[i] ?? restParts(m)).map(([shape, , , , , color]) => [shape, ...color])) };
        layouts.set(g.id, layout);
        version++;
      }
      layout.drawn = drawn;
      for (const p of drawn) if (p) parts += p.length;
    }
    // (a group out of reach of the eye, or beyond the slice's ground, is not drawn)
    setLive(live.filter((g) => grounded(g.x, g.z)).map((g) => g.id));
    stats.live = liveIds.length; stats.people = people; stats.creatures = creatures; stats.parts = parts;
  }

  function setLive(ids) {
    const sorted = [...ids].sort((a, b) => a - b);
    if (sorted.length !== liveIds.length || sorted.some((id, i) => id !== liveIds[i])) { liveIds = sorted; version++; }
    for (const id of [...layouts.keys()]) if (!liveIds.includes(id) && !groups[id]?.live) layouts.delete(id);
  }

  /**
   * The live groups as the app builds them: `version` changes whenever a group comes or goes or its
   * layout changes. Each group: its id and activity, its origin (x, y, z: where its parts are
   * measured from) and its members' parts in drawing order, [shape (PARK_SHAPES), r, g, b] each
   * (the part's colour, linear, which the shape's own vertex colours multiply).
   */
  function info() {
    return {
      version,
      groups: liveIds.map((id) => {
        const g = groups[id], layout = layouts.get(id);
        return { id, activity: g.activity, venue: g.venue, origin: layout.origin.map((v) => Math.round(v * 1e4) / 1e4), members: layout.members };
      }),
    };
  }

  /**
   * This frame's parts of the live groups, in info()'s order (group, member, part): PARK_PART
   * numbers each, the part's basis columns X, Y, Z (world axes, scaled) and its place from the
   * group's origin. A member not drawn this frame has every part all zeros.
   */
  function packed() {
    let n = 0;
    for (const id of liveIds) for (const m of layouts.get(id).members) n += m.length * PARK_PART;
    const out = new Float64Array(n);
    let o = 0;
    for (const id of liveIds) {
      const layout = layouts.get(id), [ox, oy, oz] = layout.origin;
      layout.members.forEach((member, i) => {
        const drawn = layout.drawn?.[i];
        if (!drawn) { o += member.length * PARK_PART; return; }
        for (const [, X, Y, Z, P] of drawn) {
          out[o++] = X[0]; out[o++] = X[1]; out[o++] = X[2];
          out[o++] = Y[0]; out[o++] = Y[1]; out[o++] = Y[2];
          out[o++] = Z[0]; out[o++] = Z[1]; out[o++] = Z[2];
          out[o++] = P[0] - ox; out[o++] = P[1] - oy; out[o++] = P[2] - oz;
        }
      });
    }
    return out;
  }

  return { step, info, packed, stats, groups, get awake() { return awake; }, get version() { return version; } };
}
