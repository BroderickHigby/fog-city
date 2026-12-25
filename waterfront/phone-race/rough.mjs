// The drivers who go for the player. One at a time comes alongside him, leans away for a moment, which is the sign, and then comes
// over hard; or he runs into the player's tail. Who brakes or boosts away in that moment is not hit. After it all of them leave him
// alone for a few seconds. Whom the player has hit comes back at him first. The rival's own driver does the driving
// (`attack` in ../race/rival-driver.mjs); here is only who, when and where to. Pure: no DOM, no clock.
//
//   rough.step({ you, rivals, straight, room }, DT);  rough.of(key);  const kind = rough.hit(key, speed);
import { seeded } from '../race/rival-driver.mjs';

export const ROUGH = Object.freeze({
  slow: 14,            // m/s: nobody goes for a slower player (31 mph)
  pace: .75,           // and nobody who drives at less than this share of the player's speed himself
  first: 5,            // s after Go before the first one comes
  rest: [7, 2.8],      // s between two attacks, at the easiest and at the hardest level
  own: 7,              // s before the same driver may come again
  again: [1.2, 2.5],   // s, both of them, when he did not get as far as the player
  angry: 12,           // s: so long he remembers that the player hit him
  behind: 32, front: 24, // m: from so far behind and in front of the player a driver may come
  ahead: 1.1,          // s: the street has to be straight for so long
  beside: 3.3,         // m from the player's middle to his: there he drives along
  nose: 1.2,           // m: and so far in front, where the player sees him
  close: 3, ready: 1.1, // m: along and across, near enough to that place
  come: 5,             // s at most until he is there
  lean: .34, by: 1,    // s and m: the sign
  over: .9, past: 2.2, // s at most, and how far past the player's middle he aims
  strike: [5, 7.5], turn: .35, // m/s, how fast he comes over at the easiest and at the hardest level, and how hard he turns the wheel for each m/s that is missing
  off: .55, away: 2,   // s in which he goes back to his own line, and how fast he first gets away from the player (m/s)
  gain: 1.1, quicker: 9, slower: 7, // his speed on the way: m/s more for each m that is missing, at most, and at most less
  tail: Object.freeze({ share: .3, from: 5.2, to: 20, across: 1.5, over: 5, seconds: 2.2 }), // into the player's tail: how often, from how far, m/s quicker, s at most
});

