// The surface DriveCore.swift calls through JavaScriptCore: plain numbers in, number arrays and JSON
// text out, so a tick costs one call and no object conversion. It only routes to drive-core.mjs.
import { createDriveCore, FRAME_FIELDS } from './drive-core.mjs';
import { COURSE_MENU } from './race-session.mjs';
import { BUMP_DRAWINGS } from './bump-meter.mjs';
import { crowdDigest } from '../../waterfront/promenade/crowd.mjs';
import { startChime } from '../../waterfront/race/start-chime.mjs';
import { firstSong } from '../../waterfront/bay-fm/first-song.mjs';
import { CAR_LOOPS, CAR_LOOP_STRIDE, CAR_CHAIN } from './car-voice.mjs';
import { NOS_VOICE } from './nos-voice.mjs';
import { LOOP_CUES } from './loop-sounds.mjs';
import cues from '../../waterfront/race/start-cues.json' with { type: 'json' };

/** tick() modes. `driver`: the game's race test driver at the wheel (the unattended drive). */
export const MODES = Object.freeze({ pad: 0, digital: 1, assist: 2, raw: 3, driver: 4 });
/** Bits of a digital tick's first argument. In a race `reverse` is the brake, `handbrake` the drift button and `kickdown` the boost button. */
export const KEYS = Object.freeze({ gas: 1, reverse: 2, left: 4, right: 8, handbrake: 16, kickdown: 32 });
/** Bits of bayFm()'s flags: the radio's clock runs, the host's voice is chosen on, Bay FM's music is chosen on, the sound is muted, the app is away, the music is playing. */
/** (voicesOff: the game's voices switch turned off, voices/switch.mjs; a frame without the bit has them on, as the game does unless they were turned off) */
export const BAY_FM_FLAGS = Object.freeze({ running: 1, voice: 2, music: 4, muted: 8, hidden: 16, playing: 32, voicesOff: 64 });

/** carVoice()'s layout: the loops in order, CAR_LOOP_STRIDE numbers each, then CAR_CHAIN numbers (core/car-voice.mjs). */
/** loopCues()'s rows: LOOP_ROW numbers each (a cue's or a pulse's); a cue's number is its place in LOOP_CUES (score.mjs CUE_IDS). */
export const LOOP_ROW = 5;
export { LOOP_CUES };
export const CAR_VOICE = Object.freeze({ loops: CAR_LOOPS, stride: CAR_LOOP_STRIDE, chain: CAR_CHAIN, length: CAR_LOOPS.length * CAR_LOOP_STRIDE + CAR_CHAIN });
export { NOS_VOICE };

const pack = (frame) => FRAME_FIELDS.map((k) => (Number.isFinite(frame[k]) ? frame[k] : 0));

