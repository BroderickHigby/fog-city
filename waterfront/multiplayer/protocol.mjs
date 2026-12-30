// Live multiplayer: the messages between the game and the room server (server/multiplayer), and the
// rules both ends check them by. Pure: no three.js, no DOM, no clock. The server imports this file too.
//
// One WebSocket per player to one room. Every message is a small JSON object with a type `t`.
//   game -> room   hello { v, session?, car? }             the first message (no session: a visitor under a friendly name)
//                  p { c, s, f, m? }                       this player's car: c = the sender's clock (ms),
//                                                          s = packed pose (packPose), f = flags, m = race metre
//                  ping { c }   honk {}   me { car }   say { k }     k = a preset message's id (SAY below)
//                  race { a: 'propose', course } | { a: 'in' | 'out' | 'ready' | 'quit' | 'cancel' } | { a: 'finish', ms }
//                  tag { a: 'start' | 'join' | 'leave' }
//                  report { i, why }                       this player reports driver i (why: one of REPORT_WHY)
//   room -> game   welcome { v, you, code, open, players, race, now }
//                  join { p }   leave { i }   me { i, car }   p { i, c, s, f, m? }   honk { i }   say { i, k }
//                  tag { ...the game of tag as everyone sees it, now } (server/multiplayer/tag.mjs; drivers by name and pid)
//                  race { ...the race as everyone sees it, now }   pong { c, now }   err { code, message }
//                  reported { i }   the report about driver i is kept
//                  name { i, name } driver i has a new name (a reported name went back to a friendly one)
// A player in welcome and join is { i, name, car, member, pid? }: pid is the account's public id, the
// same in every room, which the game uses to hide a driver the player chose to hide.
// Each browser drives its own car and says where it is; the room passes that on and keeps the race's
// clock, entrants and result. Nobody's physics runs on the server.

export const MP = Object.freeze({
  version: 1,
  maxPlayers: 8,
  /** The lobby (the open rooms, OPEN1, OPEN2, ...: everyone joins one when they start driving) holds more. */
  lobbyPlayers: 24,
  /** Car poses a second in the lobby: fewer, so a full lobby stays inside the hosting's free daily limits. */
  lobbyPoseHz: 6,
  /** Car poses a second from each player. */
  poseHz: 15,
  /** …and while another driver is near (multiplayer/index.js NEAR_SEND_M): seeing each other move is what matters then. */
  nearPoseHz: 30,
  /** The longest message the room reads (bytes of text). */
  maxBytes: 1200,
  /** The longest message the game reads (bytes of text): a full lobby's welcome is far longer than a player's message. */
  receiveBytes: 64_000,
  /** Messages a second a player may send (a bucket of `burst`). */
  rate: 40, burst: 90,
  /** A player the room has not heard from for this long is gone (ms). */
  idleMs: 30_000,
  /** The game pings this often (ms): the room's clock for the race start, and the sign of life. */
  pingMs: 4_000,
  /** A new connection says hello within this (ms). */
  helloMs: 10_000,
});

/** The race in a room: how long each part lasts (ms). */
export const RACE = Object.freeze({
  /** Everyone answers "in" or "out" within this; the race goes on with those who are in. */
  gatherMs: 15_000,
  /** The cars are put on the grid: the countdown starts when all are ready, at most this later. */
  gridMs: 25_000,
  /** From "all ready" to the green light. */
  countdownMs: 5_000,
  /** The race ends this long after the first car is in; a car not in by then is placed by its metre. */
  dnfMs: 60_000,
  /** The most cars in one race (the grid's places); in a big lobby the first who say "in" race. */
  most: 8,
  /** No race is longer than this. */
  maxMs: 15 * 60_000,
  /** The result stays up this long, then the room is free again. */
  resultMs: 20_000,
  /** No course is driven faster than this. */
  floorMs: 15_000,
  /** A finish time may differ from the room's own clock by this much (ms): else the room's clock counts. */
  slackMs: 4_000,
});