/** `hard`: 0 to 1, how often they come. */
export function createRough({ seed = 1, hard = .2 } = {}, R = ROUGH) {
  const random = seeded((seed ^ 0x0dd5) >>> 0), rested = new Map(), angry = new Map();
  const ends = {}; // how many attacks ended, and with what
  let clock = 0, next = R.first, now = null; // (now: { key, kind, phase, t, side, lane, speed, steer })
  const end = (why) => {
    const came = now.met || (now.phase !== 'come' && now.phase !== 'lean'); ends[why] = (ends[why] ?? 0) + 1; if (came) angry.delete(now.key);
    rested.set(now.key, clock + (came ? R.own : R.again[1])); next = clock + (came ? (R.rest[0] + (R.rest[1] - R.rest[0]) * hard) * (.75 + .5 * random()) : R.again[0]); now = null;
  };
  /** The side of the player on which there is room for him, his own first; 0: on none. */
  const sideFor = (it, you, room) => { const own = Math.sign(it.d - you.d) || 1; return [own, -own].find((side) => Math.abs(you.d + side * (R.beside + R.by * .5)) <= room) ?? 0; };
  function choose({ you, rivals, straight, room }) {
    const near = rivals.filter((it) => it.fit && it.speed > you.speed * R.pace && it.s > you.s - R.behind && it.s < you.s + R.front && !(rested.get(it.key) > clock) && sideFor(it, you, room));
    const it = near.sort((a, b) => ((angry.get(b.key) ?? 0) > clock) - ((angry.get(a.key) ?? 0) > clock) || Math.abs(a.s - you.s) - Math.abs(b.s - you.s))[0];
    if (!it || !straight(you.s, R.ahead * you.speed)) return;
    const gap = you.s - it.s, T = R.tail, tail = gap > T.from && gap < T.to && Math.abs(it.d - you.d) < T.across && random() < T.share;
    now = { key: it.key, kind: tail ? 'tail' : 'slam', phase: tail ? 'tail' : 'come', t: 0, side: sideFor(it, you, room), lane: it.d, speed: you.speed, steer: 0 };
  }
  function go(phase) { now.phase = phase; now.t = 0; now.steer = 0; }
  return {
    set hard(value) { hard = Math.max(0, Math.min(1, value)); },
    /** The attack that runs now, or null. */
    get now() { return now; },
    get ends() { return ends; },
    /** One tick. `you`: { s, d, speed }; `rivals`: [{ key, s, d, speed, fit }] (fit: on his wheels and in the race); `straight(s, metres)`; `room`: metres from the middle to a car's place at the edge. */
    step({ you, rivals, straight, room }, dt) {
      clock += dt;
      if (!now) { if (clock >= next && you.speed > R.slow) choose({ you, rivals, straight, room }); if (!now) return; }
      const it = rivals.find((r) => r.key === now.key), gap = it ? it.d - you.d : 0, closing = now.gap === undefined ? 0 : (now.gap - gap) * now.side / dt; now.gap = gap; now.t += dt;
      if (!it?.fit) return end('crash');
      if (you.speed < R.slow || (it.speed < you.speed * R.pace && !now.met)) return end('slow');
      if (it.s < you.s - R.behind * 1.4 || it.s > you.s + R.front * 1.4) return end('far');
      if (now.phase !== 'off' && now.phase !== 'over' && !straight(you.s, R.ahead * you.speed)) return end('corner'); // (nobody goes for him in a corner)
      // (the player drives over to the side where he comes: he takes the other one, as long as he is behind)
      if (now.phase === 'come' && Math.abs(you.d + now.side * R.beside) > room + .3) { if (you.s - it.s > R.close + 2 && sideFor({ d: you.d - now.side }, you, room) === -now.side) now.side = -now.side; else return end('room'); }
      const place = you.d + now.side * R.beside, along = you.s + R.nose - it.s;
      now.speed = you.speed + Math.max(-R.slower, Math.min(R.quicker, along * R.gain));
      if (now.phase === 'come') {
        now.lane = place;
        if (Math.abs(along) < R.close && Math.abs(it.d - place) < R.ready) go('lean'); else if (now.t > R.come) return end('late');
      } else if (now.phase === 'lean') { now.lane = Math.max(-room, Math.min(room, place + now.side * R.by)); if (now.t > R.lean) go('over'); }
      else if (now.phase === 'over') {
        now.lane = you.d - now.side * R.past; now.steer = -now.side * Math.max(-1, Math.min(1, (R.strike[0] + (R.strike[1] - R.strike[0]) * hard - closing) * R.turn)) || 1e-3; // (never 0: he looks at nothing else)
        if (now.t > R.over) go('off');
      }
      else if (now.phase === 'tail') { now.lane = you.d; now.speed = you.speed + R.tail.over; if (now.t > R.tail.seconds) return end('missed'); }
      else {
        // (he turns the wheel back himself: with his nose still on the player he hit him again, twice as hard)
        now.lane = Math.max(-room, Math.min(room, you.d + now.side * (R.beside + .6))); now.steer = gap * now.side < R.beside ? now.side * Math.max(-1, Math.min(1, (closing + R.away) * R.turn)) : 0;
        if (now.t > R.off) end(now.met ? 'hit' : 'missed');
      }
    },
    /** What the driver `key` does to the player now, or null: { kind, phase, side, lane, speed }. */
    of: (key) => (now?.key === key ? now : null),
    /** The cars of the player and `key` met. Returns 'slam' or 'tail' for the first touch of his attack (then he goes back to his line), or null: a touch without an attack makes him angry. */
    hit(key) {
      if (now?.key === key && !now.met) { const { kind } = now; go('off'); now.met = true; return kind; }
      if (now?.key !== key) angry.set(key, clock + R.angry);
      return null;
    },
  };
}
