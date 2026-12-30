// The eyes of the scenario guns-waves: what happens in a fight with robots, noted at each picture of the game.
// pt.robots.begin(): from here on. pt.robots.take(): the notes since the last call, { looks, seen }.
// looks: [[t, wave, phase, stare, health, down, broken, near, rush, announced, packs, shows], ...]: seconds; the wave's number and whether it is a
// fight, a pause or over; 0 to 1 while the robots stand and stare; the player's health, and 1 while he lies on the ground; how many robots
// were beaten; how many stand within reach of him; the fastest way that one of them comes nearer, m/s; 1 while the screen announces a
// wave; the battery packs within 300 feet; how many of the beaten were people on the street who met a shot (they are not of the wave). seen: [[id, t, wave, metres, scrap], ...]: each robot when it is there for the first
// time, how far from the player, and 1 for scrap on the ground that begins to put itself together (all others were people before).
// pt.robots.rescue(metres): he is well again, and every robot nearer than that stands 30 metres away, as if he had run.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const REACH = 1.9, NEAR = 91.44, IDLE = ['down', 'back', 'home'];
  const scrap = (id) => id >= 9200000 && id < 9300000; // (waves.mjs gives them these numbers; people have higher and lower ones)
  let looks = [], seen = [], known = null, before = null, timer = null;
  const look = () => {
    const w = window.__waterfront, i = w.info(), g = w.guns?.info?.();
    if (!g) return;
    const me = i.onFoot ?? i.car, t = +(i.simTick / 60).toFixed(2), to = (p) => Math.hypot(p.x - me.x, p.z - me.z), now = new Map();
    let near = 0, rush = 0;
    for (const r of w.guns.robots()) {
      const metres = to(r);
      if (!known.has(r.id)) { known.add(r.id); seen.push([r.id, t, g.wave, +metres.toFixed(1), Number(scrap(r.id) && r.phase === 'down'), r.phase, i.onFoot ? 'foot' : 'car', Number((g.beaten ?? null) !== null)]); }
      if (IDLE.includes(r.phase)) { if (r.phase === 'down' && scrap(r.id)) continue; known.delete(r.id); continue; }
      now.set(r.id, { x: r.x, z: r.z });
      if (metres < REACH) near++;
      // (how much nearer it came by its own legs: from its last place to its new one, both as far as he stands now. His own run is not the robot's)
      if (before?.robots.has(r.id) && t > before.t && r.phase === 'hunt') rush = Math.max(rush, (to(before.robots.get(r.id)) - metres) / (t - before.t));
    }
    before = { t, robots: now };
    const big = document.getElementById('gun-wave');
    looks.push([t, g.wave, g.phase, +g.stare.toFixed(2), g.health, Number((g.beaten ?? null) !== null), g.broken, near, +rush.toFixed(1), Number(Boolean(big && !big.hidden && big.getClientRects().length)), g.packs.filter((p) => to(p) < NEAR).length, g.shows ?? 0]);
  };
  pt.robots = {
    begin() { clearInterval(timer); looks = []; seen = []; known = new Set(); before = null; timer = setInterval(look, 50); return true; },
    take: () => ({ looks: looks.splice(0), seen: seen.splice(0) }),
    rescue(metres) {
      const w = window.__waterfront, me = w.info().onFoot;
      let n = 0;
      w.guns.hurt(w.guns.info().health - 100);
      for (const r of w.guns.robots()) {
        const dx = r.x - me.x, dz = r.z - me.z, d = Math.hypot(dx, dz) || 1;
        // (one who turns back into a person is of no wave any more: moved, it hunted again, beside the one that had come for it.
        // On a slow machine, with 20 rescues, 58 were beaten in a wave of 15)
        if (d < metres && !IDLE.includes(r.phase)) { w.guns.move(r.id, me.x + dx / d * 30, me.z + dz / d * 30); n++; }
      }
      return n;
    },
    end() { clearInterval(timer); return true; },
  };
}
