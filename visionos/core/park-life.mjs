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
// The nearest grown-ups are the game's skinned crowd bodies, as index.js gives them (the street
// acts on the sidewalks stand a few metres from the roads): core/park-bodies.mjs chooses them from
// each frame's draw list, and what they hold or wear (a cup closed in the hand, a phone in the
// palm, a guitar at the hips, skates on the feet) is handed over apart as body props, for the app
// places them on the posed bodies (bodyPropsPacked).
//
// Not carried: the contact shadows (the app grounds the groups with RealityKit's own), the
// Panhandle's own park (never near the drive's ways), the dusk lamps (the drive is by day), and
// the headphones' own mount on a body's head (index.js near.headphones: headphones.js
// headphoneMount): the one silent disco, in Golden Gate Park's Music Concourse, stands 3.6 km from
// the drive's ways, so its dancers are never in bodies here; one would wear the figure's
// headphones lifted with the body.
import { PLAN, placeGroups, liveCaps, BANDSHELL, STAGE } from '../../waterfront/park-life/places.mjs';
import { ACTIVITIES, castGroup } from '../../waterfront/park-life/activities.mjs';
import { backOff, playerSpot, reactTo, reactionPose } from '../../waterfront/park-life/react.mjs';
import { jointsOf, pointsOf } from '../../waterfront/park-life/tumbled.mjs';
import { upright } from '../../waterfront/promenade/tumble.mjs';
import { outfitLook } from '../../waterfront/park-life/outfit-looks.mjs';
import { solvePose, rand } from '../../waterfront/park-life/rig.mjs';
import { stand } from '../../waterfront/park-life/moves.mjs';
import { Figures, lookFor } from '../../waterfront/park-life/figures.js';
import { CONCOURSE_LIFT } from '../../waterfront/ggp-concourse/surface.js';
import { discoLook } from '../../waterfront/promenade/disco.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { Props, PROP_TYPES } from '../../waterfront/park-life/props.js';
import { figureHeadphones } from '../../waterfront/park-life/headphones.js';
import { cordBasis } from './cords.mjs';
import { createParkBodies, parkBodyId, HELD_UPRIGHT, PARK_BODIES } from './park-bodies.mjs';
import * as T from 'three';

/**
 * index.js: `export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;`,
 * its `const SCAN = 20, SCAN_M = 60;` (the list of places looked through every SCAN frames or SCAN_M / 2 of
 * the eye's travel), `const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;` (groups that
 * far take every third or fifth frame) and `const LIFT = 0.085;` (the park ground drawn over the terrain),
 * the car's push (`cd < 2.8`).
 */
export const PARK_LIFE = Object.freeze({ liveM: 520, wakeM: 900, nearM: 26, smallPropM: 120, lift: 0.085, carM: 2.8, scan: 20, scanM: 60, lazyM: 62, lazyEvery: 3, fartherM: 110, fartherEvery: 5 });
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

/**
 * How a prop of somebody in a body is placed on it (index.js attachProp and jointWorld with `rec.near`):
 * lifted with the body (`e.wy += near.draw(e, j)`: the head's props, with the body's 0.07, the skates,
 * the guitar), at the body's palm (near.palm: a phone, a baguette) or in its closed hand (near.held: a
 * cup, a cone 5 cm up, a bottle).
 */
export const BODY_PROP = Object.freeze({ lifted: 0, palm: 1, held: 2 });
/**
 * A body prop's numbers: its kind (BODY_PROP), the near people's id of whom it is on (core/park-bodies.mjs
 * parkBodyId), the hand (0 left, 1 right: the figure's wrL or wrR), the type and tint (as PARK_PROP), its
 * matrix as the figure would have it (12 numbers, as PARK_PROP) and the figure's hand (world), which a
 * palm's prop is moved from.
 */
export const PARK_BODY_PROP = 20;
/** index.js: hand-sized props are a pixel past SMALL_PROP_M and not drawn there. */
const SMALL_PROPS = new Set(['cup', 'phone', 'sandwich', 'bottle', 'bowl', 'plate', 'watermelon', 'cone', 'ball', 'tennis', 'camera', 'headphones', 'headset', 'taco']);

