// Park life: groups of people who do things together in Golden Gate Park, the Panhandle, Alamo
// Square and on Marina Green, and the Panhandle park itself (waterfront/panhandle/).
//
// main.js makes one call per frame:
//   parkLife(scene, terrainGround, dt, camera, { player, car, ride, weather, promenade, sidewalk });
// Street events of other modules use window.__parkLife: addGroup, cheer, loud, removeGroup (see createParkLife).
// park-fun (2026-11-30): a band and a crowd at the bandshell, picnics with food, family photographs, bikes,
// and people who turn, wave and cheer at a car rolling by on the park road (react.mjs).
// The first call sets everything up. Nothing is built or drawn while the camera is far from every
// park (the Ferry Building start is about 4 km from the nearest), so the start costs one distance
// check per group a frame. Near a park: at most 20 groups (10 in low quality) are live (the nearest within
// LIVE_M), each person is a handful of instanced parts (figures.js) and the nearest adults are
// skinned bodies (near-bodies.js). window.__parkLife.info() reports the state for tests.
import { jointsOf, pointsOf } from './tumbled.mjs';
import { upright } from '../promenade/tumble.mjs';
import * as T from 'three';
import { CONCOURSE_LIFT } from '../ggp-concourse/surface.js';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { passCullFor } from '../../src/render/pass-cull.ts';
import { solvePose, clamp, rand, hash32 } from './rig.mjs';
import { ACTIVITIES, castGroup } from './activities.mjs';
import { PLAN, placeGroups, liveCaps, BANDSHELL, STAGE } from './places.mjs';
import { backOff, playerSpot, reactTo, reactionPose, LOUD_S, LOUD_M } from './react.mjs';
import { isHeld } from '../small-talk/hold.mjs';
import { aroundPlayer } from '../promenade/walk-around.mjs';
import { Figures } from './figures.js';
import { Props } from './props.js';
import { figureHeadphones } from './headphones.js';
import { AHEAD_M, CLOSE_M, createNearBodies, lookLike } from './near-bodies.js';
import { createPanhandle } from '../panhandle/index.js';

export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;
/** At the wheel from this speed (m/s) on, real bodies are for those within NEAR_M: nobody sees more on the way past. The reach grows and shrinks by REACH_MPS. */
export const REACH_FROM = 7, REACH_MPS = 25;
export const bodyReach = (was, moving, dt) => { const to = moving ? NEAR_M : NEAR_FAR_M; return was + Math.max(-REACH_MPS * dt, Math.min(REACH_MPS * dt, to - was)); };
/** The list of places is looked through every SCAN frames (or 100 ft), for groups up to SCAN_M beyond their own distance. */
const SCAN = 20, SCAN_M = 60;
/** The soft shadow at their feet is less than a pixel tall from here on. */
const SHADOW_M = 100;
/** Groups farther away than this take every LAZY_EVERY-th frame only, and from FARTHER_M on every fifth. */
const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;
/** Things a hand closes around. */
const HELD_UPRIGHT = new Set(['cup', 'cone', 'bottle']);
const SMALL_PROPS = new Set(['cup', 'phone', 'sandwich', 'bottle', 'bowl', 'plate', 'watermelon', 'cone', 'ball', 'tennis', 'camera', 'headphones', 'headset', 'taco']);
/** The park ground images and the Panhandle lawn are drawn 7.5 to 9.5 cm over the terrain. */
const LIFT = 0.085;
let instance = null;

/**
 * The adults close enough for a skinned body, nearest first, with at most ACT_NEAR_MAX of the street acts' people beyond CLOSE_M.
 * With `view` { x, z, dx, dz } (the eye and where it looks), those behind the camera give their body to somebody in the picture.
 */
export function skinnedFirst(list, reach = NEAR_M, view = null) {
  let acting = 0;
  const seen = (e) => !view || e.dist < 5 || (e.wx - view.x) * view.dx + (e.wz - view.z) * view.dz > 0.5 * Math.hypot(e.wx - view.x, e.wz - view.z);
  return list.filter((e) => e.m.kind === 'adult' && e.dist < (e.g.act ? Math.min(reach, NEAR_M) : reach) && seen(e)).sort((a, b) => !!b.body - !!a.body || a.dist - b.dist)
    .filter((e) => !e.g.act || acting++ < ACT_NEAR_MAX || e.dist < CLOSE_M);
}

