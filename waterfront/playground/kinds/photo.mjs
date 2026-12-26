// Photo hunt: frame three sights; each photo goes to the album when the album is there.
// Pure: no DOM, no three.js, no clock.
import { DEG, local, makeRun, medalFor, wrap } from './shared.mjs';

const RULES = Object.freeze({ seconds: 240, cone: 24, stop: 4 });

// Sights a photo hunt asks for: where they stand, and how far away a photo of them still counts.
export const SIGHT = Object.freeze({
  ferry: { name: 'Ferry Building clock tower', lat: 37.7955, lon: -122.3935, range: 450 },
  bayBridge: { name: 'Bay Bridge', lat: 37.7983, lon: -122.3778, range: 2600 },
  transamerica: { name: 'Transamerica Pyramid', lat: 37.7952, lon: -122.4028, range: 1400 },
  salesforce: { name: 'Salesforce Tower', lat: 37.7898, lon: -122.3969, range: 3500 },
  pier39: { name: 'Pier 39 gate', lat: 37.8087, lon: -122.4098, range: 220 },
  alcatraz: { name: 'Alcatraz', lat: 37.8267, lon: -122.4230, range: 3200 },
  wharfSign: { name: 'Fisherman\'s Wharf crab sign', lat: 37.8080, lon: -122.4177, range: 160 },
  coit: { name: 'Coit Tower', lat: 37.8024, lon: -122.4058, range: 1800 },
  lombard: { name: 'Lombard Street bends', lat: 37.8021, lon: -122.4187, range: 160 },
  palace: { name: 'Palace of Fine Arts rotunda', lat: 37.8029, lon: -122.4484, range: 700 },
  goldenGate: { name: 'Golden Gate Bridge', lat: 37.8140, lon: -122.4779, range: 4500 },
  conservatory: { name: 'Conservatory of Flowers', lat: 37.7726, lon: -122.4603, range: 300 },
  deYoung: { name: 'de Young tower', lat: 37.7715, lon: -122.4687, range: 900 },
  spreckels: { name: 'Spreckels Temple of Music', lat: 37.7698, lon: -122.4686, range: 250 },
  oracle: { name: 'Oracle Park', lat: 37.7786, lon: -122.3893, range: 600 },
  cityHall: { name: 'City Hall dome', lat: 37.7793, lon: -122.4192, range: 900 },
  sutro: { name: 'Sutro Tower', lat: 37.7552, lon: -122.4529, range: 6000 },
  ladies: { name: 'The Painted Ladies', lat: 37.7763, lon: -122.4329, range: 260 },
  grace: { name: 'Grace Cathedral', lat: 37.7919, lon: -122.4135, range: 350 },
  dragonGate: { name: 'Dragon Gate', lat: 37.7907, lon: -122.4056, range: 200 },
});

export function photoScore(found, total, secondsLeft) {
  const score = found * 300 + (found === total ? Math.round(Math.max(0, secondsLeft) * 5) : 0);
  return { score, medal: medalFor(score, [300, 900, 1250]), detail: `${found} of ${total} sights` };
}

/**
 * A photo counts when the camera stands within the sight's range, faces it within RULES.cone
 * degrees, and the car is stopped (or the player is on foot). Returns { target } or { hint }.
 */
export function judgePhoto(targets, s, R = RULES) {
  const moving = !s.onFoot && Math.abs(s.car?.speed ?? 0) > R.stop;
  if (moving) return { target: null, hint: 'Stop to frame the photo' };
  let best = null, hint = 'No sight in the frame';
  const look = Math.atan2(s.view.fx, -s.view.fz);
  for (const t of targets) {
    const d = Math.hypot(t.x - s.view.x, t.z - s.view.z);
    const off = Math.abs(wrap(Math.atan2(t.x - s.view.x, -(t.z - s.view.z)) - look)) * DEG;
    if (off <= R.cone && d > t.range) hint = `${t.name}: get closer`;
    if (off <= R.cone && d <= t.range && (!best || off < best.off)) best = { t, off };
  }
  return best ? { target: best.t } : { target: null, hint };
}

export const photo = Object.freeze({
  id: 'photo', label: 'Photo hunt', colour: '#b99bff', glyph: 'P',
  rules: RULES,
  /** The photo key K and the album's shutter count in a run of this kind (sample.snap). */
  snaps: true,
  icon(g) { // a camera
    g.beginPath(); g.roundRect(-0.6, -0.3, 1.2, 0.8, 0.12); g.stroke();
    g.fillRect(-0.22, -0.5, 0.44, 0.2);
    g.beginPath(); g.arc(0, 0.1, 0.2, 0, Math.PI * 2); g.stroke();
  },
  /**
   * `at`: the start; `targets`: ids of SIGHT, or a sight of its own { id, name, lat, lon, range } (the areas' new
   * sights, ../areas/README.md), resolved to [{ id, name, x, z, range }].
   */
  resolve: (c) => ({ ...c, start: local(c.at), targets: c.targets.map((t) => (typeof t === 'string' ? { id: t, ...SIGHT[t], ...local(SIGHT[t]) } : { ...t, ...local(t) })) }),
  goal: (c) => `${c.targets.length} sights · ${RULES.seconds / 60} min`,
  task: (c) => `Photograph ${c.targets.length} sights`,
  createRun(ch) {
    return makeRun({ found: [] }, (s, st, events, hud) => {
      const R = RULES, left = R.seconds - s.t, total = ch.targets.length;
      if (s.snap) {
        const shot = judgePhoto(ch.targets.filter((t) => !st.found.includes(t.id)), s, R);
        if (shot.target) { st.found.push(shot.target.id); events.push({ type: 'photo', target: shot.target }); }
        else events.push({ type: 'miss', hint: shot.hint });
      }
      if (st.found.length >= total || left <= 0) {
        const r = photoScore(st.found.length, total, left);
        return st.found.length ? { status: 'done', result: r, hud: st.hud, events } : { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      }
      const todo = ch.targets.filter((t) => !st.found.includes(t.id));
      const near = todo.reduce((a, b) => (Math.hypot(b.x - s.view.x, b.z - s.view.z) < Math.hypot(a.x - s.view.x, a.z - s.view.z) ? b : a));
      hud({ clock: left, progress: st.found.length / total, target: { x: near.x, z: near.z, label: near.name },
        lines: todo.map((t) => '◻ ' + t.name).concat(ch.targets.filter((t) => st.found.includes(t.id)).map((t) => '✓ ' + t.name)) });
    });
  },
  /** A sight framed: a toast, the photo for the album (index.js adds the challenge and the time) and the Playground's own `photo` event. */
  notify(e) {
    if (e.type === 'photo') {
      const t = e.target;
      return { toast: 'Got it: ' + t.name, album: { id: t.id, name: t.name, lat: t.lat, lon: t.lon, x: t.x, z: t.z }, emit: { type: 'photo', sight: t.id } };
    }
    return e.type === 'miss' ? { toast: e.hint } : null;
  },
});
