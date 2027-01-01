// When a trainer ride is filmed (clips/index.js), and when filming has to stop for the frame rate. Pure: no page, no clock.
export const CLIP = Object.freeze({
  seconds: 30, width: 1280, height: 720, fps: 30, bitsPerSecond: 4_000_000,
  perRide: 8, keep: 16,
  finishS: 22,      // s before the line, at the speed of now: the finish clip starts
  afterFinishS: 6,  // and it goes on this long after the line
  freeFirstS: 60, freeEveryS: 300, // free riding: the first clip, then one in five minutes
  slowestFrame: 1 / 40, // s: a game slower than this is not filmed at all
  smoothFrame: 1 / 55, // s: up to here nobody sees a difference
  slower: 1.2,      // the middle frame this much longer than before the clip, and longer than that: the clip stops
  strikes: 2,       // clips lost that way in a row before the visit has no more
});

/** Decides, once a frame, whether a clip starts now ('start' of a race, its 'finish', free 'ride') or null. */
export function createPlan(c = CLIP) {
  let ride = null, taken = 0, was = 'idle', wantStart = false, finishTaken = false, rode = 0, next = c.freeFirstS;
  return {
    /** { dt, ride: id of the ride being recorded or null, phase of the race, left: m to the line, speed: m/s, recording } */
    step({ dt, ride: id, phase, left, speed, recording }) {
      if (id !== ride) { ride = id; taken = 0; rode = 0; next = c.freeFirstS; }
      if (phase === 'racing' && was !== 'racing') { wantStart = true; finishTaken = false; }
      if (phase !== 'racing') wantStart = false;
      was = phase;
      if (!ride) return null;
      const free = phase !== 'racing' && phase !== 'countdown' && phase !== 'grid';
      if (free) rode += dt;
      if (recording || taken >= c.perRide) return null;
      let why = null;
      if (phase === 'racing' && !finishTaken && left > 0 && speed > 5 && left / speed <= c.finishS) { why = 'finish'; finishTaken = true; wantStart = false; }
      else if (wantStart) { why = 'start'; wantStart = false; }
      else if (free && rode >= next) { why = 'ride'; next = rode + c.freeEveryS; }
      if (why) taken++;
      return why;
    },
  };
}

/** Watches the frame times: `ready()` before a clip, `slow()` while one runs. `force` (tests on slow machines) never stops. */
export function createPace(c = CLIP, force = false) {
  const recent = [];
  let calm = Infinity, since = 0, before = 0, during = [], time = 0, lost = 0, struck = false;
  const middle = (list) => [...list].sort((x, y) => x - y)[list.length >> 1];
  return {
    frame(dt, recording) {
      if (!(dt > 0) || dt > .5) return; // (a tab that came back)
      if (recording) { during.push(dt); time += dt; return; }
      recent.push(dt);
      if (recent.length > 240) recent.shift();
      if (++since >= 60) { since = 0; calm = middle(recent); }
    },
    ready: () => force || (lost < c.strikes && calm <= c.slowestFrame),
    begin() { if (!struck) lost = 0; struck = false; before = calm; during = []; time = 0; }, // (a clip that went well forgives the one before)
    /** Every three seconds: is the middle frame clearly longer than before the clip, and long enough to see? One hitch does not count. */
    slow() {
      if (force || time < 3) return false;
      const mid = middle(during);
      during = []; time = 0;
      if (mid <= c.smoothFrame || mid <= before * c.slower) return false;
      lost++; struck = true;
      return true;
    },
    off: () => !force && lost >= c.strikes,
  };
}

/** The part of a w x h picture that fills 16:9 without stretching: [x, y, width, height]. */
export function crop(w, h, c = CLIP) {
  const want = c.width / c.height, wide = w / h > want;
  const cw = wide ? h * want : w, ch = wide ? h : w / want;
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}

const WHAT = { start: 'race start', finish: 'race finish', ride: 'ride' };
export const clipLabel = (clip) => new Date(clip.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' · ' + (WHAT[clip.why] ?? 'ride') + ' · ' + Math.round(clip.seconds) + ' s';
export function clipFile(clip) {
  const d = new Date(clip.at), p = (x) => String(x).padStart(2, '0');
  return `fog-city-${(WHAT[clip.why] ?? 'ride').replace(' ', '-')}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.mp4`;
}

/** Stores a clip, then lets the oldest beyond `keep` go. Only a full disk costs older clips before that; any other error costs none. */
export async function keepClip(store, clip, keep = CLIP.keep) {
  const old = await store.all(); // (newest first)
  for (;;) {
    try { await store.put(clip); break; } catch (e) {
      if (e?.name !== 'QuotaExceededError' || !old.length) throw e;
      await store.remove(old.pop().id);
    }
  }
  // (the clip is stored: a clean-up that fails is tried again with the next one)
  try { while (old.length >= keep) await store.remove(old.pop().id); } catch (e) { console.warn('Clips: an old one stayed', e); }
}
