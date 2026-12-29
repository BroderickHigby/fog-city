// Talk to a person on the street: who is meant, when they stop, how long they speak. Pure: no DOM, no clock, no
// three.js. index.js gives it the people near the player and draws the answer.
import { KEEP, pickLine } from './lines.mjs';
import { makeHold } from './hold.mjs';

export const TALK = Object.freeze({
  /** In reach (m) and once met still in reach; the talk ends past `leave`. */
  reach: 2.6, keep: 3.1, leave: 4.5,
  /** Not a person on a deck above or on the beach below (m). */
  level: 1.2,
  /** In front of the player: at most this far off the way they face (rad; 63 degrees). Beside them (m) counts as in front. */
  ahead: 1.1, beside: .8,
  /** A person stops for a player who stands or walks slowly (m/s) in reach this long (s), and waits so long (s) for a word. */
  slow: 1.6, notice: .3, wait: 6,
  /** After that they walk on and do not stop again by themselves for so long (s). E still stops them. */
  patience: 25,
  /** The answer comes after a turn (s), stays for a base and so much a letter, at most `most` (s). */
  turn: .35, base: 1.7, letter: .055, most: 5.4,
  /** The same person within this time (s) says one of the "again" lines. */
  again: 90,
  /** The ray gun stays out of the hands this long (s) after the person has gone on. */
  calm: 1,
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Can this person be meant? { d, off } or null. `clear(player, person)` is false with a wall between them. */
export function inReach(player, p, reach = TALK.reach, clear = null) {
  const dx = p.x - player.x, dz = p.z - player.z, d = Math.hypot(dx, dz);
  if (d > reach || Math.abs((p.y ?? player.y) - player.y) > TALK.level) return null;
  const off = Math.abs(wrap(Math.atan2(dx, -dz) - player.heading));
  if (off > TALK.ahead && d > TALK.beside) return null;
  if (clear && !clear(player, p)) return null;
  return { d, off };
}

/** The person the player means: the nearest one most in front. The one meant before keeps the turn (`current`: an id). */
export function pickPerson(player, people, current = null, clear = null) {
  let best = null, cost = Infinity;
  for (const p of people) {
    const mine = p.id === current, at = inReach(player, p, mine ? TALK.keep : TALK.reach, clear);
    if (!at) continue;
    const c = at.d + at.off * 1.2 - (mine ? .8 : 0);
    if (c < cost) { cost = c; best = p; }
  }
  return best;
}

/** The side for the camera (1 or -1) that leaves the person beside the player on the screen, not behind them. */
export const cameraSide = (player, p) => wrap(Math.atan2(p.x - player.x, player.z - p.z) - player.heading) > 0 ? -1 : 1;

export const speakTime = (text) => Math.min(TALK.most, TALK.base + text.length * TALK.letter);

/** Who of the people in the park and sidewalk groups can answer (park-life/index.js membersNear): one who stands, does not fall, and has no
 *  instrument or juggling ball in the hands (`plays`): the tune and the balls would go on without them. */
export const canAnswer = (p) => Boolean(p.still && !p.member?.fall && !p.member?.plays);

export function createTalk({ random = Math.random } = {}) {
  const hold = makeHold();
  let target = null, time = 0, since = 0, says = null, left = 0, talks = 0, calm = 0;
  const recent = [], met = new Map(), tired = new Map();

  function forget(map, span) { if (map.size > 40) for (const [id, at] of map) if (time - at > span) map.delete(id); }
  function release() {
    if (hold.id !== null) { tired.set(hold.id, time); forget(tired, TALK.patience); }
    hold.id = null; hold.speaking = false;
  }
  /** The person has answered, or the player ends it. They walk on. */
  function end() {
    if (says) { met.set(says.id, time); forget(met, TALK.again); }
    says = null;
    release();
  }
  function clearAll() { if (says || hold.id !== null) end(); target = null; since = 0; }

  return {
    hold,
    /**
     * One step. `player` { x, y, z, heading, speed } on foot, or null when nobody may talk now (in a car, in a race, with
     * a gun up). `people` { id, x, y, z, kind } near the player.
     */
    step(dt, player, people = [], clear = null) {
      time += dt;
      if (!player) { clearAll(); calm = 0; return; }
      calm = hold.id !== null ? TALK.calm : Math.max(0, calm - dt);
      if (says) {
        const p = people.find((q) => q.id === says.id);
        left -= dt;
        // (gone, knocked over, a robot now, or the player walked away)
        if (!p || left <= 0 || Math.hypot(p.x - player.x, p.z - player.z) > TALK.leave) { end(); target = null; since = 0; return; }
        target = p;
        hold.x = player.x; hold.z = player.z;
        hold.speaking = says.t >= TALK.turn;
        says.t += dt;
        return;
      }
      const next = pickPerson(player, people, target?.id ?? null, clear);
      if (next?.id !== target?.id) { release(); since = 0; }
      target = next;
      if (!target) return;
      since = Math.abs(player.speed) <= TALK.slow ? since + dt : 0;
      const holds = since >= TALK.notice && since < TALK.wait + TALK.notice;
      if (holds && (hold.id === target.id || time - (tired.get(target.id) ?? -Infinity) > TALK.patience)) {
        hold.id = target.id; hold.x = player.x; hold.z = player.z; hold.speaking = false;
      } else if (hold.id !== null) release();
    },
    /** The talk key: a word with the person in reach, or the end of the answer. True when the key was used here. */
    press() {
      if (says) { end(); since = 0; return true; }
      if (!target) return false;
      const again = time - (met.get(target.id) ?? -Infinity) < TALK.again;
      const line = pickLine(target.kind, recent, { again, random });
      recent.push(line.key);
      if (recent.length > KEEP) recent.shift();
      says = { id: target.id, key: line.key, text: line.text, t: 0 };
      left = TALK.turn + speakTime(line.text);
      hold.id = target.id;
      talks++;
      return true;
    },
    /** What the key does now: 'talk', 'bye' or null. */
    get offers() { return says ? 'bye' : target ? 'talk' : null; },
    /** Somebody stands with the player, or did a moment ago: no gun between them. */
    get friendly() { return hold.id !== null || calm > 0; },
    /** The answer to draw: { id, text, person } once they have turned, or null. */
    get speech() { return says && says.t >= TALK.turn ? { id: says.id, text: says.text, person: target } : null; },
    info: () => ({ target: target?.id ?? null, kind: target?.kind ?? null, held: hold.id, says: says ? says.text : null, key: says?.key ?? null, talks, left: says ? left : 0 }),
    stop: clearAll,
  };
}
