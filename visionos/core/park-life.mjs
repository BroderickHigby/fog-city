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
// Their props (props.js: blankets, baskets, cups and plates, frisbees, hoops, drums, bikes, a kite
// and its string, headphones...) are placed as index.js places them, in the group's frame or in a
// hand or on a head, by the game's own Props methods (add, addMatrix, headphones, line) writing
// into recording stand-ins for its instanced meshes.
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
import { Props, PROP_TYPES } from '../../waterfront/park-life/props.js';
import { figureHeadphones } from '../../waterfront/park-life/headphones.js';
import * as T from 'three';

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
/**
 * The props the drive places: props.js's instanced kinds (its PROP_TYPES, in its order), then its
 * bubbles, the easel's chart board and the kite strings (its `lines`); a prop's type in the poses.
 */
export const PARK_PROPS = Object.freeze([...PROP_TYPES, 'bubble', 'board', 'string']);
/** The numbers a prop takes in parkPropsPacked: its type, its tint, its basis columns X, Y, Z and its place (world). */
export const PARK_PROP = 14;
/** index.js: hand-sized props are a pixel past SMALL_PROP_M and not drawn there. */
const SMALL_PROPS = new Set(['cup', 'phone', 'sandwich', 'bottle', 'bowl', 'plate', 'watermelon', 'cone', 'ball', 'tennis', 'camera', 'headphones', 'headset']);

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
 * The game's prop placing with its props kept: props.js's own Props methods (add, addMatrix,
 * headphones, line, write) run on stand-ins for its instanced meshes, which keep each matrix and
 * instance colour in the order the game writes them. The caps are the constructor's
 * (`const cap = type === 'cup' ? 64 : type === 'djembe' ? 24 : 48;`); the bubbles', boards' and
 * strings' (64, 8, 16) are in its add and line. A kind no tint is written for keeps the colour its
 * instance colours start at (`new Float32Array(cap * 3).fill(1)`).
 */
function propRecorder() {
  const props = Object.create(Props.prototype);
  props.m = new T.Matrix4(); props.q = new T.Quaternion(); props.e = new T.Euler(0, 0, 0, 'YXZ'); props.p = new T.Vector3(); props.s = new T.Vector3();
  let list = [];
  const instanced = (type) => ({
    setMatrixAt: (i, m) => { list.push({ type, e: m.elements.slice(0, 16), colour: [1, 1, 1] }); },
    instanceColor: { setXYZ: (i, r, g, b) => { list[list.length - 1].colour = [r, g, b]; } },
  });
  props.kinds = Object.fromEntries(PROP_TYPES.map((type) => [type, { mesh: instanced(type), n: 0, cap: type === 'cup' ? 64 : type === 'djembe' ? 24 : 48 }]));
  props.bubbles = instanced('bubble');
  props.board = instanced('board');
  const lines = new Float32Array(16 * 6);
  props.lineGeo = { getAttribute: () => ({ array: lines }) };
  props.nb = 0; props.nboard = 0; props.nline = 0;
  return {
    props,
    /** The frame's props as the game wrote them, and its strings (pairs of ends, float32 as the game's line buffer). */
    take() {
      const out = list, strings = [];
      for (let k = 0; k < props.nline; k++) strings.push([[lines[k * 6], lines[k * 6 + 1], lines[k * 6 + 2]], [lines[k * 6 + 3], lines[k * 6 + 4], lines[k * 6 + 5]]]);
      list = [];
      return { list: out, strings };
    },
  };
}

/**
 * Each prop kind's tints, in the order a prop's tint picks them (props.js write: `TINTED[type]`
 * read at `tint % list.length`, as three's Color holds it, linear): written by the game's own
 * write for tints 0 to 11. A kind it tints none of has the one colour its instances start at.
 */