/**
 * What a driver can say to the room: preset lines only, sent by id, so nobody can type at a stranger.
 * An id stays what it is once it has shipped (an older game drops an id it does not know).
 */
export const SAY = Object.freeze({ hi: 'Hi!', follow: 'Follow me!', race: 'Who wants to race?', wait: 'Wait for me!', nice: 'Nice driving!', sorry: 'Sorry!', thanks: 'Thanks!', gg: 'Good race!' });
/** The keys over the drive. P is photo mode's and B the radio's: meet.spec-node.mjs checks that no one else answers to these. */
export const MP_KEYS = Object.freeze({ panel: 'o', say: 'u' });
/** One driver's messages are at least this far apart (ms); a faster one is dropped. */
export const SAY_EVERY_MS = 1_500;
export const isSay = (k) => typeof k === 'string' && Object.hasOwn(SAY, k);
/** Why a player reports another driver: an offensive name, how they drive (ramming, blocking), cheating, anything else. */
export const REPORT_WHY = Object.freeze(['name', 'driving', 'cheating', 'other']);

/** Tag in the open city: drivers join and leave as they like; whoever is free (not "it") the longest wins. */
export const TAG = Object.freeze({
  /** A game from its second driver to the end (ms). */
  playMs: 3 * 60_000,
  /** A driver alone in a game waits this long for a second one (ms). */
  aloneMs: 60_000,
  /** "It" tags a car whose middle is this near (m): touching bumpers are 4.6 m, and each sees the other up to 0.4 s late. */
  reach: 7,
  /** ... and no further above or below (m): a bridge is not a touch. */
  level: 4,
  /** A newly tagged driver cannot tag for this long (ms), so the other gets away. */
  headStartMs: 4_000,
  /** The result stays up this long (ms). */
  resultMs: 20_000,
});

/** A car's flags: braking; nobody at the wheel (the driver is on foot); in the air; no car to draw (the player rides a streetcar). */
export const FLAG = Object.freeze({ brake: 1, foot: 2, air: 4, lamps: 8, away: 16 });

/** Room codes: 4 to 8 of these (no 0, O, 1, I, L). Open rooms anyone can be sent to are OPEN1, OPEN2, … */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RULE = /^[A-Z0-9]{4,8}$/;
export const OPEN_RULE = /^OPEN[1-9][0-9]?$/;
export const isOpenRoom = (code) => OPEN_RULE.test(code);
/** How many drivers a room holds: the lobby more than a private room. */
export const capacity = (code) => (isOpenRoom(code) ? MP.lobbyPlayers : MP.maxPlayers);
/** A private room's code: five letters, `random()` in [0, 1). */
export function makeRoomCode(random = Math.random) {
  for (;;) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)];
    if (!code.startsWith('OPEN')) return code;
  }
}
/** What a player typed or a link carried, as a room code, or null. */
export function cleanRoomCode(raw) {
  const code = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_RULE.test(code) ? code : null;
}

export const COURSE_RULE = /^[a-z0-9-]{1,24}$/;
/** The cars a player can be shown in: the game's model ids (letters, digits, hyphens). */
export const CAR_RULE = /^[a-z0-9-]{1,32}$/;
export const cleanCar = (car) => (typeof car === 'string' && CAR_RULE.test(car) ? car : 'taxi');

const round = (v, q) => Math.round(v * q) / q;
/** The city's bounds with room to spare (m): a pose outside them is not a car in this game. */
const LIMIT = 40_000;

/**
 * A car as it goes over the wire: [x, y, z, heading, speed, lateral, pitch, roll, steer].
 * Centimetres, milliradians, tenths of a metre a second.
 */