/** Sidewalk groups that are out of the picture and more than this far (m) from the camera wait: nobody sees them. (The picture reaches 44 degrees to each side; here 65 and the size of the group.) */
export const BEHIND_M = 40;
const PICTURE_COS = 0.42;
export function behind(g, view) {
  if (!g.act || !view) return false;
  const x = g.x - view.x, z = g.z - view.z, d = Math.hypot(x, z);
  return d > BEHIND_M && x * view.dx + z * view.dz < d * PICTURE_COS - (g.radius ?? 0) - 6;
}

/** The one per-frame hook. */
export function parkLife(scene, ground, dt, camera, state = {}) {
  if (!instance || instance.scene !== scene) {
    instance = createParkLife(scene, ground);
    if (state.unseen) return instance; // (behind the loading photo: their bodies in the next frame, the two together take a tenth of a second)
  }
  instance.update(dt, camera, state);
  return instance;
}

/** The people of the audiences that stand now (main.js: the walkers of the sidewalk go round them). */
export const eventVisitors = () => instance?.visitors() ?? [];
export const parkFolks = () => instance?.folks() ?? [];

/** What this visit has of the park people. */
function visit() {
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  // low quality mode (?quality=low, as main.js decides it) halves the live groups and the skinned bodies
  const low = params.get('quality') === 'low';
  // The street acts (?busy=0: without them) share their streets with the sidewalk crowd's own skinned bodies: only the nearest few are skinned.
  return { params, low, acts: !low && params.get('busy') !== '0' };
}
let places = null;
const placesFor = ({ acts, low }) => placeGroups(acts ? PLAN : PLAN.filter((p) => !p.act), { low });
/** main.js, when this code has come: the places are looked for in a task of their own (40 ms), not in the frame that shows the first of them. */
export function findPlaces() { places = placesFor(visit()); }

