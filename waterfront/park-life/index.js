// Park life: groups of people who do things together in Golden Gate Park, the Panhandle, Alamo
// Square and on Marina Green, and the Panhandle park itself (waterfront/panhandle/).
//
// main.js makes one call per frame:
//   parkLife(scene, terrainGround, dt, camera, { player, car, ride, weather });
// park-fun (2026-11-30): a band and a crowd at the bandshell, picnics with food, family photographs, bikes,
// and people who turn, wave and cheer at a car rolling by on the park road (react.mjs).
// The first call sets everything up. Nothing is built or drawn while the camera is far from every
// park (the Ferry Building start is about 4 km from the nearest), so the start costs one distance
// check per group a frame. Near a park: at most 20 groups (10 in low quality) are live (the nearest within
// LIVE_M), each person is a handful of instanced parts (figures.js) and the nearest adults are
// skinned bodies (near-bodies.js). window.__parkLife.info() reports the state for tests.
import * as T from 'three';
import { CONCOURSE_LIFT } from '../ggp-concourse/surface.js';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { passCullFor } from '../../src/render/pass-cull.ts';
import { solvePose, clamp, rand, hash32 } from './rig.mjs';
import { ACTIVITIES, castGroup } from './activities.mjs';
import { PLAN, placeGroups, liveCaps, BANDSHELL, STAGE } from './places.mjs';
import { reactTo, reactionPose } from './react.mjs';
import { Figures, lookFor } from './figures.js';
import { Props } from './props.js';
import { figureHeadphones } from './headphones.js';
import { createNearBodies, parkPrint } from './near-bodies.js';
import { createPanhandle } from '../panhandle/index.js';

export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, SMALL_PROP_M = 240, ACT_NEAR_MAX = 4;
const SMALL_PROPS = new Set(['cup', 'phone', 'sandwich', 'bottle', 'bowl', 'plate', 'watermelon', 'cone', 'ball', 'tennis', 'camera', 'headphones', 'headset']);
/** The park ground images and the Panhandle lawn are drawn 7.5 to 9.5 cm over the terrain. */
const LIFT = 0.085;
let instance = null;

/** The adults close enough for a skinned body, nearest first, with at most ACT_NEAR_MAX of the street acts' people. */
export function skinnedFirst(list) {
  let acting = 0;
  return list.filter((e) => e.m.kind === 'adult' && e.dist < NEAR_M).sort((a, b) => a.dist - b.dist)
    .filter((e) => !e.g.act || acting++ < ACT_NEAR_MAX);
}

/** The one per-frame hook. */
export function parkLife(scene, ground, dt, camera, state = {}) {
  if (!instance || instance.scene !== scene) instance = createParkLife(scene, ground);
  instance.update(dt, camera, state);
  return instance;
}