export function packPose(car, steer = 0) {
  return [round(car.x, 100), round(car.y ?? 0, 100), round(car.z, 100), round(car.heading, 1000), round(car.speed ?? 0, 10), round(car.lateral ?? 0, 10),
    round(car.pitch ?? 0, 1000), round(car.roll ?? 0, 1000), round(steer, 100)];
}
/** The packed pose when it is one (nine finite numbers inside the city), else null. */
export function cleanPose(s) {
  if (!Array.isArray(s) || s.length !== 9) return null;
  for (const v of s) if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (Math.abs(s[0]) > LIMIT || Math.abs(s[2]) > LIMIT || Math.abs(s[1]) > 2000 || Math.abs(s[4]) > 200 || Math.abs(s[5]) > 200) return null;
  return s;
}
export function unpackPose(s, out = {}) {
  out.x = s[0]; out.y = s[1]; out.z = s[2]; out.heading = s[3]; out.speed = s[4]; out.lateral = s[5]; out.pitch = s[6]; out.roll = s[7]; out.steer = s[8];
  return out;
}

/** A message as text. */
export const encode = (message) => JSON.stringify(message);
/** The message in `text` (an object with a string type), or null. */
export function decode(text, max = MP.maxBytes) {
  if (typeof text !== 'string' || text.length > max) return null;
  try {
    const m = JSON.parse(text);
    return m && typeof m === 'object' && !Array.isArray(m) && typeof m.t === 'string' ? m : null;
  } catch { return null; }
}

/** "1:02.45" */
export function raceTime(ms) {
  const total = Math.max(0, Math.round(ms / 10)) / 100, m = Math.floor(total / 60);
  return m + ':' + (total - m * 60).toFixed(2).padStart(5, '0');
}
export const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

// ------------------------------------------------------------------------------- who is online
// Everyone with the game open, on the city map, whether or not they are in a room. One more socket per
// player, to /mp/online, kept cheap: a place every few seconds, and the answer to each is the others' places.
//   game -> server   hello { v, session?, tab? }        the first message
//                    at { x, z, h }                     where this player is (m, m, compass radians)
//   server -> game   online { you, list: [[id, name, x, z, h, pid?], ...], count, now }   the answer to each `at`
//                    (pid: the account's public id, as in a room, so a hidden driver's name stays off the maps)
export const ONLINE = Object.freeze({
  /** How often the game says where it is (ms). */
  everyMs: 3_000,
  /** A player not heard from for this long is off the map (ms). */
  staleMs: 12_000,
  /** The most places in one answer (the nearest ones are kept). */
  max: 150,
  /** The farthest a place may be from the Ferry Building (m): the city with room to spare. */
  reach: 40_000,
});

/** A place the game sent ({ x, z, h }), rounded, or null. */
export function cleanAt(m) {
  const x = Number(m?.x), z = Number(m?.z), h = Number(m?.h ?? 0);
  if (![x, z, h].every(Number.isFinite) || Math.abs(x) > ONLINE.reach || Math.abs(z) > ONLINE.reach) return null;
  const turn = Math.PI * 2;
  return { x: Math.round(x), z: Math.round(z), h: Math.round((((h % turn) + turn) % turn) * 100) / 100 };
}

/**
 * The answer to one player: the others who are fresh, nearest first, at most ONLINE.max.
 * entries: [{ id, name, x, z, h, at, pid? }] (at: when last heard, ms; x null until the first place).
 */
export function onlineList(selfId, entries, now) {
  const me = entries.find((e) => e.id === selfId);
  const fresh = entries.filter((e) => e.id !== selfId && e.x !== null && e.x !== undefined && now - e.at <= ONLINE.staleMs);
  if (me && me.x !== null && fresh.length > ONLINE.max) fresh.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
  const list = fresh.slice(0, ONLINE.max).map((e) => (e.pid ? [e.id, e.name, e.x, e.z, e.h, e.pid] : [e.id, e.name, e.x, e.z, e.h]));
  return { t: 'online', you: selfId, list, count: fresh.length + 1, now };
}