export function createParkLife(scene, ground) {
  const root = new T.Group(); root.name = 'park life'; scene.add(root);
  const { params, low, acts } = visit(), caps = liveCaps(low);
  const groups = (places ?? placesFor({ acts, low })).map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));
  places = null;
  let figures = null, props = null, shadows = null, near = null, awake = false, frame = 0;
  let standing = [], visitors = [], folks = [], clock = 0, louds = [], promenade = null, sidewalk = null;
  const scan = { age: SCAN, size: -1, x: 0, z: 0, list: [], was: [], nearest: Infinity };
  let reach = NEAR_FAR_M;
  const stats = { live: 0, people: 0, near: 0, creatures: 0, props: 0, ms: 0 };
  const lamps = { on: false };
  // ?perf test hooks: ?parkFreeze=<seconds> holds every group clock (pictures), and
  // __parkLife.pretend({ x, z, sports, onFoot }) stands in for the player (reaction checks).
  const freeze = params.has('perf') && params.has('parkFreeze') ? Number(params.get('parkFreeze')) : null;
  let pretend = null;
  const panhandle = createPanhandle(scene, ground, { low });


  // (an audience stands on the raised sidewalk, which is not part of the terrain)
  const support = (g, x, z) => g.stage ? g.stageY : (g.visit || g.town ? sidewalk?.(x, z) : null)
    ?? ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : LIFT);

  function wake() {
    figures = new Figures(460); props = new Props(); shadows = new ContactShadows(low ? 480 : 640);
    // The figures are culled per instance at each screen render (src/render/pass-cull.ts).
    if (scene.isScene) figures.usePassCull(passCullFor(scene));
    root.add(figures.group, props.group, shadows.mesh);
    near = createNearBodies(root, caps.near, { shoeContact: true });
    awake = true;
  }

  const LEVEL = [0, 0];
  /** [pitch, roll] of the lawn under a person, or half of their shadow is under the grass of a slope. Read again when they have moved. */
  function slopeAt(e, x, z, h) {
    const s = e.m.slope ??= { x: 1e9, z: 0, gx: 0, gz: 0, out: [0, 0] };
    if (Math.abs(x - s.x) + Math.abs(z - s.z) > 0.4) {
      s.x = x; s.z = z;
      s.gx = support(e.g, x + 0.5, z) - support(e.g, x - 0.5, z); s.gz = support(e.g, x, z + 0.5) - support(e.g, x, z - 0.5);
      if (Math.abs(s.gx) > 0.6 || Math.abs(s.gz) > 0.6) s.gx = s.gz = 0; // (an edge, not a slope)
    }
    s.out[0] = Math.atan(s.gx * Math.sin(h) - s.gz * Math.cos(h)); s.out[1] = -Math.atan(s.gx * Math.cos(h) + s.gz * Math.sin(h));
    return s.out;
  }

  const ahead = new T.Vector3(), eyeView = { x: 0, z: 0, dx: 0, dz: 0 };
  function viewOf(camera) {
    camera.getWorldDirection(ahead);
    const l = Math.hypot(ahead.x, ahead.z);
    if (l < 0.3) return null; // looking down: everybody can be in the picture
    return Object.assign(eyeView, { x: camera.position.x, z: camera.position.z, dx: ahead.x / l, dz: ahead.z / l });
  }

  function update(dt, camera, state) {
    if (pretend) state = { ...state, player: pretend.onFoot ? pretend : null, car: pretend.onFoot ? null : { x: pretend.x, z: pretend.z, speed: pretend.speed ?? 3 }, onFoot: !!pretend.onFoot, ride: { sports: !!pretend.sports } };
    const eye = camera.position;
    promenade = state.promenade ?? null; sidewalk = state.sidewalk ?? null;
    lamps.on = !!state.weather && !/^(clear|morning)$/.test(state.weather);
    panhandle.update(eye, lamps.on, state.knocks);
    const over = Math.max(0, eye.y - 60) * 0.8, far2 = (g) => (g.x - eye.x) ** 2 + (g.z - eye.z) ** 2 + over * over;
    if (++scan.age >= SCAN || scan.size !== groups.length || (scan.x - eye.x) ** 2 + (scan.z - eye.z) ** 2 > (SCAN_M / 2) ** 2) {
      for (const g of scan.list) g.live = false;
      scan.age = 0; scan.size = groups.length; scan.x = eye.x; scan.z = eye.z; scan.list = [];
      let least = Infinity;
      for (const g of groups) { const d2 = far2(g); if (d2 < least) least = d2; if (d2 < ((g.liveM ?? LIVE_M) + SCAN_M) ** 2) scan.list.push(g); }
      scan.nearest = Math.sqrt(least);
      for (const g of scan.was) g.live = true;
    }
    const nearest = scan.nearest;
    for (const g of scan.list) g.d = Math.sqrt(far2(g));
    if (nearest > WAKE_M) { if (awake) root.visible = false; visitors = []; folks = []; return; }
    if (!awake) wake();
    root.visible = true;
    const t0 = performance.now();
    frame++; clock += dt;
    louds = louds.filter((l) => clock < l.until);
    const view = viewOf(camera), live = scan.list.filter((g) => g.d < (g.liveM ?? LIVE_M) && !behind(g, view)).sort((a, b) => a.d - b.d).slice(0, caps.groups);
    for (const g of live) g.wasLive = g.live;
    for (const g of scan.was) g.live = false;
    scan.was = live;
    figures.begin(); props.begin(); shadows.begin(); near.begin();
    const player = state.player ?? state.car, onFoot = !!state.onFoot, spot = playerSpot(state), sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);
    let people = 0, creatures = 0;
    const drawList = [];
    standing = []; visitors = []; folks = [];
    for (const g of live) {
      g.live = true;
      // the stage floor of the bandshell model stands STAGE.top over the ground at the model's origin
      if (g.stage && g.stageY == null) g.stageY = ground(BANDSHELL.x, BANDSHELL.z) + STAGE.top;
      if (!g.members) g.members = castGroup(g).map((m) => ({ ...m, look: lookLike(m, low), react: 0, wave: 0 }));
      // (far away: this frame shows them as the last one did)
      if (!low && g.kept && g.d > LAZY_M && g.wasLive && !g.stage && (frame + g.id) % (g.d > FARTHER_M ? FARTHER_EVERY : LAZY_EVERY) && !g.members.some((m) => m.person?.fall)) {
        g.late = (g.late ?? 0) + dt;
        for (const e of g.kept.drawn) { e.wy = e.y0; drawList.push(e); } standing.push(...g.kept.standing); visitors.push(...g.kept.visitors);
        for (const w of g.kept.folks) folks.push(w);
        continue;
      }
      const from = [drawList.length, standing.length, visitors.length, folks.length], now = dt;
      dt += g.late ?? 0; g.late = 0;
      const spec = ACTIVITIES[g.activity];
      // reactions: the player close on foot, or a sports car rolling by
      const rx = player ? player.x - g.x : 1e9, rz = player ? player.z - g.z : 1e9, pd = Math.hypot(rx, rz);
      // A car that comes up their lawn: they stop what they do, look at it and back away from it.
      const intruder = state.car && !onFoot && !g.act && !g.visit && !g.stage && !spec.path && pd < g.radius + 9;
      const stareWanted = intruder || (!onFoot && sports && pd < 34 + g.radius && speed < 16 && spec.stare === 'stop') ? 1 : 0;
      g.stare += (stareWanted - g.stare) * (1 - Math.exp(-dt * (stareWanted ? 2.5 : 1.2)));
      g.t = freeze != null ? freeze + (g.t0 ?? (g.t0 = 0)) : g.t + dt * (1 - 0.92 * g.stare);
      const fr = spec.frame(g, g.t, g.members);
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      // the player in the group frame
      const target = player ? [rx * c + rz * s, -rx * s + rz * c] : null;
      // (the newest loud thing near this group, in the group frame, comes before the car)
      const loud = louds.findLast((l) => Math.hypot(l.x - g.x, l.z - g.z) < l.radius + g.radius);
      const heard = loud && [(loud.x - g.x) * c + (loud.z - g.z) * s, -(loud.x - g.x) * s + (loud.z - g.z) * c];
      fr.members.forEach((st, i) => {
        const m = g.members[i];
        if (!st) return;
        let { x, z, heading } = st;
        let pose = st.pose;
        // (an audience watches its event, not the player who comes by)
        const at = heard ?? (g.visit ? null : target);
        if ((at || m.react > 0.01) && !st.creature && !g.stage) {
          // (from the car to the loud thing and back they turn, they do not jump)
          m.turning = heard ? 1 : Math.max(0, (m.turning ?? 0) - dt);
          const step = m.at && m.react > 0.05 && m.turning > 0 ? 1 - Math.exp(-7 * dt) : 1;
          if (at) m.at = step < 1 ? [m.at[0] + (at[0] - m.at[0]) * step, m.at[1] + (at[1] - m.at[1]) * step] : at;
          const r = reactTo(g, m, st, m.at, at ? { onFoot, sports, speed, dt, distance: pd, stare: g.stare, loud: !!heard, talk: isHeld(state.talk, 5e6 + g.id * 64 + i) && (state.talk.speaking ? 2 : 1) } : { onFoot: false, away: true, dt, stare: 0 });
          if (r.weight > 0.01) ({ pose, heading } = reactionPose(m, st, r, g.t));
        }
        const wx0 = g.x + x * c - z * s, wz0 = g.z + x * s + z * c;
        let wx = wx0, wz = wz0;
        if (m.kind === 'adult' && !st.creature && (intruder || m.back)) {
          const w = backOff(m, wx, wz, intruder ? state.car : null, dt, pose);
          wx = w.x; wz = w.z; pose = w.pose;
        }
        // Who runs, rides or walks along a path goes round a player who stands on it.
        if (spec.path && (m.pass?.aside || onFoot && player && Math.abs(wx - player.x) < 3 && Math.abs(wz - player.z) < 3)) {
          const w = Object.assign(m.pass ??= {}, { x: wx, z: wz, v: 2.6 }), h = g.heading + st.heading;
          aroundPlayer(w, onFoot ? player : null, Math.sin(h), -Math.cos(h), support(g, wx, wz), dt);
          wx = w.x; wz = w.z;
        }
        // The grown-ups step aside, leap or tumble (promenade/tumble.mjs). A car never touches a child or an animal: they step clear of it.
        const grown = m.kind === 'adult' && !m.stroller && !st.creature && !g.stage;
        if (state.car && !onFoot && !grown) {
          const cx = wx - state.car.x, cz = wz - state.car.z, cd = Math.hypot(cx, cz);
          if (cd < 2.8 && cd > 1e-3) { wx += (cx / cd) * (2.8 - cd); wz += (cz / cd) * (2.8 - cd); }
        }
        let wh = g.heading + heading, body = null;
        if (grown) {
          const w = m.person ??= { id: 6e6 + g.id * 64 + i, type: 'walker', knockable: true, v: 0, pointsNow: () => m.drawn && pointsOf(m.drawn.j, m.d, m.drawn.at) };
          if (w.fall && g.wasLive) {
            Object.assign(w.fall.home, { x: wx, z: wz, heading: wh });
            wx = w.x; wz = w.z; wh = w.heading;
            body = w.fall.points ?? upright(w, support(g, wx, wz));
            pose = { ground: true };
          } else { w.fall = null; w.x = wx; w.z = wz; w.heading = wh; w.y = support(g, wx, wz); }
          if (spot && Math.abs(wx - spot.x) < 70 && Math.abs(wz - spot.z) < 70 && !m.replaced) folks.push(w);
          else w.fall = null;
        }
        // What they ride or push goes where they go; a bike whose rider was thrown lies where it fell.
        const down = grown && !!m.person?.fall && !/aside|wait/.test(m.person.fall.phase ?? '');
        if (down && !m.dropped) m.dropped = { x: wx0, z: wz0, heading: g.heading + heading };
        else if (!down) m.dropped = null;
        m.moved = [wx - wx0, wz - wz0];
        const gy = support(g, wx, wz), wy = gy + (body ? 0 : st.lift ?? 0);
        if (m.kind === 'adult' && !st.creature && !pose.ground && !pose.seated && !g.stage) standing.push({ id: 5e6 + g.id * 64 + i, x: wx, y: wy, z: wz, heading: wh, member: m, still: !spec.path && Math.hypot(wx - (m.wasX ?? wx), wz - (m.wasZ ?? wz)) <= 0.25 * dt });
        m.wasX = wx; m.wasZ = wz;
        if (g.visit) visitors.push({ id: 5e6 + g.id * 64 + i, x: wx, z: wz, v: 0 });
        if (m.replaced) return;
        drawList.push({ g, m, st, pose, wx, wy, y0: wy, wz, wh, gy, i, body, dist: Math.hypot(wx - eye.x, wz - eye.z, wy - eye.y) });
      });
      g.frameProps = fr.props;
      for (const m of g.members) m.holds = null;
      if (!low) for (const p of fr.props ?? []) if (p.attach && HELD_UPRIGHT.has(p.type)) g.members[p.attach.m].holds = p.attach.joint;
      g.kept = g.d > LAZY_M ? { drawn: drawList.slice(from[0]), standing: standing.slice(from[1]), visitors: visitors.slice(from[2]), folks: folks.slice(from[3]) } : null;
      dt = now;
    }
    // the nearest adults are skinned bodies; those farther on have their files fetched before the player is there
    if (!low && frame % 10 === 0) near.ahead(drawList.filter((e) => e.m.kind === 'adult' && e.dist < AHEAD_M).sort((a, b) => a.dist - b.dist));
    reach = bodyReach(reach, !onFoot && speed > REACH_FROM, dt);
    const nearSet = near.choose(skinnedFirst(drawList, low ? NEAR_M : reach, low ? null : view));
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
      const j = e.j && e.g.late ? e.j : e.body ? jointsOf(e.body, m.d, { x: wx, y: wy, z: wz, heading: wh }) : solvePose(m.d, e.pose);
      if (m.person) { const at = m.drawn?.at ?? {}; at.x = wx; at.y = wy; at.z = wz; at.heading = wh; m.drawn = { j, at }; }
      e.j = j;
      const isNear = nearSet.has(e);
      joints.set(e.m, { j, e, near: isNear });
      if (isNear) e.wy += near.draw(e, j);
      else if (e.tape && e.g.late) figures.replay(e.tape);
      else {
        // (a group that will rest for some frames: its people's parts are kept as written)
        const from = e.g.kept ? figures.marks() : null;
        figures.person([wx, wy, wz], wh, j, m.d, m.look);
        e.tape = from && (m.tape = figures.tape(m.tape));
      }
      // (a real body whose programs and pictures are not ready: the figure stands there as well)
      if (isNear && near.coming(m)) figures.person([wx, wy, wz], wh, j, m.d, m.look);
      const flat = e.pose.ground;
      const tall = m.d.H / 1.72, [pitch, roll] = e.dist < NEAR_FAR_M ? slopeAt(e, wx, wz, wh) : LEVEL;
      if (e.dist < SHADOW_M) shadows.add(wx, e.gy + 0.02, wz, wh, (flat ? 0.75 : 0.55) * tall, (flat ? 1.6 : 0.5) * tall, pitch, roll);
      if (e.dist < NEAR_FAR_M && !low) shadows.add(wx, e.gy + 0.025, wz, wh, (flat ? 1.3 : 1.25) * tall, (flat ? 2.2 : 1.15) * tall, pitch, roll); // (the wide, soft one: the sky they hide from the grass)
      people++;
    }
    // props
    let nprops = 0;
    for (const g of live) {
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      for (const p of g.frameProps ?? []) {
        // hand-sized props (cups, phones, food) are a pixel past 120 m: not drawn there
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
        let wx = g.x + p.x * c - p.z * s, wz = g.z + p.x * s + p.z * c;
        const rider = p.rider === undefined ? null : g.members[p.rider];
        if (rider?.dropped) { const q = rider.dropped; props.add(p.type, q.x, support(g, q.x, q.z) + 0.1, q.z, q.heading, 0, Math.PI / 2, p.s ?? 1, p.color ?? 0); continue; }
        if (rider?.moved) { wx += rider.moved[0]; wz += rider.moved[1]; }
        props.add(p.type, wx, support(g, wx, wz) + (p.y ?? 0) + (p.type === 'blanket' ? 0.015 : 0), wz, g.heading + (p.yaw ?? 0), p.pitch ?? 0, p.roll ?? 0, p.s ?? 1, p.color ?? (p.kid ?? g.seed % 7));
      }
    }
    figures.end(); props.end(); shadows.end(); near.end(dt);
    stats.live = live.length; stats.people = people; stats.near = nearSet.size; stats.creatures = creatures; stats.props = nprops;
    stats.ms = stats.ms * 0.9 + (performance.now() - t0) * 0.1;
  }

  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpE = new T.Euler(0, 0, 0, 'YXZ'), tmpS = new T.Vector3(1, 1, 1), tmpP = new T.Vector3();
  const basis = new T.Matrix4(), tmpUp = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
  function jointWorld(m, joints, name) {
    const rec = joints.get(m);
    if (!rec) return null;
    const { j, e } = rec, c = Math.cos(e.wh), s = Math.sin(e.wh);
    let v = j[name];
    if (name === 'wrR' || name === 'wrL') {
      const palm = rec.near ? near.palm(m, name) : null; // (a real body's arms are a little longer or shorter than the figure's)
      if (palm) return palm;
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
    if (rec.near && HELD_UPRIGHT.has(p.type) && near.held(m, p.attach.joint, tmpP, tmpUp)) {
      if (p.type === 'cone') tmpP.addScaledVector(tmpUp, 0.05);
      tmpM.compose(tmpP, tmpQ.setFromUnitVectors(UP, tmpUp), tmpS);
      props.addMatrix(p.type, tmpM, p.color ?? 0);
      return;
    }
    const at = jointWorld(m, joints, p.attach.joint), o = p.attach.offset ?? [0, 0, 0];
    if (p.attach.foot) {
      // A skate turns and tips with the foot that is in it; below the ankle by the height of the ankle.
      const an = j[p.attach.joint], to = j[p.attach.foot > 0 ? 'toR' : 'toL'], x = to[0] - an[0], y = to[1] - an[1] + m.d.ankleY * 0.7, z = to[2] - an[2], tip = Math.atan2(y, Math.hypot(x, z));
      tmpQ.setFromEuler(tmpE.set(tip, -(e.wh + Math.atan2(x, -z)), 0, 'YXZ'));
      tmpP.set(0, -m.d.ankleY, 0).applyQuaternion(tmpQ).add(tmpUp.set(at[0], at[1], at[2]));
      return props.addMatrix(p.type, tmpM.compose(tmpP, tmpQ, tmpS), p.color ?? 0);
    }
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
  /**
   * Adds { activity (activities.mjs), x, z, heading, liveM?, seed?, size? }; gives the group's id. The group looks along
   * `heading` (compass, radians). For 'audience' (size 4 to 8) `heading` runs along the curb instead, the way the traffic
   * beside it goes, so the street is on its left; with `look: { x, z }` they face the side of the curb where that point is.
   * Give a place on the sidewalk 1 m or more from the curb. Phones (?quality=low) get no audience: the id is null.
   */
  function addGroup({ activity, x, z, heading = 0, liveM = 260, seed, size, look }) {
    const spec = ACTIVITIES[activity];
    if (!spec) throw new Error('unknown activity ' + activity);
    const visit = !!spec.onDemand;
    if (visit && low) return null;
    if (visit) heading += look && (look.x - x) * Math.cos(heading) + (look.z - z) * Math.sin(heading) > 0 ? Math.PI / 2 : -Math.PI / 2;
    const id = nextId++;
    groups.push({ id, venue: 'street', activity, x, z, heading, liveM, size, visit, cheers: [], fixed: true, radius: spec.radius, seed: seed ?? hash32('park-life', id, activity), t: 0, stare: 0, members: null, live: false });
    return id;
  }
  /** An audience throws its arms up and hops for about 3 s. False when there is no such audience. */
  function cheer(id) {
    const g = groups.find((q) => q.id === id && q.visit);
    if (g) g.cheers = [...g.cheers.slice(-1), g.t];
    return !!g;
  }
  /** A loud thing at (x, z), a strike or a pop: people of the groups and on the sidewalks turn to it, and many cheer. */
  function loud(x, z, { radius = LOUD_M } = {}) {
    louds.push({ x, z, radius, until: clock + LOUD_S });
    promenade?.loud({ x, z, radius });
  }
  function removeGroup(id) { const i = groups.findIndex((g) => g.id === id); if (i >= 0) groups.splice(i, 1); return i >= 0; }
  /**
   * The grown-ups on their feet within `radius` of a point, as drawn in the last frame: { id, x, y, z, heading, member }.
   * `id` is no walker's id (promenade/crowd.mjs). With member.replaced = true that person is not drawn, until it is cleared.
   */
  const membersNear = (x, z, radius) => standing.filter((p) => Math.hypot(p.x - x, p.z - z) <= radius);

  const api = {
    scene, update, addGroup, removeGroup, membersNear, cheer, loud,
    /** The people of the audiences, as drawn in the last frame: the walkers of the sidewalk go round them. */
    visitors: () => visitors,
    /** The grown-ups near the car as drawn in the last frame, for promenade/tumble.mjs. */
    folks: () => folks,
    info: () => ({ awake, frame, ...stats, low, caps, stage: groups.filter((g) => g.stage).map((g) => ({ x: +g.x.toFixed(1), z: +g.z.toFixed(1), y: g.stageY ?? null })), lampsOn: lamps.on, panhandle: panhandle.info(), groups: groups.map((g) => ({ id: g.id, venue: g.venue, activity: g.activity, x: +g.x.toFixed(1), z: +g.z.toFixed(1), heading: +g.heading.toFixed(3), live: g.live, stare: +g.stare.toFixed(2), d: Math.round(g.d ?? -1) })) }),
    ground: (x, z) => ground(x, z),
    pretend: (p) => { pretend = p; },
    groups,
  };
  if (typeof window !== 'undefined') window.__parkLife = api;
  return api;
}
export { clamp };
