// On foot, other cars, water and recovery (scenarios/on-foot.mjs): the page parts. Runs after the bot
// (session.mjs addonScript) with `pt` in reach.
//
//  - Goal `foot-path`: walk a list of points [[x, z], ...] with the left stick (R3 to run), as a player
//    walks a street. A walker that does not move for 4 s with the stick forward is a `walker-stuck`
//    finding; it then steps aside and tries again, and after three tries it skips that point.
//  - Goal `steer-to`: drive at `top` m/s straight at a point { x, z } (into the bay, onto a lawn), gas
//    down all the way unless `top` is reached. The bot's own stuck rules are not used: the scenario
//    reads where the car went.
//  - View `foot`: the walker, the F target and prompt, the parked taxi, the water crash, the reset hint.
//  - The watch: a walker under the ground or high above it, and a walker inside a building's collider.
(() => {
  const HZ = 60;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const stuck = { at: null, since: 0, tries: 0, aside: 0, side: 1, point: -1 };
  function footPath(i, w, bot) {
    const g = bot.goal, p = i.onFoot;
    if (!p) return { pad: { axes: [0, 0, 0, 0], buttons: {} } };
    const pts = g.points;
    g.at ??= 0;
    const within = g.within ?? 1.5;
    while (g.at < pts.length - 1 && Math.hypot(pts[g.at][0] - p.x, pts[g.at][1] - p.z) < within) g.at++;
    const [tx, tz] = pts[g.at];
    const dist = Math.hypot(tx - p.x, tz - p.z);
    g.done = g.at === pts.length - 1 && dist < within;
    if (g.done) return { pad: { axes: [0, 0, 0, 0], buttons: {} } };
    const tick = i.simTick;
    // Stuck: the stick is forward and the walker stands (a wall, a planter, a parked car in the way).
    if (stuck.point !== g.at) Object.assign(stuck, { at: null, tries: 0, point: g.at, aside: 0 });
    if (!stuck.at || Math.hypot(p.x - stuck.at.x, p.z - stuck.at.z) > .6) { stuck.at = { x: p.x, z: p.z }; stuck.since = tick; }
    else if (tick - stuck.since > 4 * HZ && stuck.aside <= 0) {
      stuck.tries++;
      pt.finding('walker-stuck', { point: g.at, to: { x: +tx.toFixed(1), z: +tz.toFixed(1) }, tries: stuck.tries, move: p.move?.phase ?? null });
      stuck.since = tick;
      stuck.side = -stuck.side;
      stuck.aside = 1.5 * HZ;
      if (stuck.tries >= 3 && g.at < pts.length - 1) { g.at++; g.skipped = (g.skipped ?? 0) + 1; }
    }
    let bearing = Math.atan2(tx - p.x, -(tz - p.z));
    if (stuck.aside > 0) { stuck.aside -= bot.skill.react; bearing += stuck.side * Math.PI / 2; }
    const error = wrap(bearing - p.heading);
    const steer = clamp(error * 1.6, -1, 1), forward = Math.abs(error) > 1.2 ? .2 : 1;
    return { pad: { axes: [steer === 0 ? 0 : Math.sign(steer) * (.1 + .9 * Math.abs(steer)), -forward, 0, 0], buttons: { 11: g.run ? 1 : 0 } } };
  }
  pt.goals['foot-path'] = footPath;
  pt.goals['steer-to'] = (i, w, bot) => {
    const g = bot.goal, c = i.car;
    const bearing = Math.atan2(g.to.x - c.x, -(g.to.z - c.z)), error = wrap(bearing - c.heading);
    const v = Math.abs(c.speed), top = g.top ?? 30;
    const throttle = v < top ? 1 : v < top + 1 ? .2 : 0, brake = v > top + 2 ? .4 : 0;
    return { throttle, brake, steer: clamp(error * 2, -1, 1), limit: top };
  };
  pt.views.foot = (i) => {
    const p = i.onFoot, a = i.anyCar, t = i.taxiParked;
    return {
      onFoot: p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), heading: +p.heading.toFixed(2), speed: +(p.speed ?? 0).toFixed(2), grounded: p.grounded, move: p.move?.phase ?? null, mount: p.move?.mount ?? null, eyeLevel: p.eyeLevel } : null,
      target: a?.target ?? null, prompt: a?.prompt ?? '', riding: a?.riding ?? null, record: a?.record ?? null, walkButton: a?.walkButton ?? null, taken: a?.taken ?? 0, kerbTaken: a?.kerbTaken ?? 0,
      taxiParked: t ? { x: +t.x.toFixed(1), z: +t.z.toFixed(1), y: +t.y.toFixed(2), heading: +t.heading.toFixed(2) } : null,
      door: { active: Boolean(i.driverDoor?.active), kind: i.driverDoor?.kind ?? null, walkingToDoor: Boolean(i.driverDoor?.walkingToDoor) },
      water: i.waterCrash ? { phase: i.waterCrash.phase, age: +i.waterCrash.age.toFixed(2), hit: i.waterCrash.event?.hit ?? null, spawn: i.waterCrash.event?.spawn ?? null } : null,
      resetHint: i.resetHint ?? null,
      takeover: i.takeover ? { active: Boolean(i.takeover.active), staged: i.takeover.staged ?? null } : null,
      passenger: i.passenger?.state ?? null, controls: i.controls ?? null,
      place: document.getElementById('place')?.textContent ?? null,
      walkLabel: document.getElementById('walk')?.textContent ?? null,
      hud: !document.getElementById('hud')?.hidden,
    };
  };
})();
