// What the radio calls when the robots come, and when: pure, stepped at DT. Four lines at most, each only when it is
// needed: they come, out of the car, the gun, shoot. What he has done already is not said, and never two at a time.

export const CALLS = Object.freeze({
  coming: ['Breaking news! The robots have turned, and they are coming for you!', 'We interrupt this song! Robot zombies! Everywhere!', 'Uh oh, San Francisco! The robots are awake, and they look mad!'],
  out: ['Get out of the car! Go, go, go!', 'Out of the car! Now!', 'Ditch the car! Move!'],
  draw: ['Grab your ray gun!', 'Ray gun! Now!', 'Pull out that ray gun!'],
  shoot: ['Now blast those robots!', 'Light them up!', 'Fire! Fire! Fire!'],
});
/** The key of a line: [on the keyboard and mouse, on a controller]. */
export const CALL_KEYS = Object.freeze({ coming: null, out: ['F', 'Y'], draw: ['3', 'D-pad →'], shoot: ['Click', 'RT'] });
const ORDER = ['coming', 'out', 'draw', 'shoot'];
const GAP = .45, SOON = { coming: 0, out: .2, draw: .35, shoot: .5 }; // s: between two lines; how long a thing must be missing before it is said
/** How long a line stands with no recording (s): time to read it. */
export const readTime = (text) => 1 + text.split(' ').length * .26;

/** `last`: which of the three was said last, by line, so that it is never the same twice in a row. */
export const createCalls = (last = {}) => ({ on: false, only: false, said: new Set(), now: null, rest: 0, missing: 0, want: null, last: { ...last }, events: [] });

/** The robots come. `only`: just the first line (from the second time on); `after`: s before it. */
export function beginCalls(s, only = false, after = 0) { if (s.on) return; Object.assign(s, { on: true, only, now: null, rest: after, missing: 0, want: null }); s.said.clear(); }
export function endCalls(s) { if (!s.on) return; if (s.now) s.events.push({ type: 'quiet' }); s.on = false; s.now = null; }

/** What he still has to do. at: { onFoot, gun, shot, robots (false: nothing to shoot at yet) }. */
function missing(s, at) {
  if (!s.said.has('coming')) return 'coming';
  if (s.only) return null;
  // (a gun out of the car's window is as good)
  const next = at.shot ? null : at.gun ? (at.robots === false ? null : 'shoot') : at.onFoot ? 'draw' : 'out';
  return next && !s.said.has(next) ? next : null;
}

/** One fixed step. seconds(id, n): how long that recording runs, or null when there is none. */
export function stepCalls(s, dt, at, random, seconds = () => null) {
  if (!s.on) return;
  if (s.now) {
    s.now.t += dt;
    // (he has done it while it was being said: the line ends, but the voice is not cut in the middle of a word)
    if (s.now.t >= s.now.of) { s.now = null; s.rest = GAP; s.events.push({ type: 'quiet' }); }
    return;
  }
  s.rest = Math.max(0, s.rest - dt);
  const id = missing(s, at);
  if (id !== s.want) { s.want = id; s.missing = 0; }
  if (!id) return;
  s.missing += dt;
  if (s.rest > 0 || s.missing < SOON[id]) return;
  const n = CALLS[id].length; let k = Math.floor(random() * n) % n;
  if (k === s.last[id]) k = (k + 1 + Math.floor(random() * (n - 1))) % n;
  s.last[id] = k; s.said.add(id);
  // (what comes later in the order says that the earlier step is behind him)
  for (const o of ORDER) { if (o === id) break; s.said.add(o); }
  const text = CALLS[id][k], of = seconds(id, k) ?? readTime(text);
  s.now = { id, k, text, t: 0, of };
  s.events.push({ type: 'say', id, k, text, key: CALL_KEYS[id], seconds: of });
}