export function parkPropTints() {
  const { props, take } = propRecorder();
  const out = {};
  for (const type of PARK_PROPS) {
    const tints = [];
    if (props.kinds[type]) for (let t = 0; t < 12; t++) {
      props.begin();
      props.write(type, props.kinds[type], new T.Matrix4(), t);
      const [{ colour }] = take().list;
      if (!tints.some((c) => c.every((v, i) => v === colour[i]))) tints.push(colour);
    }
    out[type] = tints.length ? tints : [[1, 1, 1]];
  }
  return out;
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
  const { props, take: takeProps } = propRecorder();
  const tints = parkPropTints();
  const stats = { live: 0, people: 0, creatures: 0, parts: 0, props: 0 };
  let frameProps = { list: [], strings: [] };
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
    if (nearest > PARK_LIFE.wakeM) { if (awake) { awake = false; setLive([]); frameProps = { list: [], strings: [] }; stats.props = 0; } return; }
    awake = true;
    const live = groups.filter((g) => g.d < PARK_LIFE.liveM).sort((a, b) => a.d - b.d).slice(0, caps.groups);
    for (const g of groups) g.live = false;
    const player = state.player ?? state.car, onFoot = !!state.onFoot, sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);
    let people = 0, creatures = 0, parts = 0;
    const joints = new Map();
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
          // (index.js joints.set(e.m, { j, e, near: isNear }): no one is a near body here)
          joints.set(m, { j, e: { wx, wy, wz, wh }, near: false });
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
      g.frameProps = fr.props;
    }
    // props (index.js, after the figures; a group beyond the slice's ground is not drawn, nor its props)
    let nprops = 0;
    props.begin();
    for (const g of live) {
      if (!grounded(g.x, g.z)) continue;
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      for (const p of g.frameProps ?? []) {
        // hand-sized props (cups, phones, food) are a pixel past 240 m: not drawn there
        if (g.d > PARK_LIFE.smallPropM && SMALL_PROPS.has(p.type)) continue;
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
    frameProps = takeProps();
    stats.props = nprops;
    // (a group out of reach of the eye, or beyond the slice's ground, is not drawn)
    setLive(live.filter((g) => grounded(g.x, g.z)).map((g) => g.id));
    stats.live = liveIds.length; stats.people = people; stats.creatures = creatures; stats.parts = parts;
  }

  // index.js: the joints of a member drawn this frame, in the world; and a prop held in a hand or worn on a head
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
    // (index.js `if (p.type === 'headphones' && rec.near)`: a near body's own mount; no one is near here)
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

  /**
   * This frame's props, PARK_PROP numbers each: the type (PARK_PROPS), the tint (its index in the
   * kind's tints, parkPropTints), the basis columns X, Y, Z (world axes, scaled) and the place
   * (world), as the game's instance matrix holds them. A string runs from its place along Y (its
   * length) from the hand to the kite, X and Z square to it, of unit length.
   */
  function propsPacked() {
    const { list, strings } = frameProps;
    const out = new Float64Array((list.length + strings.length) * PARK_PROP);
    let o = 0;
    for (const { type, e, colour } of list) {
      const t = tints[type].findIndex((c) => c.every((v, i) => v === colour[i]));
      out[o++] = PARK_PROPS.indexOf(type); out[o++] = Math.max(0, t);
      for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) out[o++] = e[k];
    }
    const string = PARK_PROPS.indexOf('string');
    for (const [a, b] of strings) {
      const y = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], length = Math.hypot(...y) || 1;
      const u = y.map((v) => v / length);
      // (a side square to the string: across it from the world's up, or from east when it hangs straight)
      let x = Math.abs(u[1]) < 0.99 ? [u[2], 0, -u[0]] : [0, -u[2], u[1]];
      const xl = Math.hypot(...x); x = x.map((v) => v / xl);
      const z = [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]];
      out[o++] = string; out[o++] = 0;
      out.set([...x, ...y, ...z, ...a], o); o += 12;
    }
    return out;
  }

  return { step, info, packed, propsPacked, stats, groups, get awake() { return awake; }, get version() { return version; },
    /** The frame's props as the game wrote them (the tests hold them to the game's own meshes). */
    get frameProps() { return frameProps; } };
}