// near-bodies.js: `export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];`,
// `export function parkPrint(m) { if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;`
// `return discoLook(m.seed, outfitOf(m), m.role === 'dancer' || m.hippie === true); }` (the drum circle's drummers dressed as its dancers) and its lookLike (a page file: three.js and the body loader)
const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];
export function parkPrint(m) {
  if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;
  return discoLook(m.seed, outfitOf(m), m.role === 'dancer' || m.hippie === true);
}
/** near-bodies.js: the figure's look of somebody whose real body is outfitOf(m): the same clothes, hair and skin from far away. */
export function lookLike(m) {
  const plain = m.kind === 'adult' && !(m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater');
  const body = plain ? outfitLook(outfitOf(m)) : null, print = plain ? parkPrint(m) : null;
  if (!body) return lookFor(m, print);
  return print ? { ...lookFor(m, print), skin: body.skin } : body;
}

const SHAPE_INDEX = new Map(PARK_SHAPES.map((k, i) => [k, i]));

/**
 * The game's figure drawing with its parts kept: figures.js's own person, dog and duck (and their
 * limb, framed and ball) write through `put`, which this keeps as [shape, X, Y, Z, P, colour].
 */
export function partRecorder() {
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
    /** How many props are written so far this frame, and those written since then taken out (a body's own). */
    mark: () => list.length,
    cut: (from) => list.splice(from),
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
 * index.js: `export function behind(g, view)`, with `export const BEHIND_M = 40;` and `const PICTURE_COS = 0.42;`:
 * sidewalk groups out of the picture past BEHIND_M wait. The headset has no one way it looks (its eye is
 * all round, the way index.js's viewOf gives no view to a camera looking down): `view` is null there.
 */
function behind(g, view) {
  if (!g.act || !view) return false;
  const x = g.x - view.x, z = g.z - view.z, d = Math.hypot(x, z);
  return d > 40 && x * view.dx + z * view.dz < d * 0.42 - (g.radius ?? 0) - 6;
}

/**
 * The park's groups (places.mjs placeGroups) stepped as index.js steps them: since Dec 22 also the
 * groups along the drive (the Ferry Building's plaza, Marina Green's east lawn, Crissy Field, Fort
 * Point) and the acts of the sidewalks (street-acts.mjs every 105 m of the ten-minute drive,
 * town-acts.mjs and silly.mjs all over the city), each live within its own `liveM`. `ground(x, z)`:
 * the drawn ground's height (main.js terrainGround); `sidewalk(x, z)`: the kerbs' stone top or null
 * (main.js `const sidewalk = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z);`, which the
 * sidewalk acts stand on); `grounded(x, z)`: whether the drive's slice has ground there (a group
 * beyond it is never drawn: its ground is not known).
 */
export function createParkLife({ ground, grounded = () => true, low = false, sidewalk = null } = {}) {
  const caps = liveCaps(low);
  // (index.js visit(): `acts: !low && params.get('busy') !== '0'`: the headset's drive is a busy one)
  const acts = !low;
  // (index.js: the places are looked for ahead, findPlaces in a task of its own, or as the park life is made: the same places)
  const placesFor = ({ acts, low }) => placeGroups(acts ? PLAN : PLAN.filter((p) => !p.act), { low });
  const groups = placesFor({ acts, low }).map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));
  const byId = new Map(groups.map((g) => [g.id, g]));
  const recorder = partRecorder();
  const { props, take: takeProps, mark: markProps, cut: cutProps } = propRecorder();
  // (index.js: `near = createNearBodies(root, caps.near, { shoeContact: true });`)
  const bodies = createParkBodies({ max: caps.near });
  // (only once the scene's bodies are handed over: the harness and a drive without them draws everybody as a figure)
  let bodyProps = [], withBodies = false, frameList = [];
  const tints = parkPropTints();
  const stats = { live: 0, people: 0, creatures: 0, parts: 0, props: 0 };
  let frameProps = { list: [], strings: [] };
  let awake = false, asleep = true, version = 0, liveIds = [], frame = 0;
  let standing = [], folks = [];
  const scan = { age: PARK_LIFE.scan, size: -1, x: 0, z: 0, list: [], was: [], nearest: Infinity };
  // (each live group's layout: its members' parts, shape and colour, as the app builds them; and the parts this tick)
  const layouts = new Map();

  // (an audience stands on the raised sidewalk, which is not part of the terrain)
  const support = (g, x, z) => g.stage ? g.stageY : (g.visit || g.town ? sidewalk?.(x, z) : null)
    ?? ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : PARK_LIFE.lift);

  /**
   * Whether each drawn member's parts have the layout's shapes, in order (plain loops: the headset's JavaScript has no JIT).
   * `checked`: the parts the layout was last held against; the very same parts again (a far group's frame
   * kept, which is most frames) need no second look.
   */
  function sameShapes(members, laid, checked) {
    for (let i = 0; i < members.length; i++) {
      const p = members[i];
      if (!p || p === checked?.[i]) continue;
      const l = laid[i];
      if (p.length !== l.length) return false;
      for (let k = 0; k < p.length; k++) if (p[k][0] !== l[k][0]) return false;
    }
    return true;
  }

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
   * No one is on foot, and nothing loud is heard (index.js `loud`: the game's strikes and pops).
   */
  function step(dt, eye, car) {
    const state = { car, onFoot: false, ride: null };
    const over = Math.max(0, eye.y - 60) * 0.8, far2 = (g) => (g.x - eye.x) ** 2 + (g.z - eye.z) ** 2 + over * over;
    if (++scan.age >= PARK_LIFE.scan || scan.size !== groups.length || (scan.x - eye.x) ** 2 + (scan.z - eye.z) ** 2 > (PARK_LIFE.scanM / 2) ** 2) {
      for (const g of scan.list) g.live = false;
      scan.age = 0; scan.size = groups.length; scan.x = eye.x; scan.z = eye.z; scan.list = [];
      let least = Infinity;
      for (const g of groups) { const d2 = far2(g); if (d2 < least) least = d2; if (d2 < ((g.liveM ?? PARK_LIFE.liveM) + PARK_LIFE.scanM) ** 2) scan.list.push(g); }
      scan.nearest = Math.sqrt(least);
      for (const g of scan.was) g.live = true;
    }
    const nearest = scan.nearest;
    for (const g of scan.list) g.d = Math.sqrt(far2(g));
    // (index.js: `if (nearest > WAKE_M) { if (awake) root.visible = false; visitors = []; folks = []; return; }`: nothing drawn)
    if (nearest > PARK_LIFE.wakeM) { if (!asleep) { asleep = true; setLive([]); frameProps = { list: [], strings: [] }; stats.props = 0; bodies.clear(); bodyProps = []; frameList = []; } folks = []; return; }
    awake = true; asleep = false;
    frame++;
    const view = null, live = scan.list.filter((g) => g.d < (g.liveM ?? PARK_LIFE.liveM) && !behind(g, view)).sort((a, b) => a.d - b.d).slice(0, caps.groups);
    for (const g of live) g.wasLive = g.live;
    for (const g of scan.was) g.live = false;
    scan.was = live;
    const player = state.player ?? state.car, onFoot = !!state.onFoot, spot = playerSpot(state), sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);
    let people = 0, creatures = 0, parts = 0;
    const drawList = [];
    standing = []; folks = [];
    for (const g of live) {
      g.live = true;
      // the stage floor of the bandshell model stands STAGE.top over the ground at the model's origin
      if (g.stage && g.stageY == null) g.stageY = ground(BANDSHELL.x, BANDSHELL.z) + STAGE.top;
      if (!g.members) g.members = castGroup(g).map((m) => ({ ...m, look: lookLike(m), react: 0, wave: 0 }));
      // (far away: this frame shows them as the last one did)
      if (!low && g.kept && g.d > PARK_LIFE.lazyM && g.wasLive && !g.stage && (frame + g.id) % (g.d > PARK_LIFE.fartherM ? PARK_LIFE.fartherEvery : PARK_LIFE.lazyEvery) && !g.members.some((m) => m.person?.fall)) {
        g.late = (g.late ?? 0) + dt;
        for (const e of g.kept.drawn) drawList.push(e);
        standing.push(...g.kept.standing);
        for (const w of g.kept.folks) folks.push(w);
        continue;
      }
      const from = [drawList.length, standing.length, folks.length], now = dt;
      dt += g.late ?? 0; g.late = 0;
      const spec = ACTIVITIES[g.activity];
      // reactions: the player close on foot, or a sports car rolling by
      const rx = player ? player.x - g.x : 1e9, rz = player ? player.z - g.z : 1e9, pd = Math.hypot(rx, rz);
      // A car that comes up their lawn: they stop what they do, look at it and back away from it.
      const intruder = state.car && !onFoot && !g.act && !g.visit && !g.stage && !spec.path && pd < g.radius + 9;
      const stareWanted = intruder || (!onFoot && sports && pd < 34 + g.radius && speed < 16 && spec.stare === 'stop') ? 1 : 0;
      g.stare += (stareWanted - g.stare) * (1 - Math.exp(-dt * (stareWanted ? 2.5 : 1.2)));
      g.t = g.t + dt * (1 - 0.92 * g.stare);
      const fr = spec.frame(g, g.t, g.members);
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      // the player in the group frame
      const target = player ? [rx * c + rz * s, -rx * s + rz * c] : null;
      fr.members.forEach((st, i) => {
        const m = g.members[i];
        if (!st) return;
        let { x, z, heading } = st;
        let pose = st.pose;
        // (index.js: `const at = heard ?? (g.visit ? null : target);`: nothing loud here, and no audience of a street event)
        const at = target;
        if ((at || m.react > 0.01) && !st.creature && !g.stage) {
          // (from the car to the loud thing and back they turn, they do not jump)
          m.turning = Math.max(0, (m.turning ?? 0) - dt);
          const step = m.at && m.react > 0.05 && m.turning > 0 ? 1 - Math.exp(-7 * dt) : 1;
          if (at) m.at = step < 1 ? [m.at[0] + (at[0] - m.at[0]) * step, m.at[1] + (at[1] - m.at[1]) * step] : at;
          const r = reactTo(g, m, st, m.at, at ? { onFoot, sports, speed, dt, distance: pd, stare: g.stare, loud: false } : { onFoot: false, away: true, dt, stare: 0 });
          if (r.weight > 0.01) ({ pose, heading } = reactionPose(m, st, r, g.t));
        }
        const wx0 = g.x + x * c - z * s, wz0 = g.z + x * s + z * c;
        let wx = wx0, wz = wz0;
        if (m.kind === 'adult' && !st.creature && (intruder || m.back)) {
          const w = backOff(m, wx, wz, intruder ? state.car : null, dt, pose);
          wx = w.x; wz = w.z; pose = w.pose;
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
        if (m.kind === 'adult' && !st.creature && !pose.ground && !pose.seated && !g.stage) standing.push({ id: 5e6 + g.id * 64 + i, x: wx, y: wy, z: wz, heading: wh, member: m });
        drawList.push({ g, m, st, pose, wx, wy, wz, wh, i, body, dist: Math.hypot(wx - eye.x, wz - eye.z, wy - eye.y) });
      });
      g.frameProps = fr.props;
      for (const m of g.members) m.holds = null;
      if (!low) for (const p of fr.props ?? []) if (p.attach && HELD_UPRIGHT.has(p.type)) g.members[p.attach.m].holds = p.attach.joint;
      g.kept = g.d > PARK_LIFE.lazyM ? { drawn: drawList.slice(from[0]), standing: standing.slice(from[1]), folks: folks.slice(from[2]) } : null;
      dt = now;
    }
    // (index.js draws its creatures and people from its draw list, the figures as figures.js writes them; a
    // group resting this frame has its people's parts written again as they were: figures.js replay)
    // (index.js: `reach = bodyReach(reach, !onFoot && speed > REACH_FROM, dt);` and
    // `const nearSet = near.choose(skinnedFirst(drawList, low ? NEAR_M : reach, low ? null : view));`, all round the eye;
    // a group beyond the slice's ground is not drawn, so none of it is in a body)
    const nearSet = bodies.choose(withBodies ? drawList.filter((e) => grounded(e.g.x, e.g.z)) : [], !onFoot && speed > PARK_BODIES.reachFrom, dt);
    const joints = new Map(), drawn = new Map(), nearJoints = new Map();
    for (const e of drawList) {
      const { m, st, wx, wy, wz, wh } = e;
      if (!drawn.has(e.g)) drawn.set(e.g, new Array(e.g.members.length).fill(null));
      if (st.creature) {
        if (!(e.parts && e.g.late)) {
          if (m.kind === 'dog') recorder.fig.dog([wx, wy, wz], wh, st.creature, m.look, m.scale ?? 1);
          else recorder.fig.duck([wx, wy, wz], wh, st.creature, m.look);
          e.parts = recorder.take();
        }
        drawn.get(e.g)[e.i] = e.parts;
        creatures++;
        continue;
      }
      const j = e.j && e.g.late ? e.j : e.body ? jointsOf(e.body, m.d, { x: wx, y: wy, z: wz, heading: wh }) : solvePose(m.d, e.pose);
      if (m.person) { const at = m.drawn?.at ?? {}; at.x = wx; at.y = wy; at.z = wz; at.heading = wh; m.drawn = { j, at }; }
      e.j = j;
      // (index.js `const isNear = nearSet.has(e); joints.set(e.m, { j, e, near: isNear });`; `if (isNear) e.wy += near.draw(e, j);`:
      // the app poses the body and lifts it, and draws no figure for it; the figure's parts are kept for when it is not)
      const isNear = nearSet.has(e);
      joints.set(e.m, { j, e, near: isNear });
      if (isNear) nearJoints.set(e, j);
      if (!(e.parts && e.g.late)) { recorder.fig.person([wx, wy, wz], wh, j, m.d, m.look); e.parts = recorder.take(); }
      drawn.get(e.g)[e.i] = e.parts;
      people++;
    }
    bodies.write(nearJoints);
    frameList = drawList;
    for (const g of live) {
      const members = drawn.get(g) ?? new Array(g.members.length).fill(null);
      let layout = layouts.get(g.id);
      // (a member whose parts are not the layout's has the layout made again: the app builds it anew)
      if (layout && !sameShapes(members, layout.members, layout.drawn)) layout = null;
      if (!layout) {
        const origin = [g.x, support(g, g.x, g.z), g.z];
        layout = { origin, members: g.members.map((m, i) => (members[i] ?? restParts(m)).map(([shape, , , , , color]) => [shape, ...color])) };
        layouts.set(g.id, layout);
        version++;
      }
      layout.drawn = members;
      for (const p of members) if (p) parts += p.length;
    }
    // props (index.js, after the figures; a group beyond the slice's ground is not drawn, nor its props)
    let nprops = 0;
    props.begin();
    bodyProps = [];
    for (const g of live) {
      if (!grounded(g.x, g.z)) continue;
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      for (const p of g.frameProps ?? []) {
        // hand-sized props (cups, phones, food) are a pixel past 120 m: not drawn there
        if (g.d > PARK_LIFE.smallPropM && SMALL_PROPS.has(p.type)) continue;
        nprops++;
        if (p.attach) { attachProp(p, g, joints); continue; }
        if (p.type === 'line') {
          // (the one string, a kite's, is in a child's hand: never in a body, so from the figure's wrist as index.js has it)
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
    frameProps = takeProps();
    stats.props = nprops;
    // (a group out of reach of the eye, or beyond the slice's ground, is not drawn)
    setLive(live.filter((g) => grounded(g.x, g.z)).map((g) => g.id));
    stats.live = liveIds.length; stats.people = people; stats.creatures = creatures; stats.parts = parts;
  }

  // index.js: the joints of a member drawn this frame, in the world; and a prop held in a hand or worn on a head
  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpE = new T.Euler(0, 0, 0, 'YXZ'), tmpS = new T.Vector3(1, 1, 1), tmpP = new T.Vector3();
  const basis = new T.Matrix4(), tmpUp = new T.Vector3();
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
  /**
   * A prop of somebody in a body (index.js attachProp with `rec.near`): the figure's way of placing it is
   * written as for anybody (the head's props with the body's 0.07), then taken out of the frame's props
   * as body props, for the app places them on the posed body: a cup, cone or bottle in the closed hand
   * (near.held), anything else in a hand at the body's palm (near.palm: jointWorld), and all else lifted
   * with the body (`e.wy += near.draw(e, j)`; headphones too: their mount is not carried).
   */
  function attachProp(p, g, joints) {
    const rec = joints.get(g.members[p.attach.m]);
    // (a printed look is drawn as its figure on the headset, with its props as the figure's)
    if (!rec?.near || g.members[p.attach.m].look?.print) return attachFigureProp(p, g, joints);
    const from = markProps(), joint = p.attach.joint, wrist = joint === 'wrL' || joint === 'wrR';
    const at = wrist ? jointWorld(g.members[p.attach.m], joints, joint) : null;
    attachFigureProp(p, g, joints);
    const kind = HELD_UPRIGHT.has(p.type) && wrist ? BODY_PROP.held : wrist ? BODY_PROP.palm : BODY_PROP.lifted;
    for (const written of cutProps(from)) bodyProps.push({ ...written, kind, id: parkBodyId(g.id, p.attach.m), side: joint === 'wrL' ? 0 : 1, at: at ?? [0, 0, 0] });
  }
  function attachFigureProp(p, g, joints) {
    const m = g.members[p.attach.m], rec = joints.get(m);
    if (!rec) return;
    const { j, e } = rec, c = Math.cos(e.wh), s = Math.sin(e.wh);
    // (index.js `if (p.type === 'headphones' && rec.near)` and `if (rec.near && HELD_UPRIGHT.has(p.type) && near.held(...))`:
    // a body's own mount and its closed hand, placed by the app: attachProp)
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
      const dy = o[1] - (rec.near && !m.look?.print ? 0.07 : 0.02);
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
    for (const id of [...layouts.keys()]) if (!liveIds.includes(id) && !byId.get(id)?.live) layouts.delete(id);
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
        const g = byId.get(id), layout = layouts.get(id);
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
      // (a side square to the string: across it from the world's up, or from east when it hangs straight)
      const [x, y, z] = cordBasis(a, b);
      out[o++] = string; out[o++] = 0;
      out.set([...x, ...y, ...z, ...a], o); o += 12;
    }
    return out;
  }

  /** This frame's body props (attachProp), PARK_BODY_PROP numbers each, in the order the game writes them. */
  function bodyPropsPacked() {
    const out = new Float64Array(bodyProps.length * PARK_BODY_PROP);
    let o = 0;
    for (const { kind, id, side, type, e, colour, at } of bodyProps) {
      const t = tints[type].findIndex((c) => c.every((v, i) => v === colour[i]));
      out[o++] = kind; out[o++] = id; out[o++] = side;
      out[o++] = PARK_PROPS.indexOf(type); out[o++] = Math.max(0, t);
      for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) out[o++] = e[k];
      out[o++] = at[0]; out[o++] = at[1]; out[o++] = at[2];
    }
    return out;
  }

  return { step, info, packed, propsPacked, bodyPropsPacked, stats, groups,
    /**
     * The people in bodies this frame (core/park-bodies.mjs rows: CROWD_BODY_ROW numbers each, their group
     * the park group's id): `bodyOf(file)` the scene's near body of a crowd file.
     */
    bodies: (bodyOf) => bodies.rows(bodyOf),
    /** The park's pool of bodies (for tests: its reach, count and files). */
    bodyPool: bodies,
    /** The last frame's draw list (index.js drawList: { g, m, st, pose, wx, wy, wz, wh, i, body, dist, j }), for tests. */
    frameList: () => frameList,
    /** Whether the nearest are drawn in bodies from the next step on (the drive core: once the scene's near bodies are handed over). */
    useBodies(on) { withBodies = !!on; if (!withBodies) bodies.clear(); },
    /** index.js `folks: () => folks`: the grown-ups near the car as drawn in the last frame, for promenade/tumble.mjs (main.js `promenade.state.others`). */
    folks: () => folks,
    /** index.js `membersNear`'s list: the grown-ups on their feet as drawn in the last frame. */
    standing: () => standing,
    get awake() { return awake && !asleep; }, get version() { return version; },
    /** The frame's props as the game wrote them (the tests hold them to the game's own meshes). */
    get frameProps() { return frameProps; } };
}
