// The eyes of the scenarios keep-* and right-stick: what stands in the picture that the player sees. The game tells where its camera is, not where
// it looks, so the last camera that drew the city is remembered here.
// pt.keep.kites(): { flying, seen }: how many fly, and those inside the picture, { place, metres } each. pt.keep.groups(r): the groups
// of people who do something within r metres of the car, [id, what] each. pt.keep.people(r): the ids of the walkers and runners there.
// pt.keep.facing(): { bearing, tilt } of the camera in degrees, clockwise from north and up from level; null before it drew once.
// pt.keep.turned(true) begins to count, pt.keep.turned(): { right, up }, the degrees that the picture turned since then.
// pt.keep.begin() and .end(): all of these along a drive. pt.keep.bare(true): only the picture of the city, no words over it.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  let camera = null, hooked = null, was = null, sum = { right: 0, up: 0 };
  /** Where a camera looks, in degrees: clockwise from north, and up from level (it looks along its own -z). */
  const way = ({ matrixWorld: { elements: e } }) => ({ bearing: Math.atan2(-e[8], e[10]) * 180 / Math.PI, tilt: Math.asin(Math.max(-1, Math.min(1, -e[9]))) * 180 / Math.PI });
  /** One picture after the other, so that a turn of more than half a circle still counts to its own side. */
  const follow = (c) => {
    const now = way(c);
    if (was) { sum.right += ((now.bearing - was.bearing) % 360 + 540) % 360 - 180; sum.up += now.tilt - was.tilt; }
    was = now;
  };
  const eye = () => {
    const f = window.__fcFrameTest;
    if (f && hooked !== f.renderer) {
      const { renderer, scene } = f, real = renderer.render;
      hooked = renderer;
      renderer.render = function (what, by, ...rest) { const mine = what === scene && by.isPerspectiveCamera && !renderer.getRenderTarget?.()?.isWebGLCubeRenderTarget, out = real.call(this, what, by, ...rest); if (mine) follow(camera = by); return out; };
    }
    return camera;
  };
  const times = (m, [x, y, z, w]) => [0, 1, 2, 3].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12] * w);
  /** Metres from the camera to a point that is inside the picture; null outside of it. */
  const inPicture = (c, x, y, z) => {
    const p = times(c.projectionMatrix.elements, times(c.matrixWorldInverse.elements, [x, y, z, 1])), e = c.matrixWorld.elements;
    return p[3] > 0 && Math.abs(p[0]) < p[3] && Math.abs(p[1]) < p[3] ? Math.hypot(x - e[12], y - e[13], z - e[14]) : null;
  };
  /** Every kite of the city that flies now: { place, at: [x, y, z] }. */
  const flying = () => {
    const out = [];
    window.__fcFrameTest?.scene.getObjectByName('Marina Green kites')?.traverse((o) => {
      if (!/^kite \w+ \d+$/.test(o.name)) return;
      const m = o.matrixWorld.elements;
      out.push({ place: 'Marina Green', at: [m[12], m[13], m[14]] });
    });
    for (const g of window.__parkLife?.groups ?? []) {
      if (g.activity !== 'kite') continue;
      const c = Math.cos(g.heading), s = Math.sin(g.heading), y = window.__parkLife.ground(g.x, g.z);
      for (const p of g.frameProps ?? []) if (p.type === 'kite') out.push({ place: g.venue, at: [g.x + p.x * c - p.z * s, y + p.y, g.z + p.x * s + p.z * c] });
    }
    return out;
  };
  const here = () => { const i = window.__waterfront.info(); return i.onFoot ?? i.car; };
  let seen = null, timer = null;
  const look = () => {
    const p = here(), n = seen;
    if (n.last) n.metres += Math.hypot(p.x - n.last.x, p.z - n.last.z);
    n.last = { x: p.x, z: p.z }; n.looks++;
    for (const [id, what] of pt.keep.groups(60)) n.groups[id] = what;
    for (const id of pt.keep.people(40)) n.people[id] = 1;
    const k = pt.keep.kites().seen;
    if (k.length) n.withKites++;
    for (const { place, metres } of k) { const best = n.kites[place] ??= { most: 0, nearest: Infinity }; best.most = Math.max(best.most, k.filter((o) => o.place === place).length); best.nearest = Math.min(best.nearest, metres); }
  };
  pt.keep = {
    watch: () => Boolean(eye()),
    bare(on) {
      document.getElementById('pt-bare')?.remove();
      if (!on) return false;
      const style = document.createElement('style');
      style.id = 'pt-bare';
      style.textContent = 'body * { visibility: hidden !important } #world canvas { visibility: visible !important }';
      document.head.append(style);
      return true;
    },
    facing() {
      const c = eye();
      return c && way(c);
    },
    // (`anew`: count from here)
    turned(anew = false) {
      const out = { ...sum };
      if (anew) { eye(); sum = { right: 0, up: 0 }; }
      return out;
    },
    // From begin() to end() the page looks round twice a second of game time: end() gives what was passed and seen.
    begin() { clearInterval(timer); seen = { groups: {}, people: {}, kites: {}, metres: 0, looks: 0, withKites: 0, last: null }; timer = setInterval(look, 500); return Boolean(eye()); },
    end() {
      clearInterval(timer);
      const { groups, people, kites, metres, looks, withKites } = seen, what = {};
      for (const name of Object.values(groups)) what[name] = (what[name] ?? 0) + 1;
      return { groups: Object.keys(groups).length, people: Object.keys(people).length, metres: Math.round(metres), looks, withKites, kites, what };
    },
    kites() {
      const c = eye(), all = flying();
      if (!c) return { flying: all.length, seen: [] };
      return { flying: all.length, seen: all.map(({ place, at }) => ({ place, metres: inPicture(c, ...at) })).filter((k) => k.metres !== null).map((k) => ({ ...k, metres: Math.round(k.metres) })).sort((a, b) => a.metres - b.metres) };
    },
    groups(r) {
      const p = here();
      return (window.__parkLife?.groups ?? []).filter((g) => Math.hypot(g.x - p.x, g.z - p.z) < r).map((g) => [String(g.id), g.activity]);
    },
    people(r) {
      return (window.__waterfront.info().pedestrians?.closest ?? []).filter((w) => w.distance < r).map((w) => String(w.id));
    },
  };
}