export function createParkLife(scene, ground) {
  const root = new T.Group(); root.name = 'park life'; scene.add(root);
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  // low quality mode (?quality=low, as main.js decides it) halves the live groups and the skinned bodies
  const low = params.get('quality') === 'low', caps = liveCaps(low);
  // The street acts (?busy=0: without them) share their streets with the sidewalk crowd's own skinned bodies: only the nearest few are skinned.
  const acts = !low && params.get('busy') !== '0';
  const groups = placeGroups(acts ? PLAN : PLAN.filter((p) => !p.act), { low }).map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));
  let figures = null, props = null, shadows = null, near = null, awake = false, frame = 0;
  let standing = [];
  const stats = { live: 0, people: 0, near: 0, creatures: 0, props: 0, ms: 0 };
  const lamps = { on: false };
  // ?perf test hooks: ?parkFreeze=<seconds> holds every group clock (pictures), and
  // __parkLife.pretend({ x, z, sports, onFoot }) stands in for the player (reaction checks).
  const freeze = params.has('perf') && params.has('parkFreeze') ? Number(params.get('parkFreeze')) : null;
  let pretend = null;
  const panhandle = createPanhandle(scene, ground, { low });


  const support = (g, x, z) => g.stage ? g.stageY
    : ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : LIFT);

  function wake() {
    figures = new Figures(460); props = new Props(); shadows = new ContactShadows(480);
    // The figures are culled per instance at each screen render (src/render/pass-cull.ts).
    if (scene.isScene) figures.usePassCull(passCullFor(scene));
    root.add(figures.group, props.group, shadows.mesh);
    near = createNearBodies(root, caps.near, { shoeContact: true });
    awake = true;
  }

  function update(dt, camera, state) {
    if (pretend) state = { ...state, player: pretend.onFoot ? pretend : null, car: pretend.onFoot ? null : { x: pretend.x, z: pretend.z, speed: pretend.speed ?? 3 }, onFoot: !!pretend.onFoot, ride: { sports: !!pretend.sports } };
    const eye = camera.position;
    lamps.on = !!state.weather && !/^(clear|morning)$/.test(state.weather);
    panhandle.update(eye, lamps.on, dt);
    let nearest = Infinity;
    for (const g of groups) { g.d = Math.hypot(g.x - eye.x, g.z - eye.z, Math.max(0, eye.y - 60) * 0.8); nearest = Math.min(nearest, g.d); }
    if (nearest > WAKE_M) { if (awake) root.visible = false; return; }
    if (!awake) wake();
    root.visible = true;
    const t0 = performance.now();
    frame++;
    const live = groups.filter((g) => g.d < (g.liveM ?? LIVE_M)).sort((a, b) => a.d - b.d).slice(0, caps.groups);
    for (const g of groups) g.live = false;
    figures.begin(); props.begin(); shadows.begin(); near.begin();
    const player = state.player ?? state.car, onFoot = !!state.onFoot, sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);
    let people = 0, creatures = 0;
    const drawList = [];
    standing = [];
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
      g.t = freeze != null ? freeze + (g.t0 ?? (g.t0 = 0)) : g.t + dt * (1 - 0.92 * g.stare);
      const fr = spec.frame(g, g.t, g.members);
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      // the player in the group frame
      const target = player ? [rx * c + rz * s, -rx * s + rz * c] : null;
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
        if (m.kind === 'adult' && !st.creature && !pose.ground && !pose.seated && !g.stage) standing.push({ id: 5e6 + g.id * 64 + i, x: wx, y: wy, z: wz, heading: wh, member: m });
        if (m.replaced) return;
        drawList.push({ g, m, st, pose, wx, wy, wz, wh, gy, i, dist: Math.hypot(wx - eye.x, wz - eye.z, wy - eye.y) });
      });
      g.frameProps = fr.props;
    }
    // the nearest adults are skinned bodies
    const nearSet = near.choose(skinnedFirst(drawList));
    const joints = new Map();
    for (const e of drawList) {
      const { m, st, wx, wy, wz, wh } = e;
      if (st.creature) {
        if (m.kind === 'dog') figures.dog([wx, wy, wz], wh, st.creature, m.look, m.scale ?? 1);
        else figures.duck([wx, wy, wz], wh, st.creature, m.look);
        shadows.add(wx, e.gy, wz, wh, m.kind === 'dog' ? 0.4 : 0.22, m.kind === 'dog' ? 0.8 : 0.32);
        creatures++;
        continue;
      }
      const j = solvePose(m.d, e.pose);
      const isNear = nearSet.has(e);
      joints.set(e.m, { j, e, near: isNear });
      if (isNear) e.wy += near.draw(e, j);
      else figures.person([wx, wy, wz], wh, j, m.d, m.look);
      const flat = e.pose.ground;
      shadows.add(wx, e.gy, wz, wh, flat ? 0.7 * m.d.H / 1.72 : 0.55 * m.d.H / 1.72, flat ? 1.5 * m.d.H / 1.72 : 0.5 * m.d.H / 1.72);
      people++;
    }
    // props
    let nprops = 0;
    for (const g of live) {
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      for (const p of g.frameProps ?? []) {
        // hand-sized props (cups, phones, food) are a pixel past 240 m: not drawn there
        if (g.d > SMALL_PROP_M && SMALL_PROPS.has(p.type)) continue;
        nprops++;
        if (p.attach) { attachProp(p, g, joints); continue; }
        if (p.type === 'line') {
          const a = jointWorld(g.members[p.from.m], joints, p.from.joint);
          if (!a) continue;
          const bx = g.x + p.to[0] * c - p.to[2] * s, bz = g.z + p.to[0] * s + p.to[2] * c;
          props.line(a, [bx, support(g, bx, bz) + p.to[1], bz]);
          continue;
        }
        const wx = g.x + p.x * c - p.z * s, wz = g.z + p.x * s + p.z * c;
        props.add(p.type, wx, support(g, wx, wz) + (p.y ?? 0) + (p.type === 'blanket' ? 0.015 : 0), wz, g.heading + (p.yaw ?? 0), p.pitch ?? 0, p.roll ?? 0, p.s ?? 1, p.color ?? (p.kid ?? g.seed % 7));
      }
    }
    figures.end(); props.end(); shadows.end(); near.end(dt);
    stats.live = live.length; stats.people = people; stats.near = nearSet.size; stats.creatures = creatures; stats.props = nprops;
    stats.ms = stats.ms * 0.9 + (performance.now() - t0) * 0.1;
  }

  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpE = new T.Euler(0, 0, 0, 'YXZ'), tmpS = new T.Vector3(1, 1, 1), tmpP = new T.Vector3();
  const basis = new T.Matrix4();
  function jointWorld(m, joints, name) {
    const rec = joints.get(m);
    if (!rec) return null;
    const { j, e } = rec, c = Math.cos(e.wh), s = Math.sin(e.wh);
    let v = j[name];
    if (name === 'wrR' || name === 'wrL') {
      const el = j[name === 'wrR' ? 'elR' : 'elL'];
      v = [v[0] + (v[0] - el[0]) * 0.3, v[1] + (v[1] - el[1]) * 0.3, v[2] + (v[2] - el[2]) * 0.3];
    }
    return [e.wx + v[0] * c - v[2] * s, e.wy + v[1], e.wz + v[0] * s + v[2] * c];
  }
  function attachProp(p, g, joints) {
    const m = g.members[p.attach.m], rec = joints.get(m);
    if (!rec) return;
    const { j, e } = rec, c = Math.cos(e.wh), s = Math.sin(e.wh);
    if (p.type === 'headphones' && rec.near) {
      const height = near.headphones(m, basis);
      if (height != null) return props.headphones(basis, height, p.color);
    }
    const at = jointWorld(m, joints, p.attach.joint), o = p.attach.offset ?? [0, 0, 0];
    if (p.attach.joint === 'head') {
      const R = j.Rh, col = (k) => [R[k] * c - R[6 + k] * s, R[3 + k], R[k] * s + R[6 + k] * c];
      const X = col(0), Y = col(1), Z = col(2);
      if (p.type === 'headphones') {
        const height = figureHeadphones(basis, m, at, X, Y, Z);
        return props.headphones(basis, height, p.color);
      }
      const r = m.d.headR / 0.1;
      const dy = o[1] - (rec.near ? 0.07 : 0.02);
      basis.set(X[0] * r, Y[0] * r, Z[0] * r, at[0] + Y[0] * dy, X[1] * r, Y[1] * r, Z[1] * r, at[1] + Y[1] * dy, X[2] * r, Y[2] * r, Z[2] * r, at[2] + Y[2] * dy, 0, 0, 0, 1);
      props.addMatrix(p.type, basis, p.color ?? 0);
      return;
    }
    tmpP.set(at[0] + o[0] * c - o[2] * s, at[1] + o[1], at[2] + o[0] * s + o[2] * c);
    tmpQ.setFromEuler(tmpE.set(p.pitch ?? 0, -(e.wh + (p.yaw ?? 0)), p.roll ?? 0, 'YXZ'));
    tmpM.compose(tmpP, tmpQ, tmpS);
    if (p.type === 'bubble') return;
    props.addMatrix(p.type, tmpM, p.color ?? 0);
  }

  // Groups that other modules ask for (street events): the same life as the planned ones.
  let nextId = 1e5;
  /** Adds { activity (activities.mjs), x, z, heading, liveM?, seed? }; gives the group's id. */
  function addGroup({ activity, x, z, heading = 0, liveM = 260, seed }) {
    const spec = ACTIVITIES[activity];
    if (!spec) throw new Error('unknown activity ' + activity);
    const id = nextId++;
    groups.push({ id, venue: 'street', activity, x, z, heading, liveM, fixed: true, radius: spec.radius, seed: seed ?? hash32('park-life', id, activity), t: 0, stare: 0, members: null, live: false });
    return id;
  }
  function removeGroup(id) { const i = groups.findIndex((g) => g.id === id); if (i >= 0) groups.splice(i, 1); return i >= 0; }
  /**
   * The grown-ups on their feet within `radius` of a point, as drawn in the last frame: { id, x, y, z, heading, member }.
   * `id` is no walker's id (promenade/crowd.mjs). With member.replaced = true that person is not drawn, until it is cleared.
   */
  const membersNear = (x, z, radius) => standing.filter((p) => Math.hypot(p.x - x, p.z - z) <= radius);

  const api = {
    scene, update, addGroup, removeGroup, membersNear,
    info: () => ({ awake, frame, ...stats, low, caps, stage: groups.filter((g) => g.stage).map((g) => ({ x: +g.x.toFixed(1), z: +g.z.toFixed(1), y: g.stageY ?? null })), lampsOn: lamps.on, panhandle: panhandle.info(), groups: groups.map((g) => ({ id: g.id, venue: g.venue, activity: g.activity, x: +g.x.toFixed(1), z: +g.z.toFixed(1), heading: +g.heading.toFixed(3), live: g.live, stare: +g.stare.toFixed(2), d: Math.round(g.d ?? -1) })) }),
    ground: (x, z) => ground(x, z),
    pretend: (p) => { pretend = p; },
    groups,
  };
  if (typeof window !== 'undefined') window.__parkLife = api;
  return api;
}
export { clamp };