export function createBridge(sliceText, options = {}) {
  const core = createDriveCore(sliceText, options);
  let bayFmClips = {}, bayFmLine = null;
  return {
    core,
    info: () => JSON.stringify(core.info()),
    /**
     * One 60 Hz tick. pad: (stickX, rt, lt, rb, buttons, lb), buttons the bits rs 1, A 2, B 4 (pad-buttons.mjs: A the boost,
     * B the drift that brakes off the gas, a click of the right stick the horn); digital: (key bits); assist: (cruise m/s, gas,
     * brake, lane m, boost); raw: (throttle, steer, handbrake, kickdown, brake); driver: (boost: 0 to
     * keep the NOS). Returns the frame in FRAME_FIELDS order.
     */
    tick(mode, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0) {
      if (mode === MODES.pad) { const bits = e | 0; return pack(core.stepPad({ stickX: a, rt: b, lt: c, rb: d, rs: Boolean(bits & 1), a: Boolean(bits & 2), b: Boolean(bits & 4), lb: f > 0.5 })); }
      if (mode === MODES.digital) {
        const k = a | 0;
        return pack(core.stepDigital({
          gas: Boolean(k & KEYS.gas), reverse: Boolean(k & KEYS.reverse), left: Boolean(k & KEYS.left),
          right: Boolean(k & KEYS.right), handbrake: Boolean(k & KEYS.handbrake), kickdown: Boolean(k & KEYS.kickdown),
        }));
      }
      if (mode === MODES.assist) return pack(core.stepAssist({ cruise: a, gas: b, brake: c, lane: d, boost: e > 0.5 }));
      if (mode === MODES.driver) return pack(core.stepRaceDriver({ boost: a !== 0 }));
      return pack(core.step({ throttle: a, steer: b, handbrake: c, kickdown: d > 0.5, brake: e }));
    },
    /** The cab between the last two ticks (alpha 0..1) through the game's body filter, POSE_FIELDS order. */
    pose: (alpha, dt) => core.renderPacked(alpha, dt),
    /** The tyres' marks: their layout as JSON text (drive-core.mjs tyreMarksInfo). */
    tyreMarksInfo: () => JSON.stringify(core.tyreMarksInfo()),
    /** The marks changed since the last call, read when the frame's `marks` moves (tyre-marks.mjs packed). */
    tyreMarks: () => core.tyreMarksPacked(),
    /** The soil the tyres lift: its shapes, palette and layout as JSON text ("null" with no marks; drive-core.mjs tyreSoilInfo). */
    tyreSoilInfo: () => JSON.stringify(core.tyreSoilInfo()),
    /** The soil as the game's view draws it now, read when the frame's `soil` moves (tyre-marks.mjs soilPacked). */
    tyreSoil: () => core.tyreSoilPacked(),
    /** The race's own effects: their layout as JSON text (drive-core.mjs raceFxInfo). */
    raceFxInfo: () => JSON.stringify(core.raceFxInfo()),
    /** The race's smoke, the rubber laid since the last call, the sparks and the flames now, once a tick (race-fx.mjs packed). */
    raceFx: () => core.raceFxPacked(),
    /** What the device remembers ({ [key]: text } as JSON text): the reset prompt's record is read from it. */
    keep: (text) => { core.keep(JSON.parse(text || '{}')); },
    /** The Bay FM lines the app has and their lengths ({ [host]: { [line id]: seconds } } as JSON text), before the first bayFm(). */
    bayFmClips: (text) => { bayFmClips = JSON.parse(text || '{}'); },
    /**
     * Bay FM's host for one display frame (drive-core.mjs bayFm): `dt` seconds since the last,
     * `flags` BAY_FM_FLAGS bits, the music's place in its song and the song's length (seconds), the
     * chosen host's id. Returns JSON text { clock, calls, line, caption } (the radio's clock now, what
     * the host asked of the audio since the last frame, the line on air and its caption) when the host
     * asked anything or the line on air changed since the last frame, else ''.
     */
    bayFm(dt, flags, at, length, host) {
      const f = flags | 0, has = (bit) => Boolean(f & bit);
      const calls = core.bayFm({ dt, running: has(BAY_FM_FLAGS.running),
        on: { voice: has(BAY_FM_FLAGS.voice), music: has(BAY_FM_FLAGS.music), muted: has(BAY_FM_FLAGS.muted), hidden: has(BAY_FM_FLAGS.hidden), voices: !has(BAY_FM_FLAGS.voicesOff) },
        music: { playing: has(BAY_FM_FLAGS.playing), at, length }, host: String(host || '') }, bayFmClips);
      const info = core.bayFmInfo(), line = info?.line ?? null;
      if (!calls.length && line === bayFmLine) return '';
      bayFmLine = line;
      return JSON.stringify({ clock: info?.status.clock ?? 0, calls, line, caption: info?.caption ?? null });
    },
    /**
     * The cab's own sound for one display frame, after bayFm() (drive-core.mjs carVoice): `dt` seconds
     * since the last, `silent` 1 while the drive is paused or held. Returns a Float64Array of
     * CAR_VOICE.length: for each loop of CAR_LOOPS its level target, the level's time constant (s), its
     * playback rate target, the rate's time constant and its take (sources started: a new one starts the
     * loop again from its first frame at level 0); then the drive's output gain target and its time
     * constant (the motor and asphalt play through it), the car bus's target and its time constant (all four).
     */
    carVoice(dt, silent) {
      const { loops, chain } = core.carVoice(Number(dt) || 0, Boolean(silent));
      const out = new Float64Array(CAR_VOICE.length);
      loops.forEach((l, i) => out.set([l.level, l.levelTau, l.rate, l.rateTau, l.take], i * CAR_LOOP_STRIDE));
      out.set([chain.drive, chain.driveTau, chain.bus, chain.busTau], loops.length * CAR_LOOP_STRIDE);
      return out;
    },
    /**
     * The NOS's own sound for one display frame, after carVoice() (drive-core.mjs nosVoice): `dt` and
     * `silent` as carVoice's. Returns a Float64Array of NOS_VOICE.length in NOS_VOICE's order: the bangs,
     * surges, dry clicks and purges made so far (each new one is a sound to start now), the jets started
     * so far, 1 while one burns (0: it fades), and the last jet's start after its frame (s).
     */
    nosVoice(dt, silent) {
      const v = core.nosVoice(Number(dt) || 0, Boolean(silent));
      return Float64Array.from(NOS_VOICE, (k) => Number(v[k]));
    },
    /**
     * The loops' sounds for one display frame, after nosVoice() (drive-core.mjs loopCues): `dt` seconds, `silent` the app's sound
     * has not started, `paused` the drive is paused. Returns a Float64Array of rows of LOOP_ROW numbers: a cue [0, its number in
     * LOOP_CUES, p, delay (s after this frame), 0], a controller's pulse [1, at (s after this frame), ms, strong, weak]; empty
     * without the flow or when nothing sounds.
     */
    loopCues(dt, silent, paused) {
      const out = core.loopCues(Number(dt) || 0, Boolean(silent), Boolean(paused));
      if (!out) return new Float64Array(0);
      const rows = new Float64Array((out.cues.length + out.pulses.length) * LOOP_ROW);
      let k = 0;
      for (const c of out.cues) { rows.set([0, LOOP_CUES.indexOf(c.id), c.p, c.delay, 0], k); k += LOOP_ROW; }
      for (const p of out.pulses) { rows.set([1, p.at, p.ms, p.strong, p.weak], k); k += LOOP_ROW; }
      return rows;
    },
    /** The reset prompt showing now, in the game's words for a keyboard, the panel and a controller (JSON text; null: none). */
    resetHintWords: () => JSON.stringify(core.resetHintWords()),
    frame: () => pack(core.frame()),
    /** Events since the last call, as JSON text: [{ type: 'hit' | 'land' | 'topple' | 'recover', ... }]. */
    events: () => JSON.stringify(core.takeEvents()),
    /** Back to the start as a free drive. */
    reset: () => { core.reset(); return pack(core.frame()); },
    /**
     * The street's furnishings from the scenery pack's record (scenery.json, as JSON text): its
     * lamp posts, bollards and light furniture (drive-core.mjs furnish). Call it once, before the
     * drive: it starts the drive again. Returns how many things the street now has.
     */
    furnish: (text) => { const n = core.furnish(String(text ?? '')); return n.lamps + n.stones + n.knockables; },
    /**
     * The people of the drive's pavements from the record visionos/tools/export-people.mjs wrote
     * (JSON text; '' for empty pavements): the game's promenade crowd as it stood when the game
     * loaded (drive-core.mjs populate). Call it once, before the drive: it starts the drive again.
     * `race` false keeps the pavements empty beside a race (left out: the people walk there too,
     * as in the game). Returns how many people the pavements have; throws if the record is not
     * this drive's.
     */
    populate: (text, race) => core.populate(text ? String(text) : null, { race: race === undefined || race === null ? true : Boolean(race) }).people,
    /**
     * The opening race's fans from the record visionos/tools/export-fans.mjs wrote (JSON text; ''
     * for none): the game's cast along the course (drive-core.mjs cheer). `light` true draws the
     * view's light setting. Returns how many fans the cast has.
     */
    cheer: (text, light) => core.cheer(text ? String(text) : null, { light: Boolean(light) }),
    /** The fans as the app draws them, as JSON text (drive-core.mjs fansInfo), or "null" without fans. */
    fans: () => JSON.stringify(core.fansInfo()),
    /**
     * The fans drawn after the last tick, as numbers (a Float64Array: core/fans.mjs FAN_ROW numbers
     * a fan), none while they do not cheer.
     */
    fanPoses: () => core.fansPacked(),
    /**
     * The skinned bodies of the fans fanPoses drew last (drive-core.mjs fanBodiesPacked: core/fans.mjs
     * FAN_BODY_ROW numbers a body), none while they do not cheer or without the near bodies.
     */
    fanBodies: () => core.fanBodiesPacked(),
    /**
     * The places' crowds' and the park's people in the game's skinned bodies after the last tick (drive-core.mjs
     * crowdBodiesPacked: core/crowd-bodies.mjs CROWD_BODY_ROW numbers a person), none without the near bodies.
     */
    crowdBodies: () => core.crowdBodiesPacked(),
    /**
     * What the park's people in bodies hold and wear (drive-core.mjs parkBodyPropsPacked: core/park-life.mjs
     * PARK_BODY_PROP numbers a prop), none without the near bodies.
     */
    parkBodyProps: () => core.parkBodyPropsPacked(),
    /**
     * Where everyone on the pavements stands and how fast each walks, as one number (the game's
     * own `crowdDigest`: every person's place and pace to the millimetre); 0 for empty pavements.
     * For the replay tests: two drives with the same number have the same crowd.
     */
    peopleDigest: () => (core.crowd ? crowdDigest(core.crowd) : 0),
    /**
     * The people as the app draws them, as JSON text ({ count, view: { lod0M, farM, caps }, clips:
     * [{ name, fps, frames, duration }], walk: { mps, duration }, slots, shapes, palette, looks:
     * [[shape, palette row, height, phase]] }; drive-core.mjs peopleInfo), or "null" for empty
     * pavements.
     */
    people: () => JSON.stringify(core.peopleInfo()),
    /**
     * The people in sight after the last tick (drive-core.mjs peoplePacked): for each, the nearest
     * first, their place in people().looks, the figure's tier (0 full, 1 light), the clip (0 walk,
     * 1 idle, 2 talk), the speed that paces a walk, x, y, z of their feet and their heading.
     */
    peoplePoses: () => core.peoplePacked(),
    /**
     * The game's skinned bodies for the people nearest the cab, from the scene's record (JSON text:
     * scene.json nearBodies.core, tools/game-near-bodies.mjs nearCore; '' to draw everyone as a
     * figure): the game's own CrowdHumans and PlayerBodies then pick who is near and run each one's
     * mixer (drive-core.mjs nearPeople). Call it after populate. Returns how many bodies it has.
     */
    nearPeople: (text) => core.nearPeople(text ? String(text) : null),
    /**
     * The near bodies after the last tick (drive-core.mjs nearPacked; core/near-bodies.mjs
     * NEAR_ROW then NEAR_PLAY): for each, the person's id, the body (its place in the record's
     * bodies), x, y, z of the body's root, its turn (the eased heading), the floor under it, the
     * head's glance (rad), how many clips weigh on it, then each clip's index in the body's clips,
     * its time and its weight, in the mixer's order. Someone here is not in peoplePoses.
     */
    nearPoses: () => core.nearPacked(),
    /**
     * The near bodies knocked over, leaping or getting up after the last tick (drive-core.mjs
     * nearFallsPacked; core/near-bodies.mjs NEAR_FALL): for each, the person's id, whether the fall
     * has a look and the look, whether the shoes are set and their way, then the tumble's fourteen
     * joints (x, y, z each), which their body follows after its clips (one of nearPoses' bodies).
     */
    nearFalls: () => core.nearFallsPacked(),
    /**
     * Who carries a canvas tote among nearPoses' bodies after the last tick (drive-core.mjs
     * nearTotesPacked): their ids, each hung a bag from the hand on their side (NearTote).
     */
    nearTotes: () => core.nearTotesPacked(),
    /**
     * The near bodies whose arms cheer or film a car going by fast after the last tick
     * (drive-core.mjs nearGesturesPacked; core/near-bodies.mjs NEAR_GESTURE): for each, the
     * person's id, the gesture, its weight, the view's clock and the person's offset (NearGesture).
     */
    nearGestures: () => core.nearGesturesPacked(),
    /**
     * The green's visitors posed over their clips after the last tick (drive-core.mjs nearGreenPacked;
     * core/green-visitors.mjs GREEN_MOVE): for each, the person's id, the activity, its phase and
     * intensity, their role in the pair and how much higher the partner's head is.
     */
    nearGreen: () => core.nearGreenPacked(),
    /**
     * The fare's rider getting into and out of the cab as the game draws it, from the record (the
     * text of scene.json boarding.file, tools/game-boarding.mjs; '' for none: the rider then shows
     * only seated): the game's own boarding (waterfront/boarding) poses the body the game seats
     * (drive-core.mjs boardingRecord). Returns how many bodies the record has.
     */
    boarding: (text) => core.boardingRecord(text ? String(text) : null),
    /**
     * The boarding after the last tick (drive-core.mjs boardingPacked; core/boarding.mjs
     * BOARDING_ROW): the body (its place in the record's bodies), the motion (1 board, 2 alight,
     * 3 door-in, 4 door-out: the open taxi's own door), its time (s), how many joints follow, then each joint of the rider's
     * skin: position, turn (x, y, z, w) and scale in its parent's frame, the top joint in the cab's
     * sprung body's frame. Empty while no one is getting in or out.
     */
    boardingPose: () => core.boardingPacked(),
    /**
     * The walker whose drawn pose getting in starts from (drive-core.mjs boardingWalker: the fare's
     * rider while they come to the cab), or -1: the app hands over that near body's pose
     * (boardingWalkerPose) after each tick it asks.
     */
    boardingWalker: () => core.boardingWalker(),
    /**
     * The walker `id` as the app drew it, its body `body` (core/boarding.mjs BOARDING_WALKER: the
     * root's place in the world, 16 numbers column-major, then each joint of the body's skin:
     * position, turn x, y, z, w and scale in its parent's frame). Returns whether it was taken.
     */
    boardingWalkerPose: (id, body, values) => core.boardingWalkerPose(Number(id), Number(body), values),
    /** The fare's rider whose walker pose the boarding in progress started from, or -1. */
    boardingHanded: () => core.boardingHanded(),
    /**
     * The promenade's animals after the last tick (drive-core.mjs animalsPacked, ANIMAL_ROW each):
     * the dogs its dog walkers lead, then the pigeons of the Ferry Building's plaza, each kind all
     * while any of it is within the view's reach of the cab: kind (0 dog, 1 pigeon), key, x, y, z,
     * heading, pose (the trot's phase; 1 while a pigeon pecks), weight (the trot's ease) and coat.
     */
    animalPoses: () => core.animalsPacked(),
    /**
     * The bay's boats and the catamaran at the Ferry Building's float, as the last call posed them
     * (drive-core.mjs boatsPacked, BOAT_ROW each): kind (0 ferry, 1 container ship, 2 sloop,
     * 3 motor launch), lane (LANES order; DOCKED_LANE the float's catamaran), x, y, z, the turn as
     * three's 'YXZ' Euler (ex, ey, ez), scale, and a sloop's tack (+1 sails to port, -1 to starboard).
     */
    boatPoses: () => core.boatsPacked(),
    /**
     * The air taxis in sight, as the last call posed them (drive-core.mjs airTaxisPacked,
     * AIR_TAXI_ROW each): lane (routes.js loop), index (place in the loop), x, y, z, the turn as
     * three's 'YXZ' Euler (ex climb, ey the negated heading, ez bank), near (1: the detailed body
     * and the propeller discs), livery (0 teal, 1 orange), lit (1: the lamps drawn) and the
     * propeller discs' turn in radians (0 unless near).
     */
    airTaxiPoses: () => core.airTaxisPacked(),
    /**
     * The park's live groups (drive-core.mjs parkLifeInfo) and how many times they have changed:
     * read `parkLifeVersion` each frame and the JSON text of `parkLife` only when it moves. The
     * text: { shapes (the figure shapes, a part's shape indexes them), hair (those drawn with the
     * hair finish), part (numbers a part takes in parkLifePoses), props (the prop kinds, a prop's
     * type indexes them), prop (numbers a prop takes in parkPropPoses), version, groups: [{ id,
     * activity, venue, origin [x, y, z], members: [[[shape, r, g, b], ...], ...] }] }, or "null".
     */
    parkLifeVersion: () => core.parkLifeVersion(),
    parkLife: () => JSON.stringify(core.parkLifeInfo()),
    /**
     * The park's groups' parts as the last tick posed them (drive-core.mjs parkLifePacked), in the
     * text's order (group, member, part): 12 numbers each, the part's basis columns X, Y, Z (world
     * axes, scaled; a limb's are mirrored, as the game draws it) and its place from the group's
     * origin; all zeros for a member not drawn.
     */
    parkLifePoses: () => core.parkLifePacked(),
    /**
     * The groups' props as the last tick placed them (drive-core.mjs parkPropsPacked): 14 numbers
     * each, the kind (the text's props), the tint (its index in the scene's tints for the kind),
     * the basis columns X, Y, Z (world axes, scaled) and the place (world); none while no group is live.
     */
    parkPropPoses: () => core.parkPropsPacked(),
    /**
     * Marina Green's kites (drive-core.mjs kitesInfo): the kinds a piece names (each kite's shape,
     * a tail's piece, a line's cord, the stakes), the numbers a piece takes, the tails' tints; null
     * in the harness. Read once.
     */
    kitesInfo: () => JSON.stringify(core.kitesInfo()),
    /**
     * Their pieces as the last update left them (drive-core.mjs kitesPacked): 14 numbers each, as a
     * park prop's (kind, tint, basis columns X, Y, Z, place), none while they don't fly.
     */
    kitePoses: () => core.kitesPacked(),
    /**
     * The Marina trail's riders, from the scene's record (JSON text: scene.json trailLife.core,
     * trail-scene.mjs exportTrailLife; '' for none): the game's 26 riders round the trail from then
     * on (drive-core.mjs trailRiders; a second record is not taken). Returns how many riders there are.
     */
    trailLife: (text) => core.trailRiders(text ? String(text) : null),
    /**
     * The dashboard's street map, from tools/export-map.mjs's record (JSON text: Resources/
     * embarcadero.map.json; '' for none): the game's street-map.js paints its sheets from then on
     * (drive-core.mjs useStreetMap; a second record is not taken). Returns how many features its atlas holds.
     */
    streetMap: (text) => core.useStreetMap(text ? String(text) : null),
    /**
     * What instruments.js drawMap draws for the cab now (drive-core.mjs mapView), JSON: { car: [x, z,
     * heading], sheet: { id, size, fresh, centre, heading, place }, route: [x, z, ...], target: [x, z]
     * or null }, or 'null' without the map. A `fresh` sheet's words and operations come from
     * mapSheet() and mapSheetOps().
     */
    mapView: () => JSON.stringify(core.mapView()),
    /** The drawn sheet's id and words, JSON ({ id, words }), or 'null'. */
    mapSheet: () => JSON.stringify(core.mapSheet()),
    /** The operations of the sheet mapSheet last handed out (core/street-map.mjs MAP_OPS, their words by place). */
    mapSheetOps: () => core.mapSheetOps(),
    /**
     * The bikes drawn after the last tick (drive-core.mjs trailPacked, core/trail-life.mjs TRAIL_ROW):
     * 8 numbers each, the bike's place in the pool (its frame's paint, its helmet and its rider's body
     * by that place), the rider's id, x, y, z of the bike's foot on the paving, its heading, the
     * pedals' phase and the wheels' roll; the nearest rider's first, none while no rider is near.
     */
    trailBikes: () => core.trailPacked(),
    /**
     * The bikes drawn after the last tick whose riders the cab threw off (drive-core.mjs
     * trailFallsPacked, core/trail-falls.mjs): for each, 13 numbers (the bike's place in the pool,
     * the machine's tip about the bike's z, its place, the helmet's place and turn, the body's joint
     * count n) and 7 a joint (its place and turn in its parent's frame, the top's in the bike's);
     * none while every drawn rider rides.
     */
    trailFalls: () => core.trailFallsPacked(),
    /**
     * The trail's two kite fliers' kites and lines drawn after the last tick (drive-core.mjs
     * trailKitesPacked, core/trail-life.mjs kitesPacked): 14 numbers a piece as the Green's kites
     * (the kind in the scene's trailLife.kites pieces, the tint, the basis columns, the place in the
     * world); none while the cab is more than 160 m from both fliers.
     */
    trailKites: () => core.trailKitesPacked(),
    /**
     * The public art's levels as the last call chose them (drive-core.mjs publicArtPacked): one a
     * piece, in the scene's `publicArt.items` order (the ribbon, the two sculptures, the loop
     * gallery's works): 0 hidden, 1 its far model, 2 its near model.
     */
    publicArtLevels: () => core.publicArtPacked(),
    /**
     * A race from its grid: `rivals` of the game's field (0..7), `seed` its grid draw. `kept`: what
     * the device remembers between races, as JSON text ({ [key]: text }; the race's 'store' events
     * say what to keep). `ghost`: whose ghost to race ('best', 'off'; '' keeps the choice kept).
     * `course`: '' the opening run (the Race button), else a pick from the course list (courseList:
     * the stake race on it). Returns the race as JSON text (race-session.mjs info: the rivals in the
     * order of rivals(), the cells).
     */
    startRace: (rivals, seed, kept = '', ghost = '', course = '') => {
      let saved = {};
      try { saved = JSON.parse(kept || '{}') ?? {}; } catch { /* (an unreadable record is no record) */ }
      core.startRace({ rivals, seed, kept: saved, ...(ghost ? { ghost } : {}), ...(course ? { course } : {}) });
      return JSON.stringify(core.raceInfo());
    },
    /**
     * The game's course list for the cab where it stands, nearest start first, as JSON text
     * ({ title, items: [{ id, name, km, laps, dist, line, where }] }: drive-core.mjs courseList).
     */
    courseList: () => JSON.stringify({ title: COURSE_MENU.title, items: core.courseList() }),
    /**
     * A stake race's result card as JSON text ({ title, text, rows: [[label, text]], won }:
     * race-session.mjs card), or "null": none in a free drive, the opening run, or before the line.
     */
    raceCard: () => JSON.stringify(core.race?.card() ?? null),
    raceCardLeft: () => core.race?.cardLeft() ?? -1,
    /**
     * Once per drawn frame in a race, before its ticks (the game's race/pause.mjs): `stop` 1 while the
     * pause menu is open or after the app was away, `dt` the frame's seconds. Returns 0: run the
     * ticks; 3, 2 or 1: the count-in's digit, run none; -1: held, run none.
     */
    racePause: (stop, dt) => {
      const r = core.racePause(stop > 0.5, dt);
      return r.paused ? (r.digit ? Number(r.digit) : -1) : 0;
    },
    /**
     * The kerb-parked cars as JSON text ({ view, cars: [{ id, model, tint, x, y, z, heading, pitch, roll }] };
     * drive-core.mjs parkedInfo), or "null": the order 'parkedView' and 'parked' events count them in.
     */
    parked: () => JSON.stringify(core.parkedInfo()),
    /**
     * The neighbourhood's kerb cars as JSON text ({ whole: { rangeM, max, stepM, turn, fit, zones, models },
     * cars: [{ id, type, x, y, z, heading, pitch, roll, half, paint }] }; drive-core.mjs kerbInfo:
     * each as it stands at its kerb, a 'kerb' event's terms; a 'kerbWhole' event counts them by
     * their place in `cars`), or "null".
     */
    kerb: () => JSON.stringify(core.kerbInfo()),
    /**
     * The moving traffic as JSON text ({ view: { drawM, edges, hysteresis }, lamps: { tail, full },
     * cars: [{ id, model, paint, wheelRadius }] }; drive-core.mjs trafficInfo), or "null" when the
     * drive has none.
     */
    traffic: () => JSON.stringify(core.trafficInfo()),
    /**
     * The traffic in sight after the last tick (drive-core.mjs trafficPacked): for each car its place
     * in traffic().cars, its tier (0 near, 1 middle, 2 far), its stop lamps' glow (0 dark to
     * traffic().lamps.full) and its chassis in POSE_FIELDS order.
     */
    trafficPoses: () => core.trafficPacked(),
    /**
     * The F line's streetcars as JSON text ({ cars, legs: [{ id, destination }], view: { x, z, rangeM,
     * cabinM }, doors: { swing, inset }, fields }; drive-core.mjs streetcarInfo), or "null" when the
     * drive has none.
     */
    streetcars: () => JSON.stringify(core.streetcarInfo()),
    /**
     * The streetcars after the last tick (drive-core.mjs streetcarsPacked): STREETCAR_FIELDS for each
     * car, in the order of streetcars().cars (its body's centre over the rail top, heading, pitch, its
     * doors' opening, its leg's place in streetcars().legs).
     */
    streetcarPoses: () => core.streetcarsPacked(),
    /**
     * The F line's riders inside the cars and in their doorways after the last tick (drive-core.mjs
     * streetcarRidersPacked): STREETCAR_RIDER_ROW for each, one after another (the car's place in
     * streetcars().cars or -1 in a doorway, seated 0 or standing 1, the body, x, y, z, yaw).
     */
    streetcarRiders: () => core.streetcarRidersPacked(),
    /**
     * The Powell–Hyde cable car line as JSON text ({ cars, tables: [{ id, name, x, y, z, heading }],
     * view: { nearM, peopleM, viewM, track }, fields, people, riders: { fields, cars }, queues:
     * { fields, rows }, crew: { fields } }; drive-core.mjs cableCarInfo), or "null" when the drive
     * has none. A table's heading is where its deck is turned after the last tick.
     */
    cableCars: () => JSON.stringify(core.cableCarInfo()),
    /**
     * The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30) as JSON ({ source,
     * cars, box, wakeM, hideM, doors: { swing, inset }, fields, sign, length, stops, poles };
     * drive-core.mjs wharfStreetcarInfo), or "null" when the drive has none.
     */
    wharfStreetcars: () => JSON.stringify(core.wharfStreetcarInfo()),
    /**
     * The Wharf loop's streetcars after the last tick (drive-core.mjs wharfStreetcarsPacked):
     * WHARF_CAR_FIELDS for each car, in the order of wharfStreetcars().cars (its body on its trucks,
     * heading, pitch, its doors' opening, 1 while a race holds it off the street, its speed).
     */
    wharfStreetcarPoses: () => core.wharfStreetcarsPacked(),
    /**
     * The cable cars after the last tick (drive-core.mjs cableCarsPacked): CABLE_CAR_FIELDS for each
     * car, in the order of cableCars().cars (its body on the slot, heading, pitch, its board (1:
     * Powell & Market), 1 while the crew push it round, the table it stands on or -1, its speed).
     */
    cableCarPoses: () => core.cableCarsPacked(),
    /**
     * The tables' decks and crews after the last tick (drive-core.mjs cableCarCrew): each table's
     * deck heading in the order of cableCars().tables, then CABLE_CREW_FIELDS for each of the crew
     * pushing a car round on a table or idle at one.
     */
    cableCarCrew: () => core.cableCarCrew(),
    /**
     * The cable cars' bells and wheels' clatter since the last call, as JSON text (drive-core.mjs
     * cableCarSounds: [{ type: 'cable', kind: 'bell' | 'clack', id, x, y, z, count | speed }]); "[]"
     * without the line. The app hears them at cable-car/audio-rules.mjs's earshot from its eye.
     */
    cableCarSounds: () => JSON.stringify(core.cableCarSounds()),
    /** The rivals between their last two ticks (alpha 0..1): POSE_FIELDS for each, one after another. */
    rivals: (alpha) => core.rivalsPacked(alpha),
    /**
     * The lamps of the rivals after the last tick (drive-core.mjs rivalLampsPacked): RIVAL_LAMP_FIELDS
     * for each, one after another (the stop lamps' target now, the stop filament's level, the
     * reversing lamps' level; 0 to 1).
     */
    rivalLamps: () => core.rivalLampsPacked(),
    /** The race HUD's lines as JSON text ({ place, gap, clock, rows }), or "null" in a free drive. */
    raceText: () => JSON.stringify(core.raceText()),
    /**
     * The game's start chime (race/start-chime.mjs) as samples at `rate` Hz: the count's nth note
     * (n 1..3, as a count event's n) or Go (n 0).
     */
    chime: (n, rate) => Array.from(startChime(n > 0 ? cues.countdown[Math.min(n, cues.countdown.length) - 1].cue : cues.go.cue, rate)),
    /**
     * The song a new drive starts Bay FM on, as the game's radio picks it (radio.js
     * `firstSong(broadcasts.map(([title]) => title))`, bay-fm/first-song.mjs): `titles` the playlist's
     * titles in its order, `last` the title the last visit started on (the device's "bayFmFirstSong";
     * "" for none), `r` the random number in [0, 1). The app keeps the chosen title itself.
     */
    firstSong: (titles, last, r) => firstSong(Array.from(titles, String), { random: () => r, storage: { getItem: () => last, setItem() {} } }),
    recover: () => { core.recover(true); return pack(core.frame()); },
    /**
     * A taxi shift from the start of the drive (drive-core.mjs startShift): the game's fares over
     * the course's streets, with whoever drives. `kept`: what the device remembers between shifts,
     * as JSON text ({ [key]: text }: the wallet and how many trips it has booked; the shift's
     * 'store' events say what to keep). `wall`: the app's clock as the shift starts (ms since
     * 1970), the stamp the game's fare run puts on its record of a finished shift. The drive must
     * have its traffic. Returns the shift as JSON text (fare-session.mjs info: the phases' and the
     * rider's numbers, the stop's mark, the wallet).
     */
    startShift: (kept = '', wall = 0) => {
      let saved = {};
      try { saved = JSON.parse(kept || '{}') ?? {}; } catch { /* (an unreadable record is no record) */ }
      core.startShift({ kept: saved, wall });
      return JSON.stringify(core.shiftInfo());
    },
    /**
     * The shift on now as JSON text (as startShift returns it), or "null": after a 'park' event, the
     * fare session the park ride is booked on (drive-core.mjs startParkRide), the race over.
     */
    shiftInfo: () => JSON.stringify(core.shiftInfo()),
    /**
     * The shift's dashboard lines as the game words them, as JSON text ({ arrow, direction ("Next:
     * Bay St", "Drop-off · 450 ft"), street (the street the cab is on, else the district), note,
     * meter: { label, price, time, loss, urgent } or null, shift: { total, label, rides, debt },
     * button, prompt, goal: the goal arrow { words, bearing, metres, hidden } or null };
     * fare-session.mjs text), or "null" outside a shift.
     */
    fareText: () => JSON.stringify(core.fareText()),
    /**
     * The player asks for a ride: someone hailing nearby, or the dispatch's (main.js requestRider).
     * `assisted` 1 while the assisted driver has the wheel (its deadline has the time for the
     * signs it stops at). Returns 1 when a ride was booked.
     */
    requestFare: (assisted) => (core.requestFare(!(assisted > 0.5)) ? 1 : 0),
    /** The fare button (main.js toggleFare): with a ride in hand it lets the rider out, else it asks for one. Returns 1 when something changed. */
    toggleFare: () => (core.toggleFare() ? 1 : 0),
    /**
     * The bump meter's box after the last tick, as JSON text (core/bump-meter.mjs info: { trip, wild,
     * deal, face, colour, bumps, many, tip, cents, what, label }), or "null" while it is hidden.
     */
    bumpText: () => JSON.stringify(core.bumpText()),
    /** The bump meter's drawings (core/bump-meter.mjs BUMP_DRAWINGS: { faces: { face: SVG text }, colours: { face: '#rrggbb' }, sign: SVG text }), as JSON text. */
    bumpDrawings: () => JSON.stringify(BUMP_DRAWINGS),
    /** The shift card's "Again": a new shift that asks for its rider at once. */
    fareAgain: () => { core.fareAgain(); },
    /** The shift card's "Drive free": the card goes, the drive goes on. */
    fareDismiss: () => { core.fareDismiss(); },
    /** The horn pressed (drive-core.mjs horn): how many of the people near the cab turn to look. */
    horn: () => core.horn(),
    /** The player lets the rider out (main.js letRiderOut: no pay, no card, the shift ends); a rider aboard gets out where the cab next stands. Returns 1 when there was one. */
    cancelFare: () => (core.cancelFare() ? 1 : 0),
    /**
     * The fare's stop after the last tick (fare-session.mjs marks: a row of MARK_STOP); empty with
     * no stop to make for.
     */
    fareMarks: () => core.fareMarks(),
    /**
     * The game's fare run as its pages show it, as JSON text (drive-core.mjs fareRunText: { panel
     * (the ride box: { ride, cash, cents, clock, combo, times, level, share, pop, move, mood }, or
     * { ride: false, combo, times, move } for a move with no rider, or null), caption, tip, rating,
     * next, flourish, note (the shift's total at the top where no card fitted) }), or "null" outside a shift.
     */
    fareRunText: () => JSON.stringify(core.fareRunText()),
    /** The fare run's end card as JSON text ({ line, title, best, fares, cents, count, seconds, isBest }), or "null" while it is not over. */
    fareRunResult: () => JSON.stringify(core.fareRunResult()),
    /** The app ends a shift's drive: a fare run still on ends there (its record kept). Its card as fareRunResult's, or "null" with none begun. */
    endFareRun: () => JSON.stringify(core.endFareRun()),
    /**
     * The game's playground on this drive (drive-core.mjs playgroundInfo), as JSON text: { markers:
     * [{ id, kind, name, label, colour, glyph, x, y, z }], view: PLAYGROUND_VIEW }, or "null".
     */
    playgroundInfo: () => JSON.stringify(core.playgroundInfo()),
    /**
     * What the playground shows after the last tick, as JSON text (core/playground.mjs text: { phase,
     * id, card, count, toast, run, view }), or "null". Read it when the frame's playgroundVersion moves.
     */
    playgroundText: () => JSON.stringify(core.playgroundText()),
    /** A key of the playground's: 'y' plays an offer or retries, 'x' stops a run, puts an offer or a result away, 'k' a hunt's photo. */
    playgroundKey: (k) => { core.playgroundKey(String(k)); },
    /** New presses of the controller's A, B and X before a tick (1 or 0 each; `driving` 1 when the cab drives on): 1 when the playground took them. */
    playgroundPad: (a, b, x, driving) => (core.playgroundPad(Boolean(a), Boolean(b), Boolean(x), Boolean(driving)) ? 1 : 0),
    // ---- the getaway after the opening race (core/getaway.mjs)
    /** The getaway on the screen (drive-core.mjs getawayView) as JSON text, or "null" while none is on. */
    getawayView: () => JSON.stringify(core.getawayView()),
    /** The list after the opening race (raceEndList: { key, lit, left, rows }) as JSON text, or "null". */
    raceEndList: () => JSON.stringify(core.raceEndList()),
    /** The list's pad, new presses: true when the list took them. */
    raceEndPad: (left, right, up, down, a, b) => core.raceEndPad(left, right, up, down, a, b),
    /** A row of the list by its id, or 'drive'. */
    raceEndPick: (id) => core.raceEndPick(String(id)),
    /** The loop's card after the getaway (runCard) as JSON text, or "null". */
    runCard: () => JSON.stringify(core.runCard()),
    /** A button of the card: 'retry', 'again' or 'free'. */
    runCardPress: (id) => core.runCardPress(String(id)),
    /** The player ends the getaway (X held). */
    getawayLeave: () => core.getawayLeave(),
    /** The getaway's street things, packed (drive-core.mjs getawayThings). */
    getawayThings: () => core.getawayThings(),
    /** The getaway's own numbers (getaway/mission.js info) as JSON text, or "null". */
    getawayInfo: () => JSON.stringify(core.getawayInfo()),
    /** The loop's run (presidio-run.mjs) as JSON text, or "null". */
    loopRun: () => JSON.stringify(core.loopRun()),
    /** The controller's X held down (1) or not (0), before each tick. */
    playgroundPadX: (down) => { core.playgroundPadX(Boolean(down)); },
    /** The eye's place and look in the game's frame (x, z, and the look's x and z; 0, 0 for the bonnet's). */
    playgroundLook: (x, z, fx, fz) => { core.playgroundLook(Number(x), Number(z), Number(fx), Number(fz)); },
    /** The app's clock (ms since 1970), which a kept best is stamped with. */
    playgroundClock: (ms) => { core.playgroundClock(Number(ms)); },
    /**
     * The game's garage and shop (drive-core.mjs garageInfo), as JSON text: { marker (index.js
     * GARAGE_MARKER and how its ring, disc and tag are drawn), words, hornRate }, or "null".
     */
    garageInfo: () => JSON.stringify(core.garageInfo()),
    /** What the garage screen shows (core/progress-session.mjs text), as JSON text; read when the frame's garageVersion moves. */
    garageText: () => JSON.stringify(core.garageText()),
    /** The free-roam flow's card (core/flow-session.mjs card), as JSON text or "null"; read when the frame's flowVersion moves. */
    flowText: () => JSON.stringify(core.flowText()),
    /** The flow's, the career's and the requests' records written now (their index.js on pagehide): the app has left sight. */
    flowFlush: () => { core.flowFlush(); },
    /**
     * The career's chip (core/career-session.mjs chip: rank, title, progress, gain, gainText, celebrations, aria, with its
     * version), as JSON text or "null"; read when the frame's careerVersion moves.
     */
    careerText: () => JSON.stringify(core.careerText()),
    /** The note the HUD shows (core/loop-notes.mjs card, or null, with the notes' version), as JSON text or "null"; read when the frame's noteVersion moves. */
    noteText: () => JSON.stringify(core.noteText()),
    /**
     * The riders' request card (core/request-session.mjs card: title, value, goal, state, tone, glyph, pops, or null, with its
     * version), as JSON text or "null"; read when the frame's requestVersion moves.
     */
    requestText: () => JSON.stringify(core.requestText()),
    /**
     * For tests and pictures (fare-requests/index.js ask): the next rider who gets in asks for `kind` (scenic, late, spill,
     * quiet, air, drift; not on a fare the game drives). The kind taken, or "" for none.
     */
    askRequest: (kind) => core.askRequest(String(kind)) ?? '',
    /**
     * The big tipper's card as the game's card.js shows it now, as JSON: { version, card } with card { step ('first', 'then'), title,
     * line, paid, pops } or null while no card is up; null without the big tipper. Read it when the frame's bigtipVersion moves.
     */
    bigTipText: () => JSON.stringify(core.bigTipText()),
    gigsText: () => JSON.stringify(core.gigsText()),
    /** A key in the garage: up, down, left, right (focus), prev, next (tabs), press (A), back (B). True when the screen took it. */
    garageKey: (k) => core.garageKey(String(k)),
    /** A button on the garage screen pressed by its id (back, car:<id>, tab:<id>, item:<id>, main, play, fares, race). */
    garagePress: (id) => core.garagePress(String(id)),
    /** Open the garage on a tab (the pause menu's Garage and shop); false while a race is on. */
    openGarage: (tab) => core.openGarage(tab ? String(tab) : undefined),
    closeGarage: () => { core.closeGarage(); },
    /** The taxi's paint and horn now, as JSON text (core/progress-session.mjs loadout: paintLook, horn, hornLoop). */
    garageLoadout: () => JSON.stringify(core.garageLoadout()),
    /** A shop horn's samples at garageInfo's hornRate (horns.mjs hornSamples), empty for the stock horn. */
    hornSamples: (id) => { const h = core.hornSamples(String(id)); return h ? Float64Array.from(h.samples) : new Float64Array(0); },
  };
}
